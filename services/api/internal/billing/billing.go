package billing

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/mail"
	"net/url"
	"strconv"
	"strings"
	"time"

	"forgedesktop/api/internal/auth"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	PriceCents         = 1500
	Currency           = "usd"
	PlanName           = "SpectrumDesktop Monthly"
	registrationTTL    = time.Hour
	webhookTolerance   = 5 * time.Minute
	maxWebhookBodySize = 1 << 20
)

var (
	ErrNotConfigured     = errors.New("stripe billing is not configured")
	ErrEmailTaken        = errors.New("email already registered")
	ErrInvalidEmail      = errors.New("invalid email address")
	ErrWeakPassword      = errors.New("password is too short")
	ErrPaymentPending    = errors.New("payment is not complete")
	ErrRegistrationGone  = errors.New("registration is missing or expired")
	ErrRegistrationUsed  = errors.New("registration is already complete")
	ErrWebhookSignature  = errors.New("invalid stripe webhook signature")
	ErrStripe            = errors.New("stripe request failed")
	ErrNoSubscription    = errors.New("no stripe subscription is attached")
	ErrNoCustomer        = errors.New("no stripe customer is attached")
	ErrCustomerOnly      = errors.New("only customer accounts can be managed")
	ErrAlreadySubscribed = errors.New("an active subscription already exists")
)

type Service struct {
	pool         *pgxpool.Pool
	publicOrigin string
	encryption   []byte
	client       *http.Client
	now          func() time.Time
}

type SettingsInput struct {
	SecretKey      string `json:"secretKey"`
	PublishableKey string `json:"publishableKey"`
	WebhookSecret  string `json:"webhookSecret"`
}

type AdminSettings struct {
	Configured       bool   `json:"configured"`
	PublishableKey   string `json:"publishableKey"`
	SecretKeySet     bool   `json:"secretKeySet"`
	WebhookSecretSet bool   `json:"webhookSecretSet"`
	PriceCents       int    `json:"priceCents"`
	Currency         string `json:"currency"`
	WebhookURL       string `json:"webhookUrl"`
}

type CheckoutResult struct {
	URL       string `json:"checkoutUrl"`
	SessionID string `json:"sessionId"`
}

type RegistrationInput struct {
	Email    string
	Name     string
	Password string
}

type settings struct {
	PublishableKey string
	SecretKey      []byte
	WebhookSecret  []byte
}

type checkoutSession struct {
	ID                string            `json:"id"`
	URL               string            `json:"url"`
	Status            string            `json:"status"`
	PaymentStatus     string            `json:"payment_status"`
	Customer          string            `json:"customer"`
	Subscription      string            `json:"subscription"`
	ClientReferenceID string            `json:"client_reference_id"`
	Metadata          map[string]string `json:"metadata"`
	CustomerDetails   struct {
		Email string `json:"email"`
	} `json:"customer_details"`
}

type subscription struct {
	ID                string `json:"id"`
	Customer          string `json:"customer"`
	Status            string `json:"status"`
	CurrentPeriodEnd  int64  `json:"current_period_end"`
	CancelAtPeriodEnd bool   `json:"cancel_at_period_end"`
	Items             struct {
		Data []struct {
			CurrentPeriodEnd int64 `json:"current_period_end"`
		} `json:"data"`
	} `json:"items"`
}

func subscriptionPeriodEnd(sub subscription) int64 {
	if sub.CurrentPeriodEnd > 0 {
		return sub.CurrentPeriodEnd
	}
	for _, item := range sub.Items.Data {
		if item.CurrentPeriodEnd > 0 {
			return item.CurrentPeriodEnd
		}
	}
	return 0
}

type AccountBilling struct {
	PlanName           string     `json:"planName"`
	PriceCents         int        `json:"priceCents"`
	Currency           string     `json:"currency"`
	Status             string     `json:"status"`
	CurrentPeriodEnd   *time.Time `json:"currentPeriodEnd,omitempty"`
	CancelAtPeriodEnd  bool       `json:"cancelAtPeriodEnd"`
	CanManage          bool       `json:"canManage"`
	BillingExempt      bool       `json:"billingExempt"`
	PatreonLinked      bool       `json:"patreonLinked"`
	PatreonActive      bool       `json:"patreonActive"`
	PatreonTierNames   []string   `json:"patreonTierNames"`
	Premium            bool       `json:"premium"`
	PremiumTrialEndsAt *time.Time `json:"premiumTrialEndsAt,omitempty"`
	PremiumTrialActive bool       `json:"premiumTrialActive"`
}

type PortalResult struct {
	URL string `json:"url"`
}

type userBilling struct {
	ID                   string
	Email                string
	Role                 string
	Status               string
	CurrentPeriodEnd     *time.Time
	CancelAtPeriodEnd    bool
	StripeCustomerID     string
	StripeSubscriptionID string
	BillingExempt        bool
	PatreonLinked        bool
	PatreonActive        bool
	PatreonTierNames     []string
	GraceUntil           *time.Time
	PremiumTrialEndsAt   *time.Time
}

type stripeEvent struct {
	ID   string `json:"id"`
	Type string `json:"type"`
	Data struct {
		Object json.RawMessage `json:"object"`
	} `json:"data"`
}

func New(pool *pgxpool.Pool, sessionSecret []byte, publicOrigin string) *Service {
	sum := sha256.Sum256(append([]byte("spectrumdesktop-billing-v1:"), sessionSecret...))
	return &Service{
		pool:         pool,
		publicOrigin: strings.TrimRight(publicOrigin, "/"),
		encryption:   sum[:],
		client:       &http.Client{Timeout: 20 * time.Second},
		now:          time.Now,
	}
}

func (s *Service) Configured(ctx context.Context) (bool, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return false, err
	}
	return len(current.SecretKey) > 0, nil
}

func (s *Service) AdminSettings(ctx context.Context) (AdminSettings, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return AdminSettings{}, err
	}
	return AdminSettings{
		Configured:       len(current.SecretKey) > 0,
		PublishableKey:   current.PublishableKey,
		SecretKeySet:     len(current.SecretKey) > 0,
		WebhookSecretSet: len(current.WebhookSecret) > 0,
		PriceCents:       PriceCents,
		Currency:         Currency,
		WebhookURL:       s.publicOrigin + "/api/v1/billing/webhook",
	}, nil
}

func (s *Service) UpdateSettings(ctx context.Context, actorID string, input SettingsInput) (AdminSettings, error) {
	secret, err := s.sealOptional(input.SecretKey)
	if err != nil {
		return AdminSettings{}, err
	}
	webhook, err := s.sealOptional(input.WebhookSecret)
	if err != nil {
		return AdminSettings{}, err
	}
	_, err = s.pool.Exec(ctx, `
		UPDATE billing_settings
		SET publishable_key = CASE WHEN $1 <> '' THEN $1 ELSE publishable_key END,
		    secret_key_enc = COALESCE($2, secret_key_enc),
		    webhook_secret_enc = COALESCE($3, webhook_secret_enc),
		    updated_by = NULLIF($4, '')::uuid,
		    updated_at = now()
		WHERE id = true
	`, strings.TrimSpace(input.PublishableKey), secret, webhook, actorID)
	if err != nil {
		return AdminSettings{}, fmt.Errorf("save billing settings: %w", err)
	}
	_, _ = s.pool.Exec(ctx, `
		INSERT INTO audit_log (actor_user_id, action, subject)
		VALUES (NULLIF($1, '')::uuid, 'admin.billing.update', 'stripe')
	`, actorID)
	return s.AdminSettings(ctx)
}

func (s *Service) TestConnection(ctx context.Context) (string, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return "", err
	}
	if len(current.SecretKey) == 0 {
		return "", ErrNotConfigured
	}
	var account struct {
		ID string `json:"id"`
	}
	if err := s.stripeGet(ctx, string(current.SecretKey), "/v1/account", &account); err != nil {
		return "", err
	}
	return account.ID, nil
}

func (s *Service) AccountBilling(ctx context.Context, userID string) (AccountBilling, error) {
	user, err := s.loadUserBilling(ctx, userID)
	if err != nil {
		return AccountBilling{}, err
	}
	return accountBilling(user), nil
}

func (s *Service) CreatePortalSession(ctx context.Context, userID string) (PortalResult, error) {
	user, err := s.loadUserBilling(ctx, userID)
	if err != nil {
		return PortalResult{}, err
	}
	if user.StripeCustomerID == "" {
		return PortalResult{}, ErrNoCustomer
	}
	current, err := s.loadSettings(ctx)
	if err != nil {
		return PortalResult{}, err
	}
	if len(current.SecretKey) == 0 {
		return PortalResult{}, ErrNotConfigured
	}
	values := url.Values{}
	values.Set("customer", user.StripeCustomerID)
	values.Set("return_url", s.publicOrigin+"/?billing=return")
	var session struct {
		URL string `json:"url"`
	}
	if err := s.stripeForm(ctx, string(current.SecretKey), "/v1/billing_portal/sessions", values, &session); err != nil {
		return PortalResult{}, err
	}
	if session.URL == "" {
		return PortalResult{}, fmt.Errorf("%w: stripe did not return a portal url", ErrStripe)
	}
	return PortalResult{URL: session.URL}, nil
}

func (s *Service) CancelSubscription(ctx context.Context, actorID, userID, auditAction string) (AccountBilling, error) {
	return s.setSubscriptionCancellation(ctx, actorID, userID, true, auditAction)
}

func (s *Service) ResumeSubscription(ctx context.Context, actorID, userID, auditAction string) (AccountBilling, error) {
	return s.setSubscriptionCancellation(ctx, actorID, userID, false, auditAction)
}

func (s *Service) setSubscriptionCancellation(ctx context.Context, actorID, userID string, cancel bool, auditAction string) (AccountBilling, error) {
	user, err := s.loadUserBilling(ctx, userID)
	if err != nil {
		return AccountBilling{}, err
	}
	if user.Role != "member" {
		return AccountBilling{}, ErrCustomerOnly
	}
	if user.StripeSubscriptionID == "" {
		return AccountBilling{}, ErrNoSubscription
	}
	current, err := s.loadSettings(ctx)
	if err != nil {
		return AccountBilling{}, err
	}
	if len(current.SecretKey) == 0 {
		return AccountBilling{}, ErrNotConfigured
	}
	values := url.Values{}
	values.Set("cancel_at_period_end", strconv.FormatBool(cancel))
	var sub subscription
	if err := s.stripeForm(ctx, string(current.SecretKey), "/v1/subscriptions/"+url.PathEscape(user.StripeSubscriptionID), values, &sub); err != nil {
		return AccountBilling{}, err
	}
	if err := s.updateUserSubscription(ctx, userID, sub); err != nil {
		return AccountBilling{}, err
	}
	s.audit(ctx, actorID, auditAction, user.Email)
	return s.AccountBilling(ctx, userID)
}

func (s *Service) SyncSubscription(ctx context.Context, actorID, userID, auditAction string) (AccountBilling, error) {
	user, err := s.loadUserBilling(ctx, userID)
	if err != nil {
		return AccountBilling{}, err
	}
	if user.Role != "member" {
		return AccountBilling{}, ErrCustomerOnly
	}
	current, err := s.loadSettings(ctx)
	if err != nil {
		return AccountBilling{}, err
	}
	if len(current.SecretKey) == 0 {
		return AccountBilling{}, ErrNotConfigured
	}
	var sub subscription
	if user.StripeSubscriptionID == "" {
		sub, err = s.findSubscriptionForEmail(ctx, string(current.SecretKey), user.Email)
	} else {
		err = s.stripeGet(ctx, string(current.SecretKey), "/v1/subscriptions/"+url.PathEscape(user.StripeSubscriptionID), &sub)
	}
	if err != nil {
		return AccountBilling{}, err
	}
	if err := s.updateUserSubscription(ctx, userID, sub); err != nil {
		return AccountBilling{}, err
	}
	s.audit(ctx, actorID, auditAction, user.Email)
	return s.AccountBilling(ctx, userID)
}

func (s *Service) StartReactivation(ctx context.Context, userID string) (CheckoutResult, error) {
	user, err := s.loadUserBilling(ctx, userID)
	if err != nil {
		return CheckoutResult{}, err
	}
	if user.Role != "member" {
		return CheckoutResult{}, ErrCustomerOnly
	}
	if user.Status == "active" || user.Status == "trialing" || user.Status == "past_due" {
		return CheckoutResult{}, ErrAlreadySubscribed
	}
	current, err := s.loadSettings(ctx)
	if err != nil {
		return CheckoutResult{}, err
	}
	if len(current.SecretKey) == 0 {
		return CheckoutResult{}, ErrNotConfigured
	}
	values := url.Values{}
	values.Set("mode", "subscription")
	values.Set("managed_payments[enabled]", "false")
	values.Set("client_reference_id", userID)
	values.Set("success_url", s.publicOrigin+"/?upgrade=success")
	values.Set("cancel_url", s.publicOrigin+"/?upgrade=cancelled")
	values.Set("line_items[0][quantity]", "1")
	values.Set("line_items[0][price_data][currency]", Currency)
	values.Set("line_items[0][price_data][unit_amount]", strconv.Itoa(PriceCents))
	values.Set("line_items[0][price_data][recurring][interval]", "month")
	values.Set("line_items[0][price_data][product_data][name]", PlanName)
	values.Set("metadata[reactivation_user_id]", userID)
	if user.StripeCustomerID != "" {
		values.Set("customer", user.StripeCustomerID)
	} else {
		values.Set("customer_email", user.Email)
	}
	var session checkoutSession
	if err := s.stripeForm(ctx, string(current.SecretKey), "/v1/checkout/sessions", values, &session); err != nil {
		return CheckoutResult{}, err
	}
	if session.URL == "" {
		return CheckoutResult{}, fmt.Errorf("%w: stripe did not return a checkout url", ErrStripe)
	}
	return CheckoutResult{URL: session.URL, SessionID: session.ID}, nil
}

func accountBilling(user userBilling) AccountBilling {
	now := time.Now()
	trialActive := user.PremiumTrialEndsAt != nil && user.PremiumTrialEndsAt.After(now)
	premium := user.Role == "admin" || user.BillingExempt || user.PatreonActive ||
		user.Status == "active" || user.Status == "trialing" ||
		(user.GraceUntil != nil && user.GraceUntil.After(now)) || trialActive
	return AccountBilling{
		PlanName:           PlanName,
		PriceCents:         PriceCents,
		Currency:           Currency,
		Status:             user.Status,
		CurrentPeriodEnd:   user.CurrentPeriodEnd,
		CancelAtPeriodEnd:  user.CancelAtPeriodEnd,
		CanManage:          user.StripeCustomerID != "",
		BillingExempt:      user.BillingExempt,
		PatreonLinked:      user.PatreonLinked,
		PatreonActive:      user.PatreonActive,
		PatreonTierNames:   user.PatreonTierNames,
		Premium:            premium,
		PremiumTrialEndsAt: user.PremiumTrialEndsAt,
		PremiumTrialActive: trialActive,
	}
}

func (s *Service) loadUserBilling(ctx context.Context, userID string) (userBilling, error) {
	var user userBilling
	err := s.pool.QueryRow(ctx, `
		SELECT u.id::text, u.email, u.role, u.subscription_status,
		       u.subscription_current_period_end, u.subscription_cancel_at_period_end,
		       COALESCE(u.stripe_customer_id, ''), COALESCE(u.stripe_subscription_id, ''), u.billing_exempt,
		       (pa.user_id IS NOT NULL), u.patreon_active,
		       COALESCE(pa.tier_names, '[]'::jsonb),
		       u.grace_until, u.premium_trial_ends_at
		FROM users u
		LEFT JOIN patreon_accounts pa ON pa.user_id = u.id
		WHERE u.id = $1::uuid
	`, userID).Scan(
		&user.ID, &user.Email, &user.Role, &user.Status,
		&user.CurrentPeriodEnd, &user.CancelAtPeriodEnd,
		&user.StripeCustomerID, &user.StripeSubscriptionID, &user.BillingExempt,
		&user.PatreonLinked, &user.PatreonActive, &user.PatreonTierNames, &user.GraceUntil, &user.PremiumTrialEndsAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return userBilling{}, auth.ErrUserNotFound
		}
		return userBilling{}, fmt.Errorf("load user billing: %w", err)
	}
	return user, nil
}

func (s *Service) updateUserSubscription(ctx context.Context, userID string, sub subscription) error {
	status := sub.Status
	if status == "" {
		status = "inactive"
	}
	_, err := s.pool.Exec(ctx, `
		UPDATE users
		SET subscription_status = $1,
		    stripe_customer_id = COALESCE(NULLIF($2, ''), stripe_customer_id),
		    stripe_subscription_id = COALESCE(NULLIF($3, ''), stripe_subscription_id),
		    subscription_current_period_end = CASE WHEN $4 > 0 THEN to_timestamp($4) ELSE subscription_current_period_end END,
		    subscription_cancel_at_period_end = $5,
		    subscription_updated_at = now(),
		    updated_at = now()
		WHERE id = $6::uuid
	`, status, sub.Customer, sub.ID, subscriptionPeriodEnd(sub), sub.CancelAtPeriodEnd, userID)
	if err != nil {
		return fmt.Errorf("update user subscription: %w", err)
	}
	return nil
}

func (s *Service) audit(ctx context.Context, actorID, action, subject string) {
	if action == "" {
		return
	}
	_, _ = s.pool.Exec(ctx, `
		INSERT INTO audit_log (actor_user_id, action, subject)
		VALUES (NULLIF($1, '')::uuid, $2, $3)
	`, actorID, action, subject)
}

func (s *Service) StartRegistration(ctx context.Context, input RegistrationInput) (CheckoutResult, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return CheckoutResult{}, err
	}
	if len(current.SecretKey) == 0 {
		return CheckoutResult{}, ErrNotConfigured
	}
	email, err := normalizeEmail(input.Email)
	if err != nil {
		return CheckoutResult{}, err
	}
	if len(input.Password) < 8 {
		return CheckoutResult{}, ErrWeakPassword
	}
	name := strings.TrimSpace(input.Name)
	if name == "" {
		name = strings.Split(email, "@")[0]
	}
	if len(name) > 80 {
		name = name[:80]
	}
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE lower(email) = $1)`, email).Scan(&exists); err != nil {
		return CheckoutResult{}, fmt.Errorf("check existing account: %w", err)
	}
	if exists {
		return CheckoutResult{}, ErrEmailTaken
	}
	hash, err := auth.NewPasswordHasher().HashContext(ctx, input.Password)
	if err != nil {
		return CheckoutResult{}, fmt.Errorf("hash password: %w", err)
	}
	token, tokenHash, err := newRegistrationToken()
	if err != nil {
		return CheckoutResult{}, err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO billing_registrations (token_hash, email, name, password_hash, expires_at)
		VALUES ($1, $2, $3, $4, $5)
	`, tokenHash, email, name, hash, s.now().UTC().Add(registrationTTL))
	if err != nil {
		return CheckoutResult{}, fmt.Errorf("create registration: %w", err)
	}
	session, err := s.createCheckout(ctx, string(current.SecretKey), token, email)
	if err != nil {
		_, _ = s.pool.Exec(ctx, `DELETE FROM billing_registrations WHERE token_hash = $1`, tokenHash)
		return CheckoutResult{}, err
	}
	if _, err := s.pool.Exec(ctx, `UPDATE billing_registrations SET stripe_session_id = $1 WHERE token_hash = $2`, session.ID, tokenHash); err != nil {
		return CheckoutResult{}, fmt.Errorf("record checkout session: %w", err)
	}
	if session.URL == "" {
		return CheckoutResult{}, fmt.Errorf("stripe did not return a checkout url")
	}
	return CheckoutResult{URL: session.URL, SessionID: session.ID}, nil
}

func (s *Service) CompleteRegistration(ctx context.Context, token string) (string, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return "", err
	}
	if len(current.SecretKey) == 0 {
		return "", ErrNotConfigured
	}
	var sessionID string
	err = s.pool.QueryRow(ctx, `
		SELECT COALESCE(stripe_session_id, '')
		FROM billing_registrations WHERE token_hash = $1
	`, hashToken(token)).Scan(&sessionID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrRegistrationGone
		}
		return "", fmt.Errorf("load checkout registration: %w", err)
	}
	if sessionID == "" {
		return "", ErrRegistrationGone
	}
	var session checkoutSession
	if err := s.stripeGet(ctx, string(current.SecretKey), "/v1/checkout/sessions/"+url.PathEscape(sessionID), &session); err != nil {
		return "", err
	}
	if session.Status != "complete" {
		return "", ErrPaymentPending
	}
	if session.PaymentStatus != "paid" && session.PaymentStatus != "no_payment_required" {
		return "", ErrPaymentPending
	}
	if session.ClientReferenceID != token && session.Metadata["registration_token"] != token {
		return "", ErrRegistrationGone
	}
	return s.fulfillRegistration(ctx, token, session)
}

func (s *Service) HandleWebhook(ctx context.Context, payload []byte, signature string) error {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return err
	}
	if len(current.WebhookSecret) == 0 {
		return ErrNotConfigured
	}
	if len(payload) > maxWebhookBodySize {
		return fmt.Errorf("webhook payload is too large")
	}
	if err := verifyWebhookSignature(payload, signature, current.WebhookSecret); err != nil {
		return err
	}
	var event stripeEvent
	if err := json.Unmarshal(payload, &event); err != nil {
		return fmt.Errorf("decode webhook: %w", err)
	}
	if event.ID != "" {
		claimed, err := s.claimWebhookEvent(ctx, event.ID, event.Type)
		if err != nil {
			return err
		}
		if !claimed {
			return nil
		}
		if err := s.processWebhookEvent(ctx, event); err != nil {
			s.releaseWebhookEvent(ctx, event.ID)
			return err
		}
		s.completeWebhookEvent(ctx, event.ID)
		return nil
	}
	return s.processWebhookEvent(ctx, event)
}

func (s *Service) claimWebhookEvent(ctx context.Context, eventID, eventType string) (bool, error) {
	tag, err := s.pool.Exec(ctx, `
		INSERT INTO stripe_webhook_events (event_id, event_type)
		VALUES ($1, $2)
		ON CONFLICT (event_id) DO NOTHING
	`, eventID, eventType)
	if err != nil {
		return false, fmt.Errorf("claim stripe webhook: %w", err)
	}
	return tag.RowsAffected() == 1, nil
}

func (s *Service) completeWebhookEvent(ctx context.Context, eventID string) {
	if _, err := s.pool.Exec(ctx, `UPDATE stripe_webhook_events SET processed_at = now() WHERE event_id = $1`, eventID); err != nil {
		slog.Warn("complete stripe webhook event", "event_id", eventID, "error", err)
	}
}

func (s *Service) releaseWebhookEvent(ctx context.Context, eventID string) {
	if _, err := s.pool.Exec(ctx, `DELETE FROM stripe_webhook_events WHERE event_id = $1 AND processed_at IS NULL`, eventID); err != nil {
		slog.Warn("release stripe webhook event", "event_id", eventID, "error", err)
	}
}

func (s *Service) processWebhookEvent(ctx context.Context, event stripeEvent) error {
	switch event.Type {
	case "checkout.session.completed":
		var session checkoutSession
		if err := json.Unmarshal(event.Data.Object, &session); err != nil {
			return fmt.Errorf("decode checkout session: %w", err)
		}
		if session.PaymentStatus != "paid" && session.PaymentStatus != "no_payment_required" {
			return nil
		}
		if userID := session.Metadata["reactivation_user_id"]; userID != "" {
			return s.fulfillReactivation(ctx, userID, session)
		}
		token := session.ClientReferenceID
		if token == "" {
			token = session.Metadata["registration_token"]
		}
		if token == "" {
			return nil
		}
		_, err := s.fulfillRegistration(ctx, token, session)
		if errors.Is(err, ErrRegistrationUsed) {
			return nil
		}
		return err
	case "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted":
		var sub subscription
		if err := json.Unmarshal(event.Data.Object, &sub); err != nil {
			return fmt.Errorf("decode subscription: %w", err)
		}
		return s.updateSubscription(ctx, sub)
	default:
		return nil
	}
}

func (s *Service) updateSubscription(ctx context.Context, sub subscription) error {
	status := sub.Status
	if status == "" {
		status = "inactive"
	}
	_, err := s.pool.Exec(ctx, `
		UPDATE users
		SET subscription_status = $1,
		    stripe_subscription_id = COALESCE(NULLIF($2, ''), stripe_subscription_id),
		    subscription_current_period_end = CASE WHEN $3 > 0 THEN to_timestamp($3) ELSE subscription_current_period_end END,
		    subscription_cancel_at_period_end = $5,
		    subscription_updated_at = now(),
		    updated_at = now()
		WHERE stripe_customer_id = $4 OR stripe_subscription_id = $2
	`, status, sub.ID, subscriptionPeriodEnd(sub), sub.Customer, sub.CancelAtPeriodEnd)
	if err != nil {
		return fmt.Errorf("update subscription: %w", err)
	}
	return nil
}

func (s *Service) fulfillReactivation(ctx context.Context, userID string, session checkoutSession) error {
	var email string
	err := s.pool.QueryRow(ctx, `SELECT email FROM users WHERE id = $1::uuid`, userID).Scan(&email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return fmt.Errorf("find reactivation user: %w", err)
	}
	if _, err := s.pool.Exec(ctx, `
		UPDATE users
		SET subscription_status = 'active',
		    stripe_customer_id = COALESCE(NULLIF($1, ''), stripe_customer_id),
		    stripe_subscription_id = COALESCE(NULLIF($2, ''), stripe_subscription_id),
		    subscription_cancel_at_period_end = false,
		    subscription_updated_at = now(),
		    updated_at = now()
		WHERE id = $3::uuid
	`, session.Customer, session.Subscription, userID); err != nil {
		return fmt.Errorf("reactivate subscription: %w", err)
	}
	s.audit(ctx, userID, "billing.reactivate", email)
	s.refreshSubscription(ctx, userID, session.Subscription)
	return nil
}

func (s *Service) refreshSubscription(ctx context.Context, userID, subscriptionID string) {
	if subscriptionID == "" {
		return
	}
	current, err := s.loadSettings(ctx)
	if err != nil || len(current.SecretKey) == 0 {
		return
	}
	var sub subscription
	if err := s.stripeGet(ctx, string(current.SecretKey), "/v1/subscriptions/"+url.PathEscape(subscriptionID), &sub); err != nil {
		slog.Warn("refresh subscription failed", "user_id", userID, "error", err)
		return
	}
	if err := s.updateUserSubscription(ctx, userID, sub); err != nil {
		slog.Warn("save refreshed subscription failed", "user_id", userID, "error", err)
	}
}

func (s *Service) fulfillRegistration(ctx context.Context, token string, session checkoutSession) (string, error) {
	tokenHash := hashToken(token)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", fmt.Errorf("begin registration: %w", err)
	}
	defer tx.Rollback(ctx)

	var email, name, passwordHash, status, existingUserID string
	var expiresAt time.Time
	err = tx.QueryRow(ctx, `
		SELECT email, name, password_hash, status, COALESCE(user_id::text, ''), expires_at
		FROM billing_registrations
		WHERE token_hash = $1
		FOR UPDATE
	`, tokenHash).Scan(&email, &name, &passwordHash, &status, &existingUserID, &expiresAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrRegistrationGone
		}
		return "", fmt.Errorf("load registration: %w", err)
	}
	if existingUserID != "" {
		if err := tx.Commit(ctx); err != nil {
			return "", err
		}
		return existingUserID, nil
	}
	if s.now().UTC().After(expiresAt) {
		return "", ErrRegistrationGone
	}

	var userID string
	err = tx.QueryRow(ctx, `
		INSERT INTO users
			(email, name, password_hash, role, subscription_status, stripe_customer_id, stripe_subscription_id)
		VALUES ($1, $2, $3, 'member', 'active', NULLIF($4, ''), NULLIF($5, ''))
		RETURNING id::text
	`, email, name, passwordHash, session.Customer, session.Subscription).Scan(&userID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return "", ErrEmailTaken
		}
		return "", fmt.Errorf("create paid user: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE billing_registrations
		SET status = 'completed', user_id = $1::uuid, stripe_session_id = COALESCE(NULLIF($2, ''), stripe_session_id)
		WHERE token_hash = $3
	`, userID, session.ID, tokenHash); err != nil {
		return "", fmt.Errorf("complete registration: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_log (actor_user_id, action, subject)
		VALUES ($1::uuid, 'billing.register', $2)
	`, userID, email); err != nil {
		return "", fmt.Errorf("audit registration: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return "", fmt.Errorf("commit registration: %w", err)
	}
	s.refreshSubscription(ctx, userID, session.Subscription)
	return userID, nil
}

func (s *Service) createCheckout(ctx context.Context, secret, token, email string) (checkoutSession, error) {
	values := url.Values{}
	values.Set("mode", "subscription")
	values.Set("managed_payments[enabled]", "false")
	values.Set("customer_email", email)
	values.Set("client_reference_id", token)
	values.Set("success_url", s.publicOrigin+"/?checkout=success&token="+url.QueryEscape(token))
	values.Set("cancel_url", s.publicOrigin+"/?checkout=cancelled")
	values.Set("line_items[0][quantity]", "1")
	values.Set("line_items[0][price_data][currency]", Currency)
	values.Set("line_items[0][price_data][unit_amount]", strconv.Itoa(PriceCents))
	values.Set("line_items[0][price_data][recurring][interval]", "month")
	values.Set("line_items[0][price_data][product_data][name]", PlanName)
	values.Set("metadata[registration_token]", token)
	values.Set("subscription_data[metadata][registration_token]", token)
	var session checkoutSession
	if err := s.stripeForm(ctx, secret, "/v1/checkout/sessions", values, &session); err != nil {
		return checkoutSession{}, err
	}
	return session, nil
}

func (s *Service) stripeForm(ctx context.Context, secret, path string, values url.Values, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.stripe.com"+path, strings.NewReader(values.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+secret)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	return s.doStripe(req, out)
}

func (s *Service) stripeGet(ctx context.Context, secret, path string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.stripe.com"+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+secret)
	return s.doStripe(req, out)
}

func (s *Service) doStripe(req *http.Request, out any) error {
	resp, err := s.client.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrStripe, err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return fmt.Errorf("%w: read response", ErrStripe)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var stripeErr struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		_ = json.Unmarshal(body, &stripeErr)
		if stripeErr.Error.Message != "" {
			return fmt.Errorf("%w: %s", ErrStripe, stripeErr.Error.Message)
		}
		return fmt.Errorf("%w: status %d", ErrStripe, resp.StatusCode)
	}
	if err := json.Unmarshal(body, out); err != nil {
		return fmt.Errorf("%w: decode response", ErrStripe)
	}
	return nil
}

func (s *Service) findSubscriptionForEmail(ctx context.Context, secret, email string) (subscription, error) {
	var customers struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	values := url.Values{}
	values.Set("email", strings.ToLower(strings.TrimSpace(email)))
	values.Set("limit", "3")
	if err := s.stripeGet(ctx, secret, "/v1/customers?"+values.Encode(), &customers); err != nil {
		return subscription{}, err
	}
	for _, customer := range customers.Data {
		values := url.Values{}
		values.Set("customer", customer.ID)
		values.Set("status", "all")
		values.Set("limit", "10")
		var subs struct {
			Data []subscription `json:"data"`
		}
		if err := s.stripeGet(ctx, secret, "/v1/subscriptions?"+values.Encode(), &subs); err != nil {
			return subscription{}, err
		}
		for _, sub := range subs.Data {
			if sub.Status == "active" || sub.Status == "trialing" || sub.Status == "past_due" {
				return sub, nil
			}
		}
	}
	return subscription{}, ErrNoSubscription
}

func (s *Service) StartReconciliation(ctx context.Context) {
	s.reconcile(ctx)
	ticker := time.NewTicker(15 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.reconcile(ctx)
		}
	}
}

func (s *Service) reconcile(ctx context.Context) {
	current, err := s.loadSettings(ctx)
	if err != nil || len(current.SecretKey) == 0 {
		return
	}
	values := url.Values{}
	values.Set("limit", "100")
	values.Set("created[gte]", strconv.FormatInt(s.now().UTC().Add(-30*24*time.Hour).Unix(), 10))
	var sessions struct {
		Data []checkoutSession `json:"data"`
	}
	if err := s.stripeGet(ctx, string(current.SecretKey), "/v1/checkout/sessions?"+values.Encode(), &sessions); err != nil {
		slog.Warn("billing reconciliation could not list checkout sessions", "error", err)
		return
	}
	for _, session := range sessions.Data {
		if session.Status != "complete" || (session.PaymentStatus != "paid" && session.PaymentStatus != "no_payment_required") || session.Subscription == "" {
			continue
		}
		userID := session.Metadata["reactivation_user_id"]
		if !validUserID(userID) {
			userID = session.ClientReferenceID
		}
		if !validUserID(userID) {
			continue
		}
		var email, currentSubscription, currentStatus string
		err := s.pool.QueryRow(ctx, `
			SELECT email, COALESCE(stripe_subscription_id, ''), subscription_status
			FROM users WHERE id = $1::uuid
		`, userID).Scan(&email, &currentSubscription, &currentStatus)
		if err != nil || currentSubscription == session.Subscription && (currentStatus == "active" || currentStatus == "trialing") {
			continue
		}
		var sub subscription
		if err := s.stripeGet(ctx, string(current.SecretKey), "/v1/subscriptions/"+url.PathEscape(session.Subscription), &sub); err != nil {
			slog.Warn("billing reconciliation could not refresh subscription", "user_id", userID, "error", err)
			continue
		}
		if err := s.updateUserSubscription(ctx, userID, sub); err != nil {
			slog.Warn("billing reconciliation could not update user", "user_id", userID, "error", err)
			continue
		}
		s.audit(ctx, userID, "billing.reconcile", email)
		slog.Info("billing reconciled", "user_id", userID, "subscription", sub.ID, "status", sub.Status)
	}
}

func validUserID(value string) bool {
	if len(value) != 36 {
		return false
	}
	for i, char := range value {
		if i == 8 || i == 13 || i == 18 || i == 23 {
			if char != '-' {
				return false
			}
			continue
		}
		if !(char >= '0' && char <= '9' || char >= 'a' && char <= 'f' || char >= 'A' && char <= 'F') {
			return false
		}
	}
	return true
}

func (s *Service) loadSettings(ctx context.Context) (settings, error) {
	var current settings
	var secret, webhook []byte
	err := s.pool.QueryRow(ctx, `
		SELECT publishable_key, secret_key_enc, webhook_secret_enc
		FROM billing_settings WHERE id = true
	`).Scan(&current.PublishableKey, &secret, &webhook)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return settings{}, nil
		}
		return settings{}, fmt.Errorf("load billing settings: %w", err)
	}
	if len(secret) > 0 {
		current.SecretKey, err = s.open(secret)
		if err != nil {
			return settings{}, fmt.Errorf("decrypt stripe secret: %w", err)
		}
	}
	if len(webhook) > 0 {
		current.WebhookSecret, err = s.open(webhook)
		if err != nil {
			return settings{}, fmt.Errorf("decrypt webhook secret: %w", err)
		}
	}
	return current, nil
}

func (s *Service) sealOptional(value string) ([]byte, error) {
	if strings.TrimSpace(value) == "" {
		return nil, nil
	}
	return s.seal(strings.TrimSpace(value))
}

func (s *Service) seal(value string) ([]byte, error) {
	block, err := aes.NewCipher(s.encryption)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, []byte(value), nil), nil
}

func (s *Service) open(value []byte) ([]byte, error) {
	block, err := aes.NewCipher(s.encryption)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(value) < gcm.NonceSize() {
		return nil, errors.New("invalid encrypted value")
	}
	return gcm.Open(nil, value[:gcm.NonceSize()], value[gcm.NonceSize():], nil)
}

func newRegistrationToken() (string, []byte, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", nil, fmt.Errorf("generate registration token: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	return token, hashToken(token), nil
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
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

func verifyWebhookSignature(payload []byte, header string, secret []byte) error {
	var timestamp string
	var signatures []string
	for _, part := range strings.Split(header, ",") {
		key, value, ok := strings.Cut(strings.TrimSpace(part), "=")
		if !ok {
			continue
		}
		switch key {
		case "t":
			timestamp = value
		case "v1":
			signatures = append(signatures, value)
		}
	}
	if timestamp == "" || len(signatures) == 0 {
		slog.Warn("stripe webhook signature parts missing", "has_timestamp", timestamp != "", "signatures", len(signatures))
		return ErrWebhookSignature
	}
	unix, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil || absDuration(time.Since(time.Unix(unix, 0))) > webhookTolerance {
		slog.Warn("stripe webhook timestamp rejected", "timestamp", timestamp, "age", time.Since(time.Unix(unix, 0)).String())
		return ErrWebhookSignature
	}
	mac := hmac.New(sha256.New, secret)
	_, _ = mac.Write([]byte(timestamp))
	_, _ = mac.Write([]byte("."))
	_, _ = mac.Write(payload)
	expected := mac.Sum(nil)
	for _, signature := range signatures {
		decoded, err := base64.StdEncoding.DecodeString(signature)
		if err == nil && subtle.ConstantTimeCompare(decoded, expected) == 1 {
			return nil
		}
	}
	slog.Warn("stripe webhook signature mismatch", "signatures", len(signatures), "secret_bytes", len(secret), "payload_bytes", len(payload))
	return ErrWebhookSignature
}

func absDuration(value time.Duration) time.Duration {
	if value < 0 {
		return -value
	}
	return value
}

func (s *Service) logError(action string, err error) {
	if err != nil {
		slog.Warn(action, "error", err)
	}
}
