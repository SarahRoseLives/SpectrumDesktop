package customization

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	_ "image/png"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"forgedesktop/api/internal/desktop"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	xdraw "golang.org/x/image/draw"
)

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

const (
	MaxUploadBytes = 10 * 1024 * 1024
	MaxPresetCount = 20
)

var (
	ErrInvalid         = errors.New("invalid customization request")
	ErrTooLarge        = errors.New("background is too large")
	ErrNotFound        = errors.New("customization resource not found")
	ErrRateLimited     = errors.New("customization rate limit reached")
	ErrPresetLimit     = errors.New("workspace preset limit reached")
	ErrPresetDuplicate = errors.New("workspace preset name already exists")
)

type Background struct {
	ContentHash string    `json:"contentHash"`
	Path        string    `json:"-"`
	ContentType string    `json:"contentType"`
	Bytes       int       `json:"bytes"`
	Width       int       `json:"width"`
	Height      int       `json:"height"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type PresetSummary struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type Preset struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Layout    json.RawMessage `json:"layout"`
	CreatedAt time.Time       `json:"createdAt"`
	UpdatedAt time.Time       `json:"updatedAt"`
}

type Service struct {
	pool     *pgxpool.Pool
	mediaDir string
	now      func() time.Time
}

func New(pool *pgxpool.Pool, mediaDir string) *Service {
	return &Service{pool: pool, mediaDir: mediaDir, now: time.Now}
}

func (s *Service) SaveBackground(ctx context.Context, userID string, input io.Reader) (Background, error) {
	if s.mediaDir == "" {
		return Background{}, fmt.Errorf("media directory is not configured")
	}
	raw, err := io.ReadAll(io.LimitReader(input, MaxUploadBytes+1))
	if err != nil {
		return Background{}, fmt.Errorf("read background: %w", err)
	}
	if len(raw) == 0 || len(raw) > MaxUploadBytes {
		return Background{}, ErrTooLarge
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || (format != "jpeg" && format != "png") {
		return Background{}, ErrInvalid
	}
	if config.Width < 1 || config.Height < 1 || config.Width > 4096 || config.Height > 4096 {
		return Background{}, ErrInvalid
	}
	src, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return Background{}, ErrInvalid
	}
	if !s.allow(ctx, "customization.background", userID, 5, 24*time.Hour) {
		return Background{}, ErrRateLimited
	}
	dst := resize(src)
	var encoded bytes.Buffer
	encoded.Grow(512 * 1024)
	if err := jpeg.Encode(&encoded, dst, &jpeg.Options{Quality: 88}); err != nil {
		return Background{}, fmt.Errorf("encode background: %w", err)
	}
	body := encoded.Bytes()
	sum := sha256.Sum256(body)
	hash := hex.EncodeToString(sum[:])
	relative := filepath.ToSlash(filepath.Join("backgrounds", userID, hash+".jpg"))
	absolute := filepath.Join(s.mediaDir, filepath.FromSlash(relative))
	if err := os.MkdirAll(filepath.Dir(absolute), 0o750); err != nil {
		return Background{}, fmt.Errorf("create background directory: %w", err)
	}
	temp, err := os.CreateTemp(filepath.Dir(absolute), ".background-*")
	if err != nil {
		return Background{}, fmt.Errorf("create temporary background: %w", err)
	}
	tempName := temp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tempName)
		}
	}()
	if _, err := temp.Write(body); err != nil {
		_ = temp.Close()
		return Background{}, fmt.Errorf("write background: %w", err)
	}
	if err := temp.Sync(); err != nil {
		_ = temp.Close()
		return Background{}, fmt.Errorf("sync background: %w", err)
	}
	if err := temp.Close(); err != nil {
		return Background{}, fmt.Errorf("close background: %w", err)
	}
	if err := os.Chmod(tempName, 0o640); err != nil {
		return Background{}, fmt.Errorf("chmod background: %w", err)
	}
	var oldPath string
	_ = s.pool.QueryRow(ctx, `SELECT path FROM account_backgrounds WHERE user_id = $1::uuid`, userID).Scan(&oldPath)
	if err := os.Rename(tempName, absolute); err != nil {
		return Background{}, fmt.Errorf("install background: %w", err)
	}
	cleanup = false
	var bg Background
	err = s.pool.QueryRow(ctx, `
		INSERT INTO account_backgrounds (user_id, content_hash, path, content_type, bytes, width, height, updated_at)
		VALUES ($1::uuid, $2, $3, 'image/jpeg', $4, $5, $6, now())
		ON CONFLICT (user_id) DO UPDATE
		SET content_hash = EXCLUDED.content_hash,
		    path = EXCLUDED.path,
		    content_type = EXCLUDED.content_type,
		    bytes = EXCLUDED.bytes,
		    width = EXCLUDED.width,
		    height = EXCLUDED.height,
		    updated_at = now()
		RETURNING content_hash, path, content_type, bytes, width, height, updated_at
	`, userID, hash, relative, len(body), dst.Bounds().Dx(), dst.Bounds().Dy()).Scan(
		&bg.ContentHash, &bg.Path, &bg.ContentType, &bg.Bytes, &bg.Width, &bg.Height, &bg.UpdatedAt,
	)
	if err != nil {
		_ = os.Remove(absolute)
		return Background{}, fmt.Errorf("save background: %w", err)
	}
	if oldPath != "" && oldPath != relative {
		_ = os.Remove(filepath.Join(s.mediaDir, filepath.FromSlash(oldPath)))
	}
	return bg, nil
}

func (s *Service) GetBackground(ctx context.Context, userID string) (Background, bool, error) {
	var bg Background
	err := s.pool.QueryRow(ctx, `
		SELECT content_hash, path, content_type, bytes, width, height, updated_at
		FROM account_backgrounds WHERE user_id = $1::uuid
	`, userID).Scan(&bg.ContentHash, &bg.Path, &bg.ContentType, &bg.Bytes, &bg.Width, &bg.Height, &bg.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Background{}, false, nil
		}
		return Background{}, false, fmt.Errorf("read background: %w", err)
	}
	return bg, true, nil
}

func (s *Service) DeleteBackground(ctx context.Context, userID string) (bool, error) {
	var path string
	err := s.pool.QueryRow(ctx, `DELETE FROM account_backgrounds WHERE user_id = $1::uuid RETURNING path`, userID).Scan(&path)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return false, nil
		}
		return false, fmt.Errorf("delete background: %w", err)
	}
	if s.mediaDir != "" && path != "" {
		_ = os.Remove(filepath.Join(s.mediaDir, filepath.FromSlash(path)))
	}
	return true, nil
}

func (s *Service) ListPresets(ctx context.Context, userID string) ([]PresetSummary, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id::text, name, updated_at
		FROM desktop_workspace_presets
		WHERE user_id = $1::uuid
		ORDER BY updated_at DESC, id DESC
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("list workspace presets: %w", err)
	}
	defer rows.Close()
	presets := make([]PresetSummary, 0)
	for rows.Next() {
		var preset PresetSummary
		if err := rows.Scan(&preset.ID, &preset.Name, &preset.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan workspace preset: %w", err)
		}
		presets = append(presets, preset)
	}
	return presets, rows.Err()
}

func (s *Service) GetPreset(ctx context.Context, userID, presetID string) (Preset, error) {
	if !uuidPattern.MatchString(presetID) {
		return Preset{}, ErrInvalid
	}
	var preset Preset
	var layout []byte
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, name, layout, created_at, updated_at
		FROM desktop_workspace_presets
		WHERE user_id = $1::uuid AND id = $2::uuid
	`, userID, presetID).Scan(&preset.ID, &preset.Name, &layout, &preset.CreatedAt, &preset.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Preset{}, ErrNotFound
		}
		return Preset{}, fmt.Errorf("read workspace preset: %w", err)
	}
	preset.Layout = json.RawMessage(layout)
	return preset, nil
}

func (s *Service) CreatePreset(ctx context.Context, userID, name string, layout json.RawMessage) (Preset, error) {
	name = cleanName(name)
	if name == "" || len(layout) == 0 {
		return Preset{}, ErrInvalid
	}
	if err := desktop.ValidateLayout(layout); err != nil {
		return Preset{}, ErrInvalid
	}
	var count int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM desktop_workspace_presets WHERE user_id = $1::uuid`, userID).Scan(&count); err != nil {
		return Preset{}, fmt.Errorf("count workspace presets: %w", err)
	}
	if count >= MaxPresetCount {
		return Preset{}, ErrPresetLimit
	}
	var preset Preset
	var raw []byte
	err := s.pool.QueryRow(ctx, `
		INSERT INTO desktop_workspace_presets (user_id, name, layout)
		VALUES ($1::uuid, $2, $3::jsonb)
		RETURNING id::text, name, layout, created_at, updated_at
	`, userID, name, string(layout)).Scan(&preset.ID, &preset.Name, &raw, &preset.CreatedAt, &preset.UpdatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return Preset{}, ErrPresetDuplicate
		}
		return Preset{}, fmt.Errorf("create workspace preset: %w", err)
	}
	preset.Layout = json.RawMessage(raw)
	return preset, nil
}

func (s *Service) DeletePreset(ctx context.Context, userID, presetID string) (bool, error) {
	if !uuidPattern.MatchString(presetID) {
		return false, ErrInvalid
	}
	result, err := s.pool.Exec(ctx, `
		DELETE FROM desktop_workspace_presets WHERE user_id = $1::uuid AND id = $2::uuid
	`, userID, presetID)
	if err != nil {
		return false, fmt.Errorf("delete workspace preset: %w", err)
	}
	return result.RowsAffected() > 0, nil
}

func resize(src image.Image) image.Image {
	width := src.Bounds().Dx()
	height := src.Bounds().Dy()
	scale := 1.0
	if width > 2560 {
		scale = 2560 / float64(width)
	}
	if float64(height)*scale > 1440 {
		scale = 1440 / float64(height)
	}
	dstWidth := int(float64(width) * scale)
	dstHeight := int(float64(height) * scale)
	if dstWidth < 1 {
		dstWidth = 1
	}
	if dstHeight < 1 {
		dstHeight = 1
	}
	if dstWidth == width && dstHeight == height {
		return src
	}
	dst := image.NewRGBA(image.Rect(0, 0, dstWidth, dstHeight))
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, src.Bounds(), xdraw.Over, nil)
	return dst
}

func cleanName(value string) string {
	value = strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, value))
	if utf8.RuneCountInString(value) > 40 {
		value = string([]rune(value)[:40])
	}
	return value
}

func (s *Service) allow(ctx context.Context, bucket, key string, limit int, window time.Duration) bool {
	sum := sha256.Sum256([]byte(key))
	windowStart := s.now().UTC().Truncate(window)
	var count int
	err := s.pool.QueryRow(ctx, `
		INSERT INTO rate_limits (bucket, window_start, count)
		VALUES ($1, $2, 1)
		ON CONFLICT (bucket, window_start)
		DO UPDATE SET count = rate_limits.count + 1
		RETURNING count
	`, bucket+":"+hex.EncodeToString(sum[:]), windowStart).Scan(&count)
	return err == nil && count <= limit
}
