package auth

import "testing"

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
