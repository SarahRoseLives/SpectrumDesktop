package trials

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"forgedesktop/api/internal/store"
)

func TestTrialDailyLimit(t *testing.T) {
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

	suffix := time.Now().UnixNano()
	appID := fmt.Sprintf("test.trial.%d", suffix)
	secondAppID := fmt.Sprintf("test.trial.second.%d", suffix)
	email := fmt.Sprintf("trial-%d@forge.local", suffix)
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email = $1`, email)
		_, _ = pool.Exec(context.Background(), `DELETE FROM apps WHERE id IN ($1, $2)`, appID, secondAppID)
	}()

	for _, id := range []string{appID, secondAppID} {
		if _, err := pool.Exec(ctx, `INSERT INTO apps (id, name, premium) VALUES ($1, $2, true)`, id, id); err != nil {
			t.Fatalf("insert app: %v", err)
		}
		if _, err := pool.Exec(ctx, `
			INSERT INTO app_releases (app_id, version, manifest, bundle_path, bundle_sha256, visibility, rollout_percent, status)
			VALUES ($1, '1.0.0', '{}'::jsonb, 'test', 'test', 'all', 100, 'published')
		`, id); err != nil {
			t.Fatalf("insert release: %v", err)
		}
	}
	var userID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash, subscription_status)
		VALUES ($1, 'Trial User', 'unused', 'free')
		RETURNING id::text
	`, email).Scan(&userID); err != nil {
		t.Fatalf("insert user: %v", err)
	}

	now := time.Date(2026, 11, 27, 10, 0, 0, 0, time.UTC)
	service := New(pool)
	service.now = func() time.Time { return now }

	status, err := service.Start(ctx, userID, appID, false)
	if err != nil {
		t.Fatalf("start trial: %v", err)
	}
	if !status.Allowed || !status.AppPremium || status.Premium || status.RemainingSeconds != DailySeconds {
		t.Fatalf("unexpected first trial status: %+v", status)
	}

	now = now.Add(5 * time.Minute)
	status, err = service.Stop(ctx, userID, appID, false)
	if err != nil {
		t.Fatalf("stop trial: %v", err)
	}
	if status.RemainingSeconds != DailySeconds-300 {
		t.Fatalf("remaining after 5 minutes = %d", status.RemainingSeconds)
	}

	status, err = service.Start(ctx, userID, appID, false)
	if err != nil {
		t.Fatalf("restart trial: %v", err)
	}
	if status.RemainingSeconds != DailySeconds-300 {
		t.Fatalf("remaining on reopen = %d", status.RemainingSeconds)
	}

	other, err := service.Start(ctx, userID, secondAppID, false)
	if err != nil {
		t.Fatalf("start second app trial: %v", err)
	}
	if other.RemainingSeconds != DailySeconds {
		t.Fatalf("second app should have its own allowance, got %d", other.RemainingSeconds)
	}
	if _, err := service.Stop(ctx, userID, secondAppID, false); err != nil {
		t.Fatalf("stop second app trial: %v", err)
	}

	now = now.Add(20 * time.Minute)
	status, err = service.Stop(ctx, userID, appID, false)
	if err != nil {
		t.Fatalf("stop exhausted trial: %v", err)
	}
	if status.Allowed || status.RemainingSeconds != 0 {
		t.Fatalf("expected exhausted trial, got %+v", status)
	}
	status, err = service.Start(ctx, userID, appID, false)
	if err != nil {
		t.Fatalf("start exhausted trial: %v", err)
	}
	if status.Allowed {
		t.Fatalf("expected exhausted trial to be denied")
	}

	now = now.Add(24 * time.Hour)
	status, err = service.Start(ctx, userID, appID, false)
	if err != nil {
		t.Fatalf("start next day trial: %v", err)
	}
	if !status.Allowed || status.RemainingSeconds != DailySeconds {
		t.Fatalf("expected daily reset, got %+v", status)
	}

	premium, err := service.Start(ctx, userID, appID, true)
	if err != nil {
		t.Fatalf("premium trial check: %v", err)
	}
	if !premium.Premium || !premium.Allowed {
		t.Fatalf("premium account should bypass trial: %+v", premium)
	}
}
