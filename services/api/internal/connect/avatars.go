package connect

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	_ "image/png"
	"io"
	"os"
	"path/filepath"
	"time"

	"forgedesktop/api/internal/auth"

	"github.com/jackc/pgx/v5"
)

const maxAvatarBytes = 2 << 20

type AvatarFile struct {
	Path        string
	ContentType string
	ETag        string
}

func (s *Service) UploadAvatar(ctx context.Context, session auth.Session, reader io.Reader) (Profile, error) {
	if err := requireVerified(session); err != nil {
		return Profile{}, err
	}
	if !s.allow(ctx, "connect.avatar.upload", session.UserID, 5, 24*time.Hour) {
		return Profile{}, ErrRateLimited
	}
	if s.mediaDir == "" {
		return Profile{}, fmt.Errorf("connect media directory is not configured")
	}
	body, err := io.ReadAll(io.LimitReader(reader, maxAvatarBytes+1))
	if err != nil {
		return Profile{}, fmt.Errorf("read avatar: %w", err)
	}
	if len(body) == 0 || len(body) > maxAvatarBytes {
		return Profile{}, ErrInvalid
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(body))
	if err != nil || (format != "jpeg" && format != "png") {
		return Profile{}, ErrInvalid
	}
	if config.Width < 32 || config.Height < 32 || config.Width > 4096 || config.Height > 4096 {
		return Profile{}, ErrInvalid
	}
	src, _, err := image.Decode(bytes.NewReader(body))
	if err != nil {
		return Profile{}, ErrInvalid
	}
	dst := squareAvatar(src)
	var encoded bytes.Buffer
	if err := jpeg.Encode(&encoded, dst, &jpeg.Options{Quality: 88}); err != nil {
		return Profile{}, fmt.Errorf("encode avatar: %w", err)
	}
	sum := sha256.Sum256(encoded.Bytes())
	hash := hex.EncodeToString(sum[:])
	relative := filepath.Join("connect", "avatars", hash+".jpg")
	absolute := filepath.Join(s.mediaDir, relative)
	if err := os.MkdirAll(filepath.Dir(absolute), 0o750); err != nil {
		return Profile{}, fmt.Errorf("create avatar directory: %w", err)
	}
	if _, err := os.Stat(absolute); errors.Is(err, os.ErrNotExist) {
		temp := absolute + ".tmp"
		if err := os.WriteFile(temp, encoded.Bytes(), 0o640); err != nil {
			return Profile{}, fmt.Errorf("write avatar: %w", err)
		}
		if err := os.Rename(temp, absolute); err != nil {
			_ = os.Remove(temp)
			return Profile{}, fmt.Errorf("install avatar: %w", err)
		}
	}
	if err := s.ensureProfile(ctx, session.UserID); err != nil {
		return Profile{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Profile{}, fmt.Errorf("begin avatar update: %w", err)
	}
	defer tx.Rollback(ctx)
	var mediaID string
	if err := tx.QueryRow(ctx, `
		INSERT INTO connect_avatar_media (user_id, content_hash, path, content_type, bytes, width, height)
		VALUES ($1::uuid, $2, $3, 'image/jpeg', $4, 256, 256)
		RETURNING id::text
	`, session.UserID, hash, filepath.ToSlash(relative), encoded.Len()).Scan(&mediaID); err != nil {
		return Profile{}, fmt.Errorf("record avatar media: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE connect_profiles SET avatar_media_id = $2::uuid, updated_at = now()
		WHERE user_id = $1::uuid
	`, session.UserID, mediaID); err != nil {
		return Profile{}, fmt.Errorf("attach avatar: %w", err)
	}
	if _, err := s.insertEvent(ctx, tx, "profile.updated", "user", session.UserID, "profile", session.UserID, map[string]any{}); err != nil {
		return Profile{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Profile{}, fmt.Errorf("commit avatar update: %w", err)
	}
	_, _ = s.PublishActivity(ctx, session, ActivityInput{Kind: "profile.updated", SubjectKey: "profile"})
	return s.profileFor(ctx, session.UserID)
}

func squareAvatar(src image.Image) *image.RGBA {
	bounds := src.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	side := width
	if height < side {
		side = height
	}
	x0 := bounds.Min.X + (width-side)/2
	y0 := bounds.Min.Y + (height-side)/2
	dst := image.NewRGBA(image.Rect(0, 0, 256, 256))
	for y := 0; y < 256; y++ {
		sy := y0 + y*side/256
		for x := 0; x < 256; x++ {
			sx := x0 + x*side/256
			r, g, b, a := src.At(sx, sy).RGBA()
			dst.SetRGBA(x, y, color.RGBA{R: uint8(r >> 8), G: uint8(g >> 8), B: uint8(b >> 8), A: uint8(a >> 8)})
		}
	}
	return dst
}

func (s *Service) AvatarFile(ctx context.Context, userID string) (AvatarFile, error) {
	if !validUUID(userID) {
		return AvatarFile{}, ErrNotFound
	}
	var relative, hash string
	err := s.pool.QueryRow(ctx, `
		SELECT m.path, m.content_hash
		FROM connect_profiles p
		JOIN connect_avatar_media m ON m.id = p.avatar_media_id
		WHERE p.user_id = $1::uuid
	`, userID).Scan(&relative, &hash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return AvatarFile{}, ErrNotFound
		}
		return AvatarFile{}, fmt.Errorf("read avatar media: %w", err)
	}
	return AvatarFile{
		Path:        filepath.Join(s.mediaDir, filepath.FromSlash(relative)),
		ContentType: "image/jpeg",
		ETag:        `"` + hash + `"`,
	}, nil
}

func avatarCacheControl() string {
	return "private, max-age=300, must-revalidate"
}

func (s *Service) DeleteAvatar(ctx context.Context, session auth.Session) (Profile, error) {
	if err := requireVerified(session); err != nil {
		return Profile{}, err
	}
	if err := s.ensureProfile(ctx, session.UserID); err != nil {
		return Profile{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Profile{}, fmt.Errorf("begin avatar removal: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `
		UPDATE connect_profiles SET avatar_media_id = NULL, updated_at = now()
		WHERE user_id = $1::uuid
	`, session.UserID); err != nil {
		return Profile{}, fmt.Errorf("remove avatar: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Profile{}, fmt.Errorf("commit avatar removal: %w", err)
	}
	_, _ = s.PublishActivity(ctx, session, ActivityInput{Kind: "profile.updated", SubjectKey: "profile"})
	return s.profileFor(ctx, session.UserID)
}
