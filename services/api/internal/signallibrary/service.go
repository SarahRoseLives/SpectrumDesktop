package signallibrary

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
	FreeQuota       = 250
	PremiumQuota    = 10_000
	MaxMetadata     = 16 * 1024
	maxTitleLength  = 160
	maxNotesLength  = 4_000
	maxTags         = 20
	maxTagLength    = 32
	maxTextLength   = 96
	maxMetaTextSize = MaxMetadata
)

var (
	ErrInvalid       = errors.New("invalid signal library entry")
	ErrNotFound      = errors.New("signal library entry not found")
	ErrQuotaExceeded = errors.New("signal library quota exceeded")
	ErrAppNotFound   = errors.New("source app not found")
)

var appIDPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,63}$`)

type Entry struct {
	ID               string          `json:"id"`
	SchemaVersion    int             `json:"schemaVersion"`
	SourceAppID      string          `json:"sourceAppId"`
	SourceAppVersion string          `json:"sourceAppVersion"`
	ObservedAt       time.Time       `json:"observedAt"`
	SavedAt          time.Time       `json:"savedAt"`
	UpdatedAt        time.Time       `json:"updatedAt"`
	FrequencyHz      int64           `json:"frequencyHz"`
	CenterHz         *int64          `json:"centerHz,omitempty"`
	SignalType       string          `json:"signalType"`
	Modulation       string          `json:"modulation"`
	BandwidthHz      *int64          `json:"bandwidthHz,omitempty"`
	Title            string          `json:"title"`
	Notes            string          `json:"notes"`
	Tags             []string        `json:"tags"`
	Metadata         json.RawMessage `json:"metadata"`
}

type CreateInput struct {
	SchemaVersion    int
	SourceAppID      string
	SourceAppVersion string
	ObservedAt       time.Time
	FrequencyHz      int64
	CenterHz         *int64
	SignalType       string
	Modulation       string
	BandwidthHz      *int64
	Title            string
	Notes            string
	Tags             []string
	Metadata         json.RawMessage
}

type UpdateInput struct {
	Title string
	Notes string
	Tags  []string
}

type Query struct {
	Text   string
	AppID  string
	Tag    string
	MinHz  *int64
	MaxHz  *int64
	Limit  int
}

type ListResult struct {
	Entries []Entry `json:"entries"`
	Quota   int     `json:"quota"`
	Total   int     `json:"total"`
}

type Service struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

func Quota(premium bool) int {
	if premium {
		return PremiumQuota
	}
	return FreeQuota
}

func (s *Service) Create(ctx context.Context, userID string, premium bool, input CreateInput) (Entry, error) {
	input.SourceAppID = strings.TrimSpace(input.SourceAppID)
	if !appIDPattern.MatchString(input.SourceAppID) {
		return Entry{}, ErrInvalid
	}
	if err := s.requireApp(ctx, input.SourceAppID); err != nil {
		return Entry{}, err
	}
	input = normalizeInput(input)
	if err := validateInput(input); err != nil {
		return Entry{}, err
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Entry{}, fmt.Errorf("begin signal library insert: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, userID); err != nil {
		return Entry{}, fmt.Errorf("lock signal library: %w", err)
	}
	var count int
	if err := tx.QueryRow(ctx, `
		SELECT count(*) FROM signal_library_entries WHERE user_id = $1::uuid
	`, userID).Scan(&count); err != nil {
		return Entry{}, fmt.Errorf("count signal library: %w", err)
	}
	if count >= Quota(premium) {
		return Entry{}, ErrQuotaExceeded
	}
	metadata := input.Metadata
	if len(metadata) == 0 {
		metadata = json.RawMessage(`{}`)
	}
	var entry Entry
	var stored []byte
	err = tx.QueryRow(ctx, `
		INSERT INTO signal_library_entries
			(user_id, schema_version, source_app_id, source_app_version, observed_at,
			 frequency_hz, center_hz, signal_type, modulation, bandwidth_hz,
			 title, notes, tags, metadata)
		VALUES ($1::uuid, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)
		RETURNING id::text, schema_version, source_app_id, source_app_version, observed_at,
		          saved_at, updated_at, frequency_hz, center_hz, signal_type, modulation,
		          bandwidth_hz, title, notes, tags, metadata
	`, userID, input.SourceAppID, input.SourceAppVersion, input.ObservedAt,
		input.FrequencyHz, input.CenterHz, input.SignalType, input.Modulation, input.BandwidthHz,
		input.Title, input.Notes, input.Tags, string(metadata)).Scan(
		&entry.ID, &entry.SchemaVersion, &entry.SourceAppID, &entry.SourceAppVersion, &entry.ObservedAt,
		&entry.SavedAt, &entry.UpdatedAt, &entry.FrequencyHz, &entry.CenterHz, &entry.SignalType, &entry.Modulation,
		&entry.BandwidthHz, &entry.Title, &entry.Notes, &entry.Tags, &stored,
	)
	if err != nil {
		return Entry{}, fmt.Errorf("insert signal library entry: %w", err)
	}
	entry.Metadata = json.RawMessage(stored)
	if err := tx.Commit(ctx); err != nil {
		return Entry{}, fmt.Errorf("commit signal library entry: %w", err)
	}
	return entry, nil
}

func (s *Service) Get(ctx context.Context, userID, entryID string) (Entry, error) {
	var entry Entry
	var stored []byte
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, schema_version, source_app_id, source_app_version, observed_at,
		       saved_at, updated_at, frequency_hz, center_hz, signal_type, modulation,
		       bandwidth_hz, title, notes, tags, metadata
		FROM signal_library_entries
		WHERE user_id = $1::uuid AND id = $2::uuid
	`, userID, entryID).Scan(
		&entry.ID, &entry.SchemaVersion, &entry.SourceAppID, &entry.SourceAppVersion, &entry.ObservedAt,
		&entry.SavedAt, &entry.UpdatedAt, &entry.FrequencyHz, &entry.CenterHz, &entry.SignalType, &entry.Modulation,
		&entry.BandwidthHz, &entry.Title, &entry.Notes, &entry.Tags, &stored,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Entry{}, ErrNotFound
		}
		return Entry{}, fmt.Errorf("read signal library entry: %w", err)
	}
	entry.Metadata = json.RawMessage(stored)
	return entry, nil
}

func (s *Service) List(ctx context.Context, userID string, premium bool, query Query) (ListResult, error) {
	query.Text = strings.TrimSpace(query.Text)
	query.AppID = strings.TrimSpace(query.AppID)
	query.Tag = strings.ToLower(strings.TrimSpace(query.Tag))
	if query.AppID != "" && !appIDPattern.MatchString(query.AppID) {
		return ListResult{}, ErrInvalid
	}
	if query.MinHz != nil && *query.MinHz < 0 {
		return ListResult{}, ErrInvalid
	}
	if query.MaxHz != nil && *query.MaxHz < 0 {
		return ListResult{}, ErrInvalid
	}
	if query.MinHz != nil && query.MaxHz != nil && *query.MinHz > *query.MaxHz {
		return ListResult{}, ErrInvalid
	}
	if query.Limit <= 0 {
		query.Limit = 50
	}
	if query.Limit > 100 {
		query.Limit = 100
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id::text, schema_version, source_app_id, source_app_version, observed_at,
		       saved_at, updated_at, frequency_hz, center_hz, signal_type, modulation,
		       bandwidth_hz, title, notes, tags, metadata
		FROM signal_library_entries
		WHERE user_id = $1::uuid
		  AND ($2 = '' OR source_app_id = $2)
		  AND ($3 = '' OR $3 = ANY(tags))
		  AND ($4::bigint IS NULL OR frequency_hz >= $4)
		  AND ($5::bigint IS NULL OR frequency_hz <= $5)
		  AND ($6 = '' OR title ILIKE '%' || $6 || '%' OR notes ILIKE '%' || $6 || '%'
		       OR signal_type ILIKE '%' || $6 || '%' OR modulation ILIKE '%' || $6 || '%')
		ORDER BY observed_at DESC, saved_at DESC
		LIMIT $7
	`, userID, query.AppID, query.Tag, query.MinHz, query.MaxHz, query.Text, query.Limit)
	if err != nil {
		return ListResult{}, fmt.Errorf("list signal library: %w", err)
	}
	defer rows.Close()
	entries := make([]Entry, 0)
	for rows.Next() {
		var entry Entry
		var stored []byte
		if err := rows.Scan(
			&entry.ID, &entry.SchemaVersion, &entry.SourceAppID, &entry.SourceAppVersion, &entry.ObservedAt,
			&entry.SavedAt, &entry.UpdatedAt, &entry.FrequencyHz, &entry.CenterHz, &entry.SignalType, &entry.Modulation,
			&entry.BandwidthHz, &entry.Title, &entry.Notes, &entry.Tags, &stored,
		); err != nil {
			return ListResult{}, fmt.Errorf("scan signal library: %w", err)
		}
		entry.Metadata = json.RawMessage(stored)
		entries = append(entries, entry)
	}
	if err := rows.Err(); err != nil {
		return ListResult{}, fmt.Errorf("read signal library rows: %w", err)
	}
	var total int
	if err := s.pool.QueryRow(ctx, `
		SELECT count(*) FROM signal_library_entries WHERE user_id = $1::uuid
	`, userID).Scan(&total); err != nil {
		return ListResult{}, fmt.Errorf("count signal library: %w", err)
	}
	return ListResult{Entries: entries, Quota: Quota(premium), Total: total}, nil
}

func (s *Service) Update(ctx context.Context, userID, entryID string, input UpdateInput) (Entry, error) {
	input.Title = strings.TrimSpace(input.Title)
	input.Notes = strings.TrimSpace(input.Notes)
	input.Tags = normalizeTags(input.Tags)
	if len(input.Title) > maxTitleLength || len(input.Notes) > maxNotesLength || len(input.Tags) > maxTags {
		return Entry{}, ErrInvalid
	}
	for _, tag := range input.Tags {
		if len(tag) > maxTagLength {
			return Entry{}, ErrInvalid
		}
	}
	var entry Entry
	var stored []byte
	err := s.pool.QueryRow(ctx, `
		UPDATE signal_library_entries
		SET title = $3, notes = $4, tags = $5, updated_at = now()
		WHERE user_id = $1::uuid AND id = $2::uuid
		RETURNING id::text, schema_version, source_app_id, source_app_version, observed_at,
		          saved_at, updated_at, frequency_hz, center_hz, signal_type, modulation,
		          bandwidth_hz, title, notes, tags, metadata
	`, userID, entryID, input.Title, input.Notes, input.Tags).Scan(
		&entry.ID, &entry.SchemaVersion, &entry.SourceAppID, &entry.SourceAppVersion, &entry.ObservedAt,
		&entry.SavedAt, &entry.UpdatedAt, &entry.FrequencyHz, &entry.CenterHz, &entry.SignalType, &entry.Modulation,
		&entry.BandwidthHz, &entry.Title, &entry.Notes, &entry.Tags, &stored,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Entry{}, ErrNotFound
		}
		return Entry{}, fmt.Errorf("update signal library entry: %w", err)
	}
	entry.Metadata = json.RawMessage(stored)
	return entry, nil
}

func (s *Service) Delete(ctx context.Context, userID, entryID string) (bool, error) {
	result, err := s.pool.Exec(ctx, `
		DELETE FROM signal_library_entries WHERE user_id = $1::uuid AND id = $2::uuid
	`, userID, entryID)
	if err != nil {
		return false, fmt.Errorf("delete signal library entry: %w", err)
	}
	return result.RowsAffected() > 0, nil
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

func normalizeInput(input CreateInput) CreateInput {
	if input.ObservedAt.IsZero() {
		input.ObservedAt = time.Now().UTC()
	}
	input.SourceAppVersion = truncate(strings.TrimSpace(input.SourceAppVersion), maxTextLength)
	input.SignalType = truncate(strings.TrimSpace(input.SignalType), maxTextLength)
	input.Modulation = truncate(strings.TrimSpace(input.Modulation), maxTextLength)
	input.Title = truncate(strings.TrimSpace(input.Title), maxTitleLength)
	input.Notes = truncate(strings.TrimSpace(input.Notes), maxNotesLength)
	input.Tags = normalizeTags(input.Tags)
	if input.Title == "" {
		signal := input.SignalType
		if signal == "" {
			signal = "Signal"
		}
		input.Title = fmt.Sprintf("%.3f MHz · %s", float64(input.FrequencyHz)/1e6, signal)
	}
	return input
}

func validateInput(input CreateInput) error {
	if input.FrequencyHz <= 0 || input.FrequencyHz > 1_000_000_000_000 {
		return ErrInvalid
	}
	if input.CenterHz != nil && (*input.CenterHz <= 0 || *input.CenterHz > 1_000_000_000_000) {
		return ErrInvalid
	}
	if input.BandwidthHz != nil && (*input.BandwidthHz <= 0 || *input.BandwidthHz > 1_000_000_000) {
		return ErrInvalid
	}
	if input.ObservedAt.After(time.Now().Add(time.Hour)) {
		return ErrInvalid
	}
	if len(input.Title) > maxTitleLength || len(input.Notes) > maxNotesLength || len(input.Tags) > maxTags {
		return ErrInvalid
	}
	for _, tag := range input.Tags {
		if len(tag) > maxTagLength {
			return ErrInvalid
		}
	}
	if len(input.Metadata) > maxMetaTextSize {
		return ErrInvalid
	}
	if len(input.Metadata) > 0 {
		var object map[string]json.RawMessage
		if err := json.Unmarshal(input.Metadata, &object); err != nil || object == nil {
			return ErrInvalid
		}
	}
	return nil
}

func normalizeTags(tags []string) []string {
	seen := make(map[string]bool)
	normalized := make([]string, 0, len(tags))
	for _, tag := range tags {
		value := strings.ToLower(strings.TrimSpace(tag))
		if value == "" || len(value) > maxTagLength || seen[value] {
			continue
		}
		seen[value] = true
		normalized = append(normalized, value)
		if len(normalized) >= maxTags {
			break
		}
	}
	return normalized
}

func truncate(value string, max int) string {
	if len(value) <= max {
		return value
	}
	return value[:max]
}
