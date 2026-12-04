package eventlog

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"

	"forgedesktop/api/internal/store"
)

func TestEventLogLifecycle(t *testing.T) {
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

	appID := "eventlog-test-source"
	if _, err := pool.Exec(ctx, `INSERT INTO apps (id, name) VALUES ($1, 'Event Log Test Source') ON CONFLICT (id) DO NOTHING`, appID); err != nil {
		t.Fatalf("ensure app: %v", err)
	}
	email := "eventlog-test-" + time.Now().Format("150405.000000000") + "@forge.local"
	otherEmail := "eventlog-other-" + time.Now().Format("150405.000000000") + "@forge.local"
	premiumEmail := "eventlog-premium-" + time.Now().Format("150405.000000000") + "@forge.local"
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email LIKE 'eventlog-%@forge.local'`)
		_, _ = pool.Exec(context.Background(), `DELETE FROM apps WHERE id = $1`, appID)
	}()
	var userID, otherID, premiumID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash) VALUES ($1, 'Event Tester', 'x') RETURNING id::text
	`, email).Scan(&userID); err != nil {
		t.Fatalf("create user: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash) VALUES ($1, 'Other Tester', 'x') RETURNING id::text
	`, otherEmail).Scan(&otherID); err != nil {
		t.Fatalf("create other user: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash, billing_exempt) VALUES ($1, 'Premium Tester', 'x', true) RETURNING id::text
	`, premiumEmail).Scan(&premiumID); err != nil {
		t.Fatalf("create premium user: %v", err)
	}

	service := New(pool)
	frequency := int64(131_550_000)
	accepted, err := service.CreateBatch(ctx, userID, false, []CreateInput{
		{
			SourceAppID:      appID,
			SourceAppVersion: "1.2.3",
			EventType:        "test.message",
			Level:            "info",
			ObservedAt:       time.Now().UTC(),
			FrequencyHz:      &frequency,
			Channel:          "131.550",
			Protocol:         "ACARS",
			Summary:          "Test message",
			Data:             json.RawMessage(`{"text":"hello"}`),
			Raw:              "raw frame",
		},
	})
	if err != nil || accepted != 1 {
		t.Fatalf("create batch: accepted=%d err=%v", accepted, err)
	}

	list, err := service.List(ctx, userID, false, Query{Text: "hello"})
	if err != nil || len(list.Events) != 1 || list.Total != 1 || list.RetentionDays != FreeRetentionDays || list.Cap != FreeCap {
		t.Fatalf("unexpected list: %+v err=%v", list, err)
	}
	if list.Sources[0].Name != "Event Log Test Source" || list.Events[0].SourceAppName != "Event Log Test Source" {
		t.Fatalf("missing source app name: %+v", list)
	}
	if otherList, err := service.List(ctx, otherID, false, Query{}); err != nil || len(otherList.Events) != 0 {
		t.Fatalf("other user list: %+v err=%v", otherList, err)
	}
	if _, err := service.Get(ctx, otherID, list.Events[0].ID, false); err != ErrNotFound {
		t.Fatalf("expected other user not found, got %v", err)
	}

	if _, err := service.CreateBatch(ctx, userID, false, []CreateInput{{SourceAppID: "missing-app", EventType: "test.message"}}); err != ErrAppNotFound {
		t.Fatalf("expected missing app error, got %v", err)
	}
	if _, err := service.CreateBatch(ctx, userID, false, []CreateInput{{SourceAppID: appID, EventType: "bad type"}}); err != ErrInvalid {
		t.Fatalf("expected invalid entry error, got %v", err)
	}

	old := time.Now().UTC().AddDate(0, 0, -40)
	if _, err := pool.Exec(ctx, `
		INSERT INTO event_log_events (user_id, source_app_id, source_app_version, event_type, observed_at, received_at, summary, data)
		VALUES ($1::uuid, $2, '1.0.0', 'test.old', $3, $3, 'old free', '{}'::jsonb),
		       ($4::uuid, $2, '1.0.0', 'test.old', $3, $3, 'old premium', '{}'::jsonb)
	`, userID, appID, old, premiumID); err != nil {
		t.Fatalf("insert old events: %v", err)
	}
	if err := service.Cleanup(ctx); err != nil {
		t.Fatalf("cleanup: %v", err)
	}
	if list, err := service.List(ctx, userID, false, Query{Text: "old free"}); err != nil || len(list.Events) != 0 {
		t.Fatalf("free retention cleanup failed: %+v err=%v", list, err)
	}
	if list, err := service.List(ctx, premiumID, true, Query{Text: "old premium"}); err != nil || len(list.Events) != 1 {
		t.Fatalf("premium retention cleanup failed: %+v err=%v", list, err)
	}

	deleted, err := service.Clear(ctx, userID)
	if err != nil || deleted != 1 {
		t.Fatalf("clear: deleted=%d err=%v", deleted, err)
	}
	if list, err := service.List(ctx, userID, false, Query{}); err != nil || len(list.Events) != 0 || list.Total != 0 {
		t.Fatalf("clear failed: %+v err=%v", list, err)
	}
}
