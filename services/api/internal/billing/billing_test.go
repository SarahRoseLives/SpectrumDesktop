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
