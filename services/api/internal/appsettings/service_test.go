package appsettings

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"forgedesktop/api/internal/store"
)

func TestAppSettingsLifecycle(t *testing.T) {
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

	appID := "test.settings." + time.Now().Format("150405.000000000")
	email := "appsettings-test-" + time.Now().Format("150405.000000000") + "@forge.local"
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email LIKE 'appsettings-%@forge.local'`)
		_, _ = pool.Exec(context.Background(), `DELETE FROM apps WHERE id LIKE 'test.settings.%'`)
	}()
	if _, err := pool.Exec(ctx, `INSERT INTO apps (id, name) VALUES ($1, 'Settings Test')`, appID); err != nil {
		t.Fatalf("create app: %v", err)
	}
	var userID, otherID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash) VALUES ($1, 'Settings Tester', 'x')
		RETURNING id::text
	`, email).Scan(&userID); err != nil {
		t.Fatalf("create user: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash) VALUES ($1, 'Other Tester', 'x')
		RETURNING id::text
	`, "appsettings-other-"+email).Scan(&otherID); err != nil {
		t.Fatalf("create other user: %v", err)
	}

	service := New(pool)
	if _, found, err := service.Get(ctx, userID, appID); err != nil || found {
		t.Fatalf("expected empty settings, found=%v err=%v", found, err)
	}
	data := json.RawMessage(`{"tracked":["25544"],"minElevation":35,"observer":{"lat":55.6,"lon":12.5,"altM":10}}`)
	saved, err := service.Put(ctx, userID, appID, 1, data)
	if err != nil {
		t.Fatalf("save settings: %v", err)
	}
	if saved.Revision != 1 || saved.AppID != appID {
		t.Fatalf("unexpected saved settings: %+v", saved)
	}
	loaded, found, err := service.Get(ctx, userID, appID)
	if err != nil || !found {
		t.Fatalf("get settings: found=%v err=%v", found, err)
	}
	var expected, actual map[string]any
	if err := json.Unmarshal(data, &expected); err != nil {
		t.Fatalf("decode expected: %v", err)
	}
	if err := json.Unmarshal(loaded.Data, &actual); err != nil {
		t.Fatalf("decode stored: %v", err)
	}
	if len(actual) != len(expected) || actual["minElevation"] != expected["minElevation"] {
		t.Fatalf("data mismatch: %s", loaded.Data)
	}
	if _, found, err := service.Get(ctx, otherID, appID); err != nil || found {
		t.Fatalf("other user saw settings: found=%v err=%v", found, err)
	}

	saved, err = service.Put(ctx, userID, appID, 1, json.RawMessage(`{"tracked":["25544","27607"]}`))
	if err != nil {
		t.Fatalf("update settings: %v", err)
	}
	if saved.Revision != 2 {
		t.Fatalf("expected revision 2, got %d", saved.Revision)
	}
	list, err := service.List(ctx, userID)
	if err != nil || len(list) != 1 || list[0].AppID != appID {
		t.Fatalf("unexpected settings list: %+v err=%v", list, err)
	}

	if _, err := service.Put(ctx, userID, appID, 1, json.RawMessage(`[]`)); err != ErrInvalid {
		t.Fatalf("expected invalid object rejection, got %v", err)
	}
	tooLarge := json.RawMessage(`{"value":"` + strings.Repeat("x", MaxDataBytes) + `"}`)
	if _, err := service.Put(ctx, userID, appID, 1, tooLarge); err != ErrTooLarge {
		t.Fatalf("expected size rejection, got %v", err)
	}
	if _, err := service.Put(ctx, userID, "missing.app", 1, json.RawMessage(`{}`)); err != ErrAppNotFound {
		t.Fatalf("expected missing app rejection, got %v", err)
	}
	if _, err := service.Put(ctx, userID, appID, 0, json.RawMessage(`{}`)); err != ErrInvalid {
		t.Fatalf("expected invalid schema rejection, got %v", err)
	}

	deleted, err := service.Delete(ctx, userID, appID)
	if err != nil || !deleted {
		t.Fatalf("delete settings: deleted=%v err=%v", deleted, err)
	}
	if _, found, err := service.Get(ctx, userID, appID); err != nil || found {
		t.Fatalf("settings remained after delete: found=%v err=%v", found, err)
	}
}
