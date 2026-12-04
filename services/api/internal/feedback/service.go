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
	ErrClosed      = errors.New("feedback report is closed")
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

type Message struct {
	ID         string    `json:"id"`
	ReportID   string    `json:"reportId"`
	AuthorRole string    `json:"authorRole"`
	Body       string    `json:"body"`
	CreatedAt  time.Time `json:"createdAt"`
}

type Report struct {
	ID              string     `json:"id"`
	Kind            string     `json:"kind"`
	Title           string     `json:"title"`
	Details         string     `json:"details"`
	Status          string     `json:"status"`
	Priority        string     `json:"priority"`
	Context         Context    `json:"context"`
	AdminReply      string     `json:"adminReply,omitempty"`
	AdminReplyAt    *time.Time `json:"adminReplyAt,omitempty"`
	LastMessageAt   *time.Time `json:"lastMessageAt,omitempty"`
	LastMessageRole string     `json:"lastMessageRole,omitempty"`
	Messages        []Message  `json:"messages"`
	CreatedAt       time.Time  `json:"createdAt"`
	UpdatedAt       time.Time  `json:"updatedAt"`
}

type AdminReport struct {
	Report
	ReporterName  string `json:"reporterName"`
	ReporterEmail string `json:"reporterEmail"`
	InternalNote  string `json:"internalNote,omitempty"`
	AwaitingAdmin bool   `json:"awaitingAdmin"`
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
	InternalNote *string `json:"internalNote"`
}

type Summary struct {
	NewCount       int        `json:"newCount"`
	OpenCount      int        `json:"openCount"`
	AwaitingAdmin  int        `json:"awaitingAdmin"`
	AttentionCount int        `json:"attentionCount"`
	LatestAt       *time.Time `json:"latestAt,omitempty"`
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
	report.Messages = []Message{}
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
			admin_reply, admin_reply_at, last_message_at, last_message_role,
			created_at, updated_at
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
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := s.attachMessages(ctx, reports); err != nil {
		return nil, err
	}
	return reports, nil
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
			f.admin_reply, f.admin_reply_at, f.last_message_at, f.last_message_role,
			f.created_at, f.updated_at, u.name, u.email, f.internal_note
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
		report.Messages = []Message{}
		reports = append(reports, AdminReport{
			Report:        report,
			ReporterName:  extra.reporterName,
			ReporterEmail: extra.reporterEmail,
			InternalNote:  extra.internalNote,
			AwaitingAdmin: awaitingAdmin(report),
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range reports {
		reports[i].AwaitingAdmin = awaitingAdmin(reports[i].Report)
	}
	if err := s.attachAdminMessages(ctx, reports); err != nil {
		return nil, err
	}
	return reports, nil
}

func (s *Service) Summary(ctx context.Context) (Summary, error) {
	var summary Summary
	err := s.pool.QueryRow(ctx, `
		SELECT
			count(*) FILTER (WHERE status = 'new')::int,
			count(*) FILTER (WHERE status NOT IN ('resolved', 'closed'))::int,
			count(*) FILTER (WHERE status NOT IN ('resolved', 'closed')
				AND (last_message_role = 'reporter' OR (last_message_role IS NULL AND status = 'new')))::int,
			count(*) FILTER (WHERE status NOT IN ('resolved', 'closed')
				AND (last_message_role = 'reporter' OR (last_message_role IS NULL AND status = 'new')))::int,
			max(created_at) FILTER (WHERE status = 'new')
		FROM feedback_reports
	`).Scan(&summary.NewCount, &summary.OpenCount, &summary.AwaitingAdmin, &summary.AttentionCount, &summary.LatestAt)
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
	if input.InternalNote != nil {
		extra.internalNote = cleanText(*input.InternalNote, 4000)
	}
	result, err := s.pool.Exec(ctx, `
		UPDATE feedback_reports SET
			status = $1,
			priority = $2,
			internal_note = $3,
			updated_at = now()
		WHERE id = $4::uuid
	`, report.Status, report.Priority, extra.internalNote, reportID)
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
		AwaitingAdmin: awaitingAdmin(updated),
	}, nil
}

func (s *Service) AddReporterMessage(ctx context.Context, userID, reportID, body string) (Message, error) {
	if !uuidPattern.MatchString(userID) || !uuidPattern.MatchString(reportID) {
		return Message{}, ErrInvalid
	}
	var status string
	err := s.pool.QueryRow(ctx, `
		SELECT status FROM feedback_reports WHERE id = $1::uuid AND reporter_id = $2::uuid
	`, reportID, userID).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		return Message{}, ErrNotFound
	}
	if err != nil {
		return Message{}, fmt.Errorf("load feedback report: %w", err)
	}
	if status == "closed" {
		return Message{}, ErrClosed
	}
	if !s.allow(ctx, "feedback.message", userID, 60, time.Hour) {
		return Message{}, ErrRateLimited
	}
	return s.addMessage(ctx, reportID, userID, "reporter", body, false)
}

func (s *Service) AddAdminMessage(ctx context.Context, actorID, reportID, body string) (Message, error) {
	if !uuidPattern.MatchString(actorID) || !uuidPattern.MatchString(reportID) {
		return Message{}, ErrInvalid
	}
	var status string
	err := s.pool.QueryRow(ctx, `SELECT status FROM feedback_reports WHERE id = $1::uuid`, reportID).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		return Message{}, ErrNotFound
	}
	if err != nil {
		return Message{}, fmt.Errorf("load feedback report: %w", err)
	}
	if status == "closed" {
		return Message{}, ErrClosed
	}
	return s.addMessage(ctx, reportID, actorID, "admin", body, true)
}

func (s *Service) addMessage(ctx context.Context, reportID, authorID, role, body string, audit bool) (Message, error) {
	body = cleanText(body, 4000)
	if utf8.RuneCountInString(body) < 1 {
		return Message{}, ErrInvalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Message{}, fmt.Errorf("begin feedback message: %w", err)
	}
	defer tx.Rollback(ctx)

	var message Message
	err = tx.QueryRow(ctx, `
		INSERT INTO feedback_messages (report_id, author_id, author_role, body)
		VALUES ($1::uuid, $2::uuid, $3, $4)
		RETURNING id::text, report_id::text, author_role, body, created_at
	`, reportID, authorID, role, body).Scan(&message.ID, &message.ReportID, &message.AuthorRole, &message.Body, &message.CreatedAt)
	if err != nil {
		return Message{}, fmt.Errorf("insert feedback message: %w", err)
	}
	if role == "admin" {
		_, err = tx.Exec(ctx, `
			UPDATE feedback_reports
			SET admin_reply = $2, admin_reply_at = now(), admin_reply_by = $1::uuid,
				status = CASE WHEN status = 'new' THEN 'triaged' ELSE status END,
				last_message_at = now(), last_message_role = 'admin', updated_at = now()
			WHERE id = $3::uuid
		`, authorID, body, reportID)
	} else {
		_, err = tx.Exec(ctx, `
			UPDATE feedback_reports
			SET status = CASE WHEN status = 'resolved' THEN 'triaged' ELSE status END,
				last_message_at = now(), last_message_role = 'reporter', updated_at = now()
			WHERE id = $1::uuid
		`, reportID)
	}
	if err != nil {
		return Message{}, fmt.Errorf("update feedback report message state: %w", err)
	}
	if audit {
		_, err = tx.Exec(ctx, `
			INSERT INTO audit_log (actor_user_id, action, subject)
			VALUES ($1::uuid, 'admin.feedback.message', $2)
		`, authorID, reportID)
		if err != nil {
			return Message{}, fmt.Errorf("audit feedback message: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return Message{}, fmt.Errorf("commit feedback message: %w", err)
	}
	return message, nil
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
	var lastMessageRole *string
	var err error
	if admin {
		err = row.Scan(&report.ID, &report.Kind, &report.Title, &report.Details, &report.Status,
			&report.Priority, &contextBody, &report.AdminReply, &report.AdminReplyAt,
			&report.LastMessageAt, &lastMessageRole, &report.CreatedAt, &report.UpdatedAt,
			&extra.reporterName, &extra.reporterEmail, &extra.internalNote)
	} else {
		err = row.Scan(&report.ID, &report.Kind, &report.Title, &report.Details, &report.Status,
			&report.Priority, &contextBody, &report.AdminReply, &report.AdminReplyAt,
			&report.LastMessageAt, &lastMessageRole, &report.CreatedAt, &report.UpdatedAt)
	}
	if err != nil {
		return Report{}, scanExtra{}, fmt.Errorf("scan feedback report: %w", err)
	}
	if lastMessageRole != nil {
		report.LastMessageRole = *lastMessageRole
	}
	if len(contextBody) > 0 {
		if err := json.Unmarshal(contextBody, &report.Context); err != nil {
			return Report{}, scanExtra{}, fmt.Errorf("decode feedback context: %w", err)
		}
	}
	report.Messages = []Message{}
	return report, extra, nil
}

func (s *Service) getAdmin(ctx context.Context, reportID string) (Report, scanExtra, error) {
	row := s.pool.QueryRow(ctx, `
		SELECT f.id::text, f.kind, f.title, f.details, f.status, f.priority, f.context,
			f.admin_reply, f.admin_reply_at, f.last_message_at, f.last_message_role,
			f.created_at, f.updated_at, u.name, u.email, f.internal_note
		FROM feedback_reports f
		JOIN users u ON u.id = f.reporter_id
		WHERE f.id = $1::uuid
	`, reportID)
	report, extra, err := scanReport(row, true)
	if errors.Is(err, pgx.ErrNoRows) {
		return Report{}, scanExtra{}, ErrNotFound
	}
	if err != nil {
		return Report{}, extra, err
	}
	messages, err := s.messagesForReports(ctx, []string{reportID})
	if err != nil {
		return Report{}, extra, err
	}
	report.Messages = messages[reportID]
	if report.Messages == nil {
		report.Messages = []Message{}
	}
	return report, extra, nil
}

func awaitingAdmin(report Report) bool {
	if report.Status == "resolved" || report.Status == "closed" {
		return false
	}
	return report.LastMessageRole == "reporter" || (report.LastMessageRole == "" && report.Status == "new")
}

func (s *Service) attachMessages(ctx context.Context, reports []Report) error {
	if len(reports) == 0 {
		return nil
	}
	ids := make([]string, len(reports))
	for i := range reports {
		ids[i] = reports[i].ID
	}
	messages, err := s.messagesForReports(ctx, ids)
	if err != nil {
		return err
	}
	for i := range reports {
		reports[i].Messages = messages[reports[i].ID]
		if reports[i].Messages == nil {
			reports[i].Messages = []Message{}
		}
	}
	return nil
}

func (s *Service) attachAdminMessages(ctx context.Context, reports []AdminReport) error {
	if len(reports) == 0 {
		return nil
	}
	ids := make([]string, len(reports))
	for i := range reports {
		ids[i] = reports[i].ID
	}
	messages, err := s.messagesForReports(ctx, ids)
	if err != nil {
		return err
	}
	for i := range reports {
		reports[i].Messages = messages[reports[i].ID]
		if reports[i].Messages == nil {
			reports[i].Messages = []Message{}
		}
		reports[i].AwaitingAdmin = awaitingAdmin(reports[i].Report)
	}
	return nil
}

func (s *Service) messagesForReports(ctx context.Context, reportIDs []string) (map[string][]Message, error) {
	messages := make(map[string][]Message, len(reportIDs))
	if len(reportIDs) == 0 {
		return messages, nil
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id::text, report_id::text, author_role, body, created_at
		FROM feedback_messages
		WHERE report_id::text = ANY($1::text[])
		ORDER BY created_at ASC, id ASC
	`, reportIDs)
	if err != nil {
		return nil, fmt.Errorf("list feedback messages: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var message Message
		if err := rows.Scan(&message.ID, &message.ReportID, &message.AuthorRole, &message.Body, &message.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan feedback message: %w", err)
		}
		messages[message.ReportID] = append(messages[message.ReportID], message)
	}
	return messages, rows.Err()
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
