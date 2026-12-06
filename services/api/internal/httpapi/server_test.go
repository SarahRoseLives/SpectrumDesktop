package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"forgedesktop/api/internal/appsettings"
	"forgedesktop/api/internal/auth"
	"forgedesktop/api/internal/billing"
	"forgedesktop/api/internal/catalog"
	"forgedesktop/api/internal/config"
	"forgedesktop/api/internal/desktop"
	"forgedesktop/api/internal/feedback"
	"forgedesktop/api/internal/mailer"
)

type fakeAuth struct {
	session  auth.Session
	err      error
	pingErr  error
	deleted  string
	lastIP   string
	lastUser string
}

func newFakeAuth() *fakeAuth {
	return &fakeAuth{
		session: auth.Session{
			ID:                 "session-1",
			UserID:             "user-1",
			Email:              "sarah@forge.local",
			Mode:               "account",
			Name:               "sarah",
			Role:               "admin",
			SubscriptionStatus: "active",
			ExpiresAt:          time.Now().Add(time.Hour),
		},
	}
}

func (f *fakeAuth) Ping(context.Context) error { return f.pingErr }

func (f *fakeAuth) Signup(_ context.Context, input auth.SignupInput, ip, _ string) (auth.Session, string, error) {
	f.lastIP = ip
	f.lastUser = input.Email
	return f.session, "signup-token", f.err
}

func (f *fakeAuth) Login(_ context.Context, email, _, ip, _ string) (auth.Session, string, error) {
	f.lastIP = ip
	f.lastUser = email
	return f.session, "login-token", f.err
}

func (f *fakeAuth) LookupSession(_ context.Context, _ string) (auth.Session, error) {
	return f.session, f.err
}

func (f *fakeAuth) DeleteSession(_ context.Context, token string) error {
	f.deleted = token
	return f.err
}

func (f *fakeAuth) CreateSessionForUser(_ context.Context, _, _, _ string) (auth.Session, string, error) {
	return f.session, "user-token", f.err
}

func (f *fakeAuth) CreateInvite(_ context.Context, actorID string, _ time.Duration) (auth.CreateInviteResult, error) {
	return auth.CreateInviteResult{Invite: auth.Invite{ID: "invite-1", CreatedBy: actorID, ExpiresAt: time.Now().Add(time.Hour)}, Token: "invite-token"}, f.err
}

func (f *fakeAuth) ListInvites(context.Context, int) ([]auth.Invite, error) {
	return []auth.Invite{{ID: "invite-1", CreatedAt: time.Now(), ExpiresAt: time.Now().Add(time.Hour)}}, f.err
}

func (f *fakeAuth) SignupWithInvite(_ context.Context, input auth.SignupInput, _, _, _ string) (auth.Session, string, error) {
	return f.session, "invite-session", f.err
}

func (f *fakeAuth) CreateEmailVerificationToken(context.Context, string) (string, string, error) {
	return "verify-token", "sarah@forge.local", f.err
}

func (f *fakeAuth) VerifyEmail(context.Context, string) (string, error) {
	return "sarah@forge.local", f.err
}

func (f *fakeAuth) RequestPasswordReset(context.Context, string) (string, string, error) {
	return "reset-token", "sarah@forge.local", f.err
}

func (f *fakeAuth) ResetPassword(context.Context, string, string) (string, error) {
	return "sarah@forge.local", f.err
}

func (f *fakeAuth) ListUserSessions(context.Context, string, string) ([]auth.AccountSession, error) {
	return []auth.AccountSession{{ID: "session-1", Current: true}}, f.err
}

func (f *fakeAuth) RevokeUserSession(context.Context, string, string) error { return f.err }

func (f *fakeAuth) MarkPremiumTrialNoticeSeen(_ context.Context, userID string) (time.Time, error) {
	f.lastUser = userID
	return time.Now(), f.err
}

func (f *fakeAuth) RevokeOtherUserSessions(context.Context, string, string) (int64, error) {
	return 1, f.err
}

type fakeBilling struct {
	configured bool
	started    bool
	err        error
	checkout   billing.CheckoutResult
	userID     string
	settings   billing.AdminSettings
}

func (f *fakeBilling) Configured(context.Context) (bool, error) { return f.configured, f.err }
func (f *fakeBilling) AdminSettings(context.Context) (billing.AdminSettings, error) {
	return f.settings, f.err
}
func (f *fakeBilling) UpdateSettings(context.Context, string, billing.SettingsInput) (billing.AdminSettings, error) {
	return f.settings, f.err
}
func (f *fakeBilling) TestConnection(context.Context) (string, error) { return "acct_test", f.err }
func (f *fakeBilling) StartRegistration(context.Context, billing.RegistrationInput) (billing.CheckoutResult, error) {
	f.started = true
	return f.checkout, f.err
}
func (f *fakeBilling) CompleteRegistration(context.Context, string) (string, error) {
	if f.userID == "" {
		f.userID = "user-1"
	}
	return f.userID, f.err
}
func (f *fakeBilling) HandleWebhook(context.Context, []byte, string) error { return f.err }
func (f *fakeBilling) AccountBilling(context.Context, string) (billing.AccountBilling, error) {
	return billing.AccountBilling{PlanName: billing.PlanName, PriceCents: billing.PriceCents, Currency: billing.Currency, Status: "active", CanManage: true}, f.err
}
func (f *fakeBilling) CreatePortalSession(context.Context, string) (billing.PortalResult, error) {
	return billing.PortalResult{URL: "https://billing.stripe.test/session"}, f.err
}
func (f *fakeBilling) CancelSubscription(context.Context, string, string, string) (billing.AccountBilling, error) {
	return f.AccountBilling(context.Background(), "")
}
func (f *fakeBilling) ResumeSubscription(context.Context, string, string, string) (billing.AccountBilling, error) {
	return f.AccountBilling(context.Background(), "")
}
func (f *fakeBilling) SyncSubscription(context.Context, string, string, string) (billing.AccountBilling, error) {
	return f.AccountBilling(context.Background(), "")
}
func (f *fakeBilling) StartReactivation(context.Context, string) (billing.CheckoutResult, error) {
	return f.checkout, f.err
}

type fakeEmail struct {
	err        error
	configured bool
	settings   mailer.AdminSettings
	sentTo     string
	subject    string
	text       string
}

func (f *fakeEmail) AdminSettings(context.Context) (mailer.AdminSettings, error) {
	return f.settings, f.err
}
func (f *fakeEmail) UpdateSettings(context.Context, string, mailer.SettingsInput) (mailer.AdminSettings, error) {
	return f.settings, f.err
}
func (f *fakeEmail) SendTest(_ context.Context, recipient string) error {
	f.sentTo = recipient
	return f.err
}
func (f *fakeEmail) Configured(context.Context) (bool, error) { return f.configured, f.err }
func (f *fakeEmail) Send(_ context.Context, recipient, subject, text string) error {
	f.sentTo = recipient
	f.subject = subject
	f.text = text
	return f.err
}

func testServer(authService AuthService) *Server {
	return New(config.Config{
		AllowedOrigins: []string{"http://127.0.0.1:5173"},
	}, authService, &fakeCatalog{}, &fakeDesktop{}, &fakeBilling{}, &fakeEmail{})
}

type fakeCatalog struct {
	err error
}

func (f *fakeCatalog) ListCatalog(_ context.Context, _ auth.Session) ([]catalog.CatalogApp, error) {
	if f.err != nil {
		return nil, f.err
	}
	return []catalog.CatalogApp{{ID: "forge.notes", Name: "Forge Notes", Version: "1.0.0", Entry: "index.html"}}, nil
}

func (f *fakeCatalog) ListAdmin(context.Context) ([]catalog.AdminApp, error) {
	if f.err != nil {
		return nil, f.err
	}
	return []catalog.AdminApp{{ID: "forge.notes", Name: "Forge Notes", Enabled: true}}, nil
}

func (f *fakeCatalog) UpdateRelease(context.Context, string, string, string, string, int, string) error {
	return f.err
}

func (f *fakeCatalog) SetAppEnabled(context.Context, string, string, bool) error {
	return f.err
}

func (f *fakeCatalog) SetAppPremium(context.Context, string, string, bool) error {
	return f.err
}

func (f *fakeCatalog) SetAppCategory(context.Context, string, string, string) error {
	return f.err
}

func (f *fakeCatalog) RecordAppUsage(context.Context, string, string) error {
	return f.err
}

func (f *fakeCatalog) TopAppUsage(context.Context, string, int) ([]catalog.AppUsage, error) {
	return nil, f.err
}

func (f *fakeCatalog) AppPremium(context.Context, string) (bool, error) {
	return false, f.err
}

type fakeDesktop struct {
	layout json.RawMessage
	found  bool
	saved  json.RawMessage
	err    error
}

func (f *fakeDesktop) GetLayout(context.Context, string) (json.RawMessage, bool, error) {
	return f.layout, f.found, f.err
}

func (f *fakeDesktop) SaveLayout(_ context.Context, _ string, layout json.RawMessage) error {
	f.saved = layout
	return f.err
}

func (f *fakeDesktop) GetPreferences(context.Context, string) (desktop.Preferences, error) {
	return desktop.Preferences{DesktopMode: "tiling", DesktopGap: 20, Accent: "#22d3ee", UIScale: 100, ClockFormat: "12h", OnboardingCompleted: true}, f.err
}

func (f *fakeDesktop) SavePreferences(context.Context, string, desktop.Preferences) error {
	return f.err
}

func testLayout(active int) string {
	workspaces := make([]string, 9)
	for index := 1; index <= 9; index++ {
		workspaces[index-1] = fmt.Sprintf(`{"id":%d,"mode":"tiling"}`, index)
	}
	return fmt.Sprintf(`{"version":1,"activeWorkspace":%d,"workspaces":[%s]}`, active, strings.Join(workspaces, ","))
}

type fakeFeedback struct {
	report       feedback.Report
	reports      []feedback.Report
	adminReports []feedback.AdminReport
	summary      feedback.Summary
	err          error
	lastUser     string
	lastUpdate   feedback.UpdateInput
	lastMessage  string
	lastReportID string
	message      feedback.Message
}

func (f *fakeFeedback) Create(_ context.Context, userID string, input feedback.CreateInput) (feedback.Report, error) {
	f.lastUser = userID
	f.report = feedback.Report{
		ID:       "11111111-1111-1111-1111-111111111111",
		Kind:     input.Kind,
		Title:    input.Title,
		Details:  input.Details,
		Status:   "new",
		Priority: "normal",
		Context:  input.Context,
	}
	return f.report, f.err
}

func (f *fakeFeedback) ListForUser(context.Context, string, int) ([]feedback.Report, error) {
	return f.reports, f.err
}

func (f *fakeFeedback) ListAdmin(context.Context, string, string, int) ([]feedback.AdminReport, error) {
	return f.adminReports, f.err
}

func (f *fakeFeedback) Summary(context.Context) (feedback.Summary, error) {
	return f.summary, f.err
}

func (f *fakeFeedback) UpdateAdmin(_ context.Context, _, _ string, input feedback.UpdateInput) (feedback.AdminReport, error) {
	f.lastUpdate = input
	return feedback.AdminReport{Report: f.report}, f.err
}

func (f *fakeFeedback) AddReporterMessage(_ context.Context, userID, reportID, body string) (feedback.Message, error) {
	f.lastUser = userID
	f.lastReportID = reportID
	f.lastMessage = body
	f.message = feedback.Message{ID: "22222222-2222-2222-2222-222222222222", ReportID: reportID, AuthorRole: "reporter", Body: body}
	return f.message, f.err
}

func (f *fakeFeedback) AddAdminMessage(_ context.Context, _, reportID, body string) (feedback.Message, error) {
	f.lastReportID = reportID
	f.lastMessage = body
	f.message = feedback.Message{ID: "33333333-3333-3333-3333-333333333333", ReportID: reportID, AuthorRole: "admin", Body: body}
	return f.message, f.err
}

type fakeAppSettings struct {
	item  appsettings.Settings
	found bool
	err   error
	last  json.RawMessage
}

func (f *fakeAppSettings) Get(context.Context, string, string) (appsettings.Settings, bool, error) {
	return f.item, f.found, f.err
}

func (f *fakeAppSettings) Put(_ context.Context, _, appID string, schemaVersion int, data json.RawMessage) (appsettings.Settings, error) {
	f.last = data
	f.item = appsettings.Settings{AppID: appID, SchemaVersion: schemaVersion, Revision: 1, Data: data}
	return f.item, f.err
}

func (f *fakeAppSettings) Delete(context.Context, string, string) (bool, error) {
	return true, f.err
}

func (f *fakeAppSettings) List(context.Context, string) ([]appsettings.Settings, error) {
	return []appsettings.Settings{f.item}, f.err
}

func TestCustomizationRequiresPremium(t *testing.T) {
	server := testServer(newFakeAuth())
	for _, path := range []string{
		"/api/v1/account/background",
		"/api/v1/account/workspace-presets",
	} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
		rec := httptest.NewRecorder()
		server.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusPaymentRequired {
			t.Fatalf("expected 402 for %s, got %d", path, rec.Code)
		}
	}
}

func TestAppSettingsRequiresPremium(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Premium = false
	req := httptest.NewRequest(http.MethodGet, "/api/v1/account/app-settings/predict", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	server := testServer(fake)
	server.SetAppSettingsService(&fakeAppSettings{})
	server.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusPaymentRequired {
		t.Fatalf("expected 402, got %d", rec.Code)
	}
}

func TestAppSettingsGetAndPutAsPremium(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Premium = true
	service := &fakeAppSettings{found: true, item: appsettings.Settings{AppID: "predict", SchemaVersion: 1, Revision: 2, Data: json.RawMessage(`{"minElevation":35}`)}}
	server := testServer(fake)
	server.SetAppSettingsService(service)

	getReq := httptest.NewRequest(http.MethodGet, "/api/v1/account/app-settings/predict", nil)
	getReq.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	getRec := httptest.NewRecorder()
	server.Handler().ServeHTTP(getRec, getReq)
	if getRec.Code != http.StatusOK || !strings.Contains(getRec.Body.String(), `"minElevation":35`) {
		t.Fatalf("unexpected get response %d: %s", getRec.Code, getRec.Body.String())
	}

	body := bytes.NewBufferString(`{"schemaVersion":1,"data":{"minElevation":20}}`)
	putReq := httptest.NewRequest(http.MethodPut, "/api/v1/account/app-settings/predict", body)
	putReq.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	putRec := httptest.NewRecorder()
	server.Handler().ServeHTTP(putRec, putReq)
	if putRec.Code != http.StatusOK || !strings.Contains(putRec.Body.String(), `"minElevation":20`) {
		t.Fatalf("unexpected put response %d: %s", putRec.Code, putRec.Body.String())
	}
}

func TestFeedbackRequiresAccount(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/v1/account/feedback", nil)
	rec := httptest.NewRecorder()
	testServer(newFakeAuth()).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}
}

func TestCreateFeedbackAsAccount(t *testing.T) {
	fake := &fakeFeedback{}
	server := testServer(newFakeAuth())
	server.SetFeedbackService(fake)
	body := bytes.NewBufferString(`{"kind":"bug","title":"Waterfall freezes","details":"The waterfall stops after a minute.","context":{"appName":"Spectrum SDR","workspace":2}}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/account/feedback", body)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	server.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if fake.lastUser != "user-1" {
		t.Fatalf("unexpected feedback owner: %q", fake.lastUser)
	}
	var response struct {
		Report feedback.Report `json:"report"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if response.Report.Title != "Waterfall freezes" || response.Report.Context.AppName != "Spectrum SDR" {
		t.Fatalf("unexpected report: %+v", response.Report)
	}
}

func TestAccountFeedbackMessage(t *testing.T) {
	fake := &fakeFeedback{}
	server := testServer(newFakeAuth())
	server.SetFeedbackService(fake)
	body := bytes.NewBufferString(`{"body":"I can reproduce this too."}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/account/feedback/11111111-1111-1111-1111-111111111111/messages", body)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	server.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if fake.lastUser != "user-1" || fake.lastMessage != "I can reproduce this too." {
		t.Fatalf("unexpected message request: user=%q body=%q", fake.lastUser, fake.lastMessage)
	}
}

func TestAdminFeedbackMessage(t *testing.T) {
	fake := &fakeFeedback{}
	server := testServer(newFakeAuth())
	server.SetFeedbackService(fake)
	body := bytes.NewBufferString(`{"body":"Thanks, I will check the worker."}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/admin/feedback/11111111-1111-1111-1111-111111111111/messages", body)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	server.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if fake.lastMessage != "Thanks, I will check the worker." {
		t.Fatalf("unexpected message body: %q", fake.lastMessage)
	}
}

func TestAdminFeedbackRequiresAdmin(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Role = "member"
	req := httptest.NewRequest(http.MethodGet, "/api/v1/admin/feedback", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	server := testServer(fake)
	server.SetFeedbackService(&fakeFeedback{})
	server.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec.Code)
	}
}

func TestAdminFeedbackSummaryAsAdmin(t *testing.T) {
	fake := &fakeFeedback{summary: feedback.Summary{NewCount: 2, OpenCount: 3}}
	server := testServer(newFakeAuth())
	server.SetFeedbackService(fake)
	req := httptest.NewRequest(http.MethodGet, "/api/v1/admin/feedback/summary", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	server.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"newCount":2`) {
		t.Fatalf("unexpected summary: %s", rec.Body.String())
	}
}

func TestChangelogRequiresAccount(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/v1/changelog", nil)
	rec := httptest.NewRecorder()
	testServer(newFakeAuth()).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}
}

func TestConnectCORSPreflightAllowsConfiguredOrigin(t *testing.T) {
	req := httptest.NewRequest(http.MethodOptions, "/api/v1/connect/stream", nil)
	req.Header.Set("Origin", "http://127.0.0.1:5173")
	rec := httptest.NewRecorder()
	testServer(newFakeAuth()).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", rec.Code)
	}
	if rec.Header().Get("Access-Control-Allow-Origin") != "http://127.0.0.1:5173" {
		t.Fatalf("unexpected CORS origin: %q", rec.Header().Get("Access-Control-Allow-Origin"))
	}
	if rec.Header().Get("Access-Control-Allow-Credentials") != "true" {
		t.Fatal("expected credentialed CORS")
	}
}

func TestHealth(t *testing.T) {
	fake := newFakeAuth()
	req := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if body["status"] != "ok" {
		t.Fatalf("unexpected body: %v", body)
	}
}

func TestHealthFailsWhenDatabaseIsDown(t *testing.T) {
	fake := newFakeAuth()
	fake.pingErr = context.DeadlineExceeded
	req := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d", rec.Code)
	}
}

func TestSignupSetsCookie(t *testing.T) {
	fake := newFakeAuth()
	body := bytes.NewBufferString(`{"email":"sarah@forge.local","name":"sarah","password":"forge-demo-password"}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/signup", body)
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	cookies := rec.Result().Cookies()
	if len(cookies) == 0 || cookies[0].Name != CookieName {
		t.Fatalf("expected %s cookie, got %v", CookieName, cookies)
	}
	if !cookies[0].HttpOnly {
		t.Fatal("expected HttpOnly cookie")
	}
	if fake.lastUser != "sarah@forge.local" {
		t.Fatalf("unexpected signup email: %s", fake.lastUser)
	}
}

func TestLoginRejectsInvalidCredentials(t *testing.T) {
	fake := newFakeAuth()
	fake.err = auth.ErrInvalidCredentials
	body := bytes.NewBufferString(`{"email":"sarah@forge.local","password":"wrong"}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", body)
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}
}

func TestGuestSessionRemoved(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/guest", nil)
	rec := httptest.NewRecorder()
	testServer(newFakeAuth()).Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusGone {
		t.Fatalf("expected 410, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSessionRequiresCookie(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/v1/session", nil)
	rec := httptest.NewRecorder()
	testServer(newFakeAuth()).Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}
}

func TestSessionWithCookie(t *testing.T) {
	fake := newFakeAuth()
	req := httptest.NewRequest(http.MethodGet, "/api/v1/session", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var response SessionResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if response.User.Name != "sarah" || response.Mode != "account" {
		t.Fatalf("unexpected response: %+v", response)
	}
}

func TestSessionIncludesPremiumTrial(t *testing.T) {
	fake := newFakeAuth()
	future := time.Now().Add(7 * 24 * time.Hour)
	fake.session.Premium = true
	fake.session.PremiumTrialEndsAt = &future
	fake.session.PremiumTrialNoticeSeen = false
	req := httptest.NewRequest(http.MethodGet, "/api/v1/session", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var response SessionResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if !response.Premium || response.PremiumTrialEndsAt == "" || response.PremiumTrialNoticeSeen {
		t.Fatalf("unexpected trial session: %+v", response)
	}
}

func TestPremiumTrialSeenEndpoint(t *testing.T) {
	fake := newFakeAuth()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/account/premium-trial/seen", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if fake.lastUser != "user-1" {
		t.Fatalf("unexpected user: %q", fake.lastUser)
	}
	if !strings.Contains(rec.Body.String(), `"seenAt"`) {
		t.Fatalf("missing seenAt: %s", rec.Body.String())
	}
}

func TestLogoutDeletesSession(t *testing.T) {
	fake := newFakeAuth()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/logout", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	if fake.deleted != "session-token" {
		t.Fatalf("expected session to be deleted, got %q", fake.deleted)
	}
}

func TestCSRFRejectsUnknownOrigin(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/guest", nil)
	req.Header.Set("Origin", "https://evil.example")
	rec := httptest.NewRecorder()
	testServer(newFakeAuth()).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec.Code)
	}
}

func (f *fakeAuth) AdminOverview(context.Context) (auth.AdminOverview, error) {
	return auth.AdminOverview{Users: 2, Admins: 1, Sessions: 3, Guests: 1, AuditEvents: 4}, f.err
}

func (f *fakeAuth) ListUsers(context.Context) ([]auth.AdminUser, error) {
	return []auth.AdminUser{{ID: "user-1", Email: "sarah@forge.local", Name: "sarah", Role: "admin"}}, f.err
}

func (f *fakeAuth) UpdateUserRole(_ context.Context, _, userID, role string) (auth.AdminUser, error) {
	return auth.AdminUser{ID: userID, Email: "member@forge.local", Name: "member", Role: role}, f.err
}

func (f *fakeAuth) SetUserSuspension(_ context.Context, _, userID string, _ bool, reason string) (auth.AdminUser, error) {
	return auth.AdminUser{ID: userID, Role: "member", SuspendedReason: reason}, f.err
}

func (f *fakeAuth) SetUserBillingExempt(_ context.Context, _, userID string, exempt bool) (auth.AdminUser, error) {
	return auth.AdminUser{ID: userID, Role: "member", BillingExempt: exempt}, f.err
}

func (f *fakeAuth) SetUserGrace(_ context.Context, _, userID string, _ int) (auth.AdminUser, error) {
	return auth.AdminUser{ID: userID, Role: "member"}, f.err
}

func (f *fakeAuth) CreateSupportPasswordReset(context.Context, string, string) (string, string, error) {
	return "reset-token", "member@forge.local", f.err
}

func (f *fakeAuth) RevokeUserSessions(context.Context, string, string) (int64, error) {
	return 2, f.err
}

func (f *fakeAuth) ListAudit(_ context.Context, _ int) ([]auth.AuditEvent, error) {
	return []auth.AuditEvent{{ID: 1, ActorEmail: "sarah@forge.local", Action: "admin.user.role", Subject: "member@forge.local"}}, f.err
}

func (f *fakeAuth) ReleaseVersion(context.Context) (string, time.Time, error) {
	return "dev", time.Now(), f.err
}

func (f *fakeAuth) SetReleaseVersion(_ context.Context, _, version string) (string, time.Time, error) {
	if version == "" {
		version = "20260101-000000"
	}
	return version, time.Now(), f.err
}

func (f *fakeAuth) ChangePassword(context.Context, string, string, string, string) error {
	return f.err
}

func (f *fakeAuth) VerifyPassword(context.Context, string, string) error {
	return f.err
}

func TestAdminRequiresAdminRole(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Role = "member"
	req := httptest.NewRequest(http.MethodGet, "/api/v1/admin/overview", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec.Code)
	}
}

func TestAdminOverviewAsAdmin(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Role = "admin"
	req := httptest.NewRequest(http.MethodGet, "/api/v1/admin/overview", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSystemVersionIsPublic(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/v1/system/version", nil)
	rec := httptest.NewRecorder()
	testServer(newFakeAuth()).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var response SystemVersionResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if response.Version != "dev" {
		t.Fatalf("unexpected version: %+v", response)
	}
}

func TestAdminReleaseAsAdmin(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Role = "admin"
	body := bytes.NewBufferString(`{"version":"20261126-1"}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/admin/release", body)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var response SystemVersionResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if response.Version != "20261126-1" {
		t.Fatalf("unexpected version: %+v", response)
	}
}

func TestSignupCreatesFreeAccountWhenBillingConfigured(t *testing.T) {
	fakeAuth := newFakeAuth()
	fakeBilling := &fakeBilling{
		configured: true,
		checkout:   billing.CheckoutResult{URL: "https://checkout.stripe.test/session", SessionID: "cs_test"},
	}
	server := New(config.Config{
		AllowedOrigins: []string{"http://127.0.0.1:5173"},
	}, fakeAuth, &fakeCatalog{}, &fakeDesktop{}, fakeBilling, &fakeEmail{})
	body := bytes.NewBufferString(`{"email":"free@example.com","name":"Free","password":"free-password"}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/signup", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	server.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if fakeBilling.started {
		t.Fatal("signup should not start Stripe checkout")
	}
	if !strings.Contains(rec.Body.String(), `"mode":"account"`) {
		t.Fatalf("unexpected body: %s", rec.Body.String())
	}
}

func TestDesktopLayoutDefaultsToNoContent(t *testing.T) {
	fake := newFakeAuth()
	req := httptest.NewRequest(http.MethodGet, "/api/v1/account/desktop", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestDesktopLayoutRoundTrip(t *testing.T) {
	fake := newFakeAuth()
	desktop := &fakeDesktop{}
	server := New(config.Config{AllowedOrigins: []string{"http://127.0.0.1:5173"}}, fake, &fakeCatalog{}, desktop, &fakeBilling{}, &fakeEmail{})
	body := bytes.NewBufferString(testLayout(3))
	req := httptest.NewRequest(http.MethodPut, "/api/v1/account/desktop", body)
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	server.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if len(desktop.saved) == 0 {
		t.Fatal("expected layout to be saved")
	}

	desktop.layout = desktop.saved
	desktop.found = true
	req = httptest.NewRequest(http.MethodGet, "/api/v1/account/desktop", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec = httptest.NewRecorder()
	server.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if !json.Valid(rec.Body.Bytes()) {
		t.Fatalf("expected JSON layout, got %s", rec.Body.String())
	}
}

func TestDesktopLayoutRejectsInvalidBody(t *testing.T) {
	fake := newFakeAuth()
	body := bytes.NewBufferString(`{"version":1,"activeWorkspace":1,"workspaces":[]}`)
	req := httptest.NewRequest(http.MethodPut, "/api/v1/account/desktop", body)
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", rec.Code)
	}
}

func TestDesktopLayoutRejectsGuests(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Mode = "guest"
	fake.session.UserID = ""
	req := httptest.NewRequest(http.MethodGet, "/api/v1/account/desktop", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec.Code)
	}
}

func TestGuestDailyLimitEndpointRemoved(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/guest", nil)
	rec := httptest.NewRecorder()
	testServer(newFakeAuth()).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusGone {
		t.Fatalf("expected 410, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestFreeCustomerCanLoadCatalog(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Role = "member"
	fake.session.SubscriptionStatus = "free"
	fake.session.Premium = false
	req := httptest.NewRequest(http.MethodGet, "/api/v1/catalog", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestAccountBillingDoesNotRequireEntitlement(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Role = "member"
	fake.session.SubscriptionStatus = "canceled"
	req := httptest.NewRequest(http.MethodGet, "/api/v1/account/billing", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestAdminCanSyncCustomerBilling(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Role = "admin"
	req := httptest.NewRequest(http.MethodPost, "/api/v1/admin/customers/user-2/billing/sync", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestNonAdminCannotSyncCustomerBilling(t *testing.T) {
	fake := newFakeAuth()
	fake.session.Role = "member"
	req := httptest.NewRequest(http.MethodPost, "/api/v1/admin/customers/user-2/billing/sync", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	testServer(fake).Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestCreditsListsVisibleAppsWithFallbackLicense(t *testing.T) {
	server := testServer(newFakeAuth())
	req := httptest.NewRequest(http.MethodGet, "/api/v1/credits", nil)
	req.AddCookie(&http.Cookie{Name: CookieName, Value: "session-token"})
	rec := httptest.NewRecorder()
	server.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var body struct {
		Apps []struct {
			ID      string `json:"id"`
			License string `json:"license"`
		} `json:"apps"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode credits: %v", err)
	}
	if len(body.Apps) != 1 || body.Apps[0].ID != "forge.notes" || body.Apps[0].License != "GPL-3.0-only" {
		t.Fatalf("unexpected credits response: %+v", body.Apps)
	}
}
