package desktop

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"testing"
	"time"

	"forgedesktop/api/internal/store"
)

func TestDesktopLayoutIntegration(t *testing.T) {
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := store.Open(ctx, databaseURL)
	if err != nil {
		t.Fatalf("open database: %v", err)
	}
	defer pool.Close()
	if err := store.Migrate(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	email := fmt.Sprintf("desktop-%d@forge.local", time.Now().UnixNano())
	var userID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash)
		VALUES ($1, 'Desktop Test', 'not-a-real-hash')
		RETURNING id::text
	`, email).Scan(&userID); err != nil {
		t.Fatalf("create user: %v", err)
	}
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1::uuid`, userID)
	}()

	service := New(pool)
	if _, found, err := service.GetLayout(ctx, userID); err != nil || found {
		t.Fatalf("expected empty layout, found=%v err=%v", found, err)
	}

	raw := json.RawMessage(`{"version":1,"activeWorkspace":2,"workspaces":[` +
		`{"id":1,"mode":"tiling"},{"id":2,"mode":"windowed"},{"id":3,"mode":"tiling"},` +
		`{"id":4,"mode":"tiling"},{"id":5,"mode":"tiling"},{"id":6,"mode":"tiling"},` +
		`{"id":7,"mode":"tiling"},{"id":8,"mode":"tiling"},{"id":9,"mode":"tiling"}]}`)
	if err := service.SaveLayout(ctx, userID, raw); err != nil {
		t.Fatalf("save layout: %v", err)
	}
	stored, found, err := service.GetLayout(ctx, userID)
	if err != nil || !found {
		t.Fatalf("get layout: found=%v err=%v", found, err)
	}
	var header struct {
		Version         int `json:"version"`
		ActiveWorkspace int `json:"activeWorkspace"`
	}
	if err := json.Unmarshal(stored, &header); err != nil {
		t.Fatalf("decode stored layout: %v", err)
	}
	if header.Version != 1 || header.ActiveWorkspace != 2 {
		t.Fatalf("unexpected stored layout: %+v", header)
	}

	if err := service.SaveLayout(ctx, userID, json.RawMessage(`{"version":1}`)); err == nil {
		t.Fatal("expected invalid layout to be rejected")
	}

	prefs := Preferences{DesktopMode: "windowed", DesktopGap: 12, Accent: "#34d399", DesktopTheme: "amber", UIScale: 125, ClockFormat: "24h", OnboardingCompleted: true}
	if err := service.SavePreferences(ctx, userID, prefs); err != nil {
		t.Fatalf("save preferences: %v", err)
	}
	storedPrefs, err := service.GetPreferences(ctx, userID)
	if err != nil {
		t.Fatalf("get preferences: %v", err)
	}
	if storedPrefs.UIScale != 125 || storedPrefs.DesktopGap != 12 || storedPrefs.ClockFormat != "24h" || storedPrefs.DesktopTheme != "amber" {
		t.Fatalf("unexpected preferences: %+v", storedPrefs)
	}
	prefs.UIScale = 10
	if err := service.SavePreferences(ctx, userID, prefs); err == nil {
		t.Fatal("expected invalid UI scale to be rejected")
	}
	prefs.UIScale = 125
	prefs.ClockFormat = "13h"
	if err := service.SavePreferences(ctx, userID, prefs); err == nil {
		t.Fatal("expected invalid clock format to be rejected")
	}
	prefs.ClockFormat = "24h"
	prefs.DesktopTheme = "not-a-theme"
	if err := service.SavePreferences(ctx, userID, prefs); err == nil {
		t.Fatal("expected invalid theme to be rejected")
	}
}
