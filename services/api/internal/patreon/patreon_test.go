package patreon

import (
	"context"
	"crypto/hmac"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"forgedesktop/api/internal/auth"
	"forgedesktop/api/internal/billing"
	"forgedesktop/api/internal/store"
)

func TestPatreonOAuthLinkAndWebhook(t *testing.T) {
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := store.Open(ctx, databaseURL)
	if err != nil {
		t.Fatalf("open database: %v", err)
	}
	defer pool.Close()
	if err := store.Migrate(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	email := fmt.Sprintf("patreon-%d@forge.local", time.Now().UnixNano())
	authService := auth.New(pool, []byte("01234567890123456789012345678901"))
	session, token, err := authService.Signup(ctx, auth.SignupInput{
		Email: email, Name: "Patreon Pilot", Password: "forge-demo-password",
	}, "127.0.0.1", "patreon-test")
	if err != nil {
		t.Fatalf("signup: %v", err)
	}
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM patreon_accounts WHERE user_id = $1::uuid`, session.UserID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM patreon_oauth_states WHERE user_id = $1::uuid`, session.UserID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1::uuid`, session.UserID)
		_, _ = pool.Exec(context.Background(), `UPDATE patreon_settings SET client_id = '', client_secret_enc = NULL, campaign_id = '', creator_access_token_enc = NULL, creator_refresh_token_enc = NULL, creator_token_expires_at = NULL, tiers = '[]'::jsonb, tier_ids = '[]'::jsonb, webhook_id = '', webhook_secret_enc = NULL, last_sync_error = '', updated_at = now() WHERE id = true`)
		_, _ = pool.Exec(context.Background(), `DELETE FROM audit_log WHERE subject LIKE 'patreon-%@forge.local'`)
	}()

	webhookSecret := "patreon-webhook-secret"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/oauth2/authorize":
			http.Error(w, "not used", http.StatusNotFound)
		case "/api/oauth2/token":
			_, _ = w.Write([]byte(`{"access_token":"user-access","refresh_token":"user-refresh","expires_in":3600,"scope":"identity identity[email]","token_type":"Bearer"}`))
		case "/api/oauth2/v2/identity":
			_, _ = w.Write([]byte(`{"data":{"id":"patreon-user-1","type":"user","attributes":{"full_name":"Patreon Pilot","email":"patron@example.test"}}}`))
		case "/api/oauth2/v2/campaigns":
			_, _ = w.Write([]byte(`{"data":[{"id":"campaign-1","type":"campaign","attributes":{"creation_name":"Pilot Campaign","vanity":"pilot","patron_count":12}}]}`))
		case "/api/oauth2/v2/campaigns/campaign-1":
			_, _ = w.Write([]byte(`{"data":{"id":"campaign-1","type":"campaign"},"included":[{"id":"tier-gold","type":"tier","attributes":{"title":"Gold","amount_cents":500,"published":true}}]}`))
		case "/api/oauth2/v2/campaigns/campaign-1/members":
			_, _ = w.Write([]byte(`{"data":[{"id":"member-1","type":"member","attributes":{"full_name":"Patreon Pilot","patron_status":"active_patron","currently_entitled_amount_cents":500},"relationships":{"campaign":{"data":{"id":"campaign-1","type":"campaign"}},"currently_entitled_tiers":{"data":[{"id":"tier-gold","type":"tier"}]},"user":{"data":{"id":"patreon-user-1","type":"user"}}}}],"meta":{"pagination":{"cursors":{"next":""}}}}`))
		case "/api/oauth2/v2/webhooks":
			if r.Method == http.MethodGet {
				_, _ = w.Write([]byte(`{"data":[]}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":{"id":"webhook-1","type":"webhook","attributes":{"secret":"` + webhookSecret + `"}}}`))
		case "/api/oauth2/v2/webhooks/webhook-1":
			_, _ = w.Write([]byte(`{"data":{"id":"webhook-1","type":"webhook","attributes":{"secret":"` + webhookSecret + `"}}}`))
		default:
			http.Error(w, "unexpected Patreon path "+r.URL.Path, http.StatusNotFound)
		}
	}))
	defer server.Close()

	service := New(pool, []byte("01234567890123456789012345678901"), "https://example.test")
	service.baseURL = server.URL
	if _, err := service.UpdateSettings(ctx, session.UserID, SettingsInput{ClientID: "client-id"}); !errors.Is(err, ErrIncomplete) {
		t.Fatalf("expected incomplete settings error, got %v", err)
	}
	campaigns, err := service.ListCampaigns(ctx, session.UserID, "creator-access")
	if err != nil {
		t.Fatalf("list campaigns: %v", err)
	}
	if len(campaigns) != 1 || campaigns[0].ID != "campaign-1" || campaigns[0].Name != "Pilot Campaign" {
		t.Fatalf("unexpected campaigns: %+v", campaigns)
	}
	if _, err := service.UpdateSettings(ctx, session.UserID, SettingsInput{
		ClientID: "client-id", ClientSecret: "client-secret", CampaignID: "campaign-1",
		CreatorAccessToken: "creator-access", CreatorRefreshToken: "creator-refresh",
	}); err != nil {
		t.Fatalf("configure patreon: %v", err)
	}
	admin, err := service.RefreshTiers(ctx, session.UserID)
	if err != nil {
		t.Fatalf("refresh tiers: %v", err)
	}
	if len(admin.Tiers) != 1 || admin.Tiers[0].ID != "tier-gold" {
		t.Fatalf("unexpected tiers: %+v", admin.Tiers)
	}
	if _, err := service.SaveTiers(ctx, session.UserID, []string{"tier-gold"}); err != nil {
		t.Fatalf("save tiers: %v", err)
	}
	if _, err := service.EnsureWebhook(ctx, session.UserID); err != nil {
		t.Fatalf("ensure webhook: %v", err)
	}

	beginURL, err := service.Begin(ctx, session.UserID, "/")
	if err != nil {
		t.Fatalf("begin oauth: %v", err)
	}
	parsed, err := url.Parse(beginURL)
	if err != nil {
		t.Fatalf("parse oauth URL: %v", err)
	}
	state := parsed.Query().Get("state")
	if state == "" {
		t.Fatal("oauth state missing")
	}
	if _, err := service.Complete(ctx, session.UserID, state, "oauth-code"); err != nil {
		t.Fatalf("complete oauth: %v", err)
	}
	status, err := service.Status(ctx, session.UserID)
	if err != nil {
		t.Fatalf("status: %v", err)
	}
	if !status.Linked || !status.Active || len(status.TierNames) != 1 || status.TierNames[0] != "Gold" {
		t.Fatalf("unexpected linked status: %+v", status)
	}
	activeSession, err := authService.LookupSession(ctx, token)
	if err != nil {
		t.Fatalf("lookup session: %v", err)
	}
	if !activeSession.Premium {
		t.Fatalf("expected Patreon-linked session to be premium: %+v", activeSession)
	}
	billingInfo, err := billing.New(pool, []byte("01234567890123456789012345678901"), "https://example.test").AccountBilling(ctx, session.UserID)
	if err != nil {
		t.Fatalf("account billing: %v", err)
	}
	if !billingInfo.PatreonActive || !billingInfo.PatreonLinked || len(billingInfo.PatreonTierNames) != 1 {
		t.Fatalf("unexpected Patreon billing state: %+v", billingInfo)
	}

	webhookPayload := []byte(`{"data":{"type":"member","id":"member-1","attributes":{"full_name":"Patreon Pilot","patron_status":"former_patron","currently_entitled_amount_cents":0},"relationships":{"campaign":{"data":{"id":"campaign-1","type":"campaign"}},"currently_entitled_tiers":{"data":[]},"user":{"data":{"id":"patreon-user-1","type":"user"}}}}}`)
	mac := hmac.New(md5.New, []byte(webhookSecret))
	_, _ = mac.Write(webhookPayload)
	signature := hex.EncodeToString(mac.Sum(nil))
	if err := service.HandleWebhook(ctx, webhookPayload, signature, "members:update"); err != nil {
		t.Fatalf("handle webhook: %v", err)
	}
	status, err = service.Status(ctx, session.UserID)
	if err != nil {
		t.Fatalf("status after webhook: %v", err)
	}
	if status.Active {
		t.Fatalf("expected inactive after webhook: %+v", status)
	}
	if err := service.HandleWebhook(ctx, webhookPayload, strings.Repeat("0", len(signature)), "members:update"); err == nil {
		t.Fatal("expected invalid webhook signature to fail")
	}

	if err := service.Disconnect(ctx, session.UserID); err != nil {
		t.Fatalf("disconnect: %v", err)
	}
	status, err = service.Status(ctx, session.UserID)
	if err != nil {
		t.Fatalf("status after disconnect: %v", err)
	}
	if status.Linked || status.Active {
		t.Fatalf("unexpected status after disconnect: %+v", status)
	}
}
