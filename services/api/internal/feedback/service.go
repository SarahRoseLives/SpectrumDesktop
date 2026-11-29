package feedback

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrInvalid     = errors.New("invalid feedback request")
	ErrRateLimited = errors.New("feedback rate limit reached")
	ErrNotFound    = errors.New("feedback report not found")
)

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

var (
	validKinds      = map[string]bool{"bug": true, "suggestion": true}
	validStatuses   = map[string]bool{"new": true, "triaged": true, "planned": true, "resolved": true, "closed": true}
	validPriorities = map[string]bool{"low": true, "normal": true, "high": true}
)

type Context struct {
	AppID               string `json:"appId,omitempty"`
	AppName             string `json:"appName,omitempty"`
	AppVersion          string `json:"appVersion,omitempty"`
	Workspace           int    `json:"workspace,omitempty"`
	ReleaseVersion      string `json:"releaseVersion,omitempty"`
	UserAgent           string `json:"userAgent,omitempty"`
	Viewport            string `json:"viewport,omitempty"`
	WebUSB              bool   `json:"webusb"`
	WebSerial           bool   `json:"webserial"`
	WebGPU              bool   `json:"webgpu"`
	WebAssembly         bool   `json:"webassembly"`
	SharedArrayBuffer   bool   `json:"sharedArrayBuffer"`
	CrossOriginIsolated bool   `json:"crossOriginIsolated"`
	SecureContext       bool   `json:"secureContext"`
}

type Report struct {
	ID           string     `json:"id"`
	Kind         string     `json:"kind"`
	Title        string     `json:"title"`
	Details      string     `json:"details"`
	Status       string     `json:"status"`
	Priority     string     `json:"priority"`
	Context      Context    `json:"context"`
	AdminReply   string     `json:"adminReply,omitempty"`
	AdminReplyAt *time.Time `json:"adminReplyAt,omitempty"`
	CreatedAt    time.Time  `json:"createdAt"`
	UpdatedAt    time.Time  `json:"updatedAt"`
}

type AdminReport struct {
	Report
	ReporterName  string `json:"reporterName"`
	ReporterEmail string `json:"reporterEmail"`
	InternalNote  string `json:"internalNote,omitempty"`
}

type CreateInput struct {
	Kind    string  `json:"kind"`
	Title   string  `json:"title"`
	Details string  `json:"details"`
	Context Context `json:"context"`
}

type UpdateInput struct {
	Status       *string `json:"status"`
	Priority     *string `json:"priority"`
	AdminReply   *string `json:"adminReply"`
	InternalNote *string `json:"internalNote"`
}

type Summary struct {
	NewCount  int        `json:"newCount"`
	OpenCount int        `json:"openCount"`
	LatestAt  *time.Time `json:"latestAt,omitempty"`
}

type Service struct {
	pool *pgxpool.Pool
	now  func() time.Time
}

func New(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool, now: time.Now}
}

func (s *Service) Create(ctx context.Context, userID string, input CreateInput) (Report, error) {
	if !uuidPattern.MatchString(userID) || !validKinds[input.Kind] {
		return Report{}, ErrInvalid
	}
	title := cleanText(input.Title, 120)
	details := cleanText(input.Details, 4000)
	if utf8.RuneCountInString(title) < 4 || utf8.RuneCountInString(details) < 10 {
		return Report{}, ErrInvalid
	}
	contextBody := normalizeContext(input.Context)
	body, err := json.Marshal(contextBody)
	if err != nil {
		return Report{}, fmt.Errorf("encode feedback context: %w", err)
	}
	if !s.allow(ctx, "feedback.create", userID, 5, 24*time.Hour) {
		return Report{}, ErrRateLimited
	}
	var report Report
	err = s.pool.QueryRow(ctx, `
		INSERT INTO feedback_reports (
			reporter_id, kind, title, details, app_id, app_version, workspace,
			release_version, user_agent, viewport, context
		)
		VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
		RETURNING id::text, status, priority, created_at, updated_at
	`, userID, input.Kind, title, details, contextBody.AppID, contextBody.AppVersion,
		contextBody.Workspace, contextBody.ReleaseVersion, contextBody.UserAgent,
		contextBody.Viewport, body).Scan(&report.ID, &report.Status, &report.Priority, &report.CreatedAt, &report.UpdatedAt)
	if err != nil {
		return Report{}, fmt.Errorf("create feedback report: %w", err)
	}
	report.Kind = input.Kind
	report.Title = title
	report.Details = details
	report.Context = contextBody
	return report, nil
}

func (s *Service) ListForUser(ctx context.Context, userID string, limit int) ([]Report, error) {
	if !uuidPattern.MatchString(userID) {
		return nil, ErrInvalid
	}
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id::text, kind, title, details, status, priority, context,
			admin_reply, admin_reply_at, created_at, updated_at
		FROM feedback_reports
		WHERE reporter_id = $1::uuid
		ORDER BY created_at DESC, id DESC
		LIMIT $2
	`, userID, limit)
	if err != nil {
		return nil, fmt.Errorf("list account feedback: %w", err)
	}
	defer rows.Close()
	reports := make([]Report, 0)
	for rows.Next() {
		report, _, err := scanReport(rows, false)
		if err != nil {
			return nil, err
		}
		reports = append(reports, report)
	}
	return reports, rows.Err()
}

func (s *Service) ListAdmin(ctx context.Context, status, kind string, limit int) ([]AdminReport, error) {
	if status != "" && !validStatuses[status] {
		return nil, ErrInvalid
	}
	if kind != "" && !validKinds[kind] {
		return nil, ErrInvalid
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.pool.Query(ctx, `
		SELECT f.id::text, f.kind, f.title, f.details, f.status, f.priority, f.context,
			f.admin_reply, f.admin_reply_at, f.created_at, f.updated_at,
			u.name, u.email, f.internal_note
		FROM feedback_reports f
		JOIN users u ON u.id = f.reporter_id
		WHERE ($1 = '' OR f.status = $1)
			AND ($2 = '' OR f.kind = $2)
		ORDER BY f.created_at DESC, f.id DESC
		LIMIT $3
	`, status, kind, limit)
	if err != nil {
		return nil, fmt.Errorf("list admin feedback: %w", err)
	}
	defer rows.Close()
	reports := make([]AdminReport, 0)
	for rows.Next() {
		report, extra, err := scanReport(rows, true)
		if err != nil {
			return nil, err
		}
		reports = append(reports, AdminReport{
			Report:        report,
			ReporterName:  extra.reporterName,
			ReporterEmail: extra.reporterEmail,
			InternalNote:  extra.internalNote,
		})
	}
	return reports, rows.Err()
}

func (s *Service) Summary(ctx context.Context) (Summary, error) {
	var summary Summary
	err := s.pool.QueryRow(ctx, `
		SELECT
			count(*) FILTER (WHERE status = 'new')::int,
			count(*) FILTER (WHERE status NOT IN ('resolved', 'closed'))::int,
			max(created_at) FILTER (WHERE status = 'new')
		FROM feedback_reports
	`).Scan(&summary.NewCount, &summary.OpenCount, &summary.LatestAt)
	if err != nil {
		return Summary{}, fmt.Errorf("summarize feedback: %w", err)
	}
	return summary, nil
}

func (s *Service) UpdateAdmin(ctx context.Context, actorID, reportID string, input UpdateInput) (AdminReport, error) {
	if !uuidPattern.MatchString(actorID) || !uuidPattern.MatchString(reportID) {
		return AdminReport{}, ErrInvalid
	}
	report, extra, err := s.getAdmin(ctx, reportID)
	if err != nil {
		return AdminReport{}, err
	}
	if input.Status != nil {
		if !validStatuses[*input.Status] {
			return AdminReport{}, ErrInvalid
		}
		report.Status = *input.Status
	}
	if input.Priority != nil {
		if !validPriorities[*input.Priority] {
			return AdminReport{}, ErrInvalid
		}
		report.Priority = *input.Priority
	}
	if input.AdminReply != nil {
		report.AdminReply = cleanText(*input.AdminReply, 2000)
	}
	if input.InternalNote != nil {
		extra.internalNote = cleanText(*input.InternalNote, 4000)
	}
	replyChanged := input.AdminReply != nil && report.AdminReply != ""
	replyCleared := input.AdminReply != nil && report.AdminReply == ""
	result, err := s.pool.Exec(ctx, `
		UPDATE feedback_reports SET
			status = $2,
			priority = $3,
			admin_reply = $4,
			internal_note = $5,
			admin_reply_at = CASE WHEN $6 THEN now() WHEN $7 THEN NULL ELSE admin_reply_at END,
			admin_reply_by = CASE WHEN $6 THEN $1::uuid WHEN $7 THEN NULL ELSE admin_reply_by END,
			updated_at = now()
		WHERE id = $8::uuid
	`, actorID, report.Status, report.Priority, report.AdminReply, extra.internalNote, replyChanged, replyCleared, reportID)
	if err != nil {
		return AdminReport{}, fmt.Errorf("update feedback report: %w", err)
	}
	if result.RowsAffected() == 0 {
		return AdminReport{}, ErrNotFound
	}
	_, _ = s.pool.Exec(ctx, `
		INSERT INTO audit_log (actor_user_id, action, subject)
		VALUES ($1::uuid, 'admin.feedback.update', $2)
	`, actorID, reportID)
	updated, extra, err := s.getAdmin(ctx, reportID)
	if err != nil {
		return AdminReport{}, err
	}
	return AdminReport{
		Report:        updated,
		ReporterName:  extra.reporterName,
		ReporterEmail: extra.reporterEmail,
		InternalNote:  extra.internalNote,
	}, nil
}

type scanExtra struct {
	reporterName  string
	reporterEmail string
	internalNote  string
}

func scanReport(row pgx.Row, admin bool) (Report, scanExtra, error) {
	var report Report
	var contextBody []byte
	var extra scanExtra
	var err error
	if admin {
		err = row.Scan(&report.ID, &report.Kind, &report.Title, &report.Details, &report.Status,
			&report.Priority, &contextBody, &report.AdminReply, &report.AdminReplyAt,
			&report.CreatedAt, &report.UpdatedAt, &extra.reporterName, &extra.reporterEmail,
			&extra.internalNote)
	} else {
		err = row.Scan(&report.ID, &report.Kind, &report.Title, &report.Details, &report.Status,
			&report.Priority, &contextBody, &report.AdminReply, &report.AdminReplyAt,
			&report.CreatedAt, &report.UpdatedAt)
	}
	if err != nil {
		return Report{}, scanExtra{}, fmt.Errorf("scan feedback report: %w", err)
	}
	if len(contextBody) > 0 {
		if err := json.Unmarshal(contextBody, &report.Context); err != nil {
			return Report{}, scanExtra{}, fmt.Errorf("decode feedback context: %w", err)
		}
	}
	return report, extra, nil
}

func (s *Service) getAdmin(ctx context.Context, reportID string) (Report, scanExtra, error) {
	row := s.pool.QueryRow(ctx, `
		SELECT f.id::text, f.kind, f.title, f.details, f.status, f.priority, f.context,
			f.admin_reply, f.admin_reply_at, f.created_at, f.updated_at,
			u.name, u.email, f.internal_note
		FROM feedback_reports f
		JOIN users u ON u.id = f.reporter_id
		WHERE f.id = $1::uuid
	`, reportID)
	report, extra, err := scanReport(row, true)
	if errors.Is(err, pgx.ErrNoRows) {
		return Report{}, scanExtra{}, ErrNotFound
	}
	return report, extra, err
}

func normalizeContext(input Context) Context {
	result := Context{
		AppID:               cleanText(input.AppID, 120),
		AppName:             cleanText(input.AppName, 120),
		AppVersion:          cleanText(input.AppVersion, 64),
		Workspace:           cleanTextInt(input.Workspace),
		ReleaseVersion:      cleanText(input.ReleaseVersion, 80),
		UserAgent:           cleanText(input.UserAgent, 400),
		Viewport:            cleanText(input.Viewport, 40),
		WebUSB:              input.WebUSB,
		WebSerial:           input.WebSerial,
		WebGPU:              input.WebGPU,
		WebAssembly:         input.WebAssembly,
		SharedArrayBuffer:   input.SharedArrayBuffer,
		CrossOriginIsolated: input.CrossOriginIsolated,
		SecureContext:       input.SecureContext,
	}
	return result
}

func cleanText(value string, limit int) string {
	value = strings.TrimSpace(strings.Map(func(r rune) rune {
		if r == '\n' || r == '\t' {
			return r
		}
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, value))
	if utf8.RuneCountInString(value) > limit {
		value = string([]rune(value)[:limit])
	}
	return value
}

func cleanTextInt(value int) int {
	if value < 1 || value > 9 {
		return 0
	}
	return value
}

func (s *Service) allow(ctx context.Context, bucket, key string, limit int, window time.Duration) bool {
	sum := sha256.Sum256([]byte(key))
	windowStart := s.now().UTC().Truncate(window)
	var count int
	err := s.pool.QueryRow(ctx, `
		INSERT INTO rate_limits (bucket, window_start, count)
		VALUES ($1, $2, 1)
		ON CONFLICT (bucket, window_start)
		DO UPDATE SET count = rate_limits.count + 1
		RETURNING count
	`, bucket+":"+hex.EncodeToString(sum[:]), windowStart).Scan(&count)
	return err == nil && count <= limit
}
