package auth

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	EmailVerificationTTL = 24 * time.Hour
	PasswordResetTTL     = time.Hour
)

type AccountSession struct {
	ID         string    `json:"id"`
	UserAgent  string    `json:"userAgent"`
	CreatedAt  time.Time `json:"createdAt"`
	LastSeenAt time.Time `json:"lastSeenAt"`
	ExpiresAt  time.Time `json:"expiresAt"`
	Current    bool      `json:"current"`
}

func (s *Service) CreateEmailVerificationToken(ctx context.Context, userID string) (string, string, error) {
	var email string
	if err := s.pool.QueryRow(ctx, `SELECT email FROM users WHERE id = $1::uuid`, userID).Scan(&email); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", "", ErrUserNotFound
		}
		return "", "", fmt.Errorf("find verification user: %w", err)
	}
	token, err := s.createAccountToken(ctx, userID, "verify_email", EmailVerificationTTL)
	if err != nil {
		return "", "", err
	}
	return token, email, nil
}

func (s *Service) VerifyEmail(ctx context.Context, token string) (string, error) {
	if token == "" {
		return "", ErrTokenInvalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", fmt.Errorf("begin email verification: %w", err)
	}
	defer tx.Rollback(ctx)

	var userID, email string
	err = tx.QueryRow(ctx, `
		SELECT t.user_id::text, u.email
		FROM account_action_tokens t
		JOIN users u ON u.id = t.user_id
		WHERE t.token_hash = $1 AND t.purpose = 'verify_email'
		  AND t.used_at IS NULL AND t.expires_at > $2
		FOR UPDATE
	`, tokenHash(token), s.now().UTC()).Scan(&userID, &email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrTokenInvalid
		}
		return "", fmt.Errorf("load verification token: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE account_action_tokens SET used_at = now() WHERE token_hash = $1`, tokenHash(token)); err != nil {
		return "", fmt.Errorf("consume verification token: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE users SET email_verified_at = now(), updated_at = now() WHERE id = $1::uuid`, userID); err != nil {
		return "", fmt.Errorf("verify email: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return "", fmt.Errorf("commit email verification: %w", err)
	}
	s.recordAudit(ctx, userID, "auth.email.verify", email)
	return email, nil
}

func (s *Service) RequestPasswordReset(ctx context.Context, email string) (string, string, error) {
	normalized, err := normalizeEmail(email)
	if err != nil {
		return "", "", nil
	}
	var userID, recipient string
	err = s.pool.QueryRow(ctx, `
		SELECT id::text, email FROM users
		WHERE lower(email) = $1 AND suspended_at IS NULL
	`, normalized).Scan(&userID, &recipient)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", "", nil
		}
		return "", "", fmt.Errorf("find reset user: %w", err)
	}
	token, err := s.createAccountToken(ctx, userID, "reset_password", PasswordResetTTL)
	if err != nil {
		return "", "", err
	}
	return token, recipient, nil
}

func (s *Service) ResetPassword(ctx context.Context, token, newPassword string) (string, error) {
	if token == "" {
		return "", ErrTokenInvalid
	}
	if len(newPassword) < minPasswordLength || len(newPassword) > maxPasswordLength {
		return "", ErrWeakPassword
	}
	hash, err := s.hasher.HashContext(ctx, newPassword)
	if err != nil {
		return "", fmt.Errorf("hash reset password: %w", err)
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", fmt.Errorf("begin password reset: %w", err)
	}
	defer tx.Rollback(ctx)

	var userID, email string
	err = tx.QueryRow(ctx, `
		SELECT t.user_id::text, u.email
		FROM account_action_tokens t
		JOIN users u ON u.id = t.user_id
		WHERE t.token_hash = $1 AND t.purpose = 'reset_password'
		  AND t.used_at IS NULL AND t.expires_at > $2
		  AND u.suspended_at IS NULL
		FOR UPDATE
	`, tokenHash(token), s.now().UTC()).Scan(&userID, &email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrTokenInvalid
		}
		return "", fmt.Errorf("load reset token: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE account_action_tokens SET used_at = now() WHERE token_hash = $1`, tokenHash(token)); err != nil {
		return "", fmt.Errorf("consume reset token: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2::uuid`, hash, userID); err != nil {
		return "", fmt.Errorf("update reset password: %w", err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1::uuid`, userID); err != nil {
		return "", fmt.Errorf("revoke sessions after reset: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return "", fmt.Errorf("commit password reset: %w", err)
	}
	s.recordAudit(ctx, userID, "auth.password.reset", email)
	return email, nil
}

func (s *Service) ListUserSessions(ctx context.Context, userID, currentSessionID string) ([]AccountSession, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id::text, COALESCE(user_agent, ''), created_at, last_seen_at, expires_at
		FROM sessions
		WHERE user_id = $1::uuid AND mode = 'account' AND expires_at > $2
		ORDER BY last_seen_at DESC
	`, userID, s.now().UTC())
	if err != nil {
		return nil, fmt.Errorf("list sessions: %w", err)
	}
	defer rows.Close()
	sessions := []AccountSession{}
	for rows.Next() {
		var session AccountSession
		if err := rows.Scan(&session.ID, &session.UserAgent, &session.CreatedAt, &session.LastSeenAt, &session.ExpiresAt); err != nil {
			return nil, fmt.Errorf("scan session: %w", err)
		}
		session.Current = session.ID == currentSessionID
		sessions = append(sessions, session)
	}
	return sessions, rows.Err()
}

func (s *Service) RevokeUserSession(ctx context.Context, userID, sessionID string) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE id = $1::uuid AND user_id = $2::uuid`, sessionID, userID)
	if err != nil {
		return fmt.Errorf("revoke session: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrSessionNotFound
	}
	return nil
}

func (s *Service) RevokeOtherUserSessions(ctx context.Context, userID, currentSessionID string) (int64, error) {
	tag, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1::uuid AND id <> $2::uuid`, userID, currentSessionID)
	if err != nil {
		return 0, fmt.Errorf("revoke other sessions: %w", err)
	}
	s.recordAudit(ctx, userID, "auth.sessions.revoke_others", "")
	return tag.RowsAffected(), nil
}

func (s *Service) createAccountToken(ctx context.Context, userID, purpose string, ttl time.Duration) (string, error) {
	token, hash, err := newSessionToken()
	if err != nil {
		return "", err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", fmt.Errorf("begin account token: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `
		UPDATE account_action_tokens SET used_at = now()
		WHERE user_id = $1::uuid AND purpose = $2 AND used_at IS NULL
	`, userID, purpose); err != nil {
		return "", fmt.Errorf("invalidate account tokens: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO account_action_tokens (user_id, purpose, token_hash, expires_at)
		VALUES ($1::uuid, $2, $3, $4)
	`, userID, purpose, hash, s.now().UTC().Add(ttl)); err != nil {
		return "", fmt.Errorf("create account token: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return "", fmt.Errorf("commit account token: %w", err)
	}
	return token, nil
}
