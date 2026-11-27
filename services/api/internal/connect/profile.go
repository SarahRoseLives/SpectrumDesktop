package connect

import (
	"context"
	"errors"
	"fmt"

	"forgedesktop/api/internal/auth"

	"github.com/jackc/pgx/v5"
)

type Profile struct {
	UserID                 string `json:"userId"`
	Name                   string `json:"name"`
	Callsign               string `json:"callsign,omitempty"`
	Grid                   string `json:"grid,omitempty"`
	Bio                    string `json:"bio"`
	AvatarMediaID          string `json:"avatarMediaId,omitempty"`
	ShareAppActivity       bool   `json:"shareAppActivity"`
	ShareSatelliteActivity bool   `json:"shareSatelliteActivity"`
	ShareProfileActivity   bool   `json:"shareProfileActivity"`
	ShareGroupActivity     bool   `json:"shareGroupActivity"`
	EmailVerified          bool   `json:"emailVerified"`
}

type ProfileInput struct {
	Callsign               string `json:"callsign"`
	Grid                   string `json:"grid"`
	Bio                    string `json:"bio"`
	ShareAppActivity       bool   `json:"shareAppActivity"`
	ShareSatelliteActivity bool   `json:"shareSatelliteActivity"`
	ShareProfileActivity   bool   `json:"shareProfileActivity"`
	ShareGroupActivity     bool   `json:"shareGroupActivity"`
}

func (s *Service) ensureProfile(ctx context.Context, userID string) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO connect_profiles (user_id) VALUES ($1::uuid)
		ON CONFLICT (user_id) DO NOTHING
	`, userID)
	if err != nil {
		return fmt.Errorf("ensure connect profile: %w", err)
	}
	return nil
}

func (s *Service) hasProfile(ctx context.Context, userID string) (bool, error) {
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM connect_profiles WHERE user_id = $1::uuid)`, userID).Scan(&exists); err != nil {
		return false, fmt.Errorf("check connect profile: %w", err)
	}
	return exists, nil
}

func (s *Service) GetProfile(ctx context.Context, session auth.Session) (Profile, error) {
	if session.Mode != "account" || session.UserID == "" {
		return Profile{}, ErrForbidden
	}
	if err := s.ensureProfile(ctx, session.UserID); err != nil {
		return Profile{}, err
	}
	return s.profileFor(ctx, session.UserID)
}

func (s *Service) GetUserProfile(ctx context.Context, userID string) (Profile, error) {
	if !validUUID(userID) {
		return Profile{}, ErrNotFound
	}
	if err := s.ensureProfile(ctx, userID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Profile{}, ErrNotFound
		}
		return Profile{}, err
	}
	return s.profileFor(ctx, userID)
}

func (s *Service) profileFor(ctx context.Context, userID string) (Profile, error) {
	var profile Profile
	var callsign, grid, avatar *string
	err := s.pool.QueryRow(ctx, `
		SELECT u.id::text, u.name, p.callsign, p.grid, p.bio, p.avatar_media_id::text,
		       p.share_app_activity, p.share_satellite_activity,
		       p.share_profile_activity, p.share_group_activity,
		       u.email_verified_at IS NOT NULL
		FROM users u
		JOIN connect_profiles p ON p.user_id = u.id
		WHERE u.id = $1::uuid
	`, userID).Scan(
		&profile.UserID, &profile.Name, &callsign, &grid, &profile.Bio, &avatar,
		&profile.ShareAppActivity, &profile.ShareSatelliteActivity,
		&profile.ShareProfileActivity, &profile.ShareGroupActivity, &profile.EmailVerified,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Profile{}, ErrNotFound
		}
		return Profile{}, fmt.Errorf("read connect profile: %w", err)
	}
	if callsign != nil {
		profile.Callsign = *callsign
	}
	if grid != nil {
		profile.Grid = *grid
	}
	if avatar != nil {
		profile.AvatarMediaID = *avatar
	}
	return profile, nil
}

func (s *Service) UpdateProfile(ctx context.Context, session auth.Session, input ProfileInput) (Profile, error) {
	if err := requireVerified(session); err != nil {
		return Profile{}, err
	}
	callsign, normalized, err := normalizeCallsign(input.Callsign)
	if err != nil {
		return Profile{}, err
	}
	grid, err := normalizeGrid(input.Grid)
	if err != nil {
		return Profile{}, err
	}
	bio := cleanText(input.Bio, 280)
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO connect_profiles
			(user_id, callsign, callsign_normalized, grid, bio,
			 share_app_activity, share_satellite_activity,
			 share_profile_activity, share_group_activity, updated_at)
		VALUES ($1::uuid, NULLIF($2, ''), NULLIF($3, ''), NULLIF($4, ''), $5, $6, $7, $8, $9, now())
		ON CONFLICT (user_id) DO UPDATE
		SET callsign = EXCLUDED.callsign,
		    callsign_normalized = EXCLUDED.callsign_normalized,
		    grid = EXCLUDED.grid,
		    bio = EXCLUDED.bio,
		    share_app_activity = EXCLUDED.share_app_activity,
		    share_satellite_activity = EXCLUDED.share_satellite_activity,
		    share_profile_activity = EXCLUDED.share_profile_activity,
		    share_group_activity = EXCLUDED.share_group_activity,
		    updated_at = now()
	`, session.UserID, callsign, normalized, grid, bio,
		input.ShareAppActivity, input.ShareSatelliteActivity,
		input.ShareProfileActivity, input.ShareGroupActivity,
	); err != nil {
		if isUniqueViolation(err) {
			return Profile{}, ErrConflict
		}
		return Profile{}, fmt.Errorf("save connect profile: %w", err)
	}
	profile, err := s.profileFor(ctx, session.UserID)
	if err != nil {
		return Profile{}, err
	}
	_, _ = s.PublishActivity(ctx, session, ActivityInput{Kind: "profile.updated", SubjectKey: "profile"})
	return profile, nil
}

func (s *Service) profileFlags(ctx context.Context, tx pgx.Tx, userID string) (shareApp, shareSatellite, shareProfile, shareGroup bool, err error) {
	err = tx.QueryRow(ctx, `
		SELECT share_app_activity, share_satellite_activity,
		       share_profile_activity, share_group_activity
		FROM connect_profiles WHERE user_id = $1::uuid
	`, userID).Scan(&shareApp, &shareSatellite, &shareProfile, &shareGroup)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, false, false, false, nil
	}
	if err != nil {
		return false, false, false, false, fmt.Errorf("read connect activity preferences: %w", err)
	}
	return shareApp, shareSatellite, shareProfile, shareGroup, nil
}
