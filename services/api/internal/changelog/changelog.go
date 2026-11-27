package changelog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrEntryNotFound = errors.New("changelog entry not found")

type Entry struct {
	ID          string    `json:"id"`
	Kind        string    `json:"kind"`
	AppID       string    `json:"appId,omitempty"`
	Version     string    `json:"version"`
	Title       string    `json:"title"`
	Bullets     []string  `json:"bullets"`
	PublishedAt time.Time `json:"publishedAt"`
	Hidden      bool      `json:"hidden,omitempty"`
}

type Service struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

func (s *Service) List(ctx context.Context, before time.Time, limit int) ([]Entry, string, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	var rows pgx.Rows
	var err error
	if before.IsZero() {
		rows, err = s.pool.Query(ctx, `
			SELECT id::text, kind, COALESCE(app_id, ''), version, title, bullets, published_at, hidden_at IS NOT NULL
			FROM changelog_entries
			WHERE hidden_at IS NULL
			ORDER BY published_at DESC, id DESC
			LIMIT $1
		`, limit)
	} else {
		rows, err = s.pool.Query(ctx, `
			SELECT id::text, kind, COALESCE(app_id, ''), version, title, bullets, published_at, hidden_at IS NOT NULL
			FROM changelog_entries
			WHERE hidden_at IS NULL AND published_at < $1
			ORDER BY published_at DESC, id DESC
			LIMIT $2
		`, before, limit)
	}
	if err != nil {
		return nil, "", fmt.Errorf("list changelog: %w", err)
	}
	defer rows.Close()
	entries := make([]Entry, 0)
	for rows.Next() {
		entry, err := scanEntry(rows)
		if err != nil {
			return nil, "", err
		}
		entries = append(entries, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, "", err
	}
	next := ""
	if len(entries) == limit {
		next = entries[len(entries)-1].PublishedAt.UTC().Format(time.RFC3339Nano)
	}
	return entries, next, nil
}

func (s *Service) ListAdmin(ctx context.Context, limit int) ([]Entry, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id::text, kind, COALESCE(app_id, ''), version, title, bullets, published_at, hidden_at IS NOT NULL
		FROM changelog_entries
		ORDER BY published_at DESC, id DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, fmt.Errorf("list admin changelog: %w", err)
	}
	defer rows.Close()
	entries := make([]Entry, 0)
	for rows.Next() {
		entry, err := scanEntry(rows)
		if err != nil {
			return nil, err
		}
		entries = append(entries, entry)
	}
	return entries, rows.Err()
}

func scanEntry(row pgx.Row) (Entry, error) {
	var entry Entry
	var bullets []byte
	if err := row.Scan(&entry.ID, &entry.Kind, &entry.AppID, &entry.Version, &entry.Title, &bullets, &entry.PublishedAt, &entry.Hidden); err != nil {
		return Entry{}, fmt.Errorf("scan changelog entry: %w", err)
	}
	if err := json.Unmarshal(bullets, &entry.Bullets); err != nil {
		return Entry{}, fmt.Errorf("decode changelog bullets: %w", err)
	}
	if entry.Bullets == nil {
		entry.Bullets = []string{}
	}
	return entry, nil
}

func (s *Service) SetHidden(ctx context.Context, actorID, entryID string, hidden bool) error {
	if !validUUID(entryID) {
		return ErrEntryNotFound
	}
	var query string
	if hidden {
		query = `UPDATE changelog_entries SET hidden_at = now(), hidden_by = NULLIF($2, '')::uuid WHERE id = $1::uuid`
	} else {
		query = `UPDATE changelog_entries SET hidden_at = NULL, hidden_by = NULL WHERE id = $1::uuid`
	}
	result, err := s.pool.Exec(ctx, query, entryID, actorID)
	if err != nil {
		return fmt.Errorf("update changelog visibility: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrEntryNotFound
	}
	action := "admin.changelog.hide"
	if !hidden {
		action = "admin.changelog.unhide"
	}
	_, _ = s.pool.Exec(ctx, `INSERT INTO audit_log (actor_user_id, action, subject) VALUES (NULLIF($1, '')::uuid, $2, $3)`, actorID, action, entryID)
	return nil
}

func (s *Service) Delete(ctx context.Context, actorID, entryID string) error {
	if !validUUID(entryID) {
		return ErrEntryNotFound
	}
	result, err := s.pool.Exec(ctx, `DELETE FROM changelog_entries WHERE id = $1::uuid`, entryID)
	if err != nil {
		return fmt.Errorf("delete changelog entry: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrEntryNotFound
	}
	_, _ = s.pool.Exec(ctx, `INSERT INTO audit_log (actor_user_id, action, subject) VALUES (NULLIF($1, '')::uuid, 'admin.changelog.delete', $2)`, actorID, entryID)
	return nil
}

func (s *Service) RecordShellRelease(ctx context.Context, version string) error {
	version = strings.TrimSpace(version)
	if version == "" || version == "dev" {
		return nil
	}
	bullets, err := json.Marshal([]string{
		fmt.Sprintf("Desktop shell and API updated to %s.", version),
		"Restart SpectrumDesktop to load the latest release.",
	})
	if err != nil {
		return fmt.Errorf("encode shell changelog: %w", err)
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO changelog_entries (kind, source_key, version, title, bullets, published_at)
		VALUES ('shell_release', $1, $2, $3, $4::jsonb, now())
		ON CONFLICT (source_key) DO NOTHING
	`, "shell:"+version, version, "Desktop update "+version, string(bullets))
	if err != nil {
		return fmt.Errorf("record shell changelog: %w", err)
	}
	return nil
}

func (s *Service) RecordPublicAppRelease(ctx context.Context, appID, version string, newApp bool) error {
	if strings.TrimSpace(appID) == "" || strings.TrimSpace(version) == "" {
		return nil
	}
	var name, summary string
	if err := s.pool.QueryRow(ctx, `SELECT name, summary FROM apps WHERE id = $1`, appID).Scan(&name, &summary); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return fmt.Errorf("read changelog app: %w", err)
	}
	kind := "app_update"
	title := name + " updated"
	if newApp {
		kind = "new_app"
		title = "New app: " + name
	}
	bullets := make([]string, 0, 2)
	summary = strings.TrimSpace(summary)
	if summary != "" {
		bullets = append(bullets, summary)
	}
	bullets = append(bullets, fmt.Sprintf("Version %s is now available to all users.", version))
	body, err := json.Marshal(bullets)
	if err != nil {
		return fmt.Errorf("encode app changelog: %w", err)
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO changelog_entries (kind, source_key, app_id, version, title, bullets, published_at)
		VALUES ($1, $2, $3, $4, $5, $6::jsonb, now())
		ON CONFLICT (source_key) DO NOTHING
	`, kind, "app:"+appID+":"+version, appID, version, title, string(body))
	if err != nil {
		return fmt.Errorf("record app changelog: %w", err)
	}
	return nil
}

func validUUID(value string) bool {
	if len(value) != 36 {
		return false
	}
	for i, char := range value {
		switch i {
		case 8, 13, 18, 23:
			if char != '-' {
				return false
			}
		default:
			if !((char >= '0' && char <= '9') || (char >= 'a' && char <= 'f') || (char >= 'A' && char <= 'F')) {
				return false
			}
		}
	}
	return true
}
