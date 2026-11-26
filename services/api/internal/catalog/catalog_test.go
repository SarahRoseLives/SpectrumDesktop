package catalog

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"forgedesktop/api/internal/auth"
	"forgedesktop/api/internal/store"
)

func TestCatalogVisibility(t *testing.T) {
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

	appID := fmt.Sprintf("test.catalog.%d", time.Now().UnixNano())
	version := "0.0.1"
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM apps WHERE id = $1`, appID)
	}()

	source := t.TempDir()
	manifest := fmt.Sprintf(`{
		"schemaVersion": 1,
		"id": %q,
		"name": "Catalog Test",
		"version": %q,
		"entry": "index.html",
		"window": {"defaultWidth": 640, "defaultHeight": 420}
	}`, appID, version)
	if err := os.WriteFile(filepath.Join(source, "forge.app.json"), []byte(manifest), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(source, "index.html"), []byte("<!doctype html><title>Catalog Test</title>"), 0o644); err != nil {
		t.Fatal(err)
	}

	service := New(pool, t.TempDir(), "http://127.0.0.1:8080")
	if _, err := service.Publish(ctx, source, "admin", 0); err != nil {
		t.Fatalf("publish: %v", err)
	}

	member := auth.Session{ID: "session-member", UserID: "user-member", Role: "member"}
	admin := auth.Session{ID: "session-admin", UserID: "user-admin", Role: "admin"}

	memberApps, err := service.ListCatalog(ctx, member)
	if err != nil {
		t.Fatalf("member catalog: %v", err)
	}
	if containsApp(memberApps, appID) {
		t.Fatalf("expected admin-only app to be hidden from member, got %+v", memberApps)
	}
	adminApps, err := service.ListCatalog(ctx, admin)
	if err != nil {
		t.Fatalf("admin catalog: %v", err)
	}
	if !containsApp(adminApps, appID) {
		t.Fatalf("expected admin to see app, got %+v", adminApps)
	}

	if err := service.UpdateRelease(ctx, "user-admin", appID, version, "all", 100, "published"); err != nil {
		t.Fatalf("promote release: %v", err)
	}
	memberApps, err = service.ListCatalog(ctx, member)
	if err != nil {
		t.Fatalf("member catalog after promote: %v", err)
	}
	if !containsApp(memberApps, appID) {
		t.Fatalf("expected member to see promoted app, got %+v", memberApps)
	}

	if err := service.SetAppEnabled(ctx, "user-admin", appID, false); err != nil {
		t.Fatalf("disable app: %v", err)
	}
	adminApps, err = service.ListCatalog(ctx, admin)
	if err != nil {
		t.Fatalf("admin catalog after disable: %v", err)
	}
	if containsApp(adminApps, appID) {
		t.Fatalf("disabled app should not be listed")
	}
}

func containsApp(apps []CatalogApp, id string) bool {
	for _, app := range apps {
		if app.ID == id {
			return true
		}
	}
	return false
}
