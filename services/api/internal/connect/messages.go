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

type Message struct {
	ID             string     `json:"id"`
	GroupID        string     `json:"groupId"`
	AuthorID       string     `json:"authorId"`
	AuthorName     string     `json:"authorName"`
	AuthorCallsign string     `json:"authorCallsign,omitempty"`
	AuthorAvatarID string     `json:"authorAvatarMediaId,omitempty"`
	Body           string     `json:"body"`
	CreatedAt      time.Time  `json:"createdAt"`
	EditedAt       *time.Time `json:"editedAt,omitempty"`
	Deleted        bool       `json:"deleted"`
}

const maxMessageLength = 2000

func (s *Service) requireGroupMember(ctx context.Context, session auth.Session, groupID string) (Group, error) {
	group, err := s.GetGroup(ctx, session, groupID)
	if err != nil {
		return Group{}, err
	}
	if group.Role == "" && session.Role != "admin" {
		return Group{}, ErrForbidden
	}
	return group, nil
}

func (s *Service) ListMessages(ctx context.Context, session auth.Session, groupID, before string, limit int) ([]Message, error) {
	if _, err := s.requireGroupMember(ctx, session, groupID); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	var beforeAt *time.Time
	if strings.TrimSpace(before) != "" {
		parsed, err := time.Parse(time.RFC3339, before)
		if err != nil {
			return nil, ErrInvalid
		}
		beforeAt = &parsed
	}
	rows, err := s.pool.Query(ctx, `
		SELECT m.id::text, m.group_id::text, m.author_id::text, u.name,
		       p.callsign, p.avatar_media_id::text, m.body, m.created_at, m.edited_at,
		       m.deleted_at IS NOT NULL
		FROM connect_messages m
		JOIN users u ON u.id = m.author_id
		LEFT JOIN connect_profiles p ON p.user_id = u.id
		WHERE m.group_id = $1::uuid
		  AND ($2::timestamptz IS NULL OR m.created_at < $2::timestamptz)
		  AND NOT EXISTS (
		    SELECT 1 FROM connect_blocks b
		    WHERE b.blocker_id = $3::uuid AND b.blocked_id = m.author_id
		  )
		ORDER BY m.created_at DESC, m.id DESC
		LIMIT $4
	`, groupID, beforeAt, session.UserID, limit)
	if err != nil {
		return nil, fmt.Errorf("list connect messages: %w", err)
	}
	defer rows.Close()
	messages := make([]Message, 0)
	for rows.Next() {
		var message Message
		var callsign, avatar *string
		if err := rows.Scan(&message.ID, &message.GroupID, &message.AuthorID, &message.AuthorName,
			&callsign, &avatar, &message.Body, &message.CreatedAt, &message.EditedAt, &message.Deleted); err != nil {
			return nil, fmt.Errorf("scan connect message: %w", err)
		}
		if callsign != nil {
			message.AuthorCallsign = *callsign
		}
		if avatar != nil {
			message.AuthorAvatarID = *avatar
		}
		if message.Deleted {
			message.Body = ""
		}
		messages = append(messages, message)
	}
	return messages, rows.Err()
}

func (s *Service) CreateMessage(ctx context.Context, session auth.Session, groupID, body string) (Message, error) {
	if err := requireVerified(session); err != nil {
		return Message{}, err
	}
	if !s.allow(ctx, "connect.message.create", session.UserID, 60, time.Minute) {
		return Message{}, ErrRateLimited
	}
	if _, err := s.requireGroupMember(ctx, session, groupID); err != nil {
		return Message{}, err
	}
	body = cleanText(body, maxMessageLength)
	if body == "" {
		return Message{}, ErrInvalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Message{}, fmt.Errorf("begin connect message: %w", err)
	}
	defer tx.Rollback(ctx)
	var message Message
	var callsign, avatar *string
	err = tx.QueryRow(ctx, `
		INSERT INTO connect_messages (group_id, author_id, body)
		VALUES ($1::uuid, $2::uuid, $3)
		RETURNING id::text, group_id::text, author_id::text, body, created_at, edited_at
	`, groupID, session.UserID, body).Scan(
		&message.ID, &message.GroupID, &message.AuthorID, &message.Body, &message.CreatedAt, &message.EditedAt,
	)
	if err != nil {
		return Message{}, fmt.Errorf("create connect message: %w", err)
	}
	if err := tx.QueryRow(ctx, `
		SELECT u.name, p.callsign, p.avatar_media_id::text
		FROM users u LEFT JOIN connect_profiles p ON p.user_id = u.id
		WHERE u.id = $1::uuid
	`, session.UserID).Scan(&message.AuthorName, &callsign, &avatar); err != nil {
		return Message{}, fmt.Errorf("read message author: %w", err)
	}
	if callsign != nil {
		message.AuthorCallsign = *callsign
	}
	if avatar != nil {
		message.AuthorAvatarID = *avatar
	}
	eventPayload, _ := jsonPayload(map[string]any{"message": message})
	if _, err := s.insertEvent(ctx, tx, "message.created", "group", groupID, "message", message.ID, json.RawMessage(eventPayload)); err != nil {
		return Message{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Message{}, fmt.Errorf("commit connect message: %w", err)
	}
	return message, nil
}

func (s *Service) UpdateMessage(ctx context.Context, session auth.Session, messageID, body string) (Message, error) {
	if err := requireVerified(session); err != nil {
		return Message{}, err
	}
	if !validUUID(messageID) {
		return Message{}, ErrNotFound
	}
	body = cleanText(body, maxMessageLength)
	if body == "" {
		return Message{}, ErrInvalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Message{}, fmt.Errorf("begin message update: %w", err)
	}
	defer tx.Rollback(ctx)
	var groupID, authorID string
	var deleted bool
	if err := tx.QueryRow(ctx, `
		SELECT group_id::text, author_id::text, deleted_at IS NOT NULL
		FROM connect_messages WHERE id = $1::uuid FOR UPDATE
	`, messageID).Scan(&groupID, &authorID, &deleted); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Message{}, ErrNotFound
		}
		return Message{}, fmt.Errorf("read message for update: %w", err)
	}
	if deleted {
		return Message{}, ErrNotFound
	}
	if authorID != session.UserID {
		return Message{}, ErrForbidden
	}
	if _, err := tx.Exec(ctx, `
		UPDATE connect_messages SET body = $2, edited_at = now() WHERE id = $1::uuid
	`, messageID, body); err != nil {
		return Message{}, fmt.Errorf("update connect message: %w", err)
	}
	message, err := s.messageByID(ctx, tx, messageID)
	if err != nil {
		return Message{}, err
	}
	eventPayload, _ := jsonPayload(map[string]any{"message": message})
	if _, err := s.insertEvent(ctx, tx, "message.updated", "group", groupID, "message", messageID, json.RawMessage(eventPayload)); err != nil {
		return Message{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Message{}, fmt.Errorf("commit message update: %w", err)
	}
	return message, nil
}

func (s *Service) DeleteMessage(ctx context.Context, session auth.Session, messageID string) error {
	if !validUUID(messageID) {
		return ErrNotFound
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin message delete: %w", err)
	}
	defer tx.Rollback(ctx)
	var groupID, authorID string
	if err := tx.QueryRow(ctx, `
		SELECT group_id::text, author_id::text FROM connect_messages WHERE id = $1::uuid FOR UPDATE
	`, messageID).Scan(&groupID, &authorID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return fmt.Errorf("read message for delete: %w", err)
	}
	group, err := s.groupAccess(ctx, session.UserID, session.Role, groupID)
	if err != nil {
		return err
	}
	if authorID != session.UserID && group.Role != "owner" && group.Role != "moderator" && session.Role != "admin" {
		return ErrForbidden
	}
	if _, err := tx.Exec(ctx, `
		UPDATE connect_messages SET deleted_at = now(), body = '' WHERE id = $1::uuid AND deleted_at IS NULL
	`, messageID); err != nil {
		return fmt.Errorf("delete connect message: %w", err)
	}
	if _, err := s.insertEvent(ctx, tx, "message.deleted", "group", groupID, "message", messageID, map[string]any{"messageId": messageID}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Service) messageByID(ctx context.Context, tx pgx.Tx, messageID string) (Message, error) {
	var message Message
	var callsign, avatar *string
	err := tx.QueryRow(ctx, `
		SELECT m.id::text, m.group_id::text, m.author_id::text, u.name,
		       p.callsign, p.avatar_media_id::text, m.body, m.created_at, m.edited_at,
		       m.deleted_at IS NOT NULL
		FROM connect_messages m
		JOIN users u ON u.id = m.author_id
		LEFT JOIN connect_profiles p ON p.user_id = u.id
		WHERE m.id = $1::uuid
	`, messageID).Scan(
		&message.ID, &message.GroupID, &message.AuthorID, &message.AuthorName,
		&callsign, &avatar, &message.Body, &message.CreatedAt, &message.EditedAt, &message.Deleted,
	)
	if err != nil {
		return Message{}, fmt.Errorf("read connect message: %w", err)
	}
	if callsign != nil {
		message.AuthorCallsign = *callsign
	}
	if avatar != nil {
		message.AuthorAvatarID = *avatar
	}
	return message, nil
}
