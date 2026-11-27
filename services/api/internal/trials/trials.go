package trials

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const DailySeconds = 15 * 60

var ErrAppNotFound = errors.New("app not found or not live")

type Status struct {
	Premium          bool      `json:"premium"`
	AppPremium       bool      `json:"appPremium"`
	Allowed          bool      `json:"allowed"`
	RemainingSeconds int       `json:"remainingSeconds"`
	ResetsAt         time.Time `json:"resetsAt"`
}

type Service struct {
	pool *pgxpool.Pool
	now  func() time.Time
}

func New(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool, now: time.Now}
}

func (s *Service) Start(ctx context.Context, userID, appID string, premium bool) (Status, error) {
	now := s.now().UTC()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Status{}, fmt.Errorf("begin trial: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, userID+":"+appID); err != nil {
		return Status{}, fmt.Errorf("lock trial: %w", err)
	}

	catalogPremium, live, err := appState(ctx, tx, appID)
	if err != nil {
		return Status{}, err
	}
	if !live {
		return Status{}, ErrAppNotFound
	}
	if !catalogPremium || premium {
		if err := tx.Commit(ctx); err != nil {
			return Status{}, fmt.Errorf("commit trial check: %w", err)
		}
		return Status{Premium: premium, AppPremium: catalogPremium, Allowed: true}, nil
	}

	if err := finalizeActive(ctx, tx, userID, appID, now); err != nil {
		return Status{}, err
	}
	used, err := usageFor(ctx, tx, userID, appID, now)
	if err != nil {
		return Status{}, err
	}
	remaining := max(0, DailySeconds-used)
	if remaining == 0 {
		if err := tx.Commit(ctx); err != nil {
			return Status{}, fmt.Errorf("commit exhausted trial: %w", err)
		}
		return Status{AppPremium: true, Allowed: false, RemainingSeconds: 0, ResetsAt: nextReset(now)}, nil
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO app_trial_sessions (user_id, app_id, started_at, usage_date)
		VALUES ($1::uuid, $2, $3, $4::date)
	`, userID, appID, now, now.Format("2006-01-02")); err != nil {
		return Status{}, fmt.Errorf("start trial session: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Status{}, fmt.Errorf("commit trial start: %w", err)
	}
	return Status{AppPremium: true, Allowed: true, RemainingSeconds: remaining, ResetsAt: nextReset(now)}, nil
}

func (s *Service) Stop(ctx context.Context, userID, appID string, premium bool) (Status, error) {
	now := s.now().UTC()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Status{}, fmt.Errorf("begin trial stop: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, userID+":"+appID); err != nil {
		return Status{}, fmt.Errorf("lock trial: %w", err)
	}

	catalogPremium, live, err := appState(ctx, tx, appID)
	if err != nil {
		return Status{}, err
	}
	if !live {
		return Status{}, ErrAppNotFound
	}
	if !catalogPremium || premium {
		if err := tx.Commit(ctx); err != nil {
			return Status{}, fmt.Errorf("commit trial stop check: %w", err)
		}
		return Status{Premium: premium, AppPremium: catalogPremium, Allowed: true}, nil
	}
	if err := finalizeActive(ctx, tx, userID, appID, now); err != nil {
		return Status{}, err
	}
	used, err := usageFor(ctx, tx, userID, appID, now)
	if err != nil {
		return Status{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Status{}, fmt.Errorf("commit trial stop: %w", err)
	}
	remaining := max(0, DailySeconds-used)
	return Status{AppPremium: true, Allowed: remaining > 0, RemainingSeconds: remaining, ResetsAt: nextReset(now)}, nil
}

func appState(ctx context.Context, tx pgx.Tx, appID string) (premium bool, live bool, err error) {
	err = tx.QueryRow(ctx, `
		SELECT a.premium,
		       EXISTS (
		           SELECT 1 FROM app_releases r
		           WHERE r.app_id = a.id AND r.visibility = 'all'
		             AND r.status = 'published'
		       )
		FROM apps a
		WHERE a.id = $1 AND a.enabled = true
	`, appID).Scan(&premium, &live)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return false, false, ErrAppNotFound
		}
		return false, false, fmt.Errorf("load app state: %w", err)
	}
	return premium, live, nil
}

func finalizeActive(ctx context.Context, tx pgx.Tx, userID, appID string, now time.Time) error {
	var sessionID, usageDate string
	var startedAt time.Time
	err := tx.QueryRow(ctx, `
		SELECT id::text, started_at, usage_date::text
		FROM app_trial_sessions
		WHERE user_id = $1::uuid AND app_id = $2 AND ended_at IS NULL
		FOR UPDATE
	`, userID, appID).Scan(&sessionID, &startedAt, &usageDate)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return fmt.Errorf("load active trial: %w", err)
	}
	elapsed := int(now.Sub(startedAt).Seconds())
	if elapsed < 0 {
		elapsed = 0
	}
	if elapsed > DailySeconds {
		elapsed = DailySeconds
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO app_trial_usage (user_id, app_id, usage_date, seconds_used)
		VALUES ($1::uuid, $2, $3::date, LEAST($4::int, $5::int))
		ON CONFLICT (user_id, app_id, usage_date) DO UPDATE
		SET seconds_used = LEAST($5::int, app_trial_usage.seconds_used + $4::int),
		    updated_at = now()
	`, userID, appID, usageDate, elapsed, DailySeconds); err != nil {
		return fmt.Errorf("charge trial: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE app_trial_sessions SET ended_at = $1 WHERE id = $2::uuid`, now, sessionID); err != nil {
		return fmt.Errorf("end trial session: %w", err)
	}
	return nil
}

func usageFor(ctx context.Context, tx pgx.Tx, userID, appID string, now time.Time) (int, error) {
	var used int
	err := tx.QueryRow(ctx, `
		SELECT COALESCE(seconds_used, 0)
		FROM app_trial_usage
		WHERE user_id = $1::uuid AND app_id = $2 AND usage_date = $3::date
	`, userID, appID, now.Format("2006-01-02")).Scan(&used)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, nil
		}
		return 0, fmt.Errorf("read trial usage: %w", err)
	}
	return used, nil
}

func nextReset(now time.Time) time.Time {
	return time.Date(now.Year(), now.Month(), now.Day()+1, 0, 0, 0, 0, time.UTC)
}
