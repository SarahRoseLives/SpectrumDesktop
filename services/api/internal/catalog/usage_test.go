package catalog

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"forgedesktop/api/internal/store"
)

func TestAppUsageTopOrder(t *testing.T) {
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

	email := fmt.Sprintf("usage-%d@forge.local", time.Now().UnixNano())
	var userID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash)
		VALUES ($1, 'Usage Test', 'not-a-real-hash')
		RETURNING id::text
	`, email).Scan(&userID); err != nil {
		t.Fatalf("create user: %v", err)
	}
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1::uuid`, userID)
	}()

	service := New(pool, t.TempDir(), "http://127.0.0.1:8080")
	for _, appID := range []string{"spectrum-sdr", "openitc", "openitc"} {
		if err := service.RecordAppUsage(ctx, userID, appID); err != nil {
			t.Fatalf("record %s: %v", appID, err)
		}
	}
	usage, err := service.TopAppUsage(ctx, userID, 10)
	if err != nil {
		t.Fatalf("top usage: %v", err)
	}
	if len(usage) != 2 {
		t.Fatalf("expected 2 used apps, got %+v", usage)
	}
	if usage[0].AppID != "openitc" || usage[0].LaunchCount != 2 {
		t.Fatalf("expected openitc first with 2 launches, got %+v", usage)
	}
	if usage[1].AppID != "spectrum-sdr" || usage[1].LaunchCount != 1 {
		t.Fatalf("expected spectrum-sdr second, got %+v", usage)
	}
	limited, err := service.TopAppUsage(ctx, userID, 1)
	if err != nil {
		t.Fatalf("limited usage: %v", err)
	}
	if len(limited) != 1 || limited[0].AppID != "openitc" {
		t.Fatalf("expected one limited result, got %+v", limited)
	}
	if err := service.RecordAppUsage(ctx, userID, "!"); err == nil {
		t.Fatal("expected invalid app id to be rejected")
	}
}
