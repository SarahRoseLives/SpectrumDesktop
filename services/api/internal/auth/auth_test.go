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
	if session.Premium || session.SubscriptionStatus != "free" {
		t.Fatalf("expected a free signup session, got %+v", session)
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
	_, loginToken, err := service.Login(ctx, email, password, "127.0.0.1", "test")
	if err != nil || loginToken == "" {
		t.Fatalf("login: %v token=%q", err, loginToken)
	}

	if _, err := pool.Exec(ctx, `UPDATE users SET role = 'admin' WHERE id = $1::uuid`, session.UserID); err != nil {
		t.Fatalf("promote user directly: %v", err)
	}
	found, err = service.LookupSession(ctx, token)
	if err != nil {
		t.Fatalf("lookup promoted session: %v", err)
	}
	if found.Role != "admin" {
		t.Fatalf("session should reflect live admin role, got %q", found.Role)
	}
	if _, err := pool.Exec(ctx, `UPDATE users SET role = 'member' WHERE id = $1::uuid`, session.UserID); err != nil {
		t.Fatalf("demote user directly: %v", err)
	}

	newPassword := "forge-demo-password-2"
	if err := service.ChangePassword(ctx, session.UserID, password, newPassword, session.ID); err != nil {
		t.Fatalf("change password: %v", err)
	}
	if _, err := service.LookupSession(ctx, loginToken); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("other session should be revoked after password change, got %v", err)
	}
	if _, err := service.LookupSession(ctx, token); err != nil {
		t.Fatalf("current session should survive password change: %v", err)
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
	if !invited.BillingExempt || !invited.Premium || invited.OnboardingCompleted || invitedToken == "" {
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

func TestAccountSecurityIntegration(t *testing.T) {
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
	email := fmt.Sprintf("security-%d@forge.local", time.Now().UnixNano())
	password := "forge-demo-password"
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email = $1`, email)
	}()

	session, token, err := service.Signup(ctx, SignupInput{Email: email, Name: "Security Pilot", Password: password}, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("signup: %v", err)
	}
	verification, recipient, err := service.CreateEmailVerificationToken(ctx, session.UserID)
	if err != nil || verification == "" || recipient != email {
		t.Fatalf("create verification token: %q %q %v", verification, recipient, err)
	}
	if _, err := service.VerifyEmail(ctx, verification); err != nil {
		t.Fatalf("verify email: %v", err)
	}
	verified, err := service.LookupSession(ctx, token)
	if err != nil || !verified.EmailVerified {
		t.Fatalf("expected verified session, got %+v %v", verified, err)
	}
	if _, err := service.VerifyEmail(ctx, verification); !errors.Is(err, ErrTokenInvalid) {
		t.Fatalf("expected verification token reuse to fail, got %v", err)
	}

	_, secondToken, err := service.Login(ctx, email, password, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("second login: %v", err)
	}
	sessions, err := service.ListUserSessions(ctx, session.UserID, token)
	if err != nil || len(sessions) < 2 {
		t.Fatalf("expected at least two sessions, got %+v %v", sessions, err)
	}
	for _, item := range sessions {
		if item.ID == token {
			t.Fatalf("session IDs should not expose raw tokens")
		}
		if item.Current && item.ID == "" {
			t.Fatalf("current session should have an id")
		}
	}
	if err := service.RevokeUserSession(ctx, session.UserID, sessions[0].ID); err != nil {
		t.Fatalf("revoke listed session: %v", err)
	}

	resetToken, resetEmail, err := service.RequestPasswordReset(ctx, email)
	if err != nil || resetToken == "" || resetEmail != email {
		t.Fatalf("request reset: %q %q %v", resetToken, resetEmail, err)
	}
	newPassword := "forge-demo-password-3"
	if _, err := service.ResetPassword(ctx, resetToken, newPassword); err != nil {
		t.Fatalf("reset password: %v", err)
	}
	if _, err := service.LookupSession(ctx, secondToken); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("reset should revoke sessions, got %v", err)
	}
	if _, err := service.ResetPassword(ctx, resetToken, "another-password"); !errors.Is(err, ErrTokenInvalid) {
		t.Fatalf("expected reset token reuse to fail, got %v", err)
	}
	if _, _, err := service.Login(ctx, email, password, "127.0.0.1", "test"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("old password should fail after reset, got %v", err)
	}
	if _, _, err := service.Login(ctx, email, newPassword, "127.0.0.1", "test"); err != nil {
		t.Fatalf("login with reset password: %v", err)
	}

	if _, err := service.SetUserBillingExempt(ctx, "", session.UserID, true); err != nil {
		t.Fatalf("set comp: %v", err)
	}
	if _, err := service.SetUserGrace(ctx, "", session.UserID, 7); err != nil {
		t.Fatalf("set grace: %v", err)
	}
	if _, err := service.SetUserSuspension(ctx, "", session.UserID, true, "test hold"); err != nil {
		t.Fatalf("suspend user: %v", err)
	}
	if _, _, err := service.Login(ctx, email, newPassword, "127.0.0.1", "test"); !errors.Is(err, ErrAccountSuspended) {
		t.Fatalf("expected suspended login to fail, got %v", err)
	}
	if _, err := service.SetUserSuspension(ctx, "", session.UserID, false, ""); err != nil {
		t.Fatalf("restore user: %v", err)
	}
	if _, _, err := service.Login(ctx, email, newPassword, "127.0.0.1", "test"); err != nil {
		t.Fatalf("login after restore: %v", err)
	}
	if supportToken, _, err := service.CreateSupportPasswordReset(ctx, "", session.UserID); err != nil || supportToken == "" {
		t.Fatalf("create support reset token: %q %v", supportToken, err)
	}
}

func TestPremiumTrialLifecycle(t *testing.T) {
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
	service.SetPremiumTrialDays(0, nil, nil)
	email := fmt.Sprintf("trial-%d@example.com", time.Now().UnixNano())
	password := "forge-demo-password"
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM audit_log WHERE subject = $1`, email)
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email = $1`, email)
	}()

	session, _, err := service.Signup(ctx, SignupInput{Email: email, Name: "Trial Pilot", Password: password}, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("signup: %v", err)
	}
	if session.Premium || session.PremiumTrialEndsAt != nil {
		t.Fatalf("trial should start disabled: %+v", session)
	}

	service.SetPremiumTrialDays(7, nil, nil)
	session, _, err = service.Login(ctx, email, password, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	if !session.Premium || session.PremiumTrialEndsAt == nil || session.PremiumTrialNoticeSeen {
		t.Fatalf("expected an active unseen trial: %+v", session)
	}
	firstEnd := session.PremiumTrialEndsAt.UTC().Truncate(time.Second)

	session, _, err = service.Login(ctx, email, password, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("second login: %v", err)
	}
	if session.PremiumTrialEndsAt == nil || !session.PremiumTrialEndsAt.UTC().Truncate(time.Second).Equal(firstEnd) {
		t.Fatalf("trial was extended: first=%v second=%v", firstEnd, session.PremiumTrialEndsAt)
	}

	if _, err := service.MarkPremiumTrialNoticeSeen(ctx, session.UserID); err != nil {
		t.Fatalf("mark trial seen: %v", err)
	}
	session, _, err = service.Login(ctx, email, password, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("login after seen: %v", err)
	}
	if !session.PremiumTrialNoticeSeen {
		t.Fatalf("notice seen state missing: %+v", session)
	}

	if _, err := pool.Exec(ctx, `UPDATE users SET premium_trial_ends_at = now() - interval '1 minute' WHERE email = $1`, email); err != nil {
		t.Fatalf("expire trial: %v", err)
	}
	session, _, err = service.Login(ctx, email, password, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("login after expiry: %v", err)
	}
	if session.Premium || session.PremiumTrialEndsAt == nil {
		t.Fatalf("expired trial should not regrant: %+v", session)
	}

	if _, err := pool.Exec(ctx, `
		UPDATE users SET billing_exempt = true, premium_trial_started_at = NULL,
			premium_trial_ends_at = NULL, premium_trial_notice_seen_at = NULL
		WHERE email = $1
	`, email); err != nil {
		t.Fatalf("prepare exempt user: %v", err)
	}
	session, _, err = service.Login(ctx, email, password, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("login exempt: %v", err)
	}
	if !session.Premium || session.PremiumTrialEndsAt != nil {
		t.Fatalf("billing-exempt user should be premium without a trial: %+v", session)
	}
	if _, err := pool.Exec(ctx, `UPDATE users SET billing_exempt = false, premium_trial_eligible = false WHERE email = $1`, email); err != nil {
		t.Fatalf("prepare ineligible user: %v", err)
	}
	session, _, err = service.Login(ctx, email, password, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("login ineligible: %v", err)
	}
	if session.Premium || session.PremiumTrialEndsAt != nil {
		t.Fatalf("ineligible user should not receive a trial: %+v", session)
	}

	service.SetPremiumTrialDays(7, []string{"example.com"}, nil)
	if _, err := pool.Exec(ctx, `
		UPDATE users SET premium_trial_eligible = true, premium_trial_started_at = NULL,
			premium_trial_ends_at = NULL, premium_trial_notice_seen_at = NULL
		WHERE email = $1
	`, email); err != nil {
		t.Fatalf("prepare excluded domain: %v", err)
	}
	session, _, err = service.Login(ctx, email, password, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("login excluded domain: %v", err)
	}
	if session.Premium || session.PremiumTrialEndsAt != nil {
		t.Fatalf("excluded domain should not receive a trial: %+v", session)
	}

	service.SetPremiumTrialDays(7, nil, []string{"trial-"})
	if _, err := pool.Exec(ctx, `
		UPDATE users SET premium_trial_eligible = true, premium_trial_started_at = NULL,
			premium_trial_ends_at = NULL, premium_trial_notice_seen_at = NULL
		WHERE email = $1
	`, email); err != nil {
		t.Fatalf("prepare excluded prefix: %v", err)
	}
	session, _, err = service.Login(ctx, email, password, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("login excluded prefix: %v", err)
	}
	if session.Premium || session.PremiumTrialEndsAt != nil {
		t.Fatalf("excluded local-part prefix should not receive a trial: %+v", session)
	}
}
