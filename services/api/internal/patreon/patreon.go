// Package patreon links SpectrumDesktop accounts to Patreon memberships and
// reconciles access to selected Patreon tiers. It uses Patreon API v2 only.
package patreon

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/md5"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	apiBase         = "https://www.patreon.com"
	oauthPath       = "/oauth2/authorize"
	tokenPath       = "/api/oauth2/token"
	apiPrefix       = "/api/oauth2/v2"
	oauthTTL        = 10 * time.Minute
	userAgent       = "SpectrumDesktop - Patreon membership sync"
	maxResponseSize = 4 << 20
	webhookURLPath  = "/api/v1/patreon/webhook"
)

var (
	ErrNotConfigured = errors.New("Patreon is not configured")
	ErrAlreadyLinked = errors.New("this Patreon account is already linked to another SpectrumDesktop account")
	ErrInvalidState  = errors.New("Patreon OAuth state is invalid or expired")
	ErrNoCampaign    = errors.New("Patreon campaign is not configured")
	ErrNoCampaigns   = errors.New("no Patreon campaigns found for this creator token")
	ErrNoTier        = errors.New("select at least one Patreon tier")
	ErrIncomplete    = errors.New("enter the Patreon client ID, client secret, and campaign ID")
	ErrWebhook       = errors.New("Patreon webhook request failed")
	ErrAPI           = errors.New("Patreon API request failed")
)

type Tier struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	AmountCents int    `json:"amountCents"`
	Published   bool   `json:"published"`
}

type Campaign struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Vanity      string `json:"vanity,omitempty"`
	PatronCount int    `json:"patronCount"`
}

type AdminSettings struct {
	Configured            bool       `json:"configured"`
	ClientID              string     `json:"clientId"`
	ClientSecretSet       bool       `json:"clientSecretSet"`
	CampaignID            string     `json:"campaignId"`
	CreatorTokenSet       bool       `json:"creatorTokenSet"`
	CreatorRefreshSet     bool       `json:"creatorRefreshSet"`
	CreatorTokenExpiresAt *time.Time `json:"creatorTokenExpiresAt,omitempty"`
	Tiers                 []Tier     `json:"tiers"`
	TierIDs               []string   `json:"tierIds"`
	RedirectURI           string     `json:"redirectUri"`
	WebhookURL            string     `json:"webhookUrl"`
	WebhookConfigured     bool       `json:"webhookConfigured"`
	WebhookID             string     `json:"webhookId,omitempty"`
	LastSyncAt            *time.Time `json:"lastSyncAt,omitempty"`
	LastSyncError         string     `json:"lastSyncError,omitempty"`
}

type SettingsInput struct {
	ClientID            string `json:"clientId"`
	ClientSecret        string `json:"clientSecret"`
	CampaignID          string `json:"campaignId"`
	CreatorAccessToken  string `json:"creatorAccessToken"`
	CreatorRefreshToken string `json:"creatorRefreshToken"`
}

type Status struct {
	Configured     bool       `json:"configured"`
	Linked         bool       `json:"linked"`
	Active         bool       `json:"active"`
	PatreonName    string     `json:"patreonName,omitempty"`
	PatreonEmail   string     `json:"patreonEmail,omitempty"`
	PatronStatus   string     `json:"patronStatus,omitempty"`
	TierIDs        []string   `json:"tierIds"`
	TierNames      []string   `json:"tierNames"`
	LastVerifiedAt *time.Time `json:"lastVerifiedAt,omitempty"`
}

type SyncResult struct {
	Linked int `json:"linked"`
	Active int `json:"active"`
}

type settings struct {
	clientID      string
	clientSecret  []byte
	campaignID    string
	accessToken   []byte
	refreshToken  []byte
	tokenExpires  *time.Time
	tiers         []Tier
	tierIDs       []string
	webhookID     string
	webhookSecret []byte
	lastSyncAt    *time.Time
	lastSyncError string
}

type Service struct {
	pool         *pgxpool.Pool
	publicOrigin string
	encryption   []byte
	client       *http.Client
	baseURL      string
	now          func() time.Time
}

func New(pool *pgxpool.Pool, sessionSecret []byte, publicOrigin string) *Service {
	sum := sha256.Sum256(append([]byte("spectrumdesktop-patreon-v1:"), sessionSecret...))
	return &Service{
		pool:         pool,
		publicOrigin: strings.TrimRight(publicOrigin, "/"),
		encryption:   sum[:],
		client:       &http.Client{Timeout: 20 * time.Second},
		baseURL:      apiBase,
		now:          time.Now,
	}
}

func (s *Service) ConfirmConfigured(ctx context.Context) (bool, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return false, err
	}
	return current.clientID != "" && len(current.clientSecret) > 0 && current.campaignID != "", nil
}

func (s *Service) AdminSettings(ctx context.Context) (AdminSettings, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return AdminSettings{}, err
	}
	tierIDs := current.tierIDs
	if tierIDs == nil {
		tierIDs = []string{}
	}
	tiers := current.tiers
	if tiers == nil {
		tiers = []Tier{}
	}
	return AdminSettings{
		Configured:            current.clientID != "" && len(current.clientSecret) > 0 && current.campaignID != "",
		ClientID:              current.clientID,
		ClientSecretSet:       len(current.clientSecret) > 0,
		CampaignID:            current.campaignID,
		CreatorTokenSet:       len(current.accessToken) > 0,
		CreatorRefreshSet:     len(current.refreshToken) > 0,
		CreatorTokenExpiresAt: current.tokenExpires,
		Tiers:                 tiers,
		TierIDs:               tierIDs,
		RedirectURI:           s.redirectURI(),
		WebhookURL:            s.webhookURL(),
		WebhookConfigured:     current.webhookID != "" && len(current.webhookSecret) > 0,
		WebhookID:             current.webhookID,
		LastSyncAt:            current.lastSyncAt,
		LastSyncError:         current.lastSyncError,
	}, nil
}

func (s *Service) UpdateSettings(ctx context.Context, actorID string, input SettingsInput) (AdminSettings, error) {
	clientID := strings.TrimSpace(input.ClientID)
	campaignID := strings.TrimSpace(input.CampaignID)
	if clientID == "" || campaignID == "" {
		return AdminSettings{}, ErrIncomplete
	}
	current, err := s.loadSettings(ctx)
	if err != nil && !errors.Is(err, ErrNotConfigured) {
		return AdminSettings{}, err
	}
	if strings.TrimSpace(input.ClientSecret) == "" && len(current.clientSecret) == 0 {
		return AdminSettings{}, ErrIncomplete
	}
	clientSecret, err := s.sealOptional(input.ClientSecret)
	if err != nil {
		return AdminSettings{}, err
	}
	accessToken, err := s.sealOptional(input.CreatorAccessToken)
	if err != nil {
		return AdminSettings{}, err
	}
	refreshToken, err := s.sealOptional(input.CreatorRefreshToken)
	if err != nil {
		return AdminSettings{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return AdminSettings{}, fmt.Errorf("begin patreon settings update: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `
		UPDATE patreon_settings
		SET client_id = $1,
		    client_secret_enc = COALESCE($2, client_secret_enc),
		    campaign_id = $3,
		    creator_access_token_enc = COALESCE($4, creator_access_token_enc),
		    creator_refresh_token_enc = COALESCE($5, creator_refresh_token_enc),
		    creator_token_expires_at = CASE WHEN $4 IS NOT NULL THEN NULL ELSE creator_token_expires_at END,
		    webhook_id = CASE WHEN $1 <> client_id OR $3 <> campaign_id THEN '' ELSE webhook_id END,
		    webhook_secret_enc = CASE WHEN $1 <> client_id OR $3 <> campaign_id THEN NULL ELSE webhook_secret_enc END,
		    updated_by = NULLIF($6, '')::uuid,
		    updated_at = now()
		WHERE id = true
	`, clientID, clientSecret, campaignID, accessToken, refreshToken, actorID); err != nil {
		return AdminSettings{}, fmt.Errorf("save patreon settings: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return AdminSettings{}, fmt.Errorf("commit patreon settings: %w", err)
	}
	s.audit(ctx, actorID, "admin.patreon.update", "settings")
	return s.AdminSettings(ctx)
}

func (s *Service) ListCampaigns(ctx context.Context, actorID, accessToken string) ([]Campaign, error) {
	token := strings.TrimSpace(accessToken)
	if token == "" {
		current, err := s.loadSettings(ctx)
		if err != nil {
			return nil, err
		}
		token, err = s.creatorToken(ctx, &current)
		if err != nil {
			return nil, err
		}
	}
	values := url.Values{}
	values.Set("fields[campaign]", "creation_name,vanity,patron_count")
	endpoint := s.baseURL + apiPrefix + "/campaigns?" + values.Encode()
	var response struct {
		Data []struct {
			ID         string `json:"id"`
			Attributes struct {
				CreationName string `json:"creation_name"`
				Vanity       string `json:"vanity"`
				PatronCount  int    `json:"patron_count"`
			} `json:"attributes"`
		} `json:"data"`
	}
	if err := s.apiGet(ctx, endpoint, token, &response); err != nil {
		return nil, err
	}
	campaigns := make([]Campaign, 0, len(response.Data))
	for _, item := range response.Data {
		name := strings.TrimSpace(item.Attributes.CreationName)
		if name == "" {
			name = strings.TrimSpace(item.Attributes.Vanity)
		}
		if name == "" {
			name = "Campaign " + item.ID
		}
		campaigns = append(campaigns, Campaign{
			ID:          item.ID,
			Name:        name,
			Vanity:      item.Attributes.Vanity,
			PatronCount: item.Attributes.PatronCount,
		})
	}
	if len(campaigns) == 0 {
		return nil, ErrNoCampaigns
	}
	s.audit(ctx, actorID, "admin.patreon.campaigns", "")
	return campaigns, nil
}

func (s *Service) RefreshTiers(ctx context.Context, actorID string) (AdminSettings, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return AdminSettings{}, err
	}
	if current.clientID == "" || len(current.clientSecret) == 0 || current.campaignID == "" {
		return AdminSettings{}, ErrNotConfigured
	}
	if len(current.accessToken) == 0 {
		return AdminSettings{}, fmt.Errorf("%w: add a creator access token to load tiers", ErrNotConfigured)
	}
	token, err := s.creatorToken(ctx, &current)
	if err != nil {
		return AdminSettings{}, err
	}
	tiers, err := s.fetchCampaignTiers(ctx, token, current.campaignID)
	if err != nil {
		return AdminSettings{}, err
	}
	raw, _ := json.Marshal(tiers)
	if _, err := s.pool.Exec(ctx, `
		UPDATE patreon_settings SET tiers = $1::jsonb, last_sync_error = '', updated_by = NULLIF($2, '')::uuid, updated_at = now()
		WHERE id = true
	`, string(raw), actorID); err != nil {
		return AdminSettings{}, fmt.Errorf("save patreon tiers: %w", err)
	}
	s.audit(ctx, actorID, "admin.patreon.tiers", current.campaignID)
	return s.AdminSettings(ctx)
}

func (s *Service) SaveTiers(ctx context.Context, actorID string, ids []string) (AdminSettings, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return AdminSettings{}, err
	}
	if len(current.tiers) == 0 {
		return AdminSettings{}, fmt.Errorf("%w: refresh tiers first", ErrNoTier)
	}
	valid := map[string]bool{}
	for _, tier := range current.tiers {
		valid[tier.ID] = true
	}
	selected := make([]string, 0, len(ids))
	seen := map[string]bool{}
	for _, id := range ids {
		if valid[id] && !seen[id] {
			selected = append(selected, id)
			seen[id] = true
		}
	}
	if len(selected) == 0 {
		return AdminSettings{}, ErrNoTier
	}
	raw, _ := json.Marshal(selected)
	if _, err := s.pool.Exec(ctx, `
		UPDATE patreon_settings SET tier_ids = $1::jsonb, updated_by = NULLIF($2, '')::uuid, updated_at = now()
		WHERE id = true
	`, string(raw), actorID); err != nil {
		return AdminSettings{}, fmt.Errorf("save patreon selection: %w", err)
	}
	s.audit(ctx, actorID, "admin.patreon.tiers.select", strings.Join(selected, ","))
	return s.AdminSettings(ctx)
}

func (s *Service) EnsureWebhook(ctx context.Context, actorID string) (AdminSettings, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return AdminSettings{}, err
	}
	if current.campaignID == "" || len(current.accessToken) == 0 {
		return AdminSettings{}, fmt.Errorf("%w: campaign and creator token are required", ErrNotConfigured)
	}
	if !strings.HasPrefix(s.webhookURL(), "https://") {
		return AdminSettings{}, fmt.Errorf("%w: Patreon webhooks require an HTTPS public origin", ErrWebhook)
	}
	token, err := s.creatorToken(ctx, &current)
	if err != nil {
		return AdminSettings{}, err
	}
	id, secret, err := s.ensureWebhookWithToken(ctx, token, current.campaignID, current.webhookID, string(current.webhookSecret))
	if err != nil {
		_, _ = s.pool.Exec(ctx, `UPDATE patreon_settings SET last_sync_error = $1, updated_at = now() WHERE id = true`, err.Error())
		return AdminSettings{}, err
	}
	encrypted, err := s.seal(secret)
	if err != nil {
		return AdminSettings{}, err
	}
	if _, err := s.pool.Exec(ctx, `
		UPDATE patreon_settings
		SET webhook_id = $1, webhook_secret_enc = $2, last_sync_error = '', updated_by = NULLIF($3, '')::uuid, updated_at = now()
		WHERE id = true
	`, id, encrypted, actorID); err != nil {
		return AdminSettings{}, fmt.Errorf("save patreon webhook: %w", err)
	}
	s.audit(ctx, actorID, "admin.patreon.webhook", id)
	return s.AdminSettings(ctx)
}

func (s *Service) SyncMembers(ctx context.Context, actorID string) (SyncResult, error) {
	result, err := s.syncMembers(ctx, actorID, true)
	if err != nil {
		_, _ = s.pool.Exec(ctx, `UPDATE patreon_settings SET last_sync_error = $1, updated_at = now() WHERE id = true`, err.Error())
		return result, err
	}
	now := s.now().UTC()
	_, _ = s.pool.Exec(ctx, `UPDATE patreon_settings SET last_sync_at = $1, last_sync_error = '', updated_at = now() WHERE id = true`, now)
	return result, nil
}

func (s *Service) SyncUser(ctx context.Context, userID string) (Status, error) {
	if _, err := s.syncMembers(ctx, "", false); err != nil {
		return Status{}, err
	}
	return s.Status(ctx, userID)
}

func (s *Service) Status(ctx context.Context, userID string) (Status, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return Status{}, err
	}
	var status Status
	status.Configured = current.clientID != "" && len(current.clientSecret) > 0 && current.campaignID != ""
	var patreonUserID string
	err = s.pool.QueryRow(ctx, `
		SELECT patreon_user_id, patreon_name, patreon_email, patron_status,
		       COALESCE(tier_ids, '[]'::jsonb), COALESCE(tier_names, '[]'::jsonb), last_verified_at
		FROM patreon_accounts WHERE user_id = $1::uuid
	`, userID).Scan(
		&patreonUserID, &status.PatreonName, &status.PatreonEmail, &status.PatronStatus,
		&status.TierIDs, &status.TierNames, &status.LastVerifiedAt,
	)
	if err != nil {
		if !errors.Is(err, pgx.ErrNoRows) {
			return Status{}, fmt.Errorf("load patreon link: %w", err)
		}
		status.TierIDs = []string{}
		status.TierNames = []string{}
		return status, nil
	}
	status.Linked = patreonUserID != ""
	var active bool
	if err := s.pool.QueryRow(ctx, `SELECT patreon_active FROM users WHERE id = $1::uuid`, userID).Scan(&active); err != nil {
		return Status{}, fmt.Errorf("load patreon entitlement: %w", err)
	}
	status.Active = active
	if status.TierIDs == nil {
		status.TierIDs = []string{}
	}
	if status.TierNames == nil {
		status.TierNames = []string{}
	}
	return status, nil
}

func (s *Service) Begin(ctx context.Context, userID, returnTo string) (string, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return "", err
	}
	if current.clientID == "" || len(current.clientSecret) == 0 {
		return "", ErrNotConfigured
	}
	returnTo = cleanReturnTo(returnTo)
	stateBytes := make([]byte, 32)
	if _, err := rand.Read(stateBytes); err != nil {
		return "", fmt.Errorf("generate patreon state: %w", err)
	}
	state := base64.RawURLEncoding.EncodeToString(stateBytes)
	hash := sha256.Sum256([]byte(state))
	if _, err := s.pool.Exec(ctx, `
		DELETE FROM patreon_oauth_states WHERE expires_at < now() - interval '1 day'
	`); err != nil {
		return "", fmt.Errorf("clean patreon states: %w", err)
	}
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO patreon_oauth_states (state_hash, user_id, return_to, expires_at)
		VALUES ($1, $2::uuid, $3, $4)
	`, hash[:], userID, returnTo, s.now().UTC().Add(oauthTTL)); err != nil {
		return "", fmt.Errorf("save patreon state: %w", err)
	}
	s.audit(ctx, userID, "patreon.oauth.start", "")
	values := url.Values{}
	values.Set("response_type", "code")
	values.Set("client_id", current.clientID)
	values.Set("redirect_uri", s.redirectURI())
	values.Set("scope", "identity identity[email]")
	values.Set("state", state)
	return s.baseURL + oauthPath + "?" + values.Encode(), nil
}

func (s *Service) Complete(ctx context.Context, userID, state, code string) (string, error) {
	hash := sha256.Sum256([]byte(state))
	var returnTo string
	err := s.pool.QueryRow(ctx, `
		UPDATE patreon_oauth_states
		SET consumed_at = now()
		WHERE state_hash = $1 AND user_id = $2::uuid AND consumed_at IS NULL AND expires_at > $3
		RETURNING return_to
	`, hash[:], userID, s.now().UTC()).Scan(&returnTo)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrInvalidState
		}
		return "", fmt.Errorf("consume patreon state: %w", err)
	}
	current, err := s.loadSettings(ctx)
	if err != nil {
		return returnTo, err
	}
	if current.clientID == "" || len(current.clientSecret) == 0 || current.campaignID == "" {
		return returnTo, ErrNotConfigured
	}
	token, err := s.exchangeCode(ctx, current, code)
	if err != nil {
		return returnTo, err
	}
	identity, err := s.fetchIdentity(ctx, token)
	if err != nil {
		return returnTo, err
	}
	identity.ID = strings.TrimSpace(identity.ID)
	if identity.ID == "" {
		return returnTo, fmt.Errorf("%w: Patreon returned no user id", ErrAPI)
	}
	var existingUser string
	err = s.pool.QueryRow(ctx, `SELECT user_id::text FROM patreon_accounts WHERE patreon_user_id = $1`, identity.ID).Scan(&existingUser)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return returnTo, fmt.Errorf("check patreon link: %w", err)
	}
	if existingUser != "" && existingUser != userID {
		return returnTo, ErrAlreadyLinked
	}
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO patreon_accounts (user_id, patreon_user_id, patreon_name, patreon_email)
		VALUES ($1::uuid, $2, $3, $4)
		ON CONFLICT (user_id) DO UPDATE SET
			patreon_user_id = EXCLUDED.patreon_user_id,
			patreon_name = EXCLUDED.patreon_name,
			patreon_email = EXCLUDED.patreon_email,
			updated_at = now()
	`, userID, identity.ID, identity.FullName, identity.Email); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return returnTo, ErrAlreadyLinked
		}
		return returnTo, fmt.Errorf("link patreon account: %w", err)
	}
	s.audit(ctx, userID, "patreon.link", identity.ID)
	// Reconcile after linking. A campaign/token failure leaves the account
	// linked but inactive; the user can retry sync from the Patreon app.
	_, _ = s.syncMembers(ctx, userID, false)
	return returnTo, nil
}

func (s *Service) Disconnect(ctx context.Context, userID string) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM patreon_accounts WHERE user_id = $1::uuid`, userID)
	if err != nil {
		return fmt.Errorf("disconnect patreon: %w", err)
	}
	if _, err := s.pool.Exec(ctx, `UPDATE users SET patreon_active = false, updated_at = now() WHERE id = $1::uuid`, userID); err != nil {
		return fmt.Errorf("clear patreon entitlement: %w", err)
	}
	if tag.RowsAffected() > 0 {
		s.audit(ctx, userID, "patreon.unlink", "")
	}
	return nil
}

func (s *Service) HandleWebhook(ctx context.Context, payload []byte, signature, event string) error {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return err
	}
	if len(current.webhookSecret) == 0 {
		return fmt.Errorf("%w: webhook secret is not configured", ErrWebhook)
	}
	mac := hmac.New(md5.New, current.webhookSecret)
	_, _ = mac.Write(payload)
	expected := hex.EncodeToString(mac.Sum(nil))
	if subtle.ConstantTimeCompare([]byte(strings.ToLower(strings.TrimSpace(signature))), []byte(expected)) != 1 {
		return fmt.Errorf("%w: invalid signature", ErrWebhook)
	}
	var envelope webhookEnvelope
	if err := json.Unmarshal(payload, &envelope); err != nil {
		return fmt.Errorf("decode patreon webhook: %w", err)
	}
	member := envelope.Data
	if envelope.Data.Type == "" {
		return fmt.Errorf("decode patreon webhook: missing member")
	}
	campaignID := ""
	if member.Relationships.Campaign.Data != nil {
		campaignID = member.Relationships.Campaign.Data.ID
	}
	if current.campaignID != "" && campaignID != "" && campaignID != current.campaignID {
		return nil
	}
	patreonUserID := ""
	if member.Relationships.User.Data != nil {
		patreonUserID = member.Relationships.User.Data.ID
	}
	if patreonUserID == "" {
		return nil
	}
	var userID string
	err = s.pool.QueryRow(ctx, `SELECT user_id::text FROM patreon_accounts WHERE patreon_user_id = $1`, patreonUserID).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("find webhook account: %w", err)
	}
	tierIDs := make([]string, 0, len(member.Relationships.CurrentlyEntitledTiers.Data))
	for _, tier := range member.Relationships.CurrentlyEntitledTiers.Data {
		tierIDs = append(tierIDs, tier.ID)
	}
	active := member.Attributes.PatronStatus == "active_patron" && intersects(current.tierIDs, tierIDs)
	tierNames := namesFor(current.tiers, tierIDs)
	if event == "members:delete" {
		active = false
	}
	if err := s.updateLinkedAccount(ctx, userID, patreonUserID, member.Attributes.FullName, "", member.Attributes.PatronStatus, tierIDs, tierNames, member.Attributes.CurrentlyEntitledAmountCents, active); err != nil {
		return err
	}
	slog.Info("patreon webhook reconciled", "event", event, "user", userID, "active", active)
	return nil
}

func (s *Service) syncMembers(ctx context.Context, actorID string, audit bool) (SyncResult, error) {
	current, err := s.loadSettings(ctx)
	if err != nil {
		return SyncResult{}, err
	}
	if current.campaignID == "" || len(current.accessToken) == 0 {
		return SyncResult{}, fmt.Errorf("%w: campaign and creator token are required", ErrNotConfigured)
	}
	token, err := s.creatorToken(ctx, &current)
	if err != nil {
		return SyncResult{}, err
	}
	members, err := s.fetchCampaignMembers(ctx, token, current.campaignID)
	if err != nil {
		return SyncResult{}, err
	}
	type linked struct {
		userID    string
		patreonID string
	}
	rows, err := s.pool.Query(ctx, `SELECT user_id::text, patreon_user_id FROM patreon_accounts`)
	if err != nil {
		return SyncResult{}, fmt.Errorf("list linked patreon accounts: %w", err)
	}
	defer rows.Close()
	links := map[string]linked{}
	for rows.Next() {
		var item linked
		if err := rows.Scan(&item.userID, &item.patreonID); err != nil {
			return SyncResult{}, fmt.Errorf("scan linked patreon account: %w", err)
		}
		links[item.patreonID] = item
	}
	if err := rows.Err(); err != nil {
		return SyncResult{}, err
	}
	result := SyncResult{Linked: len(links)}
	seen := map[string]bool{}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return SyncResult{}, fmt.Errorf("begin patreon sync: %w", err)
	}
	defer tx.Rollback(ctx)
	for _, member := range members {
		link, ok := links[member.PatreonUserID]
		if !ok {
			continue
		}
		seen[member.PatreonUserID] = true
		active := member.PatronStatus == "active_patron" && intersects(current.tierIDs, member.TierIDs)
		tierNames := namesFor(current.tiers, member.TierIDs)
		if err := updateLinkedAccountTx(ctx, tx, link.userID, member.PatreonUserID, member.FullName, "", member.PatronStatus, member.TierIDs, tierNames, member.AmountCents, active); err != nil {
			return SyncResult{}, err
		}
		if active {
			result.Active++
		}
	}
	for patreonID, link := range links {
		if seen[patreonID] {
			continue
		}
		if err := updateLinkedAccountTx(ctx, tx, link.userID, patreonID, "", "", "former_patron", []string{}, []string{}, 0, false); err != nil {
			return SyncResult{}, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return SyncResult{}, fmt.Errorf("commit patreon sync: %w", err)
	}
	if audit && actorID != "" {
		s.audit(ctx, actorID, "admin.patreon.sync", fmt.Sprintf("%d linked", result.Linked))
	}
	return result, nil
}

func (s *Service) updateLinkedAccount(ctx context.Context, userID, patreonID, name, email, status string, tierIDs, tierNames []string, amount int, active bool) error {
	return updateLinkedAccountTx(ctx, s.pool, userID, patreonID, name, email, status, tierIDs, tierNames, amount, active)
}

type dbExecutor interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
}

func updateLinkedAccountTx(ctx context.Context, q dbExecutor, userID, patreonID, name, email, status string, tierIDs, tierNames []string, amount int, active bool) error {
	tierRaw, _ := json.Marshal(tierIDs)
	nameRaw, _ := json.Marshal(tierNames)
	if _, err := q.Exec(ctx, `
		UPDATE patreon_accounts
		SET patreon_name = COALESCE(NULLIF($3, ''), patreon_name),
		    patreon_email = COALESCE(NULLIF($4, ''), patreon_email),
		    patron_status = $5,
		    tier_ids = $6::jsonb,
		    tier_names = $7::jsonb,
		    entitled_amount_cents = $8,
		    last_verified_at = now(),
		    updated_at = now()
		WHERE user_id = $1::uuid AND patreon_user_id = $2
	`, userID, patreonID, name, email, status, string(tierRaw), string(nameRaw), amount); err != nil {
		return fmt.Errorf("update patreon account: %w", err)
	}
	if _, err := q.Exec(ctx, `UPDATE users SET patreon_active = $2, updated_at = now() WHERE id = $1::uuid`, userID, active); err != nil {
		return fmt.Errorf("update patreon entitlement: %w", err)
	}
	return nil
}

func (s *Service) loadSettings(ctx context.Context) (settings, error) {
	var out settings
	var secret, access, refresh, webhookSecret []byte
	var tiersRaw, tierIDsRaw []byte
	var expires *time.Time
	err := s.pool.QueryRow(ctx, `
		SELECT client_id, client_secret_enc, campaign_id, creator_access_token_enc,
		       creator_refresh_token_enc, creator_token_expires_at, tiers, tier_ids,
		       webhook_id, webhook_secret_enc, last_sync_at, last_sync_error
		FROM patreon_settings WHERE id = true
	`).Scan(
		&out.clientID, &secret, &out.campaignID, &access, &refresh, &expires,
		&tiersRaw, &tierIDsRaw, &out.webhookID, &webhookSecret, &out.lastSyncAt, &out.lastSyncError,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return settings{}, ErrNotConfigured
		}
		return settings{}, fmt.Errorf("load patreon settings: %w", err)
	}
	if len(secret) > 0 {
		out.clientSecret, err = s.open(secret)
		if err != nil {
			return settings{}, err
		}
	}
	if len(access) > 0 {
		out.accessToken, err = s.open(access)
		if err != nil {
			return settings{}, err
		}
	}
	if len(refresh) > 0 {
		out.refreshToken, err = s.open(refresh)
		if err != nil {
			return settings{}, err
		}
	}
	if len(webhookSecret) > 0 {
		out.webhookSecret, err = s.open(webhookSecret)
		if err != nil {
			return settings{}, err
		}
	}
	out.tokenExpires = expires
	if len(tiersRaw) > 0 {
		_ = json.Unmarshal(tiersRaw, &out.tiers)
	}
	if len(tierIDsRaw) > 0 {
		_ = json.Unmarshal(tierIDsRaw, &out.tierIDs)
	}
	return out, nil
}

func (s *Service) creatorToken(ctx context.Context, current *settings) (string, error) {
	if len(current.accessToken) > 0 && (current.tokenExpires == nil || current.tokenExpires.After(s.now().UTC().Add(time.Minute))) {
		return string(current.accessToken), nil
	}
	if len(current.refreshToken) == 0 {
		if len(current.accessToken) > 0 {
			return string(current.accessToken), nil
		}
		return "", fmt.Errorf("%w: creator access token is missing", ErrNotConfigured)
	}
	values := url.Values{}
	values.Set("grant_type", "refresh_token")
	values.Set("refresh_token", string(current.refreshToken))
	values.Set("client_id", current.clientID)
	values.Set("client_secret", string(current.clientSecret))
	var token oauthToken
	if err := s.postForm(ctx, tokenPath, values, &token); err != nil {
		return "", err
	}
	if token.AccessToken == "" {
		return "", fmt.Errorf("%w: Patreon token refresh returned no token", ErrAPI)
	}
	access, err := s.seal(token.AccessToken)
	if err != nil {
		return "", err
	}
	refresh, err := s.seal(token.RefreshToken)
	if err != nil {
		return "", err
	}
	expires := s.now().UTC().Add(time.Duration(token.ExpiresIn) * time.Second)
	if _, err := s.pool.Exec(ctx, `
		UPDATE patreon_settings SET creator_access_token_enc = $1, creator_refresh_token_enc = $2,
		       creator_token_expires_at = $3, updated_at = now() WHERE id = true
	`, access, refresh, expires); err != nil {
		return "", fmt.Errorf("save refreshed patreon token: %w", err)
	}
	return token.AccessToken, nil
}

type oauthToken struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int    `json:"expires_in"`
	Scope        string `json:"scope"`
	TokenType    string `json:"token_type"`
}

type identityResponse struct {
	Data struct {
		ID         string `json:"id"`
		Attributes struct {
			FullName string `json:"full_name"`
			Email    string `json:"email"`
		} `json:"attributes"`
	} `json:"data"`
}

type identity struct {
	ID       string
	FullName string
	Email    string
}

type tierResource struct {
	ID         string `json:"id"`
	Type       string `json:"type"`
	Attributes struct {
		Title       string `json:"title"`
		AmountCents int    `json:"amount_cents"`
		Published   bool   `json:"published"`
	} `json:"attributes"`
}

type campaignResponse struct {
	Included []tierResource `json:"included"`
}

type idResource struct {
	ID   string `json:"id"`
	Type string `json:"type"`
}

type memberResource struct {
	ID         string `json:"id"`
	Type       string `json:"type"`
	Attributes struct {
		FullName                     string `json:"full_name"`
		PatronStatus                 string `json:"patron_status"`
		CurrentlyEntitledAmountCents int    `json:"currently_entitled_amount_cents"`
		LastChargeStatus             string `json:"last_charge_status"`
	} `json:"attributes"`
	Relationships struct {
		Campaign struct {
			Data *idResource `json:"data"`
		} `json:"campaign"`
		CurrentlyEntitledTiers struct {
			Data []idResource `json:"data"`
		} `json:"currently_entitled_tiers"`
		User struct {
			Data *idResource `json:"data"`
		} `json:"user"`
	} `json:"relationships"`
}

type membersResponse struct {
	Data     []memberResource `json:"data"`
	Included []tierResource   `json:"included"`
	Meta     struct {
		Pagination struct {
			Cursors struct {
				Next string `json:"next"`
			} `json:"cursors"`
		} `json:"pagination"`
	} `json:"meta"`
}

type member struct {
	PatreonUserID string
	FullName      string
	PatronStatus  string
	TierIDs       []string
	AmountCents   int
}

type webhookEnvelope struct {
	Data     memberResource `json:"data"`
	Included []tierResource `json:"included"`
}

type webhookResource struct {
	ID         string `json:"id"`
	Type       string `json:"type"`
	Attributes struct {
		Secret   string   `json:"secret"`
		URI      string   `json:"uri"`
		Triggers []string `json:"triggers"`
	} `json:"attributes"`
}

type webhookList struct {
	Data []webhookResource `json:"data"`
}

type webhookCreateResponse struct {
	Data webhookResource `json:"data"`
}

func (s *Service) exchangeCode(ctx context.Context, current settings, code string) (string, error) {
	values := url.Values{}
	values.Set("code", code)
	values.Set("grant_type", "authorization_code")
	values.Set("client_id", current.clientID)
	values.Set("client_secret", string(current.clientSecret))
	values.Set("redirect_uri", s.redirectURI())
	var token oauthToken
	if err := s.postForm(ctx, tokenPath, values, &token); err != nil {
		return "", err
	}
	if token.AccessToken == "" {
		return "", fmt.Errorf("%w: Patreon did not return an access token", ErrAPI)
	}
	return token.AccessToken, nil
}

func (s *Service) fetchIdentity(ctx context.Context, token string) (identity, error) {
	endpoint := s.baseURL + apiPrefix + "/identity?fields%5Buser%5D=full_name,email"
	var response identityResponse
	if err := s.apiGet(ctx, endpoint, token, &response); err != nil {
		return identity{}, err
	}
	return identity{
		ID:       response.Data.ID,
		FullName: response.Data.Attributes.FullName,
		Email:    response.Data.Attributes.Email,
	}, nil
}

func (s *Service) fetchCampaignTiers(ctx context.Context, token, campaignID string) ([]Tier, error) {
	values := url.Values{}
	values.Set("include", "tiers")
	values.Set("fields[tier]", "title,amount_cents,published")
	endpoint := s.baseURL + apiPrefix + "/campaigns/" + url.PathEscape(campaignID) + "?" + values.Encode()
	var response campaignResponse
	if err := s.apiGet(ctx, endpoint, token, &response); err != nil {
		return nil, err
	}
	tiers := make([]Tier, 0, len(response.Included))
	for _, item := range response.Included {
		if item.Type != "tier" {
			continue
		}
		tiers = append(tiers, Tier{
			ID:          item.ID,
			Title:       item.Attributes.Title,
			AmountCents: item.Attributes.AmountCents,
			Published:   item.Attributes.Published,
		})
	}
	return tiers, nil
}

func (s *Service) fetchCampaignMembers(ctx context.Context, token, campaignID string) ([]member, error) {
	var members []member
	cursor := ""
	for page := 0; page < 100; page++ {
		values := url.Values{}
		values.Set("include", "currently_entitled_tiers,user")
		values.Set("fields[member]", "full_name,patron_status,currently_entitled_amount_cents,last_charge_status")
		values.Set("fields[tier]", "title,amount_cents,published")
		values.Set("fields[user]", "full_name,email")
		values.Set("page[count]", "1000")
		if cursor != "" {
			values.Set("page[cursor]", cursor)
		}
		endpoint := s.baseURL + apiPrefix + "/campaigns/" + url.PathEscape(campaignID) + "/members?" + values.Encode()
		var response membersResponse
		if err := s.apiGet(ctx, endpoint, token, &response); err != nil {
			return nil, err
		}
		for _, item := range response.Data {
			patreonUserID := ""
			if item.Relationships.User.Data != nil {
				patreonUserID = item.Relationships.User.Data.ID
			}
			if patreonUserID == "" {
				continue
			}
			tierIDs := make([]string, 0, len(item.Relationships.CurrentlyEntitledTiers.Data))
			for _, tier := range item.Relationships.CurrentlyEntitledTiers.Data {
				tierIDs = append(tierIDs, tier.ID)
			}
			members = append(members, member{
				PatreonUserID: patreonUserID,
				FullName:      item.Attributes.FullName,
				PatronStatus:  item.Attributes.PatronStatus,
				TierIDs:       tierIDs,
				AmountCents:   item.Attributes.CurrentlyEntitledAmountCents,
			})
		}
		cursor = response.Meta.Pagination.Cursors.Next
		if cursor == "" {
			break
		}
	}
	return members, nil
}

func (s *Service) ensureWebhookWithToken(ctx context.Context, token, campaignID, existingID, existingSecret string) (string, string, error) {
	webhookURL := s.webhookURL()
	if existingID == "" {
		values := url.Values{}
		values.Set("fields[webhook]", "secret,triggers,uri")
		var list webhookList
		if err := s.apiGet(ctx, s.baseURL+apiPrefix+"/webhooks?"+values.Encode(), token, &list); err == nil {
			for _, item := range list.Data {
				if item.Attributes.URI == webhookURL {
					existingID = item.ID
					if existingSecret == "" {
						existingSecret = item.Attributes.Secret
					}
					break
				}
			}
		}
	}
	payload := map[string]any{
		"data": map[string]any{
			"type": "webhook",
			"attributes": map[string]any{
				"triggers": []string{
					"members:create", "members:update", "members:delete",
					"members:pledge:create", "members:pledge:update", "members:pledge:delete",
				},
				"uri": webhookURL,
			},
			"relationships": map[string]any{
				"campaign": map[string]any{"data": map[string]string{"type": "campaign", "id": campaignID}},
			},
		},
	}
	body, _ := json.Marshal(payload)
	var response webhookCreateResponse
	path := "/webhooks"
	method := http.MethodPost
	if existingID != "" {
		path = "/webhooks/" + url.PathEscape(existingID)
		method = http.MethodPatch
	}
	if err := s.apiJSON(ctx, method, s.baseURL+apiPrefix+path, token, body, &response); err != nil {
		return "", "", fmt.Errorf("%w: %v", ErrWebhook, err)
	}
	if response.Data.ID == "" {
		return "", "", fmt.Errorf("%w: Patreon returned no webhook id", ErrWebhook)
	}
	secret := response.Data.Attributes.Secret
	if secret == "" {
		secret = existingSecret
	}
	if secret == "" {
		return "", "", fmt.Errorf("%w: Patreon returned no webhook secret", ErrWebhook)
	}
	return response.Data.ID, secret, nil
}

func (s *Service) postForm(ctx context.Context, path string, values url.Values, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.baseURL+path, strings.NewReader(values.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("User-Agent", userAgent)
	return s.doRequest(req, out)
}

func (s *Service) apiGet(ctx context.Context, endpoint, token string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("User-Agent", userAgent)
	return s.doRequest(req, out)
}

func (s *Service) apiJSON(ctx context.Context, method, endpoint, token string, body []byte, out any) error {
	req, err := http.NewRequestWithContext(ctx, method, endpoint, strings.NewReader(string(body)))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Content-Type", "application/vnd.api+json")
	return s.doRequest(req, out)
}

func (s *Service) doRequest(req *http.Request, out any) error {
	resp, err := s.client.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrAPI, err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseSize))
	if err != nil {
		return fmt.Errorf("%w: read response", ErrAPI)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		message := strings.TrimSpace(string(body))
		if len(message) > 300 {
			message = message[:300]
		}
		return fmt.Errorf("%w: HTTP %d %s", ErrAPI, resp.StatusCode, message)
	}
	if out == nil {
		return nil
	}
	if err := json.Unmarshal(body, out); err != nil {
		return fmt.Errorf("%w: decode response: %v", ErrAPI, err)
	}
	return nil
}

func (s *Service) redirectURI() string {
	return s.publicOrigin + "/api/v1/patreon/callback"
}

func (s *Service) webhookURL() string {
	return s.publicOrigin + webhookURLPath
}

func cleanReturnTo(value string) string {
	value = strings.TrimSpace(value)
	if value == "" || !strings.HasPrefix(value, "/") || strings.HasPrefix(value, "//") {
		return "/"
	}
	return value
}

func intersects(selected, entitled []string) bool {
	if len(selected) == 0 {
		return false
	}
	allowed := map[string]bool{}
	for _, id := range selected {
		allowed[id] = true
	}
	for _, id := range entitled {
		if allowed[id] {
			return true
		}
	}
	return false
}

func namesFor(tiers []Tier, ids []string) []string {
	names := make([]string, 0, len(ids))
	byID := map[string]string{}
	for _, tier := range tiers {
		byID[tier.ID] = tier.Title
	}
	for _, id := range ids {
		if name := byID[id]; name != "" {
			names = append(names, name)
		} else {
			names = append(names, id)
		}
	}
	return names
}

func (s *Service) sealOptional(value string) ([]byte, error) {
	if strings.TrimSpace(value) == "" {
		return nil, nil
	}
	return s.seal(value)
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
		return nil, errors.New("invalid encrypted patreon value")
	}
	return gcm.Open(nil, value[:gcm.NonceSize()], value[gcm.NonceSize():], nil)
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
