package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const MaxLayoutBytes = 256 * 1024

var ErrInvalidLayout = errors.New("invalid desktop layout")

type Service struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

func (s *Service) GetLayout(ctx context.Context, userID string) (json.RawMessage, bool, error) {
	var body string
	err := s.pool.QueryRow(ctx, `
		SELECT layout::text FROM desktop_layouts WHERE user_id = $1::uuid
	`, userID).Scan(&body)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, false, nil
		}
		return nil, false, fmt.Errorf("read desktop layout: %w", err)
	}
	return json.RawMessage(body), true, nil
}

func (s *Service) SaveLayout(ctx context.Context, userID string, layout json.RawMessage) error {
	if err := ValidateLayout(layout); err != nil {
		return err
	}
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO desktop_layouts (user_id, layout, updated_at)
		VALUES ($1::uuid, $2::jsonb, now())
		ON CONFLICT (user_id) DO UPDATE
		SET layout = EXCLUDED.layout, updated_at = now()
	`, userID, string(layout)); err != nil {
		return fmt.Errorf("save desktop layout: %w", err)
	}
	return nil
}

type layoutEnvelope struct {
	Version         int               `json:"version"`
	ActiveWorkspace int               `json:"activeWorkspace"`
	Workspaces      []json.RawMessage `json:"workspaces"`
}

type workspaceEnvelope struct {
	ID   int    `json:"id"`
	Mode string `json:"mode"`
}

func ValidateLayout(raw []byte) error {
	if len(raw) == 0 || len(raw) > MaxLayoutBytes || !json.Valid(raw) {
		return ErrInvalidLayout
	}
	var layout layoutEnvelope
	if err := json.Unmarshal(raw, &layout); err != nil {
		return ErrInvalidLayout
	}
	if layout.Version != 1 || layout.ActiveWorkspace < 1 || layout.ActiveWorkspace > 9 {
		return ErrInvalidLayout
	}
	if len(layout.Workspaces) != 9 {
		return ErrInvalidLayout
	}
	seen := make(map[int]bool, len(layout.Workspaces))
	for _, rawWorkspace := range layout.Workspaces {
		var workspace workspaceEnvelope
		if err := json.Unmarshal(rawWorkspace, &workspace); err != nil {
			return ErrInvalidLayout
		}
		if workspace.ID < 1 || workspace.ID > 9 || seen[workspace.ID] {
			return ErrInvalidLayout
		}
		if workspace.Mode != "tiling" && workspace.Mode != "windowed" {
			return ErrInvalidLayout
		}
		seen[workspace.ID] = true
	}
	return nil
}
