package auth

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"forgedesktop/api/internal/store"
)

func TestAuthIntegration(t *testing.T) {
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
	service := New(pool, []byte("01234567890123456789012345678901"))
	email := fmt.Sprintf("auth-%d@forge.local", time.Now().UnixNano())
	password := "forge-demo-password"
	var guestTokenForCleanup string
	defer func() {
		if guestTokenForCleanup != "" {
			_ = service.DeleteSession(context.Background(), guestTokenForCleanup)
		}
		_, _ = pool.Exec(context.Background(), `DELETE FROM audit_log WHERE subject = $1`, email)
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email = $1`, email)
	}()

	session, token, err := service.Signup(ctx, SignupInput{Email: email, Name: "Test Pilot", Password: password}, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("signup: %v", err)
	}
	if token == "" || session.Mode != "account" || session.Email != email {
		t.Fatalf("unexpected signup session: %+v token=%q", session, token)
	}

	found, err := service.LookupSession(ctx, token)
	if err != nil {
		t.Fatalf("lookup session: %v", err)
	}
	if found.Name != "Test Pilot" || found.Role != "member" {
		t.Fatalf("unexpected session: %+v", found)
	}

	if _, _, err := service.Signup(ctx, SignupInput{Email: email, Password: password}, "127.0.0.1", "test"); !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("expected ErrEmailTaken, got %v", err)
	}
	if _, _, err := service.Login(ctx, email, "wrong-password", "127.0.0.1", "test"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected ErrInvalidCredentials, got %v", err)
	}
	if _, loginToken, err := service.Login(ctx, email, password, "127.0.0.1", "test"); err != nil || loginToken == "" {
		t.Fatalf("login: %v token=%q", err, loginToken)
	}

	newPassword := "forge-demo-password-2"
	if err := service.ChangePassword(ctx, session.UserID, password, newPassword); err != nil {
		t.Fatalf("change password: %v", err)
	}
	if _, _, err := service.Login(ctx, email, password, "127.0.0.1", "test"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected old password to fail, got %v", err)
	}
	if _, _, err := service.Login(ctx, email, newPassword, "127.0.0.1", "test"); err != nil {
		t.Fatalf("login with new password: %v", err)
	}

	guest, guestToken, err := service.CreateGuest(ctx, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("guest: %v", err)
	}
	guestTokenForCleanup = guestToken
	if guest.Mode != "guest" || guestToken == "" {
		t.Fatalf("unexpected guest session: %+v", guest)
	}
	renewed, err := service.RenewGuest(ctx, guestToken, "127.0.0.1")
	if err != nil {
		t.Fatalf("renew guest: %v", err)
	}
	if renewed.RenewedCount != 1 || !renewed.ExpiresAt.After(guest.ExpiresAt) {
		t.Fatalf("unexpected renewed guest session: %+v", renewed)
	}
	if _, err := service.RenewGuest(ctx, guestToken, "127.0.0.1"); !errors.Is(err, ErrGuestRenewal) {
		t.Fatalf("expected ErrGuestRenewal, got %v", err)
	}

	if err := service.DeleteSession(ctx, token); err != nil {
		t.Fatalf("delete session: %v", err)
	}
	if _, err := service.LookupSession(ctx, token); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("expected ErrSessionNotFound, got %v", err)
	}
}
