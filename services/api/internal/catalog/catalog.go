package catalog

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"forgedesktop/api/internal/auth"
	"forgedesktop/api/internal/changelog"
)

var (
	ErrAppNotFound     = errors.New("app not found")
	ErrReleaseNotFound = errors.New("app release not found")
	ErrInvalidApp      = errors.New("invalid app bundle")
	ErrReservedApp     = errors.New("app id is reserved")
)

// AssetRevision invalidates browser-cached app frames when response headers or
// the embedding contract change without changing the bundle contents.
const AssetRevision = "_v2"

var safeID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{1,80}$`)

var reservedIDs = map[string]bool{
	"welcome":    true,
	"console":    true,
	"admin":      true,
	"settings":   true,
	"rtltest":    true,
	"hackrftest": true,
}

var AppCategories = map[string]bool{
	"receive":     true,
	"transmit":    true,
	"decode":      true,
	"control":     true,
	"track":       true,
	"social":      true,
	"utilities":   true,
	"diagnostics": true,
	"system":      true,
}

func ValidCategory(category string) bool {
	return AppCategories[category]
}

type WindowHints struct {
	DefaultWidth   int    `json:"defaultWidth"`
	DefaultHeight  int    `json:"defaultHeight"`
	MinWidth       int    `json:"minWidth"`
	MinHeight      int    `json:"minHeight"`
	Resizable      bool   `json:"resizable"`
	PreferredMode  string `json:"preferredMode"`
	SingleInstance bool   `json:"singleInstance"`
}

type Credit struct {
	Name    string `json:"name"`
	License string `json:"license,omitempty"`
	URL     string `json:"url,omitempty"`
}

type Manifest struct {
	SchemaVersion int         `json:"schemaVersion"`
	ID            string      `json:"id"`
	Name          string      `json:"name"`
	Version       string      `json:"version"`
	Entry         string      `json:"entry"`
	Icon          string      `json:"icon"`
	Accent        string      `json:"accent"`
	Summary       string      `json:"summary"`
	Category      string      `json:"category"`
	License       string      `json:"license,omitempty"`
	Copyright     string      `json:"copyright,omitempty"`
	SourceURL     string      `json:"sourceUrl,omitempty"`
	Credits       []Credit    `json:"credits,omitempty"`
	Capabilities  []string    `json:"capabilities"`
	Window        WindowHints `json:"window"`
}

type CatalogApp struct {
	ID             string      `json:"id"`
	Name           string      `json:"name"`
	Summary        string      `json:"summary"`
	Icon           string      `json:"icon"`
	Accent         string      `json:"accent"`
	Category       string      `json:"category"`
	Version        string      `json:"version"`
	Capabilities   []string    `json:"capabilities"`
	Entry          string      `json:"entry"`
	AssetBase      string      `json:"assetBase"`
	Premium        bool        `json:"premium"`
	Visibility     string      `json:"visibility"`
	RolloutPercent int         `json:"rolloutPercent"`
	License        string      `json:"license,omitempty"`
	Copyright      string      `json:"copyright,omitempty"`
	SourceURL      string      `json:"sourceUrl,omitempty"`
	Credits        []Credit    `json:"credits,omitempty"`
	Window         WindowHints `json:"window"`
	BundlePath     string      `json:"-"`
}

type Release struct {
	Version        string    `json:"version"`
	Visibility     string    `json:"visibility"`
	RolloutPercent int       `json:"rolloutPercent"`
	Status         string    `json:"status"`
	PublishedAt    time.Time `json:"publishedAt"`
}

type AdminApp struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	Summary      string    `json:"summary"`
	Icon         string    `json:"icon"`
	Accent       string    `json:"accent"`
	Enabled      bool      `json:"enabled"`
	Premium      bool      `json:"premium"`
	Category     string    `json:"category"`
	Capabilities []string  `json:"capabilities"`
	Releases     []Release `json:"releases"`
}

type AppUsage struct {
	AppID       string    `json:"appId"`
	LaunchCount int64     `json:"launchCount"`
	LastUsedAt  time.Time `json:"lastUsedAt"`
}

type Service struct {
	pool      *pgxpool.Pool
	appsDir   string
	appOrigin string
	changelog *changelog.Service
}

func (s *Service) SetChangelog(service *changelog.Service) {
	s.changelog = service
}

func New(pool *pgxpool.Pool, appsDir, appOrigin string) *Service {
	return &Service{
		pool:      pool,
		appsDir:   appsDir,
		appOrigin: strings.TrimRight(appOrigin, "/"),
	}
}

func (s *Service) AppsDir() string {
	return s.appsDir
}

func (s *Service) Publish(ctx context.Context, sourceDir, visibility string, rollout int) (Manifest, error) {
	if visibility == "" {
		visibility = "admin"
	}
	if visibility != "admin" && visibility != "all" {
		return Manifest{}, fmt.Errorf("%w: visibility must be admin or all", ErrInvalidApp)
	}
	if rollout < 0 || rollout > 100 {
		return Manifest{}, fmt.Errorf("%w: rollout must be between 0 and 100", ErrInvalidApp)
	}

	manifestPath := filepath.Join(sourceDir, "forge.app.json")
	raw, err := os.ReadFile(manifestPath)
	if err != nil {
		return Manifest{}, fmt.Errorf("%w: read manifest: %v", ErrInvalidApp, err)
	}
	var manifest Manifest
	if err := json.Unmarshal(raw, &manifest); err != nil {
		return Manifest{}, fmt.Errorf("%w: parse manifest: %v", ErrInvalidApp, err)
	}
	if err := validateManifest(sourceDir, manifest); err != nil {
		return Manifest{}, err
	}
	if reservedIDs[manifest.ID] {
		return Manifest{}, ErrReservedApp
	}
	if manifest.SchemaVersion == 0 {
		manifest.SchemaVersion = 1
	}
	if manifest.Icon == "" {
		manifest.Icon = "package"
	}
	if manifest.Accent == "" {
		manifest.Accent = "var(--forge-cyan)"
	}
	if manifest.Category == "" {
		manifest.Category = "utilities"
	}
	if !ValidCategory(manifest.Category) {
		return Manifest{}, fmt.Errorf("%w: invalid app category", ErrInvalidApp)
	}
	if manifest.Window.DefaultWidth == 0 {
		manifest.Window = WindowHints{
			DefaultWidth:   760,
			DefaultHeight:  520,
			MinWidth:       420,
			MinHeight:      280,
			Resizable:      true,
			PreferredMode:  "tile",
			SingleInstance: true,
		}
	}

	hash, err := bundleHash(sourceDir)
	if err != nil {
		return Manifest{}, err
	}
	bundlePath := filepath.Join(manifest.ID, manifest.Version, hash)
	destination := filepath.Join(s.appsDir, bundlePath)
	if _, err := os.Stat(destination); errors.Is(err, fs.ErrNotExist) {
		if err := copyBundle(sourceDir, destination); err != nil {
			return Manifest{}, err
		}
	} else if err != nil {
		return Manifest{}, fmt.Errorf("check app bundle: %w", err)
	}

	manifestJSON, err := json.Marshal(manifest)
	if err != nil {
		return Manifest{}, fmt.Errorf("encode manifest: %w", err)
	}
	newPublicApp := false
	if visibility == "all" && rollout == 100 {
		if err := s.pool.QueryRow(ctx, `
			SELECT NOT EXISTS (
				SELECT 1 FROM app_releases
				WHERE app_id = $1 AND visibility = 'all' AND status = 'published'
			)
		`, manifest.ID).Scan(&newPublicApp); err != nil {
			return Manifest{}, fmt.Errorf("check public app history: %w", err)
		}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Manifest{}, fmt.Errorf("begin publish: %w", err)
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `
		INSERT INTO apps (id, name, summary, icon, accent, category)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (id) DO UPDATE SET
			name = EXCLUDED.name,
			summary = EXCLUDED.summary,
			icon = EXCLUDED.icon,
			accent = EXCLUDED.accent,
			updated_at = now()
	`, manifest.ID, manifest.Name, manifest.Summary, manifest.Icon, manifest.Accent, manifest.Category); err != nil {
		return Manifest{}, fmt.Errorf("upsert app: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO app_releases
			(app_id, version, manifest, bundle_path, bundle_sha256, visibility, rollout_percent, status, published_at)
		VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, 'published', now())
		ON CONFLICT (app_id, version) DO UPDATE SET
			manifest = EXCLUDED.manifest,
			bundle_path = EXCLUDED.bundle_path,
			bundle_sha256 = EXCLUDED.bundle_sha256,
			visibility = EXCLUDED.visibility,
			rollout_percent = EXCLUDED.rollout_percent,
			status = 'published',
			published_at = now()
	`, manifest.ID, manifest.Version, string(manifestJSON), bundlePath, hash, visibility, rollout); err != nil {
		return Manifest{}, fmt.Errorf("publish release: %w", err)
	}
	if visibility == "all" {
		if _, err := tx.Exec(ctx, `
			UPDATE app_releases
			SET visibility = 'admin', rollout_percent = 0
			WHERE app_id = $1 AND version <> $2 AND visibility = 'all'
		`, manifest.ID, manifest.Version); err != nil {
			return Manifest{}, fmt.Errorf("retire previous live release: %w", err)
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_log (action, subject) VALUES ('app.publish', $1)`, manifest.ID+"@"+manifest.Version); err != nil {
		return Manifest{}, fmt.Errorf("record publish audit: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Manifest{}, fmt.Errorf("commit publish: %w", err)
	}
	if visibility == "all" && rollout == 100 && s.changelog != nil {
		if err := s.changelog.RecordPublicAppRelease(ctx, manifest.ID, manifest.Version, newPublicApp); err != nil {
			slog.Warn("record public app changelog failed", "app_id", manifest.ID, "version", manifest.Version, "error", err)
		}
	}
	return manifest, nil
}

func (s *Service) ListCatalog(ctx context.Context, session auth.Session) ([]CatalogApp, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT a.id, a.name, a.summary, a.icon, a.accent, a.premium, a.category,
		       r.version, r.manifest, r.bundle_path, r.visibility, r.rollout_percent
		FROM apps a
		JOIN app_releases r ON r.app_id = a.id
		WHERE a.enabled = true AND r.status = 'published'
		ORDER BY a.id, r.published_at DESC
	`)
	if err != nil {
		return nil, fmt.Errorf("list catalog: %w", err)
	}
	defer rows.Close()

	seen := make(map[string]bool)
	apps := make([]CatalogApp, 0)
	for rows.Next() {
		var app CatalogApp
		var manifestJSON []byte
		var bundlePath string
		if err := rows.Scan(
			&app.ID, &app.Name, &app.Summary, &app.Icon, &app.Accent, &app.Premium, &app.Category,
			&app.Version, &manifestJSON, &bundlePath, &app.Visibility, &app.RolloutPercent,
		); err != nil {
			return nil, fmt.Errorf("scan catalog: %w", err)
		}
		if seen[app.ID] {
			continue
		}
		if session.Role != "admin" {
			if app.Visibility != "all" || !rolloutIncludes(session, app.ID, app.RolloutPercent) {
				continue
			}
		}
		var manifest Manifest
		if err := json.Unmarshal(manifestJSON, &manifest); err != nil {
			return nil, fmt.Errorf("parse release manifest: %w", err)
		}
		app.Name = manifest.Name
		app.Icon = manifest.Icon
		app.Accent = manifest.Accent
		app.Summary = manifest.Summary
		if app.Name == "" {
			app.Name = app.ID
		}
		app.Entry = manifest.Entry
		app.Capabilities = manifest.Capabilities
		app.License = manifest.License
		app.Copyright = manifest.Copyright
		app.SourceURL = manifest.SourceURL
		app.Credits = manifest.Credits
		app.Window = manifest.Window
		app.AssetBase = s.assetBase(bundlePath)
		app.BundlePath = bundlePath
		seen[app.ID] = true
		apps = append(apps, app)
	}
	return apps, rows.Err()
}

func (s *Service) ListAdmin(ctx context.Context) ([]AdminApp, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT a.id, a.name, a.summary, a.icon, a.accent, a.enabled, a.premium, a.category,
		       r.version, r.visibility, r.rollout_percent, r.status, r.published_at, r.manifest
		FROM apps a
		LEFT JOIN app_releases r ON r.app_id = a.id
		ORDER BY a.id, r.published_at DESC
	`)
	if err != nil {
		return nil, fmt.Errorf("list admin apps: %w", err)
	}
	defer rows.Close()
	order := make([]string, 0)
	byID := make(map[string]*AdminApp)
	for rows.Next() {
		var app AdminApp
		var version, visibility, status *string
		var rollout *int
		var publishedAt *time.Time
		var manifestJSON []byte
		if err := rows.Scan(&app.ID, &app.Name, &app.Summary, &app.Icon, &app.Accent, &app.Enabled, &app.Premium, &app.Category,
			&version, &visibility, &rollout, &status, &publishedAt, &manifestJSON); err != nil {
			return nil, fmt.Errorf("scan admin app: %w", err)
		}
		existing, ok := byID[app.ID]
		if !ok {
			app.Releases = make([]Release, 0)
			app.Capabilities = make([]string, 0)
			if len(manifestJSON) > 0 {
				var manifest Manifest
				if json.Unmarshal(manifestJSON, &manifest) == nil {
					app.Capabilities = manifest.Capabilities
				}
			}
			byID[app.ID] = &app
			order = append(order, app.ID)
			existing = &app
		}
		if version != nil {
			release := Release{Version: *version}
			if visibility != nil {
				release.Visibility = *visibility
			}
			if rollout != nil {
				release.RolloutPercent = *rollout
			}
			if status != nil {
				release.Status = *status
			}
			if publishedAt != nil {
				release.PublishedAt = *publishedAt
			}
			existing.Releases = append(existing.Releases, release)
		}
	}
	apps := make([]AdminApp, 0, len(order))
	for _, id := range order {
		apps = append(apps, *byID[id])
	}
	return apps, rows.Err()
}

func (s *Service) UpdateRelease(ctx context.Context, actorID, appID, version, visibility string, rollout int, status string) error {
	if visibility != "admin" && visibility != "all" {
		return ErrInvalidApp
	}
	if rollout < 0 || rollout > 100 {
		return ErrInvalidApp
	}
	if status != "published" && status != "disabled" {
		return ErrInvalidApp
	}
	newPublicApp := false
	if visibility == "all" && rollout == 100 && status == "published" {
		if err := s.pool.QueryRow(ctx, `
			SELECT NOT EXISTS (
				SELECT 1 FROM app_releases
				WHERE app_id = $1 AND version <> $2 AND visibility = 'all' AND status = 'published'
			)
		`, appID, version).Scan(&newPublicApp); err != nil {
			return fmt.Errorf("check public app history: %w", err)
		}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin release update: %w", err)
	}
	defer tx.Rollback(ctx)

	if visibility == "all" && status == "published" {
		if _, err := tx.Exec(ctx, `
			UPDATE app_releases
			SET visibility = 'admin', rollout_percent = 0
			WHERE app_id = $1 AND version <> $2 AND visibility = 'all'
		`, appID, version); err != nil {
			return fmt.Errorf("retire previous live release: %w", err)
		}
	}
	tag, err := tx.Exec(ctx, `
		UPDATE app_releases
		SET visibility = $1, rollout_percent = $2, status = $3
		WHERE app_id = $4 AND version = $5
	`, visibility, rollout, status, appID, version)
	if err != nil {
		return fmt.Errorf("update app release: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrReleaseNotFound
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit release update: %w", err)
	}
	_, _ = s.pool.Exec(ctx, `INSERT INTO audit_log (actor_user_id, action, subject) VALUES (NULLIF($1, '')::uuid, 'admin.app.release', $2)`, actorID, appID+"@"+version)
	if visibility == "all" && rollout == 100 && status == "published" && s.changelog != nil {
		if err := s.changelog.RecordPublicAppRelease(ctx, appID, version, newPublicApp); err != nil {
			slog.Warn("record public app changelog failed", "app_id", appID, "version", version, "error", err)
		}
	}
	return nil
}

func (s *Service) SetAppPremium(ctx context.Context, actorID, appID string, premium bool) error {
	tag, err := s.pool.Exec(ctx, `UPDATE apps SET premium = $1, updated_at = now() WHERE id = $2`, premium, appID)
	if err != nil {
		return fmt.Errorf("update app premium: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrAppNotFound
	}
	_, _ = s.pool.Exec(ctx, `INSERT INTO audit_log (actor_user_id, action, subject) VALUES (NULLIF($1, '')::uuid, 'admin.app.premium', $2)`, actorID, appID)
	return nil
}

func (s *Service) RecordAppUsage(ctx context.Context, userID, appID string) error {
	if !safeID.MatchString(appID) {
		return ErrInvalidApp
	}
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO app_usage (user_id, app_id, launch_count, last_used_at)
		VALUES ($1::uuid, $2, 1, now())
		ON CONFLICT (user_id, app_id) DO UPDATE
		SET launch_count = app_usage.launch_count + 1,
		    last_used_at = now()
	`, userID, appID); err != nil {
		return fmt.Errorf("record app usage: %w", err)
	}
	return nil
}

func (s *Service) TopAppUsage(ctx context.Context, userID string, limit int) ([]AppUsage, error) {
	if limit <= 0 {
		limit = 10
	}
	if limit > 50 {
		limit = 50
	}
	rows, err := s.pool.Query(ctx, `
		SELECT app_id, launch_count, last_used_at
		FROM app_usage
		WHERE user_id = $1::uuid
		ORDER BY launch_count DESC, last_used_at DESC
		LIMIT $2
	`, userID, limit)
	if err != nil {
		return nil, fmt.Errorf("top app usage: %w", err)
	}
	defer rows.Close()
	usage := make([]AppUsage, 0)
	for rows.Next() {
		var item AppUsage
		if err := rows.Scan(&item.AppID, &item.LaunchCount, &item.LastUsedAt); err != nil {
			return nil, fmt.Errorf("scan app usage: %w", err)
		}
		usage = append(usage, item)
	}
	return usage, rows.Err()
}

func (s *Service) SetAppCategory(ctx context.Context, actorID, appID, category string) error {
	if !ValidCategory(category) {
		return ErrInvalidApp
	}
	tag, err := s.pool.Exec(ctx, `UPDATE apps SET category = $1, updated_at = now() WHERE id = $2`, category, appID)
	if err != nil {
		return fmt.Errorf("update app category: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrAppNotFound
	}
	_, _ = s.pool.Exec(ctx, `INSERT INTO audit_log (actor_user_id, action, subject) VALUES (NULLIF($1, '')::uuid, 'admin.app.category', $2)`, actorID, appID)
	return nil
}

func (s *Service) AppPremium(ctx context.Context, appID string) (bool, error) {
	var premium bool
	err := s.pool.QueryRow(ctx, `SELECT premium FROM apps WHERE id = $1 AND enabled = true`, appID).Scan(&premium)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return false, ErrAppNotFound
		}
		return false, fmt.Errorf("read app premium: %w", err)
	}
	return premium, nil
}

func (s *Service) SetAppEnabled(ctx context.Context, actorID, appID string, enabled bool) error {
	tag, err := s.pool.Exec(ctx, `UPDATE apps SET enabled = $1, updated_at = now() WHERE id = $2`, enabled, appID)
	if err != nil {
		return fmt.Errorf("update app: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrAppNotFound
	}
	_, _ = s.pool.Exec(ctx, `INSERT INTO audit_log (actor_user_id, action, subject) VALUES (NULLIF($1, '')::uuid, 'admin.app.enabled', $2)`, actorID, appID)
	return nil
}

func (s *Service) assetBase(bundlePath string) string {
	return s.appOrigin + "/app-assets/" + AssetRevision + "/" + strings.ReplaceAll(bundlePath, string(filepath.Separator), "/") + "/"
}

func validateManifest(sourceDir string, manifest Manifest) error {
	if !safeID.MatchString(manifest.ID) {
		return fmt.Errorf("%w: invalid app id", ErrInvalidApp)
	}
	if !safeID.MatchString(manifest.Version) {
		return fmt.Errorf("%w: invalid version", ErrInvalidApp)
	}
	if strings.TrimSpace(manifest.Name) == "" {
		return fmt.Errorf("%w: name is required", ErrInvalidApp)
	}
	entry := filepath.Clean(manifest.Entry)
	if entry == "." || strings.HasPrefix(entry, "..") || filepath.IsAbs(entry) {
		return fmt.Errorf("%w: invalid entry", ErrInvalidApp)
	}
	if _, err := os.Stat(filepath.Join(sourceDir, entry)); err != nil {
		return fmt.Errorf("%w: entry file is missing", ErrInvalidApp)
	}
	if len(manifest.Credits) > 0 {
		noticeFound := false
		for _, name := range []string{"NOTICE.md", "THIRD_PARTY_NOTICES.md", "NOTICE"} {
			if _, err := os.Stat(filepath.Join(sourceDir, name)); err == nil {
				noticeFound = true
				break
			}
		}
		if !noticeFound {
			return fmt.Errorf("%w: credits require a NOTICE.md, THIRD_PARTY_NOTICES.md, or NOTICE file", ErrInvalidApp)
		}
	}
	return nil
}

func bundleHash(sourceDir string) (string, error) {
	var files []string
	err := filepath.WalkDir(sourceDir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		relative, err := filepath.Rel(sourceDir, path)
		if err != nil {
			return err
		}
		files = append(files, relative)
		return nil
	})
	if err != nil {
		return "", fmt.Errorf("walk bundle: %w", err)
	}
	sort.Strings(files)
	hash := sha256.New()
	for _, file := range files {
		hash.Write([]byte(file))
		hash.Write([]byte{0})
		body, err := os.ReadFile(filepath.Join(sourceDir, file))
		if err != nil {
			return "", fmt.Errorf("read %s: %w", file, err)
		}
		hash.Write(body)
		hash.Write([]byte{0})
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

func copyBundle(sourceDir, destination string) error {
	if err := os.MkdirAll(filepath.Dir(destination), 0o755); err != nil {
		return fmt.Errorf("create apps dir: %w", err)
	}
	temp := destination + ".tmp-" + fmt.Sprint(time.Now().UnixNano())
	if err := os.MkdirAll(temp, 0o755); err != nil {
		return fmt.Errorf("create temp bundle: %w", err)
	}
	defer os.RemoveAll(temp)
	err := filepath.WalkDir(sourceDir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		relative, err := filepath.Rel(sourceDir, path)
		if err != nil {
			return err
		}
		target := filepath.Join(temp, relative)
		if entry.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		source, err := os.Open(path)
		if err != nil {
			return err
		}
		defer source.Close()
		destinationFile, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			return err
		}
		defer destinationFile.Close()
		_, err = io.Copy(destinationFile, source)
		return err
	})
	if err != nil {
		return fmt.Errorf("copy bundle: %w", err)
	}
	if err := os.Rename(temp, destination); err != nil {
		return fmt.Errorf("activate bundle: %w", err)
	}
	return nil
}

func rolloutIncludes(session auth.Session, appID string, percent int) bool {
	if percent >= 100 {
		return true
	}
	if percent <= 0 {
		return false
	}
	key := session.UserID
	if key == "" {
		key = session.ID
	}
	hash := fnv.New32a()
	_, _ = hash.Write([]byte(key + ":" + appID))
	return int(hash.Sum32()%100) < percent
}

func scanRelease(row pgx.Row) (Release, error) {
	var release Release
	err := row.Scan(&release.Version, &release.Visibility, &release.RolloutPercent, &release.Status, &release.PublishedAt)
	return release, err
}
