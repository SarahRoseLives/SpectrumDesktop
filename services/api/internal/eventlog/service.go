package eventlog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	FreeRetentionDays    = 30
	PremiumRetentionDays = 90
	FreeCap              = 100_000
	PremiumCap           = 300_000
	MaxBatch             = 50
	MaxData              = 8 * 1024
	MaxRaw               = 4 * 1024
	MaxSummary           = 500
	maxEventType         = 64
	maxLabel             = 96
	maxText              = 64
)

var (
	ErrInvalid     = errors.New("invalid event log entry")
	ErrNotFound    = errors.New("event log entry not found")
	ErrAppNotFound = errors.New("source app not found")
)

var appIDPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,63}$`)
var eventTypePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,63}$`)

type Event struct {
	ID               string          `json:"id"`
	SchemaVersion    int             `json:"schemaVersion"`
	SourceAppID      string          `json:"sourceAppId"`
	SourceAppName    string          `json:"sourceAppName"`
	SourceAppVersion string          `json:"sourceAppVersion"`
	EventType        string          `json:"eventType"`
	Level            string          `json:"level"`
	ObservedAt       time.Time       `json:"observedAt"`
	ReceivedAt       time.Time       `json:"receivedAt"`
	FrequencyHz      *int64          `json:"frequencyHz,omitempty"`
	CenterHz         *int64          `json:"centerHz,omitempty"`
	Channel          string          `json:"channel"`
	Protocol         string          `json:"protocol"`
	Summary          string          `json:"summary"`
	Data             json.RawMessage `json:"data"`
	Raw              string          `json:"raw"`
}

type CreateInput struct {
	SchemaVersion    int
	SourceAppID      string
	SourceAppVersion string
	EventType        string
	Level            string
	ObservedAt       time.Time
	FrequencyHz      *int64
	CenterHz         *int64
	Channel          string
	Protocol         string
	Summary          string
	Data             json.RawMessage
	Raw              string
}

type Query struct {
	Text   string
	AppID  string
	Level  string
	From   *time.Time
	To     *time.Time
	Before *time.Time
	Limit  int
}

type SourceSummary struct {
	AppID  string    `json:"appId"`
	Name   string    `json:"name"`
	Count  int       `json:"count"`
	LastAt time.Time `json:"lastAt"`
}

type ListResult struct {
	Events        []Event         `json:"events"`
	Sources       []SourceSummary `json:"sources"`
	Total         int             `json:"total"`
	RetentionDays int             `json:"retentionDays"`
	Cap           int             `json:"cap"`
}

type Service struct {
	pool *pgxpool.Pool
	now  func() time.Time
}

func New(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool, now: time.Now}
}

func RetentionDays(premium bool) int {
	if premium {
		return PremiumRetentionDays
	}
	return FreeRetentionDays
}

func Cap(premium bool) int {
	if premium {
		return PremiumCap
	}
	return FreeCap
}

func (s *Service) CreateBatch(ctx context.Context, userID string, premium bool, inputs []CreateInput) (int, error) {
	if len(inputs) == 0 || len(inputs) > MaxBatch {
		return 0, ErrInvalid
	}
	apps := make(map[string]bool)
	for i := range inputs {
		inputs[i] = normalizeInput(inputs[i], s.now().UTC())
		if err := validateInput(inputs[i]); err != nil {
			return 0, err
		}
		apps[inputs[i].SourceAppID] = true
	}
	for appID := range apps {
		if err := s.requireApp(ctx, appID); err != nil {
			return 0, err
		}
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, fmt.Errorf("begin event log insert: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, userID); err != nil {
		return 0, fmt.Errorf("lock event log: %w", err)
	}
	var count int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM event_log_events WHERE user_id = $1::uuid`, userID).Scan(&count); err != nil {
		return 0, fmt.Errorf("count event log: %w", err)
	}
	if excess := count + len(inputs) - Cap(premium); excess > 0 {
		if _, err := tx.Exec(ctx, `
			DELETE FROM event_log_events
			WHERE id IN (
				SELECT id FROM event_log_events
				WHERE user_id = $1::uuid
				ORDER BY received_at ASC, id ASC
				LIMIT $2
			)
		`, userID, excess); err != nil {
			return 0, fmt.Errorf("trim event log: %w", err)
		}
	}
	inserted := 0
	for _, input := range inputs {
		data := input.Data
		if len(data) == 0 {
			data = json.RawMessage(`{}`)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO event_log_events
				(user_id, schema_version, source_app_id, source_app_version, event_type, level,
				 observed_at, frequency_hz, center_hz, channel, protocol, summary, data, raw)
			VALUES ($1::uuid, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)
		`, userID, input.SourceAppID, input.SourceAppVersion, input.EventType, input.Level,
			input.ObservedAt, input.FrequencyHz, input.CenterHz, input.Channel, input.Protocol,
			input.Summary, string(data), input.Raw); err != nil {
			return 0, fmt.Errorf("insert event log entry: %w", err)
		}
		inserted++
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, fmt.Errorf("commit event log entries: %w", err)
	}
	return inserted, nil
}

func (s *Service) Get(ctx context.Context, userID, eventID string, premium bool) (Event, error) {
	var event Event
	var stored []byte
	cutoff := s.now().UTC().AddDate(0, 0, -RetentionDays(premium))
	err := s.pool.QueryRow(ctx, `
		SELECT e.id::text, e.schema_version, e.source_app_id, COALESCE(a.name, e.source_app_id),
		       e.source_app_version, e.event_type, e.level, e.observed_at, e.received_at,
		       e.frequency_hz, e.center_hz, e.channel, e.protocol, e.summary, e.data, e.raw
		FROM event_log_events e
		LEFT JOIN apps a ON a.id = e.source_app_id
		WHERE e.user_id = $1::uuid AND e.id = $2::uuid AND e.received_at >= $3
	`, userID, eventID, cutoff).Scan(
		&event.ID, &event.SchemaVersion, &event.SourceAppID, &event.SourceAppName,
		&event.SourceAppVersion, &event.EventType, &event.Level, &event.ObservedAt, &event.ReceivedAt,
		&event.FrequencyHz, &event.CenterHz, &event.Channel, &event.Protocol, &event.Summary, &stored, &event.Raw,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Event{}, ErrNotFound
		}
		return Event{}, fmt.Errorf("read event log entry: %w", err)
	}
	event.Data = json.RawMessage(stored)
	return event, nil
}

func (s *Service) List(ctx context.Context, userID string, premium bool, query Query) (ListResult, error) {
	query.Text = strings.TrimSpace(query.Text)
	query.AppID = strings.TrimSpace(query.AppID)
	query.Level = strings.ToLower(strings.TrimSpace(query.Level))
	if query.AppID != "" && !appIDPattern.MatchString(query.AppID) {
		return ListResult{}, ErrInvalid
	}
	if query.Level != "" && query.Level != "info" && query.Level != "warning" && query.Level != "error" {
		return ListResult{}, ErrInvalid
	}
	if query.From != nil && query.To != nil && query.From.After(*query.To) {
		return ListResult{}, ErrInvalid
	}
	if query.Limit <= 0 {
		query.Limit = 200
	}
	if query.Limit > 200 {
		query.Limit = 200
	}
	now := s.now().UTC()
	cutoff := now.AddDate(0, 0, -RetentionDays(premium))
	rows, err := s.pool.Query(ctx, `
		SELECT e.id::text, e.schema_version, e.source_app_id, COALESCE(a.name, e.source_app_id),
		       e.source_app_version, e.event_type, e.level, e.observed_at, e.received_at,
		       e.frequency_hz, e.center_hz, e.channel, e.protocol, e.summary, e.data, e.raw
		FROM event_log_events e
		LEFT JOIN apps a ON a.id = e.source_app_id
		WHERE e.user_id = $1::uuid
		  AND e.received_at >= $2
		  AND ($3 = '' OR e.source_app_id = $3)
		  AND ($4 = '' OR e.level = $4)
		  AND ($5::timestamptz IS NULL OR e.received_at >= $5)
		  AND ($6::timestamptz IS NULL OR e.received_at <= $6)
		  AND ($7::timestamptz IS NULL OR e.received_at < $7)
		  AND ($8 = '' OR e.summary ILIKE '%' || $8 || '%' OR e.raw ILIKE '%' || $8 || '%'
		       OR e.event_type ILIKE '%' || $8 || '%' OR e.protocol ILIKE '%' || $8 || '%'
		       OR e.channel ILIKE '%' || $8 || '%' OR e.data::text ILIKE '%' || $8 || '%'
		       OR COALESCE(a.name, e.source_app_id) ILIKE '%' || $8 || '%')
		ORDER BY e.received_at DESC, e.id DESC
		LIMIT $9
	`, userID, cutoff, query.AppID, query.Level, query.From, query.To, query.Before, query.Text, query.Limit)
	if err != nil {
		return ListResult{}, fmt.Errorf("list event log: %w", err)
	}
	defer rows.Close()
	events := make([]Event, 0)
	for rows.Next() {
		var event Event
		var stored []byte
		if err := rows.Scan(
			&event.ID, &event.SchemaVersion, &event.SourceAppID, &event.SourceAppName,
			&event.SourceAppVersion, &event.EventType, &event.Level, &event.ObservedAt, &event.ReceivedAt,
			&event.FrequencyHz, &event.CenterHz, &event.Channel, &event.Protocol, &event.Summary, &stored, &event.Raw,
		); err != nil {
			return ListResult{}, fmt.Errorf("scan event log: %w", err)
		}
		event.Data = json.RawMessage(stored)
		events = append(events, event)
	}
	if err := rows.Err(); err != nil {
		return ListResult{}, fmt.Errorf("read event log rows: %w", err)
	}

	sourceRows, err := s.pool.Query(ctx, `
		SELECT e.source_app_id, COALESCE(a.name, e.source_app_id), count(*), max(e.received_at)
		FROM event_log_events e
		LEFT JOIN apps a ON a.id = e.source_app_id
		WHERE e.user_id = $1::uuid AND e.received_at >= $2
		GROUP BY e.source_app_id, a.name
		ORDER BY count(*) DESC, e.source_app_id
	`, userID, cutoff)
	if err != nil {
		return ListResult{}, fmt.Errorf("list event log sources: %w", err)
	}
	defer sourceRows.Close()
	sources := make([]SourceSummary, 0)
	for sourceRows.Next() {
		var source SourceSummary
		if err := sourceRows.Scan(&source.AppID, &source.Name, &source.Count, &source.LastAt); err != nil {
			return ListResult{}, fmt.Errorf("scan event log source: %w", err)
		}
		sources = append(sources, source)
	}
	if err := sourceRows.Err(); err != nil {
		return ListResult{}, fmt.Errorf("read event log sources: %w", err)
	}
	var total int
	if err := s.pool.QueryRow(ctx, `
		SELECT count(*) FROM event_log_events WHERE user_id = $1::uuid AND received_at >= $2
	`, userID, cutoff).Scan(&total); err != nil {
		return ListResult{}, fmt.Errorf("count event log: %w", err)
	}
	return ListResult{
		Events:        events,
		Sources:       sources,
		Total:         total,
		RetentionDays: RetentionDays(premium),
		Cap:           Cap(premium),
	}, nil
}

func (s *Service) Clear(ctx context.Context, userID string) (int64, error) {
	result, err := s.pool.Exec(ctx, `DELETE FROM event_log_events WHERE user_id = $1::uuid`, userID)
	if err != nil {
		return 0, fmt.Errorf("clear event log: %w", err)
	}
	return result.RowsAffected(), nil
}

func (s *Service) Cleanup(ctx context.Context) error {
	if _, err := s.pool.Exec(ctx, `
		DELETE FROM event_log_events e
		USING users u
		WHERE e.user_id = u.id
		  AND e.received_at < now() - CASE
			WHEN u.role = 'admin' OR u.billing_exempt OR u.patreon_active
				OR u.subscription_status IN ('active', 'trialing')
				OR (u.grace_until IS NOT NULL AND u.grace_until > now())
				OR (u.premium_trial_ends_at IS NOT NULL AND u.premium_trial_ends_at > now())
			THEN interval '90 days'
			ELSE interval '30 days'
		  END
	`); err != nil {
		return fmt.Errorf("cleanup expired event log: %w", err)
	}
	if _, err := s.pool.Exec(ctx, `
		WITH ranked AS (
			SELECT e.id,
			       row_number() OVER (PARTITION BY e.user_id ORDER BY e.received_at DESC, e.id DESC) AS rn,
			       CASE
			         WHEN u.role = 'admin' OR u.billing_exempt OR u.patreon_active
			           OR u.subscription_status IN ('active', 'trialing')
			           OR (u.grace_until IS NOT NULL AND u.grace_until > now())
				OR (u.premium_trial_ends_at IS NOT NULL AND u.premium_trial_ends_at > now())
			         THEN 300000 ELSE 100000
			       END AS cap
			FROM event_log_events e
			JOIN users u ON u.id = e.user_id
		)
		DELETE FROM event_log_events
		WHERE id IN (SELECT id FROM ranked WHERE rn > cap)
	`); err != nil {
		return fmt.Errorf("trim over-cap event log: %w", err)
	}
	return nil
}

func (s *Service) requireApp(ctx context.Context, appID string) error {
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM apps WHERE id = $1)`, appID).Scan(&exists); err != nil {
		return fmt.Errorf("check source app: %w", err)
	}
	if !exists {
		return ErrAppNotFound
	}
	return nil
}

func normalizeInput(input CreateInput, now time.Time) CreateInput {
	input.SourceAppID = strings.TrimSpace(input.SourceAppID)
	input.SourceAppVersion = truncate(strings.TrimSpace(input.SourceAppVersion), maxText)
	input.EventType = strings.TrimSpace(input.EventType)
	input.Level = strings.ToLower(strings.TrimSpace(input.Level))
	if input.Level == "" {
		input.Level = "info"
	}
	if input.ObservedAt.IsZero() {
		input.ObservedAt = now
	}
	input.Channel = truncate(strings.TrimSpace(input.Channel), maxLabel)
	input.Protocol = truncate(strings.TrimSpace(input.Protocol), maxLabel)
	input.Summary = truncate(strings.TrimSpace(input.Summary), MaxSummary)
	input.Raw = truncate(input.Raw, MaxRaw)
	return input
}

func validateInput(input CreateInput) error {
	if !appIDPattern.MatchString(input.SourceAppID) || !eventTypePattern.MatchString(input.EventType) {
		return ErrInvalid
	}
	if input.Level != "info" && input.Level != "warning" && input.Level != "error" {
		return ErrInvalid
	}
	if input.ObservedAt.After(time.Now().Add(time.Hour)) {
		return ErrInvalid
	}
	if input.FrequencyHz != nil && (*input.FrequencyHz <= 0 || *input.FrequencyHz > 1_000_000_000_000) {
		return ErrInvalid
	}
	if input.CenterHz != nil && (*input.CenterHz <= 0 || *input.CenterHz > 1_000_000_000_000) {
		return ErrInvalid
	}
	if len(input.Summary) > MaxSummary || len(input.Raw) > MaxRaw {
		return ErrInvalid
	}
	if len(input.Data) > MaxData {
		return ErrInvalid
	}
	if len(input.Data) > 0 {
		var object map[string]json.RawMessage
		if err := json.Unmarshal(input.Data, &object); err != nil || object == nil {
			return ErrInvalid
		}
	}
	return nil
}

func truncate(value string, max int) string {
	if len(value) <= max {
		return value
	}
	return value[:max]
}
