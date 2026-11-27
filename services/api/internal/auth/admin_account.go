package auth

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var (
	ErrSelfSuspend  = errors.New("cannot suspend your own admin account")
	ErrInvalidGrace = errors.New("grace period must be between 0 and 365 days")
)

func (s *Service) SetUserSuspension(ctx context.Context, actorID, userID string, suspended bool, reason string) (AdminUser, error) {
	if actorID == userID && suspended {
		return AdminUser{}, ErrSelfSuspend
	}
	reason = strings.TrimSpace(reason)
	if len(reason) > 240 {
		reason = reason[:240]
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return AdminUser{}, fmt.Errorf("begin suspension update: %w", err)
	}
	defer tx.Rollback(ctx)
	var email string
	if err := tx.QueryRow(ctx, `SELECT email FROM users WHERE id = $1::uuid`, userID).Scan(&email); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return AdminUser{}, ErrUserNotFound
		}
		return AdminUser{}, fmt.Errorf("find suspension user: %w", err)
	}
	if suspended {
		if _, err := tx.Exec(ctx, `
			UPDATE users SET suspended_at = now(), suspended_reason = $1, updated_at = now()
			WHERE id = $2::uuid
		`, reason, userID); err != nil {
			return AdminUser{}, fmt.Errorf("suspend user: %w", err)
		}
		if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1::uuid`, userID); err != nil {
			return AdminUser{}, fmt.Errorf("revoke suspended sessions: %w", err)
		}
	} else {
		if _, err := tx.Exec(ctx, `
			UPDATE users SET suspended_at = NULL, suspended_reason = NULL, updated_at = now()
			WHERE id = $1::uuid
		`, userID); err != nil {
			return AdminUser{}, fmt.Errorf("restore user: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return AdminUser{}, fmt.Errorf("commit suspension update: %w", err)
	}
	action := "admin.user.restore"
	if suspended {
		action = "admin.user.suspend"
	}
	s.recordAudit(ctx, actorID, action, email)
	return s.getAdminUser(ctx, userID)
}

func (s *Service) SetUserBillingExempt(ctx context.Context, actorID, userID string, exempt bool) (AdminUser, error) {
	var email string
	err := s.pool.QueryRow(ctx, `
		UPDATE users SET billing_exempt = $1, updated_at = now()
		WHERE id = $2::uuid
		RETURNING email
	`, exempt, userID).Scan(&email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return AdminUser{}, ErrUserNotFound
		}
		return AdminUser{}, fmt.Errorf("update billing exemption: %w", err)
	}
	action := "admin.user.comp.remove"
	if exempt {
		action = "admin.user.comp"
	}
	s.recordAudit(ctx, actorID, action, email)
	return s.getAdminUser(ctx, userID)
}

func (s *Service) SetUserGrace(ctx context.Context, actorID, userID string, days int) (AdminUser, error) {
	if days < 0 || days > 365 {
		return AdminUser{}, ErrInvalidGrace
	}
	var until *time.Time
	if days > 0 {
		value := s.now().UTC().Add(time.Duration(days) * 24 * time.Hour)
		until = &value
	}
	var email string
	err := s.pool.QueryRow(ctx, `
		UPDATE users SET grace_until = $1, updated_at = now()
		WHERE id = $2::uuid
		RETURNING email
	`, until, userID).Scan(&email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return AdminUser{}, ErrUserNotFound
		}
		return AdminUser{}, fmt.Errorf("update grace period: %w", err)
	}
	s.recordAudit(ctx, actorID, "admin.user.grace", email)
	return s.getAdminUser(ctx, userID)
}

func (s *Service) CreateSupportPasswordReset(ctx context.Context, actorID, userID string) (string, string, error) {
	var email string
	if err := s.pool.QueryRow(ctx, `SELECT email FROM users WHERE id = $1::uuid`, userID).Scan(&email); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", "", ErrUserNotFound
		}
		return "", "", fmt.Errorf("find reset user: %w", err)
	}
	token, err := s.createAccountToken(ctx, userID, "reset_password", PasswordResetTTL)
	if err != nil {
		return "", "", err
	}
	s.recordAudit(ctx, actorID, "admin.user.password_reset", email)
	return token, email, nil
}
