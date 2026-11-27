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

	source := writeCatalogApp(t, appID, version)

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

	nextSource := writeCatalogApp(t, appID, "0.0.2")
	if _, err := service.Publish(ctx, nextSource, "admin", 0); err != nil {
		t.Fatalf("publish DEV release: %v", err)
	}
	memberApps, err = service.ListCatalog(ctx, member)
	if err != nil {
		t.Fatalf("member catalog during DEV: %v", err)
	}
	if got := appVersion(memberApps, appID); got != "0.0.1" {
		t.Fatalf("member should stay on LIVE 0.0.1 during DEV, got %q", got)
	}
	adminApps, err = service.ListCatalog(ctx, admin)
	if err != nil {
		t.Fatalf("admin catalog during DEV: %v", err)
	}
	if got := appVersion(adminApps, appID); got != "0.0.2" {
		t.Fatalf("admin should see latest DEV 0.0.2, got %q", got)
	}

	if err := service.UpdateRelease(ctx, "user-admin", appID, "0.0.2", "all", 100, "published"); err != nil {
		t.Fatalf("promote DEV to LIVE: %v", err)
	}
	memberApps, err = service.ListCatalog(ctx, member)
	if err != nil {
		t.Fatalf("member catalog after LIVE promotion: %v", err)
	}
	if got := appVersion(memberApps, appID); got != "0.0.2" {
		t.Fatalf("member should see promoted LIVE 0.0.2, got %q", got)
	}
	var retiredVisibility string
	if err := pool.QueryRow(ctx, `SELECT visibility FROM app_releases WHERE app_id = $1 AND version = $2`, appID, version).Scan(&retiredVisibility); err != nil {
		t.Fatalf("read retired release: %v", err)
	}
	if retiredVisibility != "admin" {
		t.Fatalf("previous LIVE release should be retired to DEV, got %q", retiredVisibility)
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

func appVersion(apps []CatalogApp, id string) string {
	for _, app := range apps {
		if app.ID == id {
			return app.Version
		}
	}
	return ""
}

func writeCatalogApp(t *testing.T, appID, version string) string {
	t.Helper()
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
	return source
}

func TestAssetBaseUsesRevision(t *testing.T) {
	service := &Service{appOrigin: "https://apps.example"}
	got := service.assetBase(filepath.Join("demo", "1.0.0", "abc"))
	want := "https://apps.example/app-assets/" + AssetRevision + "/demo/1.0.0/abc/"
	if got != want {
		t.Fatalf("assetBase = %q, want %q", got, want)
	}
}
