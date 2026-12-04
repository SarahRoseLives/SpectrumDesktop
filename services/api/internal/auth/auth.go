package auth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"net/mail"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	AccountSessionTTL = 30 * 24 * time.Hour
	GuestSessionTTL   = 15 * time.Minute
	minPasswordLength = 8
	maxPasswordLength = 1024
)

var (
	ErrInvalidCredentials = errors.New("invalid credentials")
	ErrEmailTaken         = errors.New("email already registered")
	ErrInvalidEmail       = errors.New("invalid email address")
	ErrWeakPassword       = errors.New("password is too short")
	ErrSessionNotFound    = errors.New("session not found")
	ErrGuestRenewal       = errors.New("guest session cannot be renewed")
	ErrGuestDailyLimit    = errors.New("guest daily access limit reached")
	ErrInviteInvalid      = errors.New("invite is invalid, expired, or already used")
	ErrSubscription       = errors.New("an active subscription is required")
	ErrAccountSuspended   = errors.New("account is suspended")
	ErrTokenInvalid       = errors.New("token is invalid, expired, or already used")
)

type SignupInput struct {
	Email    string
	Name     string
	Password string
}

type User struct {
	ID                       string
	Email                    string
	Name                     string
	Role                     string
	SubscriptionStatus       string
	DesktopMode              string
	DesktopGap               int
	Accent                   string
	UIScale                  int
	ClockFormat              string
	OnboardingCompleted      bool
	BillingExempt            bool
	PatreonActive            bool
	EmailVerified            bool
	Premium                  bool
	GraceUntil               *time.Time
	PremiumTrialStartedAt    *time.Time
	PremiumTrialEndsAt       *time.Time
	PremiumTrialNoticeSeenAt *time.Time
	PremiumTrialEligible     bool
	CreatedAt                time.Time
}

type Session struct {
	ID                       string
	UserID                   string
	Email                    string
	Mode                     string
	Name                     string
	Role                     string
	SubscriptionStatus       string
	DesktopMode              string
	DesktopGap               int
	Accent                   string
	UIScale                  int
	ClockFormat              string
	OnboardingCompleted      bool
	BillingExempt            bool
	PatreonActive            bool
	EmailVerified            bool
	Premium                  bool
	GraceUntil               *time.Time
	PremiumTrialStartedAt    *time.Time
	PremiumTrialEndsAt       *time.Time
	PremiumTrialNoticeSeenAt *time.Time
	PremiumTrialEligible     bool
	PremiumTrialNoticeSeen   bool
	RenewedCount             int
	CreatedAt                time.Time
	ExpiresAt                time.Time
}

type Service struct {
	pool                        *pgxpool.Pool
	hasher                      *PasswordHasher
	ipKey                       []byte
	now                         func() time.Time
	guestDailyBypass            bool
	premiumTrialDays            int
	premiumTrialExcludeDomains  []string
	premiumTrialExcludePrefixes []string
	lastSeenMu                  sync.Mutex
	lastSeen                    map[string]time.Time
}

const sessionTouchInterval = 5 * time.Minute

func New(pool *pgxpool.Pool, sessionSecret []byte) *Service {
	return &Service{
		pool:     pool,
		hasher:   NewPasswordHasher(),
		ipKey:    sessionSecret,
		now:      time.Now,
		lastSeen: make(map[string]time.Time),
	}
}

func (s *Service) SetGuestDailyBypass(bypass bool) {
	s.guestDailyBypass = bypass
}

func (s *Service) SetPremiumTrialDays(days int, excludeDomains, excludePrefixes []string) {
	if days < 0 {
		days = 0
	}
	if days > 30 {
		days = 30
	}
	s.premiumTrialDays = days
	s.premiumTrialExcludeDomains = excludeDomains
	s.premiumTrialExcludePrefixes = excludePrefixes
}

func (s *Service) premiumTrialEmailExcluded(email string) bool {
	lowerEmail := strings.ToLower(email)
	at := strings.LastIndexByte(lowerEmail, '@')
	if at < 0 {
		return false
	}
	domain := lowerEmail[at+1:]
	for _, excluded := range s.premiumTrialExcludeDomains {
		if domain == strings.ToLower(strings.TrimSpace(excluded)) {
			return true
		}
	}
	for _, prefix := range s.premiumTrialExcludePrefixes {
		if strings.HasPrefix(lowerEmail[:at], strings.ToLower(strings.TrimSpace(prefix))) {
			return true
		}
	}
	return false
}

func (s *Service) Ping(ctx context.Context) error {
	return s.pool.Ping(ctx)
}

func (s *Service) Signup(ctx context.Context, input SignupInput, ip, userAgent string) (Session, string, error) {
	email, err := normalizeEmail(input.Email)
	if err != nil {
		return Session{}, "", err
	}
	if len(input.Password) < minPasswordLength {
		return Session{}, "", ErrWeakPassword
	}
	if len(input.Password) > maxPasswordLength {
		return Session{}, "", ErrWeakPassword
	}

	name := strings.TrimSpace(input.Name)
	if name == "" {
		name = strings.Split(email, "@")[0]
	}
	if len(name) > 80 {
		name = name[:80]
	}

	hash, err := s.hasher.HashContext(ctx, input.Password)
	if err != nil {
		return Session{}, "", fmt.Errorf("hash password: %w", err)
	}

	var user User
	err = s.pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash, subscription_status)
		VALUES ($1, $2, $3, 'free')
		RETURNING id::text, email, name, role, created_at
	`, email, name, hash).Scan(&user.ID, &user.Email, &user.Name, &user.Role, &user.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return Session{}, "", ErrEmailTaken
		}
		return Session{}, "", fmt.Errorf("create user: %w", err)
	}
	user.SubscriptionStatus = "free"
	user.DesktopMode = "tiling"
	user.DesktopGap = 10
	user.Accent = "#22d3ee"
	user.UIScale = 100
	user.ClockFormat = "12h"
	user.PremiumTrialEligible = true
	if err := s.ensurePremiumTrial(ctx, &user); err != nil {
		return Session{}, "", err
	}

	session, token, err := s.createSession(ctx, &user, "account", user.Name, user.Role, ip, userAgent)
	if err != nil {
		return Session{}, "", err
	}
	s.recordAudit(ctx, user.ID, "auth.signup", user.Email)
	return session, token, nil
}

func (s *Service) Login(ctx context.Context, email, password, ip, userAgent string) (Session, string, error) {
	normalized, err := normalizeEmail(email)
	if err != nil {
		return Session{}, "", ErrInvalidCredentials
	}

	var user User
	var passwordHash string
	var suspendedAt *time.Time
	err = s.pool.QueryRow(ctx, `
		SELECT u.id::text, u.email, u.name, u.role, u.password_hash, u.subscription_status,
		       COALESCE(p.desktop_mode, 'tiling'), COALESCE(p.desktop_gap, 10),
		       COALESCE(p.accent, '#22d3ee'), COALESCE(p.ui_scale, 100),
		       COALESCE(p.clock_format, '12h'),
		       COALESCE(p.onboarding_completed, false),
		       u.billing_exempt, u.patreon_active, u.email_verified_at IS NOT NULL, u.grace_until,
		       u.premium_trial_started_at, u.premium_trial_ends_at, u.premium_trial_notice_seen_at,
		       u.premium_trial_eligible, u.suspended_at, u.created_at
		FROM users u
		LEFT JOIN account_preferences p ON p.user_id = u.id
		WHERE lower(u.email) = $1
	`, normalized).Scan(&user.ID, &user.Email, &user.Name, &user.Role, &passwordHash, &user.SubscriptionStatus,
		&user.DesktopMode, &user.DesktopGap, &user.Accent, &user.UIScale, &user.ClockFormat, &user.OnboardingCompleted, &user.BillingExempt, &user.PatreonActive, &user.EmailVerified, &user.GraceUntil,
		&user.PremiumTrialStartedAt, &user.PremiumTrialEndsAt, &user.PremiumTrialNoticeSeenAt, &user.PremiumTrialEligible, &suspendedAt, &user.CreatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Session{}, "", ErrInvalidCredentials
		}
		return Session{}, "", fmt.Errorf("find user: %w", err)
	}
	verified, err := s.hasher.VerifyContext(ctx, password, passwordHash)
	if err != nil {
		return Session{}, "", fmt.Errorf("verify password: %w", err)
	}
	if !verified {
		s.recordAudit(ctx, "", "auth.login.failed", user.Email)
		return Session{}, "", ErrInvalidCredentials
	}
	if suspendedAt != nil {
		s.recordAudit(ctx, user.ID, "auth.login.suspended", user.Email)
		return Session{}, "", ErrAccountSuspended
	}
	if err := s.ensurePremiumTrial(ctx, &user); err != nil {
		return Session{}, "", err
	}

	session, token, err := s.createSession(ctx, &user, "account", user.Name, user.Role, ip, userAgent)
	if err != nil {
		return Session{}, "", err
	}
	s.recordAudit(ctx, user.ID, "auth.login", user.Email)
	return session, token, nil
}

func (s *Service) CreateSessionForUser(ctx context.Context, userID, ip, userAgent string) (Session, string, error) {
	var user User
	var suspendedAt *time.Time
	err := s.pool.QueryRow(ctx, `
		SELECT u.id::text, u.email, u.name, u.role, u.subscription_status,
		       COALESCE(p.desktop_mode, 'tiling'), COALESCE(p.desktop_gap, 10),
		       COALESCE(p.accent, '#22d3ee'), COALESCE(p.ui_scale, 100),
		       COALESCE(p.clock_format, '12h'),
		       COALESCE(p.onboarding_completed, false),
		       u.billing_exempt, u.patreon_active, u.email_verified_at IS NOT NULL, u.grace_until, u.suspended_at, u.created_at
		FROM users u
		LEFT JOIN account_preferences p ON p.user_id = u.id
		WHERE u.id = $1::uuid
	`, userID).Scan(&user.ID, &user.Email, &user.Name, &user.Role, &user.SubscriptionStatus,
		&user.DesktopMode, &user.DesktopGap, &user.Accent, &user.UIScale, &user.ClockFormat, &user.OnboardingCompleted, &user.BillingExempt, &user.PatreonActive, &user.EmailVerified, &user.GraceUntil,
		&user.PremiumTrialStartedAt, &user.PremiumTrialEndsAt, &user.PremiumTrialNoticeSeenAt, &user.PremiumTrialEligible, &suspendedAt, &user.CreatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Session{}, "", ErrUserNotFound
		}
		return Session{}, "", fmt.Errorf("find user for session: %w", err)
	}
	if suspendedAt != nil {
		return Session{}, "", ErrAccountSuspended
	}
	if err := s.ensurePremiumTrial(ctx, &user); err != nil {
		return Session{}, "", err
	}
	return s.createSession(ctx, &user, "account", user.Name, user.Role, ip, userAgent)
}

func (s *Service) CreateGuest(ctx context.Context, ip, userAgent string) (Session, string, error) {
	if s.guestDailyBypass {
		return s.createSession(ctx, nil, "guest", "guest", "guest", ip, userAgent)
	}
	now := s.now().UTC()
	ipHash := s.ipHash(ip)
	if len(ipHash) == 0 {
		ipHash = s.ipHash("unknown")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Session{}, "", fmt.Errorf("begin guest session: %w", err)
	}
	defer tx.Rollback(ctx)

	tag, err := tx.Exec(ctx, `
		INSERT INTO guest_daily_access (ip_hash, usage_date)
		VALUES ($1, $2)
		ON CONFLICT (ip_hash, usage_date) DO NOTHING
	`, ipHash, now.Format("2006-01-02"))
	if err != nil {
		return Session{}, "", fmt.Errorf("reserve guest access: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return Session{}, "", ErrGuestDailyLimit
	}
	session, token, err := s.insertSession(ctx, tx, nil, "guest", "guest", "guest", ip, userAgent, GuestSessionTTL)
	if err != nil {
		return Session{}, "", err
	}
	if _, err := tx.Exec(ctx, `UPDATE guest_daily_access SET session_id = $1::uuid WHERE ip_hash = $2 AND usage_date = $3`, session.ID, ipHash, now.Format("2006-01-02")); err != nil {
		return Session{}, "", fmt.Errorf("link guest access: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Session{}, "", fmt.Errorf("commit guest session: %w", err)
	}
	return session, token, nil
}

type Invite struct {
	ID        string     `json:"id"`
	CreatedBy string     `json:"createdBy"`
	UsedBy    string     `json:"usedBy,omitempty"`
	CreatedAt time.Time  `json:"createdAt"`
	ExpiresAt time.Time  `json:"expiresAt"`
	UsedAt    *time.Time `json:"usedAt,omitempty"`
}

type CreateInviteResult struct {
	Invite
	Token string `json:"token"`
}

func (s *Service) CreateInvite(ctx context.Context, actorID string, ttl time.Duration) (CreateInviteResult, error) {
	if ttl <= 0 {
		ttl = 7 * 24 * time.Hour
	}
	token, hash, err := newSessionToken()
	if err != nil {
		return CreateInviteResult{}, err
	}
	expires := s.now().UTC().Add(ttl)
	var invite Invite
	err = s.pool.QueryRow(ctx, `
		INSERT INTO account_invites (token_hash, created_by, expires_at)
		VALUES ($1, NULLIF($2, '')::uuid, $3)
		RETURNING id::text, created_at, expires_at
	`, hash, actorID, expires).Scan(&invite.ID, &invite.CreatedAt, &invite.ExpiresAt)
	if err != nil {
		return CreateInviteResult{}, fmt.Errorf("create invite: %w", err)
	}
	if actorID != "" {
		_ = s.pool.QueryRow(ctx, `SELECT email FROM users WHERE id = $1::uuid`, actorID).Scan(&invite.CreatedBy)
	}
	s.recordAudit(ctx, actorID, "admin.invite.create", invite.ID)
	return CreateInviteResult{Invite: invite, Token: token}, nil
}

func (s *Service) ListInvites(ctx context.Context, limit int) ([]Invite, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.pool.Query(ctx, `
		SELECT i.id::text, COALESCE(c.email, ''), COALESCE(u.email, ''),
		       i.created_at, i.expires_at, i.used_at
		FROM account_invites i
		LEFT JOIN users c ON c.id = i.created_by
		LEFT JOIN users u ON u.id = i.used_by
		ORDER BY i.created_at DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, fmt.Errorf("list invites: %w", err)
	}
	defer rows.Close()
	invites := []Invite{}
	for rows.Next() {
		var invite Invite
		if err := rows.Scan(&invite.ID, &invite.CreatedBy, &invite.UsedBy, &invite.CreatedAt, &invite.ExpiresAt, &invite.UsedAt); err != nil {
			return nil, fmt.Errorf("scan invite: %w", err)
		}
		invites = append(invites, invite)
	}
	return invites, rows.Err()
}

func (s *Service) SignupWithInvite(ctx context.Context, input SignupInput, inviteToken, ip, userAgent string) (Session, string, error) {
	email, err := normalizeEmail(input.Email)
	if err != nil {
		return Session{}, "", err
	}
	if len(input.Password) < minPasswordLength || len(input.Password) > maxPasswordLength {
		return Session{}, "", ErrWeakPassword
	}
	if inviteToken == "" {
		return Session{}, "", ErrInviteInvalid
	}
	name := strings.TrimSpace(input.Name)
	if name == "" {
		name = strings.Split(email, "@")[0]
	}
	if len(name) > 80 {
		name = name[:80]
	}
	hash, err := s.hasher.HashContext(ctx, input.Password)
	if err != nil {
		return Session{}, "", fmt.Errorf("hash password: %w", err)
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Session{}, "", fmt.Errorf("begin invite signup: %w", err)
	}
	defer tx.Rollback(ctx)

	var inviteID string
	err = tx.QueryRow(ctx, `
		SELECT id::text FROM account_invites
		WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2
		FOR UPDATE
	`, tokenHash(inviteToken), s.now().UTC()).Scan(&inviteID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Session{}, "", ErrInviteInvalid
		}
		return Session{}, "", fmt.Errorf("load invite: %w", err)
	}
	var user User
	err = tx.QueryRow(ctx, `
		INSERT INTO users
			(email, name, password_hash, role, subscription_status, billing_exempt)
		VALUES ($1, $2, $3, 'member', 'active', true)
		RETURNING id::text, email, name, role, created_at
	`, email, name, hash).Scan(&user.ID, &user.Email, &user.Name, &user.Role, &user.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return Session{}, "", ErrEmailTaken
		}
		return Session{}, "", fmt.Errorf("create invited user: %w", err)
	}
	user.SubscriptionStatus = "free"
	user.DesktopMode = "tiling"
	user.DesktopGap = 10
	user.Accent = "#22d3ee"
	user.UIScale = 100
	user.ClockFormat = "12h"
	user.BillingExempt = true
	session, token, err := s.insertSession(ctx, tx, &user, "account", user.Name, user.Role, ip, userAgent, AccountSessionTTL)
	if err != nil {
		return Session{}, "", err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE account_invites SET used_at = now(), used_by = $1::uuid WHERE id = $2::uuid
	`, user.ID, inviteID); err != nil {
		return Session{}, "", fmt.Errorf("consume invite: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Session{}, "", fmt.Errorf("commit invite signup: %w", err)
	}
	s.recordAudit(ctx, user.ID, "auth.invite_signup", email)
	return session, token, nil
}

func (s *Service) LookupSession(ctx context.Context, token string) (Session, error) {
	if token == "" {
		return Session{}, ErrSessionNotFound
	}
	hash := tokenHash(token)
	var session Session
	err := s.pool.QueryRow(ctx, `
		SELECT s.id::text, COALESCE(s.user_id::text, ''), COALESCE(u.email, ''),
		       s.mode, s.name, COALESCE(u.role, s.role), COALESCE(u.subscription_status, ''),
		       COALESCE(p.desktop_mode, 'tiling'), COALESCE(p.desktop_gap, 10),
		       COALESCE(p.accent, '#22d3ee'), COALESCE(p.ui_scale, 100),
		       COALESCE(p.clock_format, '12h'),
		       COALESCE(p.onboarding_completed, s.mode = 'guest'),
		       COALESCE(u.billing_exempt, false), COALESCE(u.patreon_active, false),
		       COALESCE(u.email_verified_at IS NOT NULL, false), u.grace_until,
		       u.premium_trial_started_at, u.premium_trial_ends_at, u.premium_trial_notice_seen_at,
		       u.premium_trial_eligible, s.renewed_count, s.created_at, s.expires_at
		FROM sessions s
		LEFT JOIN users u ON u.id = s.user_id
		LEFT JOIN account_preferences p ON p.user_id = u.id
		WHERE s.token_hash = $1 AND s.expires_at > $2
		  AND (s.mode = 'guest' OR u.suspended_at IS NULL)
	`, hash, s.now().UTC()).Scan(
		&session.ID,
		&session.UserID,
		&session.Email,
		&session.Mode,
		&session.Name,
		&session.Role,
		&session.SubscriptionStatus,
		&session.DesktopMode,
		&session.DesktopGap,
		&session.Accent,
		&session.UIScale,
		&session.ClockFormat,
		&session.OnboardingCompleted,
		&session.BillingExempt,
		&session.PatreonActive,
		&session.EmailVerified,
		&session.GraceUntil,
		&session.PremiumTrialStartedAt,
		&session.PremiumTrialEndsAt,
		&session.PremiumTrialNoticeSeenAt,
		&session.PremiumTrialEligible,
		&session.RenewedCount,
		&session.CreatedAt,
		&session.ExpiresAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Session{}, ErrSessionNotFound
		}
		return Session{}, fmt.Errorf("lookup session: %w", err)
	}
	if session.Mode == "account" {
		user := User{
			ID: session.UserID, Email: session.Email, Role: session.Role,
			SubscriptionStatus: session.SubscriptionStatus, BillingExempt: session.BillingExempt,
			PatreonActive: session.PatreonActive, GraceUntil: session.GraceUntil,
			PremiumTrialStartedAt:    session.PremiumTrialStartedAt,
			PremiumTrialEndsAt:       session.PremiumTrialEndsAt,
			PremiumTrialNoticeSeenAt: session.PremiumTrialNoticeSeenAt,
			PremiumTrialEligible:     session.PremiumTrialEligible,
		}
		if err := s.ensurePremiumTrial(ctx, &user); err != nil {
			return Session{}, err
		}
		session.PremiumTrialStartedAt = user.PremiumTrialStartedAt
		session.PremiumTrialEndsAt = user.PremiumTrialEndsAt
		session.PremiumTrialNoticeSeenAt = user.PremiumTrialNoticeSeenAt
	}
	session.Premium = premiumFor(session.Role, session.BillingExempt, session.PatreonActive, session.SubscriptionStatus, session.GraceUntil, session.PremiumTrialEndsAt, s.now().UTC())
	session.PremiumTrialNoticeSeen = session.PremiumTrialNoticeSeenAt != nil
	s.touchSession(ctx, session.ID)
	return session, nil
}

func (s *Service) touchSession(ctx context.Context, sessionID string) {
	now := s.now().UTC()
	s.lastSeenMu.Lock()
	last, seen := s.lastSeen[sessionID]
	if seen && now.Sub(last) < sessionTouchInterval {
		s.lastSeenMu.Unlock()
		return
	}
	s.lastSeen[sessionID] = now
	if len(s.lastSeen) > 10_000 {
		for id, touched := range s.lastSeen {
			if now.Sub(touched) > 2*sessionTouchInterval {
				delete(s.lastSeen, id)
			}
		}
	}
	s.lastSeenMu.Unlock()
	_, _ = s.pool.Exec(ctx, `
		UPDATE sessions SET last_seen_at = $1
		WHERE id = $2::uuid AND last_seen_at < $3
	`, now, sessionID, now.Add(-sessionTouchInterval))
}

func (s *Service) RenewGuest(context.Context, string, string) (Session, error) {
	return Session{}, ErrGuestRenewal
}

func (s *Service) DeleteSession(ctx context.Context, token string) error {
	if token == "" {
		return nil
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, tokenHash(token))
	if err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}

func (s *Service) DeleteExpired(ctx context.Context) error {
	now := s.now().UTC()
	if _, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE expires_at <= $1`, now); err != nil {
		return fmt.Errorf("delete expired sessions: %w", err)
	}
	if _, err := s.pool.Exec(ctx, `DELETE FROM guest_daily_access WHERE usage_date < $1::date`, now.AddDate(0, 0, -2).Format("2006-01-02")); err != nil {
		return fmt.Errorf("delete old guest access: %w", err)
	}
	return nil
}

func (s *Service) createSession(ctx context.Context, user *User, mode, name, role, ip, userAgent string) (Session, string, error) {
	ttl := AccountSessionTTL
	if mode == "guest" {
		ttl = GuestSessionTTL
	}
	return s.insertSession(ctx, s.pool, user, mode, name, role, ip, userAgent, ttl)
}

type sessionQuerier interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
	QueryRow(context.Context, string, ...any) pgx.Row
}

func (s *Service) insertSession(ctx context.Context, q sessionQuerier, user *User, mode, name, role, ip, userAgent string, ttl time.Duration) (Session, string, error) {
	token, hash, err := newSessionToken()
	if err != nil {
		return Session{}, "", err
	}
	expires := s.now().UTC().Add(ttl)
	userID := ""
	email := ""
	subscriptionStatus := ""
	desktopMode := "tiling"
	desktopGap := 10
	accent := "#22d3ee"
	uiScale := 100
	clockFormat := "12h"
	onboardingCompleted := mode == "guest"
	billingExempt := false
	patreonActive := false
	emailVerified := false
	var graceUntil *time.Time
	var premiumTrialEndsAt *time.Time
	var premiumTrialNoticeSeenAt *time.Time
	if user != nil {
		userID = user.ID
		email = user.Email
		subscriptionStatus = user.SubscriptionStatus
		desktopMode = user.DesktopMode
		desktopGap = user.DesktopGap
		accent = user.Accent
		uiScale = user.UIScale
		if user.ClockFormat != "" {
			clockFormat = user.ClockFormat
		}
		onboardingCompleted = user.OnboardingCompleted
		billingExempt = user.BillingExempt
		patreonActive = user.PatreonActive
		emailVerified = user.EmailVerified
		graceUntil = user.GraceUntil
		premiumTrialEndsAt = user.PremiumTrialEndsAt
		premiumTrialNoticeSeenAt = user.PremiumTrialNoticeSeenAt
	}

	var session Session
	err = q.QueryRow(ctx, `
		INSERT INTO sessions (user_id, token_hash, mode, name, role, ip_hash, user_agent, expires_at)
		VALUES (NULLIF($1, '')::uuid, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id::text, created_at, expires_at
	`, userID, hash, mode, name, role, s.ipHash(ip), userAgent, expires).Scan(
		&session.ID,
		&session.CreatedAt,
		&session.ExpiresAt,
	)
	if err != nil {
		return Session{}, "", fmt.Errorf("create session: %w", err)
	}
	session.UserID = userID
	session.Email = email
	session.Mode = mode
	session.Name = name
	session.Role = role
	session.SubscriptionStatus = subscriptionStatus
	session.DesktopMode = desktopMode
	session.DesktopGap = desktopGap
	session.Accent = accent
	session.UIScale = uiScale
	session.ClockFormat = clockFormat
	session.OnboardingCompleted = onboardingCompleted
	session.BillingExempt = billingExempt
	session.PatreonActive = patreonActive
	session.EmailVerified = emailVerified
	session.GraceUntil = graceUntil
	session.PremiumTrialEndsAt = premiumTrialEndsAt
	session.PremiumTrialNoticeSeen = premiumTrialNoticeSeenAt != nil
	session.Premium = premiumFor(role, billingExempt, patreonActive, subscriptionStatus, graceUntil, premiumTrialEndsAt, s.now().UTC())
	return session, token, nil
}

func premiumFor(role string, billingExempt, patreonActive bool, subscriptionStatus string, graceUntil, premiumTrialEndsAt *time.Time, now time.Time) bool {
	if role == "admin" || billingExempt || patreonActive {
		return true
	}
	if subscriptionStatus == "active" || subscriptionStatus == "trialing" {
		return true
	}
	if graceUntil != nil && graceUntil.After(now) {
		return true
	}
	return premiumTrialEndsAt != nil && premiumTrialEndsAt.After(now)
}

func (s *Service) ensurePremiumTrial(ctx context.Context, user *User) error {
	if s.premiumTrialDays <= 0 || user == nil || !user.PremiumTrialEligible || user.PremiumTrialStartedAt != nil || s.premiumTrialEmailExcluded(user.Email) {
		return nil
	}
	now := s.now().UTC()
	if user.Role != "member" || user.BillingExempt || user.PatreonActive ||
		user.SubscriptionStatus == "active" || user.SubscriptionStatus == "trialing" || user.SubscriptionStatus == "past_due" ||
		(user.GraceUntil != nil && user.GraceUntil.After(now)) {
		return nil
	}
	ends := now.Add(time.Duration(s.premiumTrialDays) * 24 * time.Hour)
	var startedAt, endsAt time.Time
	var noticeSeenAt *time.Time
	err := s.pool.QueryRow(ctx, `
		UPDATE users
		SET premium_trial_started_at = $2, premium_trial_ends_at = $3, updated_at = now()
		WHERE id = $1::uuid
		  AND premium_trial_eligible = true
		  AND premium_trial_started_at IS NULL
		  AND role = 'member'
		  AND NOT billing_exempt
		  AND NOT patreon_active
		  AND subscription_status NOT IN ('active', 'trialing', 'past_due')
		  AND (grace_until IS NULL OR grace_until <= $2)
		RETURNING premium_trial_started_at, premium_trial_ends_at, premium_trial_notice_seen_at
	`, user.ID, now, ends).Scan(&startedAt, &endsAt, &noticeSeenAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("start premium trial: %w", err)
	}
	user.PremiumTrialStartedAt = &startedAt
	user.PremiumTrialEndsAt = &endsAt
	user.PremiumTrialNoticeSeenAt = noticeSeenAt
	return nil
}

func (s *Service) MarkPremiumTrialNoticeSeen(ctx context.Context, userID string) (time.Time, error) {
	now := s.now().UTC()
	tag, err := s.pool.Exec(ctx, `
		UPDATE users SET premium_trial_notice_seen_at = COALESCE(premium_trial_notice_seen_at, $2), updated_at = now()
		WHERE id = $1::uuid AND premium_trial_started_at IS NOT NULL
	`, userID, now)
	if err != nil {
		return time.Time{}, fmt.Errorf("mark premium trial notice seen: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return time.Time{}, ErrUserNotFound
	}
	return now, nil
}

func (s *Service) ipHash(ip string) []byte {
	if ip == "" {
		return nil
	}
	mac := hmac.New(sha256.New, s.ipKey)
	_, _ = mac.Write([]byte(ip))
	return mac.Sum(nil)
}

func (s *Service) recordAudit(ctx context.Context, actorID, action, subject string) {
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO audit_log (actor_user_id, action, subject)
		VALUES (NULLIF($1, '')::uuid, $2, $3)
	`, actorID, action, subject); err != nil {
		slog.Warn("record audit event", "action", action, "error", err)
	}
}

func normalizeEmail(value string) (string, error) {
	email := strings.ToLower(strings.TrimSpace(value))
	if email == "" {
		return "", ErrInvalidEmail
	}
	address, err := mail.ParseAddress(email)
	if err != nil || address.Address != email {
		return "", ErrInvalidEmail
	}
	return email, nil
}

func newSessionToken() (string, []byte, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", nil, fmt.Errorf("generate session token: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	return token, tokenHash(token), nil
}

func tokenHash(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

type AdminOverview struct {
	Users           int64 `json:"users"`
	Admins          int64 `json:"admins"`
	Customers       int64 `json:"customers"`
	ActiveCustomers int64 `json:"activeCustomers"`
	PastDue         int64 `json:"pastDue"`
	Sessions        int64 `json:"sessions"`
	Guests          int64 `json:"guests"`
	AuditEvents     int64 `json:"auditEvents"`
}

type AdminUser struct {
	ID                 string     `json:"id"`
	Email              string     `json:"email"`
	Name               string     `json:"name"`
	Role               string     `json:"role"`
	SubscriptionStatus string     `json:"subscriptionStatus"`
	CurrentPeriodEnd   *time.Time `json:"currentPeriodEnd,omitempty"`
	CancelAtPeriodEnd  bool       `json:"cancelAtPeriodEnd"`
	StripeLinked       bool       `json:"stripeLinked"`
	BillingExempt      bool       `json:"billingExempt"`
	PatreonActive      bool       `json:"patreonActive"`
	PatreonLinked      bool       `json:"patreonLinked"`
	Premium            bool       `json:"premium"`
	EmailVerified      bool       `json:"emailVerified"`
	SuspendedAt        *time.Time `json:"suspendedAt,omitempty"`
	SuspendedReason    string     `json:"suspendedReason,omitempty"`
	GraceUntil         *time.Time `json:"graceUntil,omitempty"`
	PremiumTrialEndsAt *time.Time `json:"premiumTrialEndsAt,omitempty"`
	CreatedAt          time.Time  `json:"createdAt"`
	LastSeenAt         *time.Time `json:"lastSeenAt,omitempty"`
	SessionCount       int64      `json:"sessionCount"`
}

type AuditEvent struct {
	ID         int64     `json:"id"`
	ActorEmail string    `json:"actorEmail"`
	Action     string    `json:"action"`
	Subject    string    `json:"subject"`
	CreatedAt  time.Time `json:"createdAt"`
}

var (
	ErrUserNotFound = errors.New("user not found")
	ErrInvalidRole  = errors.New("invalid role")
	ErrLastAdmin    = errors.New("cannot remove the last admin")
	ErrSelfDemote   = errors.New("cannot demote your own admin account")
)

func (s *Service) EnsureAdmin(ctx context.Context, email string) (bool, error) {
	if email == "" {
		return false, nil
	}
	var role string
	err := s.pool.QueryRow(ctx, `SELECT role FROM users WHERE lower(email) = lower($1)`, email).Scan(&role)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return false, nil
		}
		return false, fmt.Errorf("find bootstrap admin: %w", err)
	}
	if role == "admin" {
		return true, nil
	}
	if _, err := s.pool.Exec(ctx, `UPDATE users SET role = 'admin', updated_at = now() WHERE lower(email) = lower($1)`, email); err != nil {
		return false, fmt.Errorf("promote bootstrap admin: %w", err)
	}
	return true, nil
}

func (s *Service) AdminOverview(ctx context.Context) (AdminOverview, error) {
	var overview AdminOverview
	err := s.pool.QueryRow(ctx, `
		SELECT
			(SELECT count(*) FROM users),
			(SELECT count(*) FROM users WHERE role = 'admin'),
			(SELECT count(*) FROM users WHERE role = 'member'),
			(SELECT count(*) FROM users WHERE role = 'member' AND subscription_status IN ('active', 'trialing')),
			(SELECT count(*) FROM users WHERE role = 'member' AND subscription_status = 'past_due'),
			(SELECT count(*) FROM sessions),
			(SELECT count(*) FROM sessions WHERE mode = 'guest'),
			(SELECT count(*) FROM audit_log)
	`).Scan(&overview.Users, &overview.Admins, &overview.Customers, &overview.ActiveCustomers, &overview.PastDue, &overview.Sessions, &overview.Guests, &overview.AuditEvents)
	if err != nil {
		return AdminOverview{}, fmt.Errorf("admin overview: %w", err)
	}
	return overview, nil
}

func (s *Service) ListUsers(ctx context.Context) ([]AdminUser, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT u.id::text, u.email, u.name, u.role, u.subscription_status,
		       u.subscription_current_period_end, u.subscription_cancel_at_period_end,
		       (u.stripe_customer_id IS NOT NULL AND u.stripe_subscription_id IS NOT NULL),
		       u.billing_exempt, u.patreon_active,
		       EXISTS (SELECT 1 FROM patreon_accounts pa WHERE pa.user_id = u.id),
		       u.email_verified_at IS NOT NULL,
		       u.suspended_at, COALESCE(u.suspended_reason, ''), u.grace_until,
		       u.premium_trial_ends_at, u.created_at, max(s.last_seen_at), count(s.id)
		FROM users u
		LEFT JOIN sessions s ON s.user_id = u.id
		GROUP BY u.id
		ORDER BY u.created_at ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("list users: %w", err)
	}
	defer rows.Close()

	var users []AdminUser
	for rows.Next() {
		var user AdminUser
		if err := rows.Scan(
			&user.ID, &user.Email, &user.Name, &user.Role, &user.SubscriptionStatus,
			&user.CurrentPeriodEnd, &user.CancelAtPeriodEnd, &user.StripeLinked,
			&user.BillingExempt, &user.PatreonActive, &user.PatreonLinked, &user.EmailVerified,
			&user.SuspendedAt, &user.SuspendedReason, &user.GraceUntil,
			&user.PremiumTrialEndsAt, &user.CreatedAt, &user.LastSeenAt, &user.SessionCount,
		); err != nil {
			return nil, fmt.Errorf("scan user: %w", err)
		}
		user.Premium = premiumFor(user.Role, user.BillingExempt, user.PatreonActive, user.SubscriptionStatus, user.GraceUntil, user.PremiumTrialEndsAt, time.Now().UTC())
		users = append(users, user)
	}
	return users, rows.Err()
}

func (s *Service) UpdateUserRole(ctx context.Context, actorID, userID, role string) (AdminUser, error) {
	if role != "admin" && role != "member" {
		return AdminUser{}, ErrInvalidRole
	}
	var currentRole, email string
	err := s.pool.QueryRow(ctx, `SELECT role, email FROM users WHERE id = $1::uuid`, userID).Scan(&currentRole, &email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return AdminUser{}, ErrUserNotFound
		}
		return AdminUser{}, fmt.Errorf("find user: %w", err)
	}
	if actorID == userID && role != "admin" {
		return AdminUser{}, ErrSelfDemote
	}
	if currentRole == "admin" && role != "admin" {
		var admins int64
		if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM users WHERE role = 'admin'`).Scan(&admins); err != nil {
			return AdminUser{}, fmt.Errorf("count admins: %w", err)
		}
		if admins <= 1 {
			return AdminUser{}, ErrLastAdmin
		}
	}
	if currentRole != role {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return AdminUser{}, fmt.Errorf("begin role update: %w", err)
		}
		defer tx.Rollback(ctx)
		if _, err := tx.Exec(ctx, `UPDATE users SET role = $1, updated_at = now() WHERE id = $2::uuid`, role, userID); err != nil {
			return AdminUser{}, fmt.Errorf("update role: %w", err)
		}
		if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1::uuid`, userID); err != nil {
			return AdminUser{}, fmt.Errorf("revoke sessions after role change: %w", err)
		}
		if err := tx.Commit(ctx); err != nil {
			return AdminUser{}, fmt.Errorf("commit role update: %w", err)
		}
		s.recordAudit(ctx, actorID, "admin.user.role", email)
	}
	return s.getAdminUser(ctx, userID)
}

func (s *Service) RevokeUserSessions(ctx context.Context, actorID, userID string) (int64, error) {
	var email string
	err := s.pool.QueryRow(ctx, `SELECT email FROM users WHERE id = $1::uuid`, userID).Scan(&email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, ErrUserNotFound
		}
		return 0, fmt.Errorf("find user: %w", err)
	}
	tag, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1::uuid`, userID)
	if err != nil {
		return 0, fmt.Errorf("revoke sessions: %w", err)
	}
	s.recordAudit(ctx, actorID, "admin.user.sessions.revoke", email)
	return tag.RowsAffected(), nil
}

func (s *Service) ListAudit(ctx context.Context, limit int) ([]AuditEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.pool.Query(ctx, `
		SELECT a.id, COALESCE(u.email, 'system'), a.action, COALESCE(a.subject, ''), a.created_at
		FROM audit_log a
		LEFT JOIN users u ON u.id = a.actor_user_id
		ORDER BY a.id DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, fmt.Errorf("list audit: %w", err)
	}
	defer rows.Close()

	var events []AuditEvent
	for rows.Next() {
		var event AuditEvent
		if err := rows.Scan(&event.ID, &event.ActorEmail, &event.Action, &event.Subject, &event.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan audit: %w", err)
		}
		events = append(events, event)
	}
	return events, rows.Err()
}

func (s *Service) getAdminUser(ctx context.Context, userID string) (AdminUser, error) {
	var user AdminUser
	err := s.pool.QueryRow(ctx, `
		SELECT u.id::text, u.email, u.name, u.role, u.subscription_status,
		       u.subscription_current_period_end, u.subscription_cancel_at_period_end,
		       (u.stripe_customer_id IS NOT NULL AND u.stripe_subscription_id IS NOT NULL),
		       u.billing_exempt, u.patreon_active,
		       EXISTS (SELECT 1 FROM patreon_accounts pa WHERE pa.user_id = u.id),
		       u.email_verified_at IS NOT NULL,
		       u.suspended_at, COALESCE(u.suspended_reason, ''), u.grace_until,
		       u.premium_trial_ends_at, u.created_at, max(s.last_seen_at), count(s.id)
		FROM users u
		LEFT JOIN sessions s ON s.user_id = u.id
		WHERE u.id = $1::uuid
		GROUP BY u.id
	`, userID).Scan(
		&user.ID, &user.Email, &user.Name, &user.Role, &user.SubscriptionStatus,
		&user.CurrentPeriodEnd, &user.CancelAtPeriodEnd, &user.StripeLinked,
		&user.BillingExempt, &user.PatreonActive, &user.PatreonLinked, &user.EmailVerified,
		&user.SuspendedAt, &user.SuspendedReason, &user.GraceUntil,
		&user.PremiumTrialEndsAt, &user.CreatedAt, &user.LastSeenAt, &user.SessionCount,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return AdminUser{}, ErrUserNotFound
		}
		return AdminUser{}, fmt.Errorf("get user: %w", err)
	}
	user.Premium = premiumFor(user.Role, user.BillingExempt, user.PatreonActive, user.SubscriptionStatus, user.GraceUntil, user.PremiumTrialEndsAt, time.Now().UTC())
	return user, nil
}

var ErrInvalidVersion = errors.New("invalid release version")

func (s *Service) ReleaseVersion(ctx context.Context) (string, time.Time, error) {
	var version string
	var updatedAt time.Time
	err := s.pool.QueryRow(ctx, `SELECT value, updated_at FROM system_settings WHERE key = 'release_version'`).Scan(&version, &updatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "dev", s.now().UTC(), nil
		}
		return "", time.Time{}, fmt.Errorf("read release version: %w", err)
	}
	return version, updatedAt, nil
}

func (s *Service) SetReleaseVersion(ctx context.Context, actorID, version string) (string, time.Time, error) {
	version = strings.TrimSpace(version)
	if version == "" {
		version = s.now().UTC().Format("20060102-150405")
	}
	if len(version) > 64 {
		return "", time.Time{}, ErrInvalidVersion
	}
	for _, char := range version {
		if !(char == '-' || char == '.' || char == '_' ||
			(char >= 'a' && char <= 'z') ||
			(char >= 'A' && char <= 'Z') ||
			(char >= '0' && char <= '9')) {
			return "", time.Time{}, ErrInvalidVersion
		}
	}
	var updatedAt time.Time
	err := s.pool.QueryRow(ctx, `
		INSERT INTO system_settings (key, value, updated_at)
		VALUES ('release_version', $1, now())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
		RETURNING value, updated_at
	`, version).Scan(&version, &updatedAt)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("set release version: %w", err)
	}
	s.recordAudit(ctx, actorID, "admin.release", version)
	return version, updatedAt, nil
}

var ErrCurrentPassword = errors.New("current password is incorrect")
var ErrInvalidPassword = errors.New("password is incorrect")

func (s *Service) VerifyPassword(ctx context.Context, userID, password string) error {
	var passwordHash string
	if err := s.pool.QueryRow(ctx, `SELECT password_hash FROM users WHERE id = $1::uuid`, userID).Scan(&passwordHash); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrUserNotFound
		}
		return fmt.Errorf("find unlock user: %w", err)
	}
	verified, err := s.hasher.VerifyContext(ctx, password, passwordHash)
	if err != nil {
		return fmt.Errorf("verify password: %w", err)
	}
	if !verified {
		return ErrInvalidPassword
	}
	return nil
}

func (s *Service) ChangePassword(ctx context.Context, userID, currentPassword, newPassword, currentSessionID string) error {
	if len(newPassword) < minPasswordLength {
		return ErrWeakPassword
	}
	if len(newPassword) > maxPasswordLength {
		return ErrWeakPassword
	}
	var email, passwordHash string
	err := s.pool.QueryRow(ctx, `SELECT email, password_hash FROM users WHERE id = $1::uuid`, userID).Scan(&email, &passwordHash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrUserNotFound
		}
		return fmt.Errorf("find user: %w", err)
	}
	verified, err := s.hasher.VerifyContext(ctx, currentPassword, passwordHash)
	if err != nil {
		return fmt.Errorf("verify current password: %w", err)
	}
	if !verified {
		return ErrCurrentPassword
	}
	hash, err := s.hasher.HashContext(ctx, newPassword)
	if err != nil {
		return fmt.Errorf("hash password: %w", err)
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin password update: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2::uuid`, hash, userID); err != nil {
		return fmt.Errorf("update password: %w", err)
	}
	if currentSessionID != "" {
		if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1::uuid AND id <> $2::uuid`, userID, currentSessionID); err != nil {
			return fmt.Errorf("revoke other sessions: %w", err)
		}
	} else {
		if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1::uuid`, userID); err != nil {
			return fmt.Errorf("revoke sessions: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit password update: %w", err)
	}
	s.recordAudit(ctx, userID, "auth.password.change", email)
	return nil
}
