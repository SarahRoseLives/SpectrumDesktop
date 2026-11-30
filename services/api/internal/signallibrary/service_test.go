package signallibrary

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"

	"forgedesktop/api/internal/store"
)

func TestSignalLibraryLifecycle(t *testing.T) {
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

	appID := "spectrum-sdr"
	if _, err := pool.Exec(ctx, `INSERT INTO apps (id, name) VALUES ($1, 'Spectrum SDR') ON CONFLICT (id) DO NOTHING`, appID); err != nil {
		t.Fatalf("ensure app: %v", err)
	}
	email := "signallibrary-test-" + time.Now().Format("150405.000000000") + "@forge.local"
	otherEmail := "signallibrary-other-" + time.Now().Format("150405.000000000") + "@forge.local"
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email LIKE 'signallibrary-%@forge.local'`)
	}()
	var userID, otherID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash) VALUES ($1, 'Library Tester', 'x') RETURNING id::text
	`, email).Scan(&userID); err != nil {
		t.Fatalf("create user: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash) VALUES ($1, 'Other Tester', 'x') RETURNING id::text
	`, otherEmail).Scan(&otherID); err != nil {
		t.Fatalf("create other user: %v", err)
	}

	service := New(pool)
	frequency := int64(131_550_000)
	center := int64(131_550_000)
	bandwidth := int64(25_000)
	entry, err := service.Create(ctx, userID, false, CreateInput{
		SourceAppID:      appID,
		SourceAppVersion: "0.6.15",
		ObservedAt:       time.Now().UTC(),
		FrequencyHz:      frequency,
		CenterHz:         &center,
		SignalType:       "ACARS",
		Modulation:       "AM",
		BandwidthHz:      &bandwidth,
		Title:            "ACARS on 131.550",
		Notes:            "Interesting transmission",
		Tags:             []string{"Airband", " acars ", "airband"},
		Metadata:         json.RawMessage(`{"channel":131550000}`),
	})
	if err != nil {
		t.Fatalf("create entry: %v", err)
	}
	if entry.ID == "" || entry.Title != "ACARS on 131.550" || len(entry.Tags) != 2 || entry.Tags[0] != "airband" {
		t.Fatalf("unexpected entry: %+v", entry)
	}

	loaded, err := service.Get(ctx, userID, entry.ID)
	if err != nil || loaded.FrequencyHz != frequency || loaded.SourceAppID != appID {
		t.Fatalf("get entry: %+v err=%v", loaded, err)
	}
	if _, err := service.Get(ctx, otherID, entry.ID); err != ErrNotFound {
		t.Fatalf("expected other user not found, got %v", err)
	}

	list, err := service.List(ctx, userID, false, Query{Text: "interesting", Tag: "acars", MinHz: &frequency})
	if err != nil || len(list.Entries) != 1 || list.Total != 1 || list.Quota != FreeQuota {
		t.Fatalf("unexpected list: %+v err=%v", list, err)
	}
	if list, err := service.List(ctx, otherID, false, Query{}); err != nil || len(list.Entries) != 0 {
		t.Fatalf("other user list: %+v err=%v", list, err)
	}

	updated, err := service.Update(ctx, userID, entry.ID, UpdateInput{
		Title: "Updated ACARS",
		Notes: "Updated notes",
		Tags:  []string{"aviation"},
	})
	if err != nil || updated.Title != "Updated ACARS" || len(updated.Tags) != 1 {
		t.Fatalf("update entry: %+v err=%v", updated, err)
	}

	if _, err := service.Create(ctx, userID, false, CreateInput{
		SourceAppID: "missing-app",
		FrequencyHz: frequency,
	}); err != ErrAppNotFound {
		t.Fatalf("expected missing app error, got %v", err)
	}
	if _, err := service.Create(ctx, userID, false, CreateInput{
		SourceAppID: appID,
		FrequencyHz: 0,
	}); err != ErrInvalid {
		t.Fatalf("expected invalid entry error, got %v", err)
	}

	deleted, err := service.Delete(ctx, userID, entry.ID)
	if err != nil || !deleted {
		t.Fatalf("delete entry: deleted=%v err=%v", deleted, err)
	}
	if _, err := service.Get(ctx, userID, entry.ID); err != ErrNotFound {
		t.Fatalf("expected deleted entry not found, got %v", err)
	}
	if deleted, err := service.Delete(ctx, otherID, entry.ID); err != nil || deleted {
		t.Fatalf("other user delete: deleted=%v err=%v", deleted, err)
	}
}
