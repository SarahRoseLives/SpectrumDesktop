package connect

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"forgedesktop/api/internal/auth"

	"github.com/jackc/pgx/v5"
)

type Activity struct {
	ID            string          `json:"id"`
	UserID        string          `json:"userId"`
	Name          string          `json:"name"`
	Callsign      string          `json:"callsign,omitempty"`
	AvatarMediaID string          `json:"avatarMediaId,omitempty"`
	AppID         string          `json:"appId,omitempty"`
	Kind          string          `json:"kind"`
	Summary       string          `json:"summary"`
	Scope         string          `json:"scope"`
	GroupID       string          `json:"groupId,omitempty"`
	Payload       json.RawMessage `json:"payload,omitempty"`
	CreatedAt     time.Time       `json:"createdAt"`
}

type ActivityInput struct {
	AppID      string         `json:"appId"`
	Kind       string         `json:"kind"`
	SubjectKey string         `json:"subjectKey"`
	Payload    map[string]any `json:"payload"`
}

var activityKinds = map[string]bool{
	"app.launched":             true,
	"satellite.tracked":        true,
	"satellite.pass_completed": true,
	"profile.updated":          true,
	"group.joined":             true,
	"group.left":               true,
}

func activityShareFlag(kind string, shareApp, shareSatellite, shareProfile, shareGroup bool) bool {
	switch kind {
	case "app.launched":
		return shareApp
	case "satellite.tracked", "satellite.pass_completed":
		return shareSatellite
	case "profile.updated":
		return shareProfile
	case "group.joined", "group.left":
		return shareGroup
	default:
		return false
	}
}

func activityBucket(kind string, now time.Time) time.Duration {
	switch kind {
	case "app.launched":
		return 30 * time.Minute
	case "satellite.tracked":
		return 24 * time.Hour
	case "satellite.pass_completed":
		return 3 * time.Hour
	case "profile.updated":
		return 6 * time.Hour
	default:
		return 10 * time.Minute
	}
}

func (s *Service) PublishActivity(ctx context.Context, session auth.Session, input ActivityInput) (*Activity, error) {
	if err := requireVerified(session); err != nil {
		return nil, err
	}
	if !s.allow(ctx, "connect.activity.publish", session.UserID, 60, time.Hour) {
		return nil, ErrRateLimited
	}
	if !activityKinds[input.Kind] || input.Kind == "group.joined" || input.Kind == "group.left" {
		return nil, ErrInvalid
	}
	exists, err := s.hasProfile(ctx, session.UserID)
	if err != nil {
		return nil, err
	}
	if !exists {
		return nil, nil
	}
	subject := cleanText(input.SubjectKey, 120)
	if subject == "" {
		subject = input.Kind
	}
	summary, payload, subject, err := s.activityContent(ctx, input)
	if err != nil {
		return nil, err
	}
	now := s.now().UTC()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin connect activity: %w", err)
	}
	defer tx.Rollback(ctx)
	shareApp, shareSatellite, shareProfile, shareGroup, err := s.profileFlags(ctx, tx, session.UserID)
	if err != nil {
		return nil, err
	}
	var total int
	if err := tx.QueryRow(ctx, `
		SELECT count(*) FROM connect_activity
		WHERE user_id = $1::uuid AND created_at > now() - interval '24 hours'
	`, session.UserID).Scan(&total); err != nil {
		return nil, fmt.Errorf("count connect activity: %w", err)
	}
	if total >= 50 {
		return nil, ErrRateLimited
	}
	if input.Kind == "app.launched" {
		var appCount int
		if err := tx.QueryRow(ctx, `
			SELECT count(*) FROM connect_activity
			WHERE user_id = $1::uuid AND kind = 'app.launched' AND created_at > now() - interval '24 hours'
		`, session.UserID).Scan(&appCount); err != nil {
			return nil, fmt.Errorf("count app activity: %w", err)
		}
		if appCount >= 10 {
			return nil, nil
		}
	}
	scope := "private"
	if activityShareFlag(input.Kind, shareApp, shareSatellite, shareProfile, shareGroup) {
		scope = "community"
	}
	bucket := now.Truncate(activityBucket(input.Kind, now)).Unix()
	dedupe := fmt.Sprintf("%s:%s:%d", input.Kind, subject, bucket)
	body, _ := jsonPayload(payload)
	var activity Activity
	err = tx.QueryRow(ctx, `
		INSERT INTO connect_activity
			(user_id, app_id, kind, subject_key, payload, scope, dedupe_key, created_at)
		VALUES ($1::uuid, NULLIF($2, ''), $3, $4, $5::jsonb, $6, $7, $8)
		ON CONFLICT (user_id, dedupe_key) DO NOTHING
		RETURNING id::text, created_at
	`, session.UserID, input.AppID, input.Kind, subject, string(body), scope, dedupe, now).Scan(&activity.ID, &activity.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		if err := tx.Commit(ctx); err != nil {
			return nil, fmt.Errorf("commit duplicate activity: %w", err)
		}
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("insert connect activity: %w", err)
	}
	activity.UserID = session.UserID
	activity.Name = session.Name
	activity.AppID = input.AppID
	activity.Kind = input.Kind
	activity.Summary = summary
	activity.Scope = scope
	activity.Payload = body
	if scope == "community" {
		if _, err := s.insertEvent(ctx, tx, "activity.created", "community", "", "activity", activity.ID, map[string]any{"activityId": activity.ID}); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit connect activity: %w", err)
	}
	return &activity, nil
}

func (s *Service) activityContent(ctx context.Context, input ActivityInput) (string, map[string]any, string, error) {
	switch input.Kind {
	case "app.launched":
		if strings.TrimSpace(input.AppID) == "" {
			return "", nil, "", ErrInvalid
		}
		var name string
		err := s.pool.QueryRow(ctx, `SELECT name FROM apps WHERE id = $1`, input.AppID).Scan(&name)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return "", nil, "", ErrInvalid
			}
			return "", nil, "", fmt.Errorf("read activity app: %w", err)
		}
		name = cleanText(name, 80)
		return "Opened " + name, map[string]any{"summary": "Opened " + name, "appId": input.AppID}, input.AppID, nil
	case "satellite.tracked", "satellite.pass_completed":
		norad := cleanText(fmt.Sprint(input.Payload["noradId"]), 12)
		if !noradPattern.MatchString(norad) {
			return "", nil, "", ErrInvalid
		}
		name := cleanText(fmt.Sprint(input.Payload["satelliteName"]), 80)
		if name == "" {
			name = "NORAD " + norad
		}
		action := "Started tracking "
		if input.Kind == "satellite.pass_completed" {
			action = "Completed a pass of "
		}
		summary := action + name
		return summary, map[string]any{"summary": summary, "noradId": norad, "satelliteName": name}, "sat:" + norad, nil
	case "profile.updated":
		return "Updated profile", map[string]any{"summary": "Updated profile"}, "profile", nil
	default:
		return "", nil, "", ErrInvalid
	}
}

func (s *Service) ListActivity(ctx context.Context, session auth.Session, scope, groupID, before string, limit int) ([]Activity, error) {
	if session.Mode != "account" || session.UserID == "" {
		return nil, ErrForbidden
	}
	if limit <= 0 || limit > 100 {
		limit = 40
	}
	var beforeAt *time.Time
	if strings.TrimSpace(before) != "" {
		parsed, err := time.Parse(time.RFC3339, before)
		if err != nil {
			return nil, ErrInvalid
		}
		beforeAt = &parsed
	}
	query := ""
	args := []any{session.UserID, beforeAt, limit}
	switch scope {
	case "me":
		query = `
			SELECT a.id::text, a.user_id::text, u.name, p.callsign, p.avatar_media_id::text,
			       COALESCE(a.app_id, ''), a.kind, COALESCE(a.payload->>'summary', ''),
			       a.scope, COALESCE(a.group_id::text, ''), a.payload, a.created_at
			FROM connect_activity a
			JOIN users u ON u.id = a.user_id
			LEFT JOIN connect_profiles p ON p.user_id = u.id
			WHERE a.user_id = $1::uuid
			  AND ($2::timestamptz IS NULL OR a.created_at < $2::timestamptz)
			ORDER BY a.created_at DESC, a.id DESC LIMIT $3
		`
	case "community":
		query = `
			SELECT a.id::text, a.user_id::text, u.name, p.callsign, p.avatar_media_id::text,
			       COALESCE(a.app_id, ''), a.kind, COALESCE(a.payload->>'summary', ''),
			       a.scope, COALESCE(a.group_id::text, ''), a.payload, a.created_at
			FROM connect_activity a
			JOIN users u ON u.id = a.user_id
			LEFT JOIN connect_profiles p ON p.user_id = u.id
			WHERE a.scope = 'community'
			  AND ($2::timestamptz IS NULL OR a.created_at < $2::timestamptz)
			  AND NOT EXISTS (
			    SELECT 1 FROM connect_blocks b WHERE b.blocker_id = $1::uuid AND b.blocked_id = a.user_id
			  )
			ORDER BY a.created_at DESC, a.id DESC LIMIT $3
		`
	case "group":
		group, err := s.requireGroupMember(ctx, session, groupID)
		if err != nil {
			return nil, err
		}
		args = []any{session.UserID, groupID, beforeAt, limit}
		_ = group
		query = `
			SELECT a.id::text, a.user_id::text, u.name, p.callsign, p.avatar_media_id::text,
			       COALESCE(a.app_id, ''), a.kind, COALESCE(a.payload->>'summary', ''),
			       a.scope, COALESCE(a.group_id::text, ''), a.payload, a.created_at
			FROM connect_activity a
			JOIN users u ON u.id = a.user_id
			LEFT JOIN connect_profiles p ON p.user_id = u.id
			WHERE (
			    a.group_id = $2::uuid
			    OR (a.scope = 'community' AND a.user_id IN (
			      SELECT user_id FROM connect_group_members WHERE group_id = $2::uuid
			    ))
			  )
			  AND ($3::timestamptz IS NULL OR a.created_at < $3::timestamptz)
			  AND NOT EXISTS (
			    SELECT 1 FROM connect_blocks b WHERE b.blocker_id = $1::uuid AND b.blocked_id = a.user_id
			  )
			ORDER BY a.created_at DESC, a.id DESC LIMIT $4
		`
	default:
		return nil, ErrInvalid
	}
	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list connect activity: %w", err)
	}
	defer rows.Close()
	activities := make([]Activity, 0)
	for rows.Next() {
		var activity Activity
		var callsign, avatar *string
		if err := rows.Scan(&activity.ID, &activity.UserID, &activity.Name, &callsign, &avatar,
			&activity.AppID, &activity.Kind, &activity.Summary, &activity.Scope, &activity.GroupID,
			&activity.Payload, &activity.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan connect activity: %w", err)
		}
		if callsign != nil {
			activity.Callsign = *callsign
		}
		if avatar != nil {
			activity.AvatarMediaID = *avatar
		}
		activities = append(activities, activity)
	}
	return activities, rows.Err()
}

func (s *Service) DeleteActivity(ctx context.Context, session auth.Session, activityID string) error {
	if !validUUID(activityID) {
		return ErrNotFound
	}
	result, err := s.pool.Exec(ctx, `
		DELETE FROM connect_activity WHERE id = $1::uuid AND user_id = $2::uuid
	`, activityID, session.UserID)
	if err != nil {
		return fmt.Errorf("delete connect activity: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) ClearActivity(ctx context.Context, session auth.Session) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM connect_activity WHERE user_id = $1::uuid`, session.UserID)
	if err != nil {
		return fmt.Errorf("clear connect activity: %w", err)
	}
	return nil
}
