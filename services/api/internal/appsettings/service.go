package appsettings

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const MaxDataBytes = 64 * 1024

var (
	ErrInvalid     = errors.New("invalid app settings")
	ErrTooLarge    = errors.New("app settings are too large")
	ErrAppNotFound = errors.New("app not found")
)

var appIDPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,63}$`)

type Settings struct {
	AppID         string          `json:"appId"`
	SchemaVersion int             `json:"schemaVersion"`
	Revision      int64           `json:"revision"`
	Data          json.RawMessage `json:"data"`
	UpdatedAt     time.Time       `json:"updatedAt"`
}

type Service struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

func (s *Service) Get(ctx context.Context, userID, appID string) (Settings, bool, error) {
	if !appIDPattern.MatchString(appID) {
		return Settings{}, false, ErrInvalid
	}
	var settings Settings
	var data []byte
	err := s.pool.QueryRow(ctx, `
		SELECT app_id, schema_version, revision, data, updated_at
		FROM app_settings
		WHERE user_id = $1::uuid AND app_id = $2
	`, userID, appID).Scan(
		&settings.AppID, &settings.SchemaVersion, &settings.Revision, &data, &settings.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Settings{}, false, nil
		}
		return Settings{}, false, fmt.Errorf("read app settings: %w", err)
	}
	settings.Data = json.RawMessage(data)
	return settings, true, nil
}

func (s *Service) Put(ctx context.Context, userID, appID string, schemaVersion int, data json.RawMessage) (Settings, error) {
	if !appIDPattern.MatchString(appID) || schemaVersion < 1 || schemaVersion > 1000 {
		return Settings{}, ErrInvalid
	}
	if len(data) > MaxDataBytes {
		return Settings{}, ErrTooLarge
	}
	var object map[string]json.RawMessage
	if err := json.Unmarshal(data, &object); err != nil || object == nil {
		return Settings{}, ErrInvalid
	}
	if err := s.requireApp(ctx, appID); err != nil {
		return Settings{}, err
	}
	var settings Settings
	var stored []byte
	err := s.pool.QueryRow(ctx, `
		INSERT INTO app_settings (user_id, app_id, schema_version, revision, data, updated_at)
		VALUES ($1::uuid, $2, $3, 1, $4::jsonb, now())
		ON CONFLICT (user_id, app_id) DO UPDATE
		SET schema_version = EXCLUDED.schema_version,
		    revision = app_settings.revision + 1,
		    data = EXCLUDED.data,
		    updated_at = now()
		RETURNING app_id, schema_version, revision, data, updated_at
	`, userID, appID, schemaVersion, string(data)).Scan(
		&settings.AppID, &settings.SchemaVersion, &settings.Revision, &stored, &settings.UpdatedAt,
	)
	if err != nil {
		return Settings{}, fmt.Errorf("save app settings: %w", err)
	}
	settings.Data = json.RawMessage(stored)
	return settings, nil
}

func (s *Service) Delete(ctx context.Context, userID, appID string) (bool, error) {
	if !appIDPattern.MatchString(appID) {
		return false, ErrInvalid
	}
	result, err := s.pool.Exec(ctx, `
		DELETE FROM app_settings WHERE user_id = $1::uuid AND app_id = $2
	`, userID, appID)
	if err != nil {
		return false, fmt.Errorf("delete app settings: %w", err)
	}
	return result.RowsAffected() > 0, nil
}

func (s *Service) List(ctx context.Context, userID string) ([]Settings, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT app_id, schema_version, revision, data, updated_at
		FROM app_settings
		WHERE user_id = $1::uuid
		ORDER BY updated_at DESC, app_id
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("list app settings: %w", err)
	}
	defer rows.Close()
	settings := make([]Settings, 0)
	for rows.Next() {
		var item Settings
		var data []byte
		if err := rows.Scan(&item.AppID, &item.SchemaVersion, &item.Revision, &data, &item.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan app settings: %w", err)
		}
		item.Data = json.RawMessage(data)
		settings = append(settings, item)
	}
	return settings, rows.Err()
}

func (s *Service) requireApp(ctx context.Context, appID string) error {
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM apps WHERE id = $1)`, appID).Scan(&exists); err != nil {
		return fmt.Errorf("check app: %w", err)
	}
	if !exists {
		return ErrAppNotFound
	}
	return nil
}
