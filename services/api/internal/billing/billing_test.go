package billing

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"strconv"
	"testing"
	"time"
)

func TestVerifyWebhookSignature(t *testing.T) {
	payload := []byte(`{"id":"evt_test","type":"checkout.session.completed"}`)
	secret := []byte("whsec_test")
	timestamp := strconv.FormatInt(time.Now().Unix(), 10)
	mac := hmac.New(sha256.New, secret)
	_, _ = mac.Write([]byte(timestamp))
	_, _ = mac.Write([]byte("."))
	_, _ = mac.Write(payload)
	header := "t=" + timestamp + ",v1=" + base64.StdEncoding.EncodeToString(mac.Sum(nil))

	if err := verifyWebhookSignature(payload, header, secret); err != nil {
		t.Fatalf("expected signature to verify: %v", err)
	}
	if err := verifyWebhookSignature([]byte(`{"id":"tampered"}`), header, secret); err == nil {
		t.Fatal("expected tampered payload to fail")
	}
}

func TestEncryptedSettingsRoundTrip(t *testing.T) {
	service := &Service{encryption: make([]byte, 32)}
	for i := range service.encryption {
		service.encryption[i] = byte(i)
	}
	sealed, err := service.seal("sk_test_123")
	if err != nil {
		t.Fatal(err)
	}
	opened, err := service.open(sealed)
	if err != nil {
		t.Fatal(err)
	}
	if string(opened) != "sk_test_123" {
		t.Fatalf("unexpected plaintext: %q", opened)
	}
}

func TestSubscriptionPeriodEndFallsBackToItem(t *testing.T) {
	var sub subscription
	sub.Items.Data = append(sub.Items.Data, struct {
		CurrentPeriodEnd int64 `json:"current_period_end"`
	}{CurrentPeriodEnd: 1798845162})
	if got := subscriptionPeriodEnd(sub); got != 1798845162 {
		t.Fatalf("period end = %d", got)
	}
	sub.CurrentPeriodEnd = 1799000000
	if got := subscriptionPeriodEnd(sub); got != 1799000000 {
		t.Fatalf("top-level period end = %d", got)
	}
}

func TestValidUserID(t *testing.T) {
	if !validUserID("23d3bc0c-d5a8-41cc-abfe-3462ade91257") {
		t.Fatal("expected UUID to be accepted")
	}
	if validUserID("not-a-user-id") {
		t.Fatal("expected token to be rejected")
	}
}

func TestAccountBillingPremiumTrial(t *testing.T) {
	future := time.Now().Add(24 * time.Hour)
	user := userBilling{Status: "free", PremiumTrialEndsAt: &future}
	billing := accountBilling(user)
	if !billing.Premium || !billing.PremiumTrialActive || billing.PremiumTrialEndsAt == nil {
		t.Fatalf("active trial should grant premium: %+v", billing)
	}

	past := time.Now().Add(-24 * time.Hour)
	user.PremiumTrialEndsAt = &past
	billing = accountBilling(user)
	if billing.Premium || billing.PremiumTrialActive {
		t.Fatalf("expired trial should not grant premium: %+v", billing)
	}
}
