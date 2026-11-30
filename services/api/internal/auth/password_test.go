package auth

import (
	"context"
	"errors"
	"testing"
)

func TestPasswordHashAndVerify(t *testing.T) {
	hasher := NewPasswordHasher()
	hash, err := hasher.Hash("correct horse battery staple")
	if err != nil {
		t.Fatalf("hash: %v", err)
	}
	if !hasher.Verify("correct horse battery staple", hash) {
		t.Fatal("expected password to verify")
	}
	if hasher.Verify("wrong password", hash) {
		t.Fatal("expected wrong password to fail")
	}
	if hasher.Verify("correct horse battery staple", "invalid") {
		t.Fatal("expected malformed hash to fail")
	}
}

func TestArgonGateHonorsContext(t *testing.T) {
	ConfigureArgonConcurrency(1)
	defer ConfigureArgonConcurrency(defaultArgonConcurrency)

	release, err := acquireArgon(context.Background())
	if err != nil {
		t.Fatalf("acquire first slot: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := acquireArgon(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected canceled context, got %v", err)
	}
	release()
}
