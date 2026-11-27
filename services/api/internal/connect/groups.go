package connect

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"forgedesktop/api/internal/auth"

	"github.com/jackc/pgx/v5"
)

type Group struct {
	ID              string     `json:"id"`
	Slug            string     `json:"slug"`
	Name            string     `json:"name"`
	Description     string     `json:"description"`
	Visibility      string     `json:"visibility"`
	Role            string     `json:"role,omitempty"`
	OwnerID         string     `json:"ownerId"`
	MemberCount     int        `json:"memberCount"`
	UnreadCount     int64      `json:"unreadCount"`
	LastReadEventID int64      `json:"lastReadEventId"`
	LastMessageAt   *time.Time `json:"lastMessageAt,omitempty"`
	Archived        bool       `json:"archived"`
	CreatedAt       time.Time  `json:"createdAt"`
	UpdatedAt       time.Time  `json:"updatedAt"`
}

type GroupInput struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Visibility  string `json:"visibility"`
}

type GroupUpdate struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

type Member struct {
	UserID     string    `json:"userId"`
	Name       string    `json:"name"`
	Callsign   string    `json:"callsign,omitempty"`
	AvatarID   string    `json:"avatarMediaId,omitempty"`
	Role       string    `json:"role"`
	LastReadID int64     `json:"lastReadEventId"`
	JoinedAt   time.Time `json:"joinedAt"`
}

type Invite struct {
	ID        string     `json:"id"`
	GroupID   string     `json:"groupId"`
	CreatedBy string     `json:"createdBy"`
	ExpiresAt time.Time  `json:"expiresAt"`
	UsedAt    *time.Time `json:"usedAt,omitempty"`
	RevokedAt *time.Time `json:"revokedAt,omitempty"`
	CreatedAt time.Time  `json:"createdAt"`
	Token     string     `json:"token,omitempty"`
}

func (s *Service) ListGroups(ctx context.Context, session auth.Session, view, query, sort string, cursor string, limit int) ([]Group, error) {
	if session.Mode != "account" || session.UserID == "" {
		return nil, ErrForbidden
	}
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	offset := 0
	if cursor != "" {
		parsed, err := strconv.Atoi(cursor)
		if err != nil || parsed < 0 {
			return nil, ErrInvalid
		}
		offset = parsed
	}
	query = strings.TrimSpace(query)
	order := "g.updated_at DESC"
	if sort == "name" {
		order = "lower(g.name) ASC"
	}
	var rows pgx.Rows
	var err error
	if view == "mine" {
		rows, err = s.pool.Query(ctx, `
			SELECT g.id::text, g.slug, g.name, g.description, g.visibility, m.role, g.owner_id::text,
			       (SELECT count(*) FROM connect_group_members mm WHERE mm.group_id = g.id),
			       COALESCE((SELECT count(*) FROM connect_events e
			         WHERE e.scope_type = 'group' AND e.scope_id = g.id
			           AND e.event_type = 'message.created' AND e.id > m.last_read_event_id), 0),
			       m.last_read_event_id,
			       (SELECT max(msg.created_at) FROM connect_messages msg
			         WHERE msg.group_id = g.id AND msg.deleted_at IS NULL),
			       g.archived_at IS NOT NULL, g.created_at, g.updated_at
			FROM connect_groups g
			JOIN connect_group_members m ON m.group_id = g.id AND m.user_id = $1::uuid
			WHERE g.archived_at IS NULL AND ($2 = '' OR g.name ILIKE '%' || $2 || '%' OR g.description ILIKE '%' || $2 || '%')
			ORDER BY `+order+`
			LIMIT $3 OFFSET $4
		`, session.UserID, query, limit, offset)
	} else {
		rows, err = s.pool.Query(ctx, `
			SELECT g.id::text, g.slug, g.name, g.description, g.visibility, COALESCE(m.role, ''), g.owner_id::text,
			       (SELECT count(*) FROM connect_group_members mm WHERE mm.group_id = g.id),
			       0, COALESCE(m.last_read_event_id, 0),
			       (SELECT max(msg.created_at) FROM connect_messages msg
			         WHERE msg.group_id = g.id AND msg.deleted_at IS NULL),
			       false, g.created_at, g.updated_at
			FROM connect_groups g
			LEFT JOIN connect_group_members m ON m.group_id = g.id AND m.user_id = $1::uuid
			WHERE g.visibility = 'public' AND g.archived_at IS NULL
			  AND ($2 = '' OR g.name ILIKE '%' || $2 || '%' OR g.description ILIKE '%' || $2 || '%')
			ORDER BY `+order+`
			LIMIT $3 OFFSET $4
		`, session.UserID, query, limit, offset)
	}
	if err != nil {
		return nil, fmt.Errorf("list connect groups: %w", err)
	}
	defer rows.Close()
	groups := make([]Group, 0)
	for rows.Next() {
		var group Group
		if err := rows.Scan(&group.ID, &group.Slug, &group.Name, &group.Description, &group.Visibility,
			&group.Role, &group.OwnerID, &group.MemberCount, &group.UnreadCount,
			&group.LastReadEventID, &group.LastMessageAt, &group.Archived,
			&group.CreatedAt, &group.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan connect group: %w", err)
		}
		groups = append(groups, group)
	}
	return groups, rows.Err()
}

func (s *Service) groupAccess(ctx context.Context, userID, role, groupID string) (Group, error) {
	if !validUUID(groupID) {
		return Group{}, ErrNotFound
	}
	var group Group
	err := s.pool.QueryRow(ctx, `
		SELECT g.id::text, g.slug, g.name, g.description, g.visibility, COALESCE(m.role, ''), g.owner_id::text,
		       (SELECT count(*) FROM connect_group_members mm WHERE mm.group_id = g.id),
		       COALESCE((SELECT count(*) FROM connect_events e
		         WHERE e.scope_type = 'group' AND e.scope_id = g.id
		           AND e.event_type = 'message.created' AND e.id > COALESCE(m.last_read_event_id, 0)), 0),
		       COALESCE(m.last_read_event_id, 0),
		       (SELECT max(msg.created_at) FROM connect_messages msg
		         WHERE msg.group_id = g.id AND msg.deleted_at IS NULL),
		       g.archived_at IS NOT NULL, g.created_at, g.updated_at
		FROM connect_groups g
		LEFT JOIN connect_group_members m ON m.group_id = g.id AND m.user_id = $2::uuid
		WHERE g.id = $1::uuid
		  AND ((g.visibility = 'public' AND g.archived_at IS NULL) OR m.user_id IS NOT NULL OR $3 = 'admin')
	`, groupID, userID, role).Scan(
		&group.ID, &group.Slug, &group.Name, &group.Description, &group.Visibility, &group.Role,
		&group.OwnerID, &group.MemberCount, &group.UnreadCount, &group.LastReadEventID,
		&group.LastMessageAt, &group.Archived, &group.CreatedAt, &group.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Group{}, ErrNotFound
	}
	if err != nil {
		return Group{}, fmt.Errorf("read connect group: %w", err)
	}
	return group, nil
}

func (s *Service) GetGroup(ctx context.Context, session auth.Session, groupID string) (Group, error) {
	if session.Mode != "account" || session.UserID == "" {
		return Group{}, ErrForbidden
	}
	return s.groupAccess(ctx, session.UserID, session.Role, groupID)
}

func (s *Service) ListMembers(ctx context.Context, session auth.Session, groupID string) ([]Member, error) {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return nil, err
	}
	if group.Visibility == "private" && group.Role == "" && session.Role != "admin" {
		return nil, ErrNotFound
	}
	rows, err := s.pool.Query(ctx, `
		SELECT u.id::text, u.name, p.callsign, p.avatar_media_id::text, m.role, m.last_read_event_id, m.joined_at
		FROM connect_group_members m
		JOIN users u ON u.id = m.user_id
		LEFT JOIN connect_profiles p ON p.user_id = u.id
		WHERE m.group_id = $1::uuid
		ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END, u.name
	`, groupID)
	if err != nil {
		return nil, fmt.Errorf("list connect members: %w", err)
	}
	defer rows.Close()
	members := make([]Member, 0)
	for rows.Next() {
		var member Member
		var callsign, avatar *string
		if err := rows.Scan(&member.UserID, &member.Name, &callsign, &avatar, &member.Role, &member.LastReadID, &member.JoinedAt); err != nil {
			return nil, fmt.Errorf("scan connect member: %w", err)
		}
		if callsign != nil {
			member.Callsign = *callsign
		}
		if avatar != nil {
			member.AvatarID = *avatar
		}
		members = append(members, member)
	}
	return members, rows.Err()
}

func (s *Service) CreateGroup(ctx context.Context, session auth.Session, input GroupInput) (Group, error) {
	if err := requireVerified(session); err != nil {
		return Group{}, err
	}
	if !s.allow(ctx, "connect.group.create", session.UserID, 10, 24*time.Hour) {
		return Group{}, ErrRateLimited
	}
	name := cleanText(input.Name, 64)
	description := cleanText(input.Description, 500)
	if len([]rune(name)) < 2 || (input.Visibility != "public" && input.Visibility != "private") {
		return Group{}, ErrInvalid
	}
	owned, err := s.countOwnedGroups(ctx, session.UserID)
	if err != nil {
		return Group{}, err
	}
	if owned >= 3 && session.Role != "admin" {
		return Group{}, fmt.Errorf("%w: group limit reached", ErrForbidden)
	}
	base := slugify(name)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Group{}, fmt.Errorf("begin connect group: %w", err)
	}
	defer tx.Rollback(ctx)
	var groupID string
	for attempt := 0; attempt < 5; attempt++ {
		slug := base
		if attempt > 0 {
			random := make([]byte, 3)
			_, _ = rand.Read(random)
			slug = base + "-" + strings.ToLower(base64.RawURLEncoding.EncodeToString(random))
		}
		err = tx.QueryRow(ctx, `
			INSERT INTO connect_groups (slug, name, description, visibility, owner_id)
			VALUES ($1, $2, $3, $4, $5::uuid)
			RETURNING id::text
		`, slug, name, description, input.Visibility, session.UserID).Scan(&groupID)
		if err == nil {
			break
		}
		if !isUniqueViolation(err) {
			return Group{}, fmt.Errorf("create connect group: %w", err)
		}
	}
	if groupID == "" {
		return Group{}, ErrConflict
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO connect_group_members (group_id, user_id, role) VALUES ($1::uuid, $2::uuid, 'owner')
	`, groupID, session.UserID); err != nil {
		return Group{}, fmt.Errorf("add group owner: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Group{}, fmt.Errorf("commit connect group: %w", err)
	}
	return s.GetGroup(ctx, session, groupID)
}

func (s *Service) countOwnedGroups(ctx context.Context, userID string) (int, error) {
	var count int
	if err := s.pool.QueryRow(ctx, `
		SELECT count(*) FROM connect_groups WHERE owner_id = $1::uuid AND archived_at IS NULL
	`, userID).Scan(&count); err != nil {
		return 0, fmt.Errorf("count owned groups: %w", err)
	}
	return count, nil
}

func (s *Service) UpdateGroup(ctx context.Context, session auth.Session, groupID string, input GroupUpdate) (Group, error) {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return Group{}, err
	}
	if group.Role != "owner" && session.Role != "admin" {
		return Group{}, ErrForbidden
	}
	name := cleanText(input.Name, 64)
	description := cleanText(input.Description, 500)
	if len([]rune(name)) < 2 {
		return Group{}, ErrInvalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Group{}, fmt.Errorf("begin group update: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `
		UPDATE connect_groups SET name = $2, description = $3, updated_at = now() WHERE id = $1::uuid
	`, groupID, name, description); err != nil {
		return Group{}, fmt.Errorf("update connect group: %w", err)
	}
	if _, err := s.recordGroupActivity(ctx, tx, groupID, session.UserID, "group.updated", "Updated group settings"); err != nil {
		return Group{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Group{}, fmt.Errorf("commit group update: %w", err)
	}
	return s.GetGroup(ctx, session, groupID)
}

func (s *Service) JoinGroup(ctx context.Context, session auth.Session, groupID string) (Group, error) {
	if err := requireVerified(session); err != nil {
		return Group{}, err
	}
	if !s.allow(ctx, "connect.group.join", session.UserID, 30, time.Hour) {
		return Group{}, ErrRateLimited
	}
	group, err := s.groupAccess(ctx, session.UserID, session.Role, groupID)
	if err != nil {
		return Group{}, err
	}
	if group.Visibility != "public" || group.Archived {
		return Group{}, ErrNotFound
	}
	if group.Role != "" {
		return group, nil
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Group{}, fmt.Errorf("begin group join: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO connect_group_members (group_id, user_id, role) VALUES ($1::uuid, $2::uuid, 'member')
		ON CONFLICT DO NOTHING
	`, groupID, session.UserID); err != nil {
		return Group{}, fmt.Errorf("join connect group: %w", err)
	}
	if _, err := s.recordGroupActivity(ctx, tx, groupID, session.UserID, "group.joined", "Joined the group"); err != nil {
		return Group{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Group{}, fmt.Errorf("commit group join: %w", err)
	}
	return s.GetGroup(ctx, session, groupID)
}

func (s *Service) LeaveGroup(ctx context.Context, session auth.Session, groupID string) error {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return err
	}
	if group.Role == "" {
		return ErrForbidden
	}
	if group.Role == "owner" {
		return ErrOwnerMustTransfer
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin group leave: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `
		DELETE FROM connect_group_members WHERE group_id = $1::uuid AND user_id = $2::uuid
	`, groupID, session.UserID); err != nil {
		return fmt.Errorf("leave connect group: %w", err)
	}
	if _, err := s.recordGroupActivity(ctx, tx, groupID, session.UserID, "group.left", "Left the group"); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Service) TransferOwnership(ctx context.Context, session auth.Session, groupID, targetID string) error {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return err
	}
	if group.Role != "owner" {
		return ErrForbidden
	}
	if !validUUID(targetID) {
		return ErrNotFound
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin ownership transfer: %w", err)
	}
	defer tx.Rollback(ctx)
	var targetRole string
	if err := tx.QueryRow(ctx, `
		SELECT role FROM connect_group_members WHERE group_id = $1::uuid AND user_id = $2::uuid FOR UPDATE
	`, groupID, targetID).Scan(&targetRole); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return fmt.Errorf("read transfer target: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE connect_groups SET owner_id = $2::uuid, updated_at = now() WHERE id = $1::uuid
	`, groupID, targetID); err != nil {
		return fmt.Errorf("transfer group ownership: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE connect_group_members SET role = 'moderator' WHERE group_id = $1::uuid AND user_id = $2::uuid
	`, groupID, session.UserID); err != nil {
		return fmt.Errorf("demote former owner: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE connect_group_members SET role = 'owner' WHERE group_id = $1::uuid AND user_id = $2::uuid
	`, groupID, targetID); err != nil {
		return fmt.Errorf("promote new owner: %w", err)
	}
	if _, err := s.recordGroupActivity(ctx, tx, groupID, session.UserID, "group.owner_transferred", "Transferred group ownership"); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Service) SetMemberRole(ctx context.Context, session auth.Session, groupID, targetID, role string) error {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return err
	}
	if group.Role != "owner" || (role != "moderator" && role != "member") || !validUUID(targetID) {
		return ErrForbidden
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin role update: %w", err)
	}
	defer tx.Rollback(ctx)
	result, err := tx.Exec(ctx, `
		UPDATE connect_group_members SET role = $3
		WHERE group_id = $1::uuid AND user_id = $2::uuid AND role <> 'owner'
	`, groupID, targetID, role)
	if err != nil {
		return fmt.Errorf("set group role: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrNotFound
	}
	if _, err := s.recordGroupActivity(ctx, tx, groupID, session.UserID, "group.role_changed", "Changed a member role"); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Service) RemoveMember(ctx context.Context, session auth.Session, groupID, targetID string) error {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return err
	}
	if group.Role != "owner" && group.Role != "moderator" {
		return ErrForbidden
	}
	if !validUUID(targetID) || targetID == session.UserID {
		return ErrInvalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin remove member: %w", err)
	}
	defer tx.Rollback(ctx)
	var targetRole string
	err = tx.QueryRow(ctx, `
		SELECT role FROM connect_group_members WHERE group_id = $1::uuid AND user_id = $2::uuid FOR UPDATE
	`, groupID, targetID).Scan(&targetRole)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("read remove target: %w", err)
	}
	if targetRole == "owner" || (targetRole == "moderator" && group.Role != "owner") {
		return ErrForbidden
	}
	if _, err := tx.Exec(ctx, `
		DELETE FROM connect_group_members WHERE group_id = $1::uuid AND user_id = $2::uuid
	`, groupID, targetID); err != nil {
		return fmt.Errorf("remove group member: %w", err)
	}
	if _, err := s.recordGroupActivity(ctx, tx, groupID, session.UserID, "group.member_removed", "Removed a member"); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Service) ArchiveGroup(ctx context.Context, session auth.Session, groupID string) error {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return err
	}
	if group.Role != "owner" && session.Role != "admin" {
		return ErrForbidden
	}
	_, err = s.pool.Exec(ctx, `UPDATE connect_groups SET archived_at = now(), updated_at = now() WHERE id = $1::uuid`, groupID)
	if err != nil {
		return fmt.Errorf("archive connect group: %w", err)
	}
	return nil
}

func (s *Service) MarkGroupRead(ctx context.Context, session auth.Session, groupID string, eventID int64) error {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return err
	}
	if group.Role == "" {
		return ErrForbidden
	}
	if eventID < 0 {
		eventID = 0
	}
	_, err = s.pool.Exec(ctx, `
		UPDATE connect_group_members SET last_read_event_id = GREATEST(last_read_event_id, $3)
		WHERE group_id = $1::uuid AND user_id = $2::uuid
	`, groupID, session.UserID, eventID)
	if err != nil {
		return fmt.Errorf("mark group read: %w", err)
	}
	return nil
}

func (s *Service) recordGroupActivity(ctx context.Context, tx pgx.Tx, groupID, actorID, kind, summary string) (string, error) {
	dedupe := fmt.Sprintf("%s:%s:%d", kind, groupID, s.now().UTC().UnixNano())
	payload, _ := jsonPayload(map[string]any{"summary": summary, "actorId": actorID})
	scope := "group"
	if kind == "group.joined" || kind == "group.left" {
		var visibility string
		var share bool
		if err := tx.QueryRow(ctx, `
			SELECT g.visibility, COALESCE(p.share_group_activity, false)
			FROM connect_groups g
			LEFT JOIN connect_profiles p ON p.user_id = $2::uuid
			WHERE g.id = $1::uuid
		`, groupID, actorID).Scan(&visibility, &share); err != nil {
			return "", fmt.Errorf("read group activity visibility: %w", err)
		}
		if visibility == "public" && share {
			scope = "community"
		}
	}
	var activityID string
	if err := tx.QueryRow(ctx, `
		INSERT INTO connect_activity
			(user_id, kind, subject_key, payload, scope, group_id, dedupe_key)
		VALUES ($1::uuid, $2, $3, $4::jsonb, $5, $6::uuid, $7)
		RETURNING id::text
	`, actorID, kind, groupID, string(payload), scope, groupID, dedupe).Scan(&activityID); err != nil {
		return "", fmt.Errorf("record group activity: %w", err)
	}
	eventScope := "group"
	eventScopeID := groupID
	if scope == "community" {
		eventScope = "community"
		eventScopeID = ""
	}
	if _, err := s.insertEvent(ctx, tx, "activity.created", eventScope, eventScopeID, "activity", activityID, map[string]any{"activityId": activityID}); err != nil {
		return "", err
	}
	return activityID, nil
}

func (s *Service) CreateInvite(ctx context.Context, session auth.Session, groupID string) (Invite, error) {
	if !s.allow(ctx, "connect.invite.create", session.UserID, 10, time.Hour) {
		return Invite{}, ErrRateLimited
	}
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return Invite{}, err
	}
	if group.Role != "owner" && group.Role != "moderator" {
		return Invite{}, ErrForbidden
	}
	if group.Visibility != "private" {
		return Invite{}, ErrInvalid
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return Invite{}, fmt.Errorf("generate invite token: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	expires := s.now().UTC().Add(7 * 24 * time.Hour)
	var invite Invite
	err = s.pool.QueryRow(ctx, `
		INSERT INTO connect_group_invites (group_id, created_by, token_hash, expires_at)
		VALUES ($1::uuid, $2::uuid, $3, $4)
		RETURNING id::text, group_id::text, created_by::text, expires_at, created_at
	`, groupID, session.UserID, hashToken(token), expires).Scan(
		&invite.ID, &invite.GroupID, &invite.CreatedBy, &invite.ExpiresAt, &invite.CreatedAt,
	)
	if err != nil {
		return Invite{}, fmt.Errorf("create connect invite: %w", err)
	}
	invite.Token = token
	return invite, nil
}

func (s *Service) ListInvites(ctx context.Context, session auth.Session, groupID string) ([]Invite, error) {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return nil, err
	}
	if group.Role != "owner" && group.Role != "moderator" {
		return nil, ErrForbidden
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id::text, group_id::text, created_by::text, expires_at, used_at, revoked_at, created_at
		FROM connect_group_invites WHERE group_id = $1::uuid ORDER BY created_at DESC
	`, groupID)
	if err != nil {
		return nil, fmt.Errorf("list connect invites: %w", err)
	}
	defer rows.Close()
	invites := make([]Invite, 0)
	for rows.Next() {
		var invite Invite
		if err := rows.Scan(&invite.ID, &invite.GroupID, &invite.CreatedBy, &invite.ExpiresAt, &invite.UsedAt, &invite.RevokedAt, &invite.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan connect invite: %w", err)
		}
		invites = append(invites, invite)
	}
	return invites, rows.Err()
}

func (s *Service) RevokeInvite(ctx context.Context, session auth.Session, groupID, inviteID string) error {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return err
	}
	if group.Role != "owner" && group.Role != "moderator" {
		return ErrForbidden
	}
	result, err := s.pool.Exec(ctx, `
		UPDATE connect_group_invites SET revoked_at = now()
		WHERE id = $1::uuid AND group_id = $2::uuid AND used_at IS NULL AND revoked_at IS NULL
	`, inviteID, groupID)
	if err != nil {
		return fmt.Errorf("revoke connect invite: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) RedeemInvite(ctx context.Context, session auth.Session, token string) (Group, error) {
	if err := requireVerified(session); err != nil {
		return Group{}, err
	}
	if !s.allow(ctx, "connect.invite.redeem", session.UserID, 20, time.Hour) {
		return Group{}, ErrRateLimited
	}
	if len(token) < 20 || len(token) > 200 {
		return Group{}, ErrInvalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Group{}, fmt.Errorf("begin invite redemption: %w", err)
	}
	defer tx.Rollback(ctx)
	var inviteID, groupID string
	var expires time.Time
	var used, revoked *time.Time
	err = tx.QueryRow(ctx, `
		SELECT id::text, group_id::text, expires_at, used_at, revoked_at
		FROM connect_group_invites WHERE token_hash = $1 FOR UPDATE
	`, hashToken(token)).Scan(&inviteID, &groupID, &expires, &used, &revoked)
	if errors.Is(err, pgx.ErrNoRows) {
		return Group{}, ErrNotFound
	}
	if err != nil {
		return Group{}, fmt.Errorf("read connect invite: %w", err)
	}
	if used != nil || revoked != nil || !expires.After(s.now().UTC()) {
		return Group{}, ErrNotFound
	}
	var archived bool
	if err := tx.QueryRow(ctx, `
		SELECT archived_at IS NOT NULL FROM connect_groups WHERE id = $1::uuid FOR UPDATE
	`, groupID).Scan(&archived); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Group{}, ErrNotFound
		}
		return Group{}, fmt.Errorf("read invite group: %w", err)
	}
	if archived {
		return Group{}, ErrNotFound
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO connect_group_members (group_id, user_id, role) VALUES ($1::uuid, $2::uuid, 'member')
		ON CONFLICT DO NOTHING
	`, groupID, session.UserID); err != nil {
		return Group{}, fmt.Errorf("join invited group: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE connect_group_invites SET used_at = now(), used_by = $2::uuid WHERE id = $1::uuid
	`, inviteID, session.UserID); err != nil {
		return Group{}, fmt.Errorf("consume connect invite: %w", err)
	}
	if _, err := s.recordGroupActivity(ctx, tx, groupID, session.UserID, "group.joined", "Joined the group"); err != nil {
		return Group{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Group{}, fmt.Errorf("commit invite redemption: %w", err)
	}
	return s.GetGroup(ctx, session, groupID)
}
