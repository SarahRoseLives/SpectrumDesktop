package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const MaxLayoutBytes = 256 * 1024

var (
	ErrInvalidLayout      = errors.New("invalid desktop layout")
	ErrInvalidPreferences = errors.New("invalid desktop preferences")
)

var colorPattern = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

var validThemes = map[string]bool{
	"spectrum": true,
	"amber":    true,
	"violet":   true,
	"green":    true,
	"mono":     true,
	"red":      true,
}

type Preferences struct {
	DesktopMode         string `json:"desktopMode"`
	DesktopGap          int    `json:"desktopGap"`
	Accent              string `json:"accent"`
	UIScale             int    `json:"uiScale"`
	ClockFormat         string `json:"clockFormat"`
	WindowOpacity       int    `json:"windowOpacity"`
	DesktopTheme        string `json:"desktopTheme"`
	BackgroundURL       string `json:"backgroundUrl,omitempty"`
	OnboardingCompleted bool   `json:"onboardingCompleted"`
}

func (s *Service) GetPreferences(ctx context.Context, userID string) (Preferences, error) {
	preferences := Preferences{DesktopMode: "tiling", DesktopGap: 10, Accent: "#22d3ee", DesktopTheme: "spectrum", UIScale: 100, ClockFormat: "12h", WindowOpacity: 100}
	var backgroundHash string
	err := s.pool.QueryRow(ctx, `
		SELECT p.desktop_mode, p.desktop_gap, p.accent, p.desktop_theme, p.ui_scale, p.clock_format,
		       p.window_opacity, p.onboarding_completed, COALESCE(b.content_hash, '')
		FROM account_preferences p
		LEFT JOIN account_backgrounds b ON b.user_id = p.user_id
		WHERE p.user_id = $1::uuid
	`, userID).Scan(
		&preferences.DesktopMode, &preferences.DesktopGap, &preferences.Accent,
		&preferences.DesktopTheme, &preferences.UIScale, &preferences.ClockFormat, &preferences.WindowOpacity,
		&preferences.OnboardingCompleted, &backgroundHash,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return preferences, nil
		}
		return Preferences{}, fmt.Errorf("read account preferences: %w", err)
	}
	if backgroundHash != "" {
		preferences.BackgroundURL = "/api/v1/account/background?v=" + backgroundHash
	}
	return preferences, nil
}

func (s *Service) SavePreferences(ctx context.Context, userID string, preferences Preferences) error {
	if preferences.DesktopMode != "tiling" && preferences.DesktopMode != "windowed" {
		return ErrInvalidPreferences
	}
	if preferences.DesktopGap < 0 || preferences.DesktopGap > 48 {
		return ErrInvalidPreferences
	}
	if !colorPattern.MatchString(preferences.Accent) {
		return ErrInvalidPreferences
	}
	if preferences.DesktopTheme == "" {
		preferences.DesktopTheme = "spectrum"
	}
	if !validThemes[preferences.DesktopTheme] {
		return ErrInvalidPreferences
	}
	if preferences.UIScale == 0 {
		preferences.UIScale = 100
	}
	if preferences.UIScale < 75 || preferences.UIScale > 200 {
		return ErrInvalidPreferences
	}
	if preferences.ClockFormat == "" {
		preferences.ClockFormat = "12h"
	}
	if preferences.ClockFormat != "12h" && preferences.ClockFormat != "24h" {
		return ErrInvalidPreferences
	}
	if preferences.WindowOpacity == 0 {
		preferences.WindowOpacity = 100
	}
	if preferences.WindowOpacity < 70 || preferences.WindowOpacity > 100 {
		return ErrInvalidPreferences
	}
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO account_preferences
			(user_id, desktop_mode, desktop_gap, accent, desktop_theme, ui_scale, clock_format, window_opacity, onboarding_completed, updated_at)
		VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, now())
		ON CONFLICT (user_id) DO UPDATE
		SET desktop_mode = EXCLUDED.desktop_mode,
		    desktop_gap = EXCLUDED.desktop_gap,
		    accent = EXCLUDED.accent,
		    desktop_theme = EXCLUDED.desktop_theme,
		    ui_scale = EXCLUDED.ui_scale,
		    clock_format = EXCLUDED.clock_format,
		    window_opacity = EXCLUDED.window_opacity,
		    onboarding_completed = EXCLUDED.onboarding_completed,
		    updated_at = now()
	`, userID, preferences.DesktopMode, preferences.DesktopGap, preferences.Accent, preferences.DesktopTheme, preferences.UIScale, preferences.ClockFormat, preferences.WindowOpacity, preferences.OnboardingCompleted); err != nil {
		return fmt.Errorf("save account preferences: %w", err)
	}
	return nil
}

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
