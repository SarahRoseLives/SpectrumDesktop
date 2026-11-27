package changelog

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"forgedesktop/api/internal/store"
)

func TestShellReleaseChangelogLifecycle(t *testing.T) {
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
	version := fmt.Sprintf("test-shell-%d", time.Now().UnixNano())
	sourceKey := "shell:" + version
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM changelog_entries WHERE source_key = $1`, sourceKey)
	}()

	service := New(pool)
	if err := service.RecordShellRelease(ctx, version); err != nil {
		t.Fatalf("record shell release: %v", err)
	}
	if err := service.RecordShellRelease(ctx, version); err != nil {
		t.Fatalf("record duplicate shell release: %v", err)
	}
	var count int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM changelog_entries WHERE source_key = $1`, sourceKey).Scan(&count); err != nil {
		t.Fatalf("count shell release: %v", err)
	}
	if count != 1 {
		t.Fatalf("expected one idempotent shell entry, got %d", count)
	}
	entries, _, err := service.List(ctx, time.Time{}, 10)
	if err != nil {
		t.Fatalf("list changelog: %v", err)
	}
	var entry Entry
	for _, candidate := range entries {
		if candidate.Version == version {
			entry = candidate
			break
		}
	}
	if entry.ID == "" || entry.Kind != "shell_release" || len(entry.Bullets) == 0 {
		t.Fatalf("unexpected shell entry: %+v", entry)
	}
	if err := service.SetHidden(ctx, "", entry.ID, true); err != nil {
		t.Fatalf("hide entry: %v", err)
	}
	entries, _, err = service.List(ctx, time.Time{}, 10)
	if err != nil {
		t.Fatalf("list hidden changelog: %v", err)
	}
	for _, candidate := range entries {
		if candidate.Version == version {
			t.Fatalf("hidden entry still public: %+v", candidate)
		}
	}
	adminEntries, err := service.ListAdmin(ctx, 20)
	if err != nil {
		t.Fatalf("list admin changelog: %v", err)
	}
	var foundHidden bool
	for _, candidate := range adminEntries {
		if candidate.Version == version && candidate.Hidden {
			foundHidden = true
		}
	}
	if !foundHidden {
		t.Fatal("expected admin list to include hidden entry")
	}
	if err := service.Delete(ctx, "", entry.ID); err != nil {
		t.Fatalf("delete entry: %v", err)
	}
}
