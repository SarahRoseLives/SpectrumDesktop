package customization

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"os"
	"testing"
	"time"

	"forgedesktop/api/internal/store"
)

func TestCustomizationLifecycle(t *testing.T) {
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
	email := "customization-test-" + time.Now().Format("150405.000000000") + "@forge.local"
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email LIKE 'customization-test-%@forge.local'`)
		_, _ = pool.Exec(context.Background(), `DELETE FROM rate_limits WHERE bucket LIKE 'customization.background:%'`)
	}()
	var userID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash) VALUES ($1, 'Customization Tester', 'x')
		RETURNING id::text
	`, email).Scan(&userID); err != nil {
		t.Fatalf("create user: %v", err)
	}
	service := New(pool, t.TempDir())

	rawImage := image.NewRGBA(image.Rect(0, 0, 1200, 800))
	for y := 0; y < 800; y++ {
		for x := 0; x < 1200; x++ {
			rawImage.SetRGBA(x, y, color.RGBA{R: uint8(x % 255), G: uint8(y % 255), B: 120, A: 255})
		}
	}
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, rawImage); err != nil {
		t.Fatalf("encode test image: %v", err)
	}
	background, err := service.SaveBackground(ctx, userID, bytes.NewReader(encoded.Bytes()))
	if err != nil {
		t.Fatalf("save background: %v", err)
	}
	if background.ContentHash == "" || background.Width != 1200 || background.Height != 800 {
		t.Fatalf("unexpected background: %+v", background)
	}
	loaded, found, err := service.GetBackground(ctx, userID)
	if err != nil || !found || loaded.ContentHash != background.ContentHash {
		t.Fatalf("get background: found=%v err=%v bg=%+v", found, err, loaded)
	}
	if _, err := os.Stat(loaded.Path); err == nil {
		t.Fatal("background path should be relative, not absolute")
	}

	presetLayout := json.RawMessage(`{"version":1,"activeWorkspace":2,"workspaces":[` +
		`{"id":1,"mode":"tiling"},{"id":2,"mode":"windowed"},{"id":3,"mode":"tiling"},` +
		`{"id":4,"mode":"tiling"},{"id":5,"mode":"tiling"},{"id":6,"mode":"tiling"},` +
		`{"id":7,"mode":"tiling"},{"id":8,"mode":"tiling"},{"id":9,"mode":"tiling"}]}`)
	preset, err := service.CreatePreset(ctx, userID, "Bench", presetLayout)
	if err != nil {
		t.Fatalf("create preset: %v", err)
	}
	if preset.Name != "Bench" {
		t.Fatalf("unexpected preset: %+v", preset)
	}
	if _, err := service.CreatePreset(ctx, userID, "bench", presetLayout); err != ErrPresetDuplicate {
		t.Fatalf("expected duplicate preset rejection, got %v", err)
	}
	list, err := service.ListPresets(ctx, userID)
	if err != nil || len(list) != 1 || list[0].Name != "Bench" {
		t.Fatalf("unexpected preset list: %+v err=%v", list, err)
	}
	got, err := service.GetPreset(ctx, userID, preset.ID)
	if err != nil || string(got.Layout) == "" {
		t.Fatalf("get preset: %+v err=%v", got, err)
	}
	if _, err := service.CreatePreset(ctx, userID, "bad", json.RawMessage(`{"version":1}`)); err != ErrInvalid {
		t.Fatalf("expected invalid layout rejection, got %v", err)
	}
	deleted, err := service.DeletePreset(ctx, userID, preset.ID)
	if err != nil || !deleted {
		t.Fatalf("delete preset: deleted=%v err=%v", deleted, err)
	}

	deletedBackground, err := service.DeleteBackground(ctx, userID)
	if err != nil || !deletedBackground {
		t.Fatalf("delete background: deleted=%v err=%v", deletedBackground, err)
	}
	if _, found, err := service.GetBackground(ctx, userID); err != nil || found {
		t.Fatalf("background remains: found=%v err=%v", found, err)
	}
}
