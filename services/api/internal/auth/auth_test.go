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
	inviteEmail := fmt.Sprintf("invite-%d@forge.local", time.Now().UnixNano())
	password := "forge-demo-password"
	var guestTokenForCleanup string
	defer func() {
		if guestTokenForCleanup != "" {
			_ = service.DeleteSession(context.Background(), guestTokenForCleanup)
		}
		_, _ = pool.Exec(context.Background(), `DELETE FROM audit_log WHERE subject = $1 OR subject = $2`, email, inviteEmail)
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email = $1 OR email = $2`, email, inviteEmail)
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

	guestIP := fmt.Sprintf("198.51.100.%d", time.Now().UnixNano()%200+1)
	otherIP := fmt.Sprintf("198.51.100.%d", time.Now().UnixNano()%200+101)
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM guest_daily_access WHERE ip_hash = $1 OR ip_hash = $2`, service.ipHash(guestIP), service.ipHash(otherIP))
	}()
	guest, guestToken, err := service.CreateGuest(ctx, guestIP, "test")
	if err != nil {
		t.Fatalf("guest: %v", err)
	}
	guestTokenForCleanup = guestToken
	if guest.Mode != "guest" || guestToken == "" {
		t.Fatalf("unexpected guest session: %+v", guest)
	}
	if time.Until(guest.ExpiresAt) > GuestSessionTTL+time.Second {
		t.Fatalf("guest session is longer than the daily grant: %+v", guest)
	}
	if _, err := service.RenewGuest(ctx, guestToken, guestIP); !errors.Is(err, ErrGuestRenewal) {
		t.Fatalf("expected ErrGuestRenewal, got %v", err)
	}
	if _, _, err := service.CreateGuest(ctx, guestIP, "test"); !errors.Is(err, ErrGuestDailyLimit) {
		t.Fatalf("expected ErrGuestDailyLimit, got %v", err)
	}
	other, otherToken, err := service.CreateGuest(ctx, otherIP, "test")
	if err != nil || otherToken == "" || other.Mode != "guest" {
		t.Fatalf("expected another IP to get a guest session: %+v %v", other, err)
	}
	if err := service.DeleteSession(ctx, otherToken); err != nil {
		t.Fatalf("delete other guest session: %v", err)
	}

	invite, err := service.CreateInvite(ctx, session.UserID, time.Hour)
	if err != nil {
		t.Fatalf("create invite: %v", err)
	}
	invited, invitedToken, err := service.SignupWithInvite(ctx, SignupInput{
		Email: inviteEmail, Name: "Invited Pilot", Password: password,
	}, invite.Token, "198.51.100.201", "test")
	if err != nil {
		t.Fatalf("invite signup: %v", err)
	}
	if !invited.BillingExempt || invited.OnboardingCompleted || invitedToken == "" {
		t.Fatalf("unexpected invited session: %+v", invited)
	}
	if _, _, err := service.SignupWithInvite(ctx, SignupInput{
		Email: fmt.Sprintf("reuse-%d@forge.local", time.Now().UnixNano()), Password: password,
	}, invite.Token, "198.51.100.201", "test"); !errors.Is(err, ErrInviteInvalid) {
		t.Fatalf("expected ErrInviteInvalid, got %v", err)
	}

	if err := service.DeleteSession(ctx, token); err != nil {
		t.Fatalf("delete session: %v", err)
	}
	if _, err := service.LookupSession(ctx, token); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("expected ErrSessionNotFound, got %v", err)
	}
}
