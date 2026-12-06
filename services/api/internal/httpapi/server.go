package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"forgedesktop/api/internal/activity"
	"forgedesktop/api/internal/appsettings"
	"forgedesktop/api/internal/auth"
	"forgedesktop/api/internal/billing"
	"forgedesktop/api/internal/catalog"
	"forgedesktop/api/internal/changelog"
	"forgedesktop/api/internal/config"
	"forgedesktop/api/internal/connect"
	"forgedesktop/api/internal/customization"
	"forgedesktop/api/internal/desktop"
	"forgedesktop/api/internal/eventlog"
	"forgedesktop/api/internal/feedback"
	"forgedesktop/api/internal/mailer"
	"forgedesktop/api/internal/patreon"
	"forgedesktop/api/internal/ratelimit"
	"forgedesktop/api/internal/signallibrary"
	"forgedesktop/api/internal/trials"
)

const CookieName = "forge_session"

type Limiter interface {
	Allow(key string) bool
}

type AuthService interface {
	Ping(ctx context.Context) error
	Signup(ctx context.Context, input auth.SignupInput, ip, userAgent string) (auth.Session, string, error)
	Login(ctx context.Context, email, password, ip, userAgent string) (auth.Session, string, error)
	LookupSession(ctx context.Context, token string) (auth.Session, error)
	DeleteSession(ctx context.Context, token string) error
	AdminOverview(ctx context.Context) (auth.AdminOverview, error)
	ListUsers(ctx context.Context) ([]auth.AdminUser, error)
	UpdateUserRole(ctx context.Context, actorID, userID, role string) (auth.AdminUser, error)
	SetUserSuspension(ctx context.Context, actorID, userID string, suspended bool, reason string) (auth.AdminUser, error)
	SetUserBillingExempt(ctx context.Context, actorID, userID string, exempt bool) (auth.AdminUser, error)
	SetUserGrace(ctx context.Context, actorID, userID string, days int) (auth.AdminUser, error)
	CreateSupportPasswordReset(ctx context.Context, actorID, userID string) (string, string, error)
	RevokeUserSessions(ctx context.Context, actorID, userID string) (int64, error)
	ListAudit(ctx context.Context, limit int) ([]auth.AuditEvent, error)
	ReleaseVersion(ctx context.Context) (string, time.Time, error)
	SetReleaseVersion(ctx context.Context, actorID, version string) (string, time.Time, error)
	ChangePassword(ctx context.Context, userID, currentPassword, newPassword, currentSessionID string) error
	VerifyPassword(ctx context.Context, userID, password string) error
	CreateSessionForUser(ctx context.Context, userID, ip, userAgent string) (auth.Session, string, error)
	CreateInvite(ctx context.Context, actorID string, ttl time.Duration) (auth.CreateInviteResult, error)
	ListInvites(ctx context.Context, limit int) ([]auth.Invite, error)
	SignupWithInvite(ctx context.Context, input auth.SignupInput, inviteToken, ip, userAgent string) (auth.Session, string, error)
	CreateEmailVerificationToken(ctx context.Context, userID string) (string, string, error)
	VerifyEmail(ctx context.Context, token string) (string, error)
	RequestPasswordReset(ctx context.Context, email string) (string, string, error)
	ResetPassword(ctx context.Context, token, newPassword string) (string, error)
	ListUserSessions(ctx context.Context, userID, currentSessionID string) ([]auth.AccountSession, error)
	RevokeUserSession(ctx context.Context, userID, sessionID string) error
	RevokeOtherUserSessions(ctx context.Context, userID, currentSessionID string) (int64, error)
	MarkPremiumTrialNoticeSeen(ctx context.Context, userID string) (time.Time, error)
}

type CatalogService interface {
	ListCatalog(ctx context.Context, session auth.Session) ([]catalog.CatalogApp, error)
	ListAdmin(ctx context.Context) ([]catalog.AdminApp, error)
	UpdateRelease(ctx context.Context, actorID, appID, version, visibility string, rollout int, status string) error
	SetAppEnabled(ctx context.Context, actorID, appID string, enabled bool) error
	SetAppPremium(ctx context.Context, actorID, appID string, premium bool) error
	SetAppCategory(ctx context.Context, actorID, appID, category string) error
	RecordAppUsage(ctx context.Context, userID, appID string) error
	TopAppUsage(ctx context.Context, userID string, limit int) ([]catalog.AppUsage, error)
	AppPremium(ctx context.Context, appID string) (bool, error)
}

type DesktopService interface {
	GetLayout(ctx context.Context, userID string) (json.RawMessage, bool, error)
	SaveLayout(ctx context.Context, userID string, layout json.RawMessage) error
	GetPreferences(ctx context.Context, userID string) (desktop.Preferences, error)
	SavePreferences(ctx context.Context, userID string, preferences desktop.Preferences) error
}

type EmailService interface {
	AdminSettings(ctx context.Context) (mailer.AdminSettings, error)
	UpdateSettings(ctx context.Context, actorID string, input mailer.SettingsInput) (mailer.AdminSettings, error)
	SendTest(ctx context.Context, recipient string) error
	Configured(ctx context.Context) (bool, error)
	Send(ctx context.Context, recipient, subject, text string) error
}

type BillingService interface {
	Configured(ctx context.Context) (bool, error)
	AdminSettings(ctx context.Context) (billing.AdminSettings, error)
	UpdateSettings(ctx context.Context, actorID string, input billing.SettingsInput) (billing.AdminSettings, error)
	TestConnection(ctx context.Context) (string, error)
	StartRegistration(ctx context.Context, input billing.RegistrationInput) (billing.CheckoutResult, error)
	CompleteRegistration(ctx context.Context, sessionID string) (string, error)
	HandleWebhook(ctx context.Context, payload []byte, signature string) error
	AccountBilling(ctx context.Context, userID string) (billing.AccountBilling, error)
	CreatePortalSession(ctx context.Context, userID string) (billing.PortalResult, error)
	CancelSubscription(ctx context.Context, actorID, userID, auditAction string) (billing.AccountBilling, error)
	ResumeSubscription(ctx context.Context, actorID, userID, auditAction string) (billing.AccountBilling, error)
	SyncSubscription(ctx context.Context, actorID, userID, auditAction string) (billing.AccountBilling, error)
	StartReactivation(ctx context.Context, userID string) (billing.CheckoutResult, error)
}

type PatreonService interface {
	AdminSettings(ctx context.Context) (patreon.AdminSettings, error)
	UpdateSettings(ctx context.Context, actorID string, input patreon.SettingsInput) (patreon.AdminSettings, error)
	ListCampaigns(ctx context.Context, actorID, accessToken string) ([]patreon.Campaign, error)
	RefreshTiers(ctx context.Context, actorID string) (patreon.AdminSettings, error)
	SaveTiers(ctx context.Context, actorID string, tierIDs []string) (patreon.AdminSettings, error)
	EnsureWebhook(ctx context.Context, actorID string) (patreon.AdminSettings, error)
	SyncMembers(ctx context.Context, actorID string) (patreon.SyncResult, error)
	Status(ctx context.Context, userID string) (patreon.Status, error)
	Begin(ctx context.Context, userID, returnTo string) (string, error)
	Complete(ctx context.Context, userID, state, code string) (string, error)
	Disconnect(ctx context.Context, userID string) error
	SyncUser(ctx context.Context, userID string) (patreon.Status, error)
	HandleWebhook(ctx context.Context, payload []byte, signature, event string) error
}

type CustomizationService interface {
	SaveBackground(ctx context.Context, userID string, input io.Reader) (customization.Background, error)
	GetBackground(ctx context.Context, userID string) (customization.Background, bool, error)
	DeleteBackground(ctx context.Context, userID string) (bool, error)
	ListPresets(ctx context.Context, userID string) ([]customization.PresetSummary, error)
	GetPreset(ctx context.Context, userID, presetID string) (customization.Preset, error)
	CreatePreset(ctx context.Context, userID, name string, layout json.RawMessage) (customization.Preset, error)
	DeletePreset(ctx context.Context, userID, presetID string) (bool, error)
}

type AppSettingsService interface {
	Get(ctx context.Context, userID, appID string) (appsettings.Settings, bool, error)
	Put(ctx context.Context, userID, appID string, schemaVersion int, data json.RawMessage) (appsettings.Settings, error)
	Delete(ctx context.Context, userID, appID string) (bool, error)
	List(ctx context.Context, userID string) ([]appsettings.Settings, error)
}

type EventLogService interface {
	CreateBatch(ctx context.Context, userID string, premium bool, inputs []eventlog.CreateInput) (int, error)
	Get(ctx context.Context, userID, eventID string, premium bool) (eventlog.Event, error)
	List(ctx context.Context, userID string, premium bool, query eventlog.Query) (eventlog.ListResult, error)
	Clear(ctx context.Context, userID string) (int64, error)
}

type SignalLibraryService interface {
	Create(ctx context.Context, userID string, premium bool, input signallibrary.CreateInput) (signallibrary.Entry, error)
	Get(ctx context.Context, userID, entryID string) (signallibrary.Entry, error)
	List(ctx context.Context, userID string, premium bool, query signallibrary.Query) (signallibrary.ListResult, error)
	Update(ctx context.Context, userID, entryID string, input signallibrary.UpdateInput) (signallibrary.Entry, error)
	Delete(ctx context.Context, userID, entryID string) (bool, error)
}

type ActivityService interface {
	Heartbeat(ctx context.Context, userID, sessionID, userAgent string, premium bool, input activity.HeartbeatInput) error
	Account(ctx context.Context, userID string) (activity.AccountActivity, error)
	AdminOverview(ctx context.Context) (activity.AdminOverview, error)
	AdminUsers(ctx context.Context, onlineOnly bool, limit int) ([]activity.AdminUserActivity, error)
	AdminUserDetail(ctx context.Context, userID string) (activity.AdminUserDetail, error)
	AdminAnalytics(ctx context.Context, days int) (activity.AdminAnalytics, error)
	Sweep(ctx context.Context) error
	Cleanup(ctx context.Context) error
}

type FeedbackService interface {
	Create(ctx context.Context, userID string, input feedback.CreateInput) (feedback.Report, error)
	ListForUser(ctx context.Context, userID string, limit int) ([]feedback.Report, error)
	ListAdmin(ctx context.Context, status, kind string, limit int) ([]feedback.AdminReport, error)
	Summary(ctx context.Context) (feedback.Summary, error)
	UpdateAdmin(ctx context.Context, actorID, reportID string, input feedback.UpdateInput) (feedback.AdminReport, error)
	AddReporterMessage(ctx context.Context, userID, reportID, body string) (feedback.Message, error)
	AddAdminMessage(ctx context.Context, actorID, reportID, body string) (feedback.Message, error)
}

type Server struct {
	cfg           config.Config
	auth          AuthService
	catalog       CatalogService
	desktop       DesktopService
	billing       BillingService
	email         EmailService
	patreon       PatreonService
	connect       *connect.Service
	changelog     *changelog.Service
	feedback      FeedbackService
	appSettings   AppSettingsService
	customization CustomizationService
	signalLibrary SignalLibraryService
	eventLog      EventLogService
	activity      ActivityService
	trials        *trials.Service
	started       time.Time
	now           func() time.Time
	loginLimit    Limiter
	signupLimit   Limiter
	resetLimit    Limiter
	activityLimit Limiter
	eventLogLimit Limiter
	tleMu         sync.Mutex
	tleBody       string
	tleAt         time.Time
}

type User struct {
	ID    string `json:"id,omitempty"`
	Name  string `json:"name"`
	Role  string `json:"role"`
	Email string `json:"email,omitempty"`
}

type SessionResponse struct {
	User                   User   `json:"user"`
	Mode                   string `json:"mode"`
	SubscriptionStatus     string `json:"subscriptionStatus"`
	Premium                bool   `json:"premium"`
	DesktopMode            string `json:"desktopMode"`
	DesktopGap             int    `json:"desktopGap"`
	Accent                 string `json:"accent"`
	UIScale                int    `json:"uiScale"`
	ClockFormat            string `json:"clockFormat"`
	OnboardingCompleted    bool   `json:"onboardingCompleted"`
	BillingExempt          bool   `json:"billingExempt"`
	EmailVerified          bool   `json:"emailVerified"`
	PremiumTrialEndsAt     string `json:"premiumTrialEndsAt,omitempty"`
	PremiumTrialNoticeSeen bool   `json:"premiumTrialNoticeSeen"`
	ExpiresAt              string `json:"expiresAt"`
	ServerNow              string `json:"serverNow"`
}

type signupRequest struct {
	Email       string `json:"email"`
	Name        string `json:"name"`
	Password    string `json:"password"`
	InviteToken string `json:"inviteToken"`
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func New(cfg config.Config, authService AuthService, catalogService CatalogService, desktopService DesktopService, billingService BillingService, emailService EmailService) *Server {
	return &Server{
		cfg:           cfg,
		auth:          authService,
		catalog:       catalogService,
		desktop:       desktopService,
		billing:       billingService,
		email:         emailService,
		started:       time.Now().UTC(),
		now:           time.Now,
		loginLimit:    ratelimit.New(30, time.Minute),
		signupLimit:   ratelimit.New(20, time.Hour),
		resetLimit:    ratelimit.New(10, time.Hour),
		activityLimit: ratelimit.New(20, time.Minute),
		eventLogLimit: ratelimit.New(120, time.Minute),
	}
}

func (s *Server) SetTrialService(service *trials.Service) {
	s.trials = service
}

func (s *Server) SetConnectService(service *connect.Service) {
	s.connect = service
}

func (s *Server) SetChangelogService(service *changelog.Service) {
	s.changelog = service
}

func (s *Server) SetFeedbackService(service FeedbackService) {
	s.feedback = service
}

func (s *Server) SetActivityService(service ActivityService) {
	s.activity = service
}

func (s *Server) SetAppSettingsService(service AppSettingsService) {
	s.appSettings = service
}

func (s *Server) SetCustomizationService(service CustomizationService) {
	s.customization = service
}

func (s *Server) SetSignalLibraryService(service SignalLibraryService) {
	s.signalLibrary = service
}

func (s *Server) SetEventLogService(service EventLogService) {
	s.eventLog = service
}

func (s *Server) SetPatreonService(service PatreonService) {
	s.patreon = service
}

func (s *Server) SetRateLimiters(login, signup, reset Limiter) {
	if login != nil {
		s.loginLimit = login
	}
	if signup != nil {
		s.signupLimit = signup
	}
	if reset != nil {
		s.resetLimit = reset
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/health", s.handleHealth)
	mux.HandleFunc("GET /api/v1/tle/amateur", s.handleAmateurTLE)
	mux.HandleFunc("GET /api/v1/session", s.handleSession)
	mux.HandleFunc("POST /api/v1/auth/signup", s.handleSignup)
	mux.HandleFunc("POST /api/v1/auth/login", s.handleLogin)
	mux.HandleFunc("POST /api/v1/auth/guest", s.handleGuestRemoved)
	mux.HandleFunc("POST /api/v1/auth/guest/renew", s.handleGuestRemoved)
	mux.HandleFunc("POST /api/v1/logout", s.handleLogout)
	mux.HandleFunc("POST /api/v1/auth/password/forgot", s.handleForgotPassword)
	mux.HandleFunc("POST /api/v1/auth/password/reset", s.handleResetPassword)
	mux.HandleFunc("POST /api/v1/auth/email/verify", s.handleVerifyEmail)
	mux.HandleFunc("POST /api/v1/account/email/verification", s.handleResendEmailVerification)
	mux.HandleFunc("POST /api/v1/account/apps/{id}/trial/start", s.handleStartAppTrial)
	mux.HandleFunc("POST /api/v1/account/apps/{id}/trial/stop", s.handleStopAppTrial)
	mux.HandleFunc("POST /api/v1/account/password", s.handleChangePassword)
	mux.HandleFunc("POST /api/v1/account/unlock", s.handleUnlock)
	mux.HandleFunc("GET /api/v1/account/sessions", s.handleAccountSessions)
	mux.HandleFunc("DELETE /api/v1/account/sessions/{id}", s.handleRevokeAccountSession)
	mux.HandleFunc("POST /api/v1/account/sessions/revoke-others", s.handleRevokeOtherAccountSessions)
	mux.HandleFunc("GET /api/v1/account/desktop", s.handleGetDesktopLayout)
	mux.HandleFunc("PUT /api/v1/account/desktop", s.handlePutDesktopLayout)
	mux.HandleFunc("GET /api/v1/account/preferences", s.handleAccountPreferences)
	mux.HandleFunc("GET /api/v1/account/app-usage", s.handleGetAppUsage)
	mux.HandleFunc("POST /api/v1/account/premium-trial/seen", s.handlePremiumTrialSeen)
	mux.HandleFunc("GET /api/v1/account/feedback", s.handleAccountFeedback)
	mux.HandleFunc("POST /api/v1/account/feedback", s.handleCreateFeedback)
	mux.HandleFunc("POST /api/v1/account/feedback/{id}/messages", s.handleAccountFeedbackMessage)
	mux.HandleFunc("GET /api/v1/account/app-settings", s.handleAppSettingsList)
	mux.HandleFunc("GET /api/v1/account/app-settings/{appId}", s.handleAppSettingsGet)
	mux.HandleFunc("PUT /api/v1/account/app-settings/{appId}", s.handleAppSettingsPut)
	mux.HandleFunc("DELETE /api/v1/account/app-settings/{appId}", s.handleAppSettingsDelete)
	mux.HandleFunc("GET /api/v1/account/signal-library", s.handleSignalLibraryList)
	mux.HandleFunc("POST /api/v1/account/signal-library", s.handleSignalLibraryCreate)
	mux.HandleFunc("GET /api/v1/account/signal-library/{id}", s.handleSignalLibraryGet)
	mux.HandleFunc("PATCH /api/v1/account/signal-library/{id}", s.handleSignalLibraryUpdate)
	mux.HandleFunc("DELETE /api/v1/account/signal-library/{id}", s.handleSignalLibraryDelete)
	mux.HandleFunc("POST /api/v1/account/event-log", s.handleEventLogCreate)
	mux.HandleFunc("GET /api/v1/account/event-log", s.handleEventLogList)
	mux.HandleFunc("GET /api/v1/account/event-log/{id}", s.handleEventLogGet)
	mux.HandleFunc("DELETE /api/v1/account/event-log", s.handleEventLogClear)
	mux.HandleFunc("GET /api/v1/account/background", s.handleBackgroundGet)
	mux.HandleFunc("POST /api/v1/account/background", s.handleBackgroundUpload)
	mux.HandleFunc("DELETE /api/v1/account/background", s.handleBackgroundDelete)
	mux.HandleFunc("GET /api/v1/account/workspace-presets", s.handleWorkspacePresets)
	mux.HandleFunc("POST /api/v1/account/workspace-presets", s.handleCreateWorkspacePreset)
	mux.HandleFunc("GET /api/v1/account/workspace-presets/{id}", s.handleWorkspacePreset)
	mux.HandleFunc("DELETE /api/v1/account/workspace-presets/{id}", s.handleDeleteWorkspacePreset)
	mux.HandleFunc("POST /api/v1/account/app-usage/{appId}", s.handleRecordAppUsage)
	mux.HandleFunc("POST /api/v1/account/activity/heartbeat", s.handleActivityHeartbeat)
	mux.HandleFunc("GET /api/v1/account/activity", s.handleAccountActivity)
	mux.HandleFunc("PUT /api/v1/account/preferences", s.handleSaveAccountPreferences)
	mux.HandleFunc("GET /api/v1/account/billing", s.handleAccountBilling)
	mux.HandleFunc("POST /api/v1/account/billing/portal", s.handleAccountBillingPortal)
	mux.HandleFunc("POST /api/v1/account/billing/cancel", s.handleAccountBillingCancel)
	mux.HandleFunc("POST /api/v1/account/billing/resume", s.handleAccountBillingResume)
	mux.HandleFunc("POST /api/v1/account/billing/reactivate", s.handleAccountBillingReactivate)
	mux.HandleFunc("GET /api/v1/account/patreon", s.handleAccountPatreon)
	mux.HandleFunc("GET /api/v1/account/patreon/start", s.handleAccountPatreonStart)
	mux.HandleFunc("GET /api/v1/patreon/callback", s.handlePatreonCallback)
	mux.HandleFunc("POST /api/v1/account/patreon/disconnect", s.handleAccountPatreonDisconnect)
	mux.HandleFunc("POST /api/v1/account/patreon/sync", s.handleAccountPatreonSync)
	mux.HandleFunc("POST /api/v1/patreon/webhook", s.handlePatreonWebhook)
	mux.HandleFunc("GET /api/v1/admin/patreon", s.handleAdminPatreon)
	mux.HandleFunc("PUT /api/v1/admin/patreon", s.handleAdminPatreonUpdate)
	mux.HandleFunc("POST /api/v1/admin/patreon/campaigns", s.handleAdminPatreonCampaigns)
	mux.HandleFunc("POST /api/v1/admin/patreon/tiers/refresh", s.handleAdminPatreonRefreshTiers)
	mux.HandleFunc("PUT /api/v1/admin/patreon/tiers", s.handleAdminPatreonSaveTiers)
	mux.HandleFunc("POST /api/v1/admin/patreon/webhook", s.handleAdminPatreonWebhook)
	mux.HandleFunc("POST /api/v1/admin/patreon/sync", s.handleAdminPatreonSync)
	mux.HandleFunc("GET /api/v1/admin/overview", s.handleAdminOverview)
	mux.HandleFunc("GET /api/v1/admin/activity/overview", s.handleAdminActivityOverview)
	mux.HandleFunc("GET /api/v1/admin/activity/users", s.handleAdminActivityUsers)
	mux.HandleFunc("GET /api/v1/admin/activity/users/{id}", s.handleAdminActivityUser)
	mux.HandleFunc("GET /api/v1/admin/activity/analytics", s.handleAdminActivityAnalytics)
	mux.HandleFunc("GET /api/v1/admin/invites", s.handleAdminInvites)
	mux.HandleFunc("POST /api/v1/admin/invites", s.handleAdminCreateInvite)
	mux.HandleFunc("GET /api/v1/admin/users", s.handleAdminUsers)
	mux.HandleFunc("PATCH /api/v1/admin/users/{id}", s.handleAdminUpdateUser)
	mux.HandleFunc("PATCH /api/v1/admin/users/{id}/suspension", s.handleAdminSuspension)
	mux.HandleFunc("PATCH /api/v1/admin/users/{id}/billing-exempt", s.handleAdminBillingExempt)
	mux.HandleFunc("PATCH /api/v1/admin/users/{id}/grace", s.handleAdminGrace)
	mux.HandleFunc("POST /api/v1/admin/users/{id}/password-reset", s.handleAdminPasswordReset)
	mux.HandleFunc("POST /api/v1/admin/users/{id}/sessions/revoke", s.handleAdminRevokeSessions)
	mux.HandleFunc("POST /api/v1/admin/customers/{id}/billing/sync", s.handleAdminCustomerBillingSync)
	mux.HandleFunc("POST /api/v1/admin/customers/{id}/billing/cancel", s.handleAdminCustomerBillingCancel)
	mux.HandleFunc("POST /api/v1/admin/customers/{id}/billing/resume", s.handleAdminCustomerBillingResume)
	mux.HandleFunc("GET /api/v1/admin/audit", s.handleAdminAudit)
	mux.HandleFunc("GET /api/v1/admin/feedback", s.handleAdminFeedback)
	mux.HandleFunc("GET /api/v1/admin/feedback/summary", s.handleAdminFeedbackSummary)
	mux.HandleFunc("PATCH /api/v1/admin/feedback/{id}", s.handleAdminFeedbackUpdate)
	mux.HandleFunc("POST /api/v1/admin/feedback/{id}/messages", s.handleAdminFeedbackMessage)
	mux.HandleFunc("GET /api/v1/admin/billing", s.handleAdminBilling)
	mux.HandleFunc("PUT /api/v1/admin/billing", s.handleAdminBillingUpdate)
	mux.HandleFunc("POST /api/v1/admin/billing/test", s.handleAdminBillingTest)
	mux.HandleFunc("GET /api/v1/admin/email", s.handleAdminEmail)
	mux.HandleFunc("PUT /api/v1/admin/email", s.handleAdminEmailUpdate)
	mux.HandleFunc("POST /api/v1/admin/email/test", s.handleAdminEmailTest)
	mux.HandleFunc("POST /api/v1/billing/complete", s.handleBillingComplete)
	mux.HandleFunc("POST /api/v1/billing/webhook", s.handleBillingWebhook)
	mux.HandleFunc("GET /api/v1/admin/apps", s.handleAdminApps)
	mux.HandleFunc("PATCH /api/v1/admin/apps/{id}", s.handleAdminAppEnabled)
	mux.HandleFunc("PATCH /api/v1/admin/apps/{id}/premium", s.handleAdminAppPremium)
	mux.HandleFunc("PATCH /api/v1/admin/apps/{id}/category", s.handleAdminAppCategory)
	mux.HandleFunc("PATCH /api/v1/admin/apps/{id}/releases/{version}", s.handleAdminAppRelease)
	mux.HandleFunc("GET /api/v1/catalog", s.handleCatalog)
	mux.HandleFunc("GET /api/v1/credits", s.handleCredits)
	mux.HandleFunc("GET /api/v1/system/version", s.handleSystemVersion)
	mux.HandleFunc("GET /api/v1/changelog", s.handleChangelog)
	mux.HandleFunc("GET /api/v1/admin/changelog", s.handleAdminChangelog)
	mux.HandleFunc("PATCH /api/v1/admin/changelog/{id}", s.handleAdminChangelogVisibility)
	mux.HandleFunc("DELETE /api/v1/admin/changelog/{id}", s.handleAdminChangelogDelete)
	mux.HandleFunc("POST /api/v1/admin/release", s.handleAdminRelease)
	mux.HandleFunc("GET /app-assets/", s.handleAppAsset)

	mux.HandleFunc("GET /api/v1/connect/bootstrap", s.handleConnectBootstrap)
	mux.HandleFunc("GET /api/v1/connect/profile", s.handleConnectProfile)
	mux.HandleFunc("PUT /api/v1/connect/profile", s.handleConnectUpdateProfile)
	mux.HandleFunc("POST /api/v1/connect/profile/avatar", s.handleConnectUploadAvatar)
	mux.HandleFunc("DELETE /api/v1/connect/profile/avatar", s.handleConnectDeleteAvatar)
	mux.HandleFunc("GET /api/v1/connect/users/{id}/profile", s.handleConnectUserProfile)
	mux.HandleFunc("GET /api/v1/connect/users/{id}/avatar", s.handleConnectAvatar)
	mux.HandleFunc("GET /api/v1/connect/groups", s.handleConnectGroups)
	mux.HandleFunc("POST /api/v1/connect/groups", s.handleConnectCreateGroup)
	mux.HandleFunc("GET /api/v1/connect/groups/{id}", s.handleConnectGroup)
	mux.HandleFunc("PATCH /api/v1/connect/groups/{id}", s.handleConnectUpdateGroup)
	mux.HandleFunc("GET /api/v1/connect/groups/{id}/members", s.handleConnectMembers)
	mux.HandleFunc("POST /api/v1/connect/groups/{id}/join", s.handleConnectJoinGroup)
	mux.HandleFunc("POST /api/v1/connect/groups/{id}/leave", s.handleConnectLeaveGroup)
	mux.HandleFunc("POST /api/v1/connect/groups/{id}/read", s.handleConnectMarkRead)
	mux.HandleFunc("POST /api/v1/connect/groups/{id}/transfer", s.handleConnectTransferGroup)
	mux.HandleFunc("POST /api/v1/connect/groups/{id}/archive", s.handleConnectArchiveGroup)
	mux.HandleFunc("PATCH /api/v1/connect/groups/{id}/members/{userId}", s.handleConnectMemberRole)
	mux.HandleFunc("DELETE /api/v1/connect/groups/{id}/members/{userId}", s.handleConnectRemoveMember)
	mux.HandleFunc("GET /api/v1/connect/groups/{id}/invites", s.handleConnectInvites)
	mux.HandleFunc("POST /api/v1/connect/groups/{id}/invites", s.handleConnectCreateInvite)
	mux.HandleFunc("DELETE /api/v1/connect/groups/{id}/invites/{inviteId}", s.handleConnectRevokeInvite)
	mux.HandleFunc("POST /api/v1/connect/invites/redeem", s.handleConnectRedeemInvite)
	mux.HandleFunc("GET /api/v1/connect/groups/{id}/messages", s.handleConnectMessages)
	mux.HandleFunc("POST /api/v1/connect/groups/{id}/messages", s.handleConnectCreateMessage)
	mux.HandleFunc("PATCH /api/v1/connect/messages/{id}", s.handleConnectUpdateMessage)
	mux.HandleFunc("DELETE /api/v1/connect/messages/{id}", s.handleConnectDeleteMessage)
	mux.HandleFunc("GET /api/v1/connect/groups/{id}/activity", s.handleConnectGroupActivity)
	mux.HandleFunc("GET /api/v1/connect/activity", s.handleConnectActivity)
	mux.HandleFunc("POST /api/v1/connect/activity", s.handleConnectPublishActivity)
	mux.HandleFunc("DELETE /api/v1/connect/activity/{id}", s.handleConnectDeleteActivity)
	mux.HandleFunc("DELETE /api/v1/connect/activity", s.handleConnectClearActivity)
	mux.HandleFunc("POST /api/v1/connect/reports", s.handleConnectCreateReport)
	mux.HandleFunc("POST /api/v1/connect/blocks/{userId}", s.handleConnectBlock)
	mux.HandleFunc("DELETE /api/v1/connect/blocks/{userId}", s.handleConnectUnblock)
	mux.HandleFunc("GET /api/v1/connect/sync", s.handleConnectSync)
	mux.HandleFunc("GET /api/v1/connect/stream", s.handleConnectStream)
	mux.HandleFunc("GET /api/v1/admin/connect/reports", s.handleAdminConnectReports)
	mux.HandleFunc("POST /api/v1/admin/connect/reports/{id}/resolve", s.handleAdminConnectResolveReport)
	mux.HandleFunc("DELETE /api/v1/admin/connect/messages/{id}", s.handleAdminConnectDeleteMessage)
	mux.HandleFunc("POST /api/v1/admin/connect/groups/{id}/archive", s.handleAdminConnectArchiveGroup)

	return s.withHeaders(s.withCORS(s.withCSRF(s.withLogging(mux))))
}

const amateurTLEURL = "https://celestrak.org/NORAD/elements/gp.php?GROUP=amateur&FORMAT=tle"

func (s *Server) handleAmateurTLE(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	s.tleMu.Lock()
	body := s.tleBody
	cachedAt := s.tleAt
	s.tleMu.Unlock()
	if body != "" && time.Since(cachedAt) < 24*time.Hour {
		w.Header().Set("X-TLE-Cache", "hit")
		_, _ = io.WriteString(w, body)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, amateurTLEURL, nil)
	if err == nil {
		req.Header.Set("User-Agent", "SpectrumDesktop-Predict/1.0")
	}
	if err == nil {
		resp, requestErr := http.DefaultClient.Do(req)
		if requestErr == nil {
			defer resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				fresh, readErr := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
				text := string(fresh)
				if readErr == nil && len(fresh) > 100 && strings.Contains(text, "\n1 ") && strings.Contains(text, "\n2 ") {
					s.tleMu.Lock()
					s.tleBody = text
					s.tleAt = time.Now()
					s.tleMu.Unlock()
					w.Header().Set("X-TLE-Cache", "miss")
					_, _ = io.WriteString(w, text)
					return
				}
				err = errors.New("upstream TLE response was not valid")
			} else {
				err = fmt.Errorf("upstream TLE status %d", resp.StatusCode)
			}
		} else {
			err = requestErr
		}
	}
	if body != "" {
		w.Header().Set("X-TLE-Cache", "stale")
		_, _ = io.WriteString(w, body)
		return
	}
	slog.Warn("amateur TLE fetch failed", "error", err)
	writeError(w, http.StatusBadGateway, "could not load amateur TLEs")
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if err := s.auth.Ping(r.Context()); err != nil {
		slog.Error("health check failed", "error", err)
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "forge-api",
		"version": "0.3.0",
		"uptime":  time.Since(s.started).Round(time.Second).String(),
	})
}

func (s *Server) handleSignup(w http.ResponseWriter, r *http.Request) {
	if !s.signupLimit.Allow(s.clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many signup attempts")
		return
	}
	var req signupRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.InviteToken != "" {
		session, token, err := s.auth.SignupWithInvite(
			r.Context(),
			auth.SignupInput{Email: req.Email, Name: req.Name, Password: req.Password},
			req.InviteToken,
			s.clientIP(r),
			r.UserAgent(),
		)
		if err != nil {
			s.writeAuthError(w, err)
			return
		}
		s.setSessionCookie(w, token, session)
		if err := s.sendVerificationEmail(r.Context(), session.UserID); err != nil {
			slog.Warn("send signup verification email failed", "error", err)
		}
		s.writeSession(w, http.StatusCreated, session)
		return
	}
	session, token, err := s.auth.Signup(
		r.Context(),
		auth.SignupInput{Email: req.Email, Name: req.Name, Password: req.Password},
		s.clientIP(r),
		r.UserAgent(),
	)
	if err != nil {
		s.writeAuthError(w, err)
		return
	}
	s.setSessionCookie(w, token, session)
	if err := s.sendVerificationEmail(r.Context(), session.UserID); err != nil {
		slog.Warn("send signup verification email failed", "error", err)
	}
	s.writeSession(w, http.StatusCreated, session)
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	if !s.loginLimit.Allow(s.clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many login attempts")
		return
	}
	var req loginRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	session, token, err := s.auth.Login(r.Context(), req.Email, req.Password, s.clientIP(r), r.UserAgent())
	if err != nil {
		s.writeAuthError(w, err)
		return
	}
	s.setSessionCookie(w, token, session)
	s.writeSession(w, http.StatusOK, session)
}

func (s *Server) handleGuestRemoved(w http.ResponseWriter, r *http.Request) {
	writeError(w, http.StatusGone, "guest sessions have been replaced by free accounts; create an account to continue")
}

func (s *Server) handleRenewGuest(w http.ResponseWriter, r *http.Request) {
	writeError(w, http.StatusGone, "guest sessions have been removed; create a free account to continue")
}

func (s *Server) handleSession(w http.ResponseWriter, r *http.Request) {
	token, ok := s.sessionToken(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "no active session")
		return
	}
	session, err := s.auth.LookupSession(r.Context(), token)
	if err != nil {
		s.clearCookie(w)
		s.writeAuthError(w, err)
		return
	}
	s.writeSession(w, http.StatusOK, session)
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	if token, ok := s.sessionToken(r); ok {
		if err := s.auth.DeleteSession(r.Context(), token); err != nil {
			slog.Error("logout failed", "error", err)
		}
	}
	s.clearCookie(w)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type SystemVersionResponse struct {
	Version   string `json:"version"`
	UpdatedAt string `json:"updatedAt"`
}

func (s *Server) handleSystemVersion(w http.ResponseWriter, r *http.Request) {
	version, updatedAt, err := s.auth.ReleaseVersion(r.Context())
	if err != nil {
		slog.Error("system version failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load system version")
		return
	}
	writeJSON(w, http.StatusOK, SystemVersionResponse{
		Version:   version,
		UpdatedAt: updatedAt.UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleAdminRelease(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Version string `json:"version"`
	}
	if r.ContentLength != 0 {
		if !decodeJSON(w, r, &req) {
			return
		}
	}
	version, updatedAt, err := s.auth.SetReleaseVersion(r.Context(), session.UserID, req.Version)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidVersion) {
			writeError(w, http.StatusBadRequest, "version may contain letters, numbers, dots, dashes, and underscores")
			return
		}
		slog.Error("admin release failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not publish release notice")
		return
	}
	if s.changelog != nil {
		if err := s.changelog.RecordShellRelease(r.Context(), version); err != nil {
			slog.Warn("record shell changelog failed", "version", version, "error", err)
		}
	}
	writeJSON(w, http.StatusOK, SystemVersionResponse{
		Version:   version,
		UpdatedAt: updatedAt.UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	token, ok := s.sessionToken(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "no active session")
		return
	}
	session, err := s.auth.LookupSession(r.Context(), token)
	if err != nil || session.UserID == "" {
		writeError(w, http.StatusUnauthorized, "session is not valid")
		return
	}
	var req struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.auth.ChangePassword(r.Context(), session.UserID, req.CurrentPassword, req.NewPassword, session.ID); err != nil {
		switch {
		case errors.Is(err, auth.ErrCurrentPassword):
			writeError(w, http.StatusForbidden, "current password is incorrect")
		case errors.Is(err, auth.ErrWeakPassword):
			writeError(w, http.StatusBadRequest, "new password must be at least 8 characters")
		case errors.Is(err, auth.ErrPasswordBusy):
			w.Header().Set("Retry-After", "1")
			writeError(w, http.StatusServiceUnavailable, "password service is busy; retry shortly")
		default:
			slog.Error("change password failed", "error", err)
			writeError(w, http.StatusInternalServerError, "could not change password")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleForgotPassword(w http.ResponseWriter, r *http.Request) {
	if !s.resetLimit.Allow(s.clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many password reset attempts")
		return
	}
	var req struct {
		Email string `json:"email"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	configured, err := s.email.Configured(r.Context())
	if err != nil {
		slog.Error("email configuration check failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load email configuration")
		return
	}
	if !configured {
		writeError(w, http.StatusServiceUnavailable, "password reset email is not configured")
		return
	}
	token, recipient, err := s.auth.RequestPasswordReset(r.Context(), req.Email)
	if err != nil {
		slog.Error("request password reset failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not start password reset")
		return
	}
	if token != "" {
		if err := s.sendPasswordResetEmail(r.Context(), token, recipient); err != nil {
			slog.Error("send password reset email failed", "error", err)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleResetPassword(w http.ResponseWriter, r *http.Request) {
	if !s.resetLimit.Allow(s.clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many password reset attempts")
		return
	}
	var req struct {
		Token       string `json:"token"`
		NewPassword string `json:"newPassword"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if _, err := s.auth.ResetPassword(r.Context(), req.Token, req.NewPassword); err != nil {
		s.writeAuthError(w, err)
		return
	}
	s.clearCookie(w)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleVerifyEmail(w http.ResponseWriter, r *http.Request) {
	if !s.resetLimit.Allow(s.clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many verification attempts")
		return
	}
	var req struct {
		Token string `json:"token"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if _, err := s.auth.VerifyEmail(r.Context(), req.Token); err != nil {
		s.writeAuthError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleResendEmailVerification(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if session.EmailVerified {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "alreadyVerified": true})
		return
	}
	configured, err := s.email.Configured(r.Context())
	if err != nil {
		slog.Error("email configuration check failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load email configuration")
		return
	}
	if !configured {
		writeError(w, http.StatusServiceUnavailable, "verification email is not configured")
		return
	}
	if err := s.sendVerificationEmail(r.Context(), session.UserID); err != nil {
		slog.Error("send verification email failed", "error", err)
		writeError(w, http.StatusBadGateway, "could not send verification email")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleStartAppTrial(w http.ResponseWriter, r *http.Request) {
	s.handleAppTrial(w, r, true)
}

func (s *Server) handleStopAppTrial(w http.ResponseWriter, r *http.Request) {
	s.handleAppTrial(w, r, false)
}

func (s *Server) handleAppTrial(w http.ResponseWriter, r *http.Request, start bool) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.trials == nil {
		writeError(w, http.StatusServiceUnavailable, "app trials are unavailable")
		return
	}
	var status trials.Status
	var err error
	if start {
		status, err = s.trials.Start(r.Context(), session.UserID, r.PathValue("id"), session.Premium)
	} else {
		status, err = s.trials.Stop(r.Context(), session.UserID, r.PathValue("id"), session.Premium)
	}
	if err != nil {
		if errors.Is(err, trials.ErrAppNotFound) {
			writeError(w, http.StatusNotFound, "app not found")
			return
		}
		slog.Error("app trial failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not update app trial")
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func (s *Server) handleAccountSessions(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	sessions, err := s.auth.ListUserSessions(r.Context(), session.UserID, session.ID)
	if err != nil {
		slog.Error("list account sessions failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load sessions")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": sessions})
}

func (s *Server) handleRevokeAccountSession(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	targetID := r.PathValue("id")
	if err := s.auth.RevokeUserSession(r.Context(), session.UserID, targetID); err != nil {
		if errors.Is(err, auth.ErrSessionNotFound) {
			writeError(w, http.StatusNotFound, "session not found")
			return
		}
		slog.Error("revoke account session failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not revoke session")
		return
	}
	current := targetID == session.ID
	if current {
		s.clearCookie(w)
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "current": current})
}

func (s *Server) handleRevokeOtherAccountSessions(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	revoked, err := s.auth.RevokeOtherUserSessions(r.Context(), session.UserID, session.ID)
	if err != nil {
		slog.Error("revoke other account sessions failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not revoke sessions")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "revoked": revoked})
}

func (s *Server) sendVerificationEmail(ctx context.Context, userID string) error {
	configured, err := s.email.Configured(ctx)
	if err != nil {
		return err
	}
	if !configured {
		return nil
	}
	token, recipient, err := s.auth.CreateEmailVerificationToken(ctx, userID)
	if err != nil {
		return err
	}
	link := s.cfg.PublicOrigin + "/?verify=" + url.QueryEscape(token)
	text := "Verify your SpectrumDesktop email address:\n\n" + link + "\n\nThis link expires in 24 hours."
	return s.email.Send(ctx, recipient, "Verify your SpectrumDesktop email", text)
}

func (s *Server) sendPasswordResetEmail(ctx context.Context, token, recipient string) error {
	link := s.cfg.PublicOrigin + "/reset?token=" + url.QueryEscape(token)
	text := "Reset your SpectrumDesktop password:\n\n" + link + "\n\nThis link expires in one hour. If you did not request this, you can ignore this email."
	return s.email.Send(ctx, recipient, "Reset your SpectrumDesktop password", text)
}

func (s *Server) handleUnlock(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if !s.loginLimit.Allow(s.clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many unlock attempts")
		return
	}
	var req struct {
		Password string `json:"password"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.auth.VerifyPassword(r.Context(), session.UserID, req.Password); err != nil {
		switch {
		case errors.Is(err, auth.ErrInvalidPassword):
			writeError(w, http.StatusForbidden, "password is incorrect")
		case errors.Is(err, auth.ErrUserNotFound):
			writeError(w, http.StatusUnauthorized, "session is not valid")
		case errors.Is(err, auth.ErrPasswordBusy):
			w.Header().Set("Retry-After", "1")
			writeError(w, http.StatusServiceUnavailable, "password service is busy; retry shortly")
		default:
			slog.Error("unlock failed", "error", err)
			writeError(w, http.StatusInternalServerError, "could not verify password")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleGetAppUsage(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	limit := 10
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			limit = parsed
		}
	}
	usage, err := s.catalog.TopAppUsage(r.Context(), session.UserID, limit)
	if err != nil {
		slog.Error("load app usage failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load app usage")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"apps": usage})
}

func (s *Server) handleRecordAppUsage(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	appID := r.PathValue("appId")
	if err := s.catalog.RecordAppUsage(r.Context(), session.UserID, appID); err != nil {
		if errors.Is(err, catalog.ErrInvalidApp) {
			writeError(w, http.StatusBadRequest, "invalid app id")
			return
		}
		slog.Error("record app usage failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not record app usage")
		return
	}
	if s.connect != nil {
		_, _ = s.connect.PublishActivity(r.Context(), session, connect.ActivityInput{
			AppID: appID, Kind: "app.launched", SubjectKey: appID,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleActivityHeartbeat(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	if s.activityLimit != nil && !s.activityLimit.Allow(session.UserID) {
		writeError(w, http.StatusTooManyRequests, "activity heartbeat rate limit reached")
		return
	}
	var input activity.HeartbeatInput
	if !decodeJSON(w, r, &input) {
		return
	}
	if err := s.activity.Heartbeat(r.Context(), session.UserID, session.ID, r.UserAgent(), session.Premium, input); err != nil {
		slog.Warn("activity heartbeat failed", "error", err)
		writeError(w, http.StatusBadRequest, "invalid activity heartbeat")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAccountActivity(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	result, err := s.activity.Account(r.Context(), session.UserID)
	if err != nil {
		slog.Error("account activity failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load activity")
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleAdminActivityOverview(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if err := s.activity.Sweep(r.Context()); err != nil {
		slog.Warn("activity sweep failed", "error", err)
	}
	result, err := s.activity.AdminOverview(r.Context())
	if err != nil {
		slog.Error("admin activity overview failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load activity overview")
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleAdminActivityUsers(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if err := s.activity.Sweep(r.Context()); err != nil {
		slog.Warn("activity sweep failed", "error", err)
	}
	onlineOnly := r.URL.Query().Get("online") == "1" || r.URL.Query().Get("online") == "true"
	limit := 100
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			limit = parsed
		}
	}
	result, err := s.activity.AdminUsers(r.Context(), onlineOnly, limit)
	if err != nil {
		slog.Error("admin activity users failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load activity users")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": result})
}

func (s *Server) handleAdminActivityUser(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if err := s.activity.Sweep(r.Context()); err != nil {
		slog.Warn("activity sweep failed", "error", err)
	}
	result, err := s.activity.AdminUserDetail(r.Context(), r.PathValue("id"))
	if err != nil {
		slog.Error("admin activity user failed", "error", err)
		writeError(w, http.StatusNotFound, "activity user not found")
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleAdminActivityAnalytics(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	days := 30
	if raw := r.URL.Query().Get("days"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			days = parsed
		}
	}
	result, err := s.activity.AdminAnalytics(r.Context(), days)
	if err != nil {
		slog.Error("admin activity analytics failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load activity analytics")
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleAccountPreferences(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	preferences, err := s.desktop.GetPreferences(r.Context(), session.UserID)
	if err != nil {
		slog.Error("load account preferences failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load preferences")
		return
	}
	if !session.Premium {
		preferences.WindowOpacity = 100
		preferences.BackgroundURL = ""
	}
	writeJSON(w, http.StatusOK, preferences)
}

func (s *Server) handleSaveAccountPreferences(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	var req desktop.Preferences
	if !decodeJSON(w, r, &req) {
		return
	}
	if !session.Premium && req.WindowOpacity != 0 && req.WindowOpacity != 100 {
		writeError(w, http.StatusPaymentRequired, "advanced customization requires an active premium subscription")
		return
	}
	if !session.Premium {
		req.WindowOpacity = 100
	}
	if err := s.desktop.SavePreferences(r.Context(), session.UserID, req); err != nil {
		if errors.Is(err, desktop.ErrInvalidPreferences) {
			writeError(w, http.StatusBadRequest, "invalid desktop preferences")
			return
		}
		slog.Error("save account preferences failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not save preferences")
		return
	}
	writeJSON(w, http.StatusOK, req)
}

func (s *Server) handleGetDesktopLayout(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	layout, found, err := s.desktop.GetLayout(r.Context(), session.UserID)
	if err != nil {
		slog.Error("load desktop layout failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load desktop layout")
		return
	}
	if !found {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(layout)
}

func (s *Server) handlePutDesktopLayout(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, desktop.MaxLayoutBytes))
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "desktop layout is too large")
			return
		}
		writeError(w, http.StatusBadRequest, "could not read desktop layout")
		return
	}
	if err := desktop.ValidateLayout(body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid desktop layout")
		return
	}
	if err := s.desktop.SaveLayout(r.Context(), session.UserID, body); err != nil {
		slog.Error("save desktop layout failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not save desktop layout")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleCatalog(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireSession(w, r)
	if !ok {
		return
	}
	apps, err := s.catalog.ListCatalog(r.Context(), session)
	if err != nil {
		slog.Error("catalog failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load catalog")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"apps": apps})
}

type creditResponse struct {
	ID         string           `json:"id"`
	Name       string           `json:"name"`
	Version    string           `json:"version"`
	License    string           `json:"license"`
	Copyright  string           `json:"copyright,omitempty"`
	SourceURL  string           `json:"sourceUrl,omitempty"`
	LicenseURL string           `json:"licenseUrl,omitempty"`
	NoticeURL  string           `json:"noticeUrl,omitempty"`
	Notice     string           `json:"notice,omitempty"`
	Credits    []catalog.Credit `json:"credits"`
}

func (s *Server) handleCredits(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireSession(w, r)
	if !ok {
		return
	}
	apps, err := s.catalog.ListCatalog(r.Context(), session)
	if err != nil {
		slog.Error("credits catalog failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load credits")
		return
	}
	out := make([]creditResponse, 0, len(apps))
	for _, app := range apps {
		license := strings.TrimSpace(app.License)
		if license == "" {
			license = "GPL-3.0-only"
		}
		copyright := strings.TrimSpace(app.Copyright)
		if copyright == "" {
			copyright = "Copyright (C) 2026 Sarah Rose"
		}
		notice, noticeName := s.readAppNotice(app.BundlePath)
		licenseURL := ""
		noticeURL := ""
		if app.AssetBase != "" {
			licenseURL = app.AssetBase + "LICENSE"
			if noticeName != "" {
				noticeURL = app.AssetBase + noticeName
			}
		}
		credits := app.Credits
		if credits == nil {
			credits = []catalog.Credit{}
		}
		out = append(out, creditResponse{
			ID: app.ID, Name: app.Name, Version: app.Version,
			License: license, Copyright: copyright, SourceURL: app.SourceURL,
			LicenseURL: licenseURL, NoticeURL: noticeURL, Notice: notice,
			Credits: credits,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"apps": out})
}

func (s *Server) readAppNotice(bundlePath string) (string, string) {
	clean := filepath.Clean(bundlePath)
	if clean == "." || strings.HasPrefix(clean, "..") || filepath.IsAbs(clean) {
		return "", ""
	}
	for _, name := range []string{"NOTICE.md", "THIRD_PARTY_NOTICES.md", "NOTICE"} {
		data, err := os.ReadFile(filepath.Join(s.cfg.AppsDir, clean, name))
		if err == nil {
			if len(data) > 128*1024 {
				data = data[:128*1024]
			}
			return string(data), name
		}
	}
	return "", ""
}

func (s *Server) handleAccountBilling(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	billingInfo, err := s.billing.AccountBilling(r.Context(), session.UserID)
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, billingInfo)
}

func (s *Server) handleAccountBillingPortal(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	portal, err := s.billing.CreatePortalSession(r.Context(), session.UserID)
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, portal)
}

func (s *Server) handleAccountBillingCancel(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	result, err := s.billing.CancelSubscription(r.Context(), session.UserID, session.UserID, "account.billing.cancel")
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleAccountBillingResume(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	result, err := s.billing.ResumeSubscription(r.Context(), session.UserID, session.UserID, "account.billing.resume")
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleAccountBillingReactivate(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	result, err := s.billing.StartReactivation(r.Context(), session.UserID)
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusAccepted, result)
}

func (s *Server) handleAdminCustomerBillingSync(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	result, err := s.billing.SyncSubscription(r.Context(), session.UserID, r.PathValue("id"), "admin.customer.billing.sync")
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleAdminCustomerBillingCancel(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	result, err := s.billing.CancelSubscription(r.Context(), session.UserID, r.PathValue("id"), "admin.customer.billing.cancel")
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleAdminCustomerBillingResume(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	result, err := s.billing.ResumeSubscription(r.Context(), session.UserID, r.PathValue("id"), "admin.customer.billing.resume")
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleAdminBilling(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	settings, err := s.billing.AdminSettings(r.Context())
	if err != nil {
		slog.Error("load billing settings failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load billing settings")
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleAdminBillingUpdate(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req billing.SettingsInput
	if !decodeJSON(w, r, &req) {
		return
	}
	settings, err := s.billing.UpdateSettings(r.Context(), session.UserID, req)
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleAdminBillingTest(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	accountID, err := s.billing.TestConnection(r.Context())
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "accountId": accountID})
}

func (s *Server) handleAdminEmail(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	settings, err := s.email.AdminSettings(r.Context())
	if err != nil {
		slog.Error("load email settings failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load email settings")
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleAdminEmailUpdate(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req mailer.SettingsInput
	if !decodeJSON(w, r, &req) {
		return
	}
	settings, err := s.email.UpdateSettings(r.Context(), session.UserID, req)
	if err != nil {
		s.writeEmailError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleAdminEmailTest(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		To string `json:"to"`
	}
	if r.ContentLength != 0 && !decodeJSON(w, r, &req) {
		return
	}
	if req.To == "" {
		req.To = session.Email
	}
	if err := s.email.SendTest(r.Context(), req.To); err != nil {
		s.writeEmailError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) writeEmailError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, mailer.ErrNotConfigured):
		writeError(w, http.StatusServiceUnavailable, "resend email is not configured")
	case errors.Is(err, mailer.ErrInvalidFrom):
		writeError(w, http.StatusBadRequest, "enter a valid from email address")
	case errors.Is(err, mailer.ErrInvalidTo):
		writeError(w, http.StatusBadRequest, "enter a valid recipient email address")
	case errors.Is(err, mailer.ErrResend):
		slog.Warn("resend request failed", "error", err)
		writeError(w, http.StatusBadGateway, "resend request failed")
	default:
		slog.Error("email request failed", "error", err)
		writeError(w, http.StatusInternalServerError, "email service error")
	}
}

func (s *Server) handleBillingComplete(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	userID, err := s.billing.CompleteRegistration(r.Context(), req.Token)
	if err != nil {
		s.writeBillingError(w, err)
		return
	}
	session, token, err := s.auth.CreateSessionForUser(r.Context(), userID, s.clientIP(r), r.UserAgent())
	if err != nil {
		s.writeAuthError(w, err)
		return
	}
	s.setSessionCookie(w, token, session)
	if err := s.sendVerificationEmail(r.Context(), session.UserID); err != nil {
		slog.Warn("send checkout verification email failed", "error", err)
	}
	s.writeSession(w, http.StatusOK, session)
}

func (s *Server) handleBillingWebhook(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "webhook payload is too large")
		return
	}
	if err := s.billing.HandleWebhook(r.Context(), body, r.Header.Get("Stripe-Signature")); err != nil {
		s.writeBillingError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"received": true})
}

func (s *Server) writeBillingError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, billing.ErrNotConfigured):
		writeError(w, http.StatusServiceUnavailable, "stripe billing is not configured")
	case errors.Is(err, billing.ErrEmailTaken):
		writeError(w, http.StatusConflict, "email is already registered")
	case errors.Is(err, billing.ErrInvalidEmail):
		writeError(w, http.StatusBadRequest, "enter a valid email address")
	case errors.Is(err, billing.ErrWeakPassword):
		writeError(w, http.StatusBadRequest, "password must be at least 8 characters")
	case errors.Is(err, billing.ErrPaymentPending):
		writeError(w, http.StatusPaymentRequired, "payment is not complete")
	case errors.Is(err, billing.ErrRegistrationGone), errors.Is(err, billing.ErrRegistrationUsed):
		writeError(w, http.StatusGone, "registration is missing or expired")
	case errors.Is(err, billing.ErrWebhookSignature):
		writeError(w, http.StatusBadRequest, "invalid stripe webhook signature")
	case errors.Is(err, billing.ErrNoCustomer):
		writeError(w, http.StatusConflict, "no Stripe customer is linked to this account")
	case errors.Is(err, billing.ErrNoSubscription):
		writeError(w, http.StatusConflict, "no Stripe subscription is linked to this account")
	case errors.Is(err, billing.ErrCustomerOnly):
		writeError(w, http.StatusForbidden, "only customer accounts can be managed here")
	case errors.Is(err, billing.ErrAlreadySubscribed):
		writeError(w, http.StatusConflict, "an active subscription already exists")
	case errors.Is(err, auth.ErrUserNotFound):
		writeError(w, http.StatusNotFound, "customer not found")
	case errors.Is(err, auth.ErrPasswordBusy):
		w.Header().Set("Retry-After", "1")
		writeError(w, http.StatusServiceUnavailable, "password service is busy; retry shortly")
	case errors.Is(err, billing.ErrStripe):
		slog.Warn("stripe request failed", "error", err)
		writeError(w, http.StatusBadGateway, "stripe request failed")
	default:
		slog.Error("billing request failed", "error", err)
		writeError(w, http.StatusInternalServerError, "billing service error")
	}
}

func (s *Server) handleAdminApps(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	apps, err := s.catalog.ListAdmin(r.Context())
	if err != nil {
		slog.Error("admin apps failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load apps")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"apps": apps})
}

func (s *Server) handleAdminAppEnabled(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.catalog.SetAppEnabled(r.Context(), session.UserID, r.PathValue("id"), req.Enabled); err != nil {
		s.writeCatalogError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAdminAppPremium(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Premium bool `json:"premium"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.catalog.SetAppPremium(r.Context(), session.UserID, r.PathValue("id"), req.Premium); err != nil {
		s.writeCatalogError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAdminAppCategory(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Category string `json:"category"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.catalog.SetAppCategory(r.Context(), session.UserID, r.PathValue("id"), req.Category); err != nil {
		s.writeCatalogError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAdminAppRelease(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Visibility     string `json:"visibility"`
		RolloutPercent int    `json:"rolloutPercent"`
		Status         string `json:"status"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.catalog.UpdateRelease(r.Context(), session.UserID, r.PathValue("id"), r.PathValue("version"), req.Visibility, req.RolloutPercent, req.Status); err != nil {
		s.writeCatalogError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAppAsset(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	relative := strings.TrimPrefix(r.URL.Path, "/app-assets/")
	relative = strings.TrimPrefix(relative, catalog.AssetRevision+"/")
	if relative == "" || strings.HasSuffix(relative, "/") {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	clean := filepath.Clean(relative)
	if clean == "." || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) || filepath.IsAbs(clean) {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	full := filepath.Join(s.cfg.AppsDir, clean)
	file, err := os.Open(full)
	if err != nil {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || info.IsDir() {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	cacheControl := "public, max-age=31536000, immutable"
	if strings.EqualFold(filepath.Ext(info.Name()), ".html") {
		cacheControl = "no-cache"
	}
	w.Header().Set("Cache-Control", cacheControl)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Cross-Origin-Resource-Policy", "cross-origin")
	w.Header().Set("Cross-Origin-Embedder-Policy", "require-corp")
	w.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
	w.Header().Set("Permissions-Policy", "microphone=(self), camera=(self)")
	http.ServeContent(w, r, info.Name(), info.ModTime(), file)
}

func (s *Server) writeCatalogError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, catalog.ErrAppNotFound):
		writeError(w, http.StatusNotFound, "app not found")
	case errors.Is(err, catalog.ErrReleaseNotFound):
		writeError(w, http.StatusNotFound, "app release not found")
	case errors.Is(err, catalog.ErrInvalidApp):
		writeError(w, http.StatusBadRequest, "invalid app release settings")
	default:
		slog.Error("catalog request failed", "error", err)
		writeError(w, http.StatusInternalServerError, "catalog service error")
	}
}

func (s *Server) handleAdminOverview(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	overview, err := s.auth.AdminOverview(r.Context())
	if err != nil {
		slog.Error("admin overview failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load admin overview")
		return
	}
	writeJSON(w, http.StatusOK, overview)
}

func (s *Server) handleAdminInvites(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			limit = parsed
		}
	}
	invites, err := s.auth.ListInvites(r.Context(), limit)
	if err != nil {
		slog.Error("admin invites failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load invites")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"invites": invites})
}

func (s *Server) handleAdminCreateInvite(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	result, err := s.auth.CreateInvite(r.Context(), session.UserID, 7*24*time.Hour)
	if err != nil {
		slog.Error("create invite failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not create invite")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"invite": result.Invite,
		"token":  result.Token,
		"url":    s.cfg.PublicOrigin + "/?invite=" + url.QueryEscape(result.Token),
	})
}

func (s *Server) handleAdminUsers(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	users, err := s.auth.ListUsers(r.Context())
	if err != nil {
		slog.Error("admin users failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load users")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": users})
}

func (s *Server) handleAdminUpdateUser(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Role string `json:"role"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	user, err := s.auth.UpdateUserRole(r.Context(), session.UserID, r.PathValue("id"), req.Role)
	if err != nil {
		s.writeAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (s *Server) handleAdminSuspension(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Suspended bool   `json:"suspended"`
		Reason    string `json:"reason"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	user, err := s.auth.SetUserSuspension(r.Context(), session.UserID, r.PathValue("id"), req.Suspended, req.Reason)
	if err != nil {
		s.writeAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (s *Server) handleAdminBillingExempt(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Exempt bool `json:"exempt"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	user, err := s.auth.SetUserBillingExempt(r.Context(), session.UserID, r.PathValue("id"), req.Exempt)
	if err != nil {
		s.writeAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (s *Server) handleAdminGrace(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req struct {
		Days int `json:"days"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	user, err := s.auth.SetUserGrace(r.Context(), session.UserID, r.PathValue("id"), req.Days)
	if err != nil {
		s.writeAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (s *Server) handleAdminPasswordReset(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	token, email, err := s.auth.CreateSupportPasswordReset(r.Context(), session.UserID, r.PathValue("id"))
	if err != nil {
		s.writeAdminError(w, err)
		return
	}
	link := s.cfg.PublicOrigin + "/reset?token=" + url.QueryEscape(token)
	writeJSON(w, http.StatusOK, map[string]any{"email": email, "url": link})
}

func (s *Server) handleAdminRevokeSessions(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	revoked, err := s.auth.RevokeUserSessions(r.Context(), session.UserID, r.PathValue("id"))
	if err != nil {
		s.writeAdminError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"revoked": revoked})
}

func (s *Server) handleAdminAudit(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			limit = parsed
		}
	}
	events, err := s.auth.ListAudit(r.Context(), limit)
	if err != nil {
		slog.Error("admin audit failed", "error", err)
		writeError(w, http.StatusInternalServerError, "could not load audit events")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": events})
}

func (s *Server) requireSession(w http.ResponseWriter, r *http.Request) (auth.Session, bool) {
	token, ok := s.sessionToken(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "no active session")
		return auth.Session{}, false
	}
	session, err := s.auth.LookupSession(r.Context(), token)
	if err != nil {
		s.clearCookie(w)
		writeError(w, http.StatusUnauthorized, "session is not valid")
		return auth.Session{}, false
	}
	return session, true
}

func (s *Server) requireAccount(w http.ResponseWriter, r *http.Request) (auth.Session, bool) {
	session, ok := s.requireSession(w, r)
	if !ok {
		return auth.Session{}, false
	}
	if session.Mode != "account" || session.UserID == "" {
		writeError(w, http.StatusForbidden, "account session required")
		return auth.Session{}, false
	}
	return session, true
}

func (s *Server) requireAdmin(w http.ResponseWriter, r *http.Request) (auth.Session, bool) {
	session, ok := s.requireSession(w, r)
	if !ok {
		return auth.Session{}, false
	}
	if session.Role != "admin" {
		writeError(w, http.StatusForbidden, "admin access required")
		return auth.Session{}, false
	}
	return session, true
}

func (s *Server) writeAdminError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, auth.ErrUserNotFound):
		writeError(w, http.StatusNotFound, "user not found")
	case errors.Is(err, auth.ErrInvalidRole):
		writeError(w, http.StatusBadRequest, "role must be admin or member")
	case errors.Is(err, auth.ErrLastAdmin):
		writeError(w, http.StatusConflict, "cannot remove the last admin")
	case errors.Is(err, auth.ErrSelfDemote):
		writeError(w, http.StatusConflict, "cannot demote your own admin account")
	case errors.Is(err, auth.ErrSelfSuspend):
		writeError(w, http.StatusConflict, "cannot suspend your own admin account")
	case errors.Is(err, auth.ErrInvalidGrace):
		writeError(w, http.StatusBadRequest, "grace period must be between 0 and 365 days")
	default:
		slog.Error("admin request failed", "error", err)
		writeError(w, http.StatusInternalServerError, "admin service error")
	}
}

func (s *Server) writeAuthError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, auth.ErrInvalidCredentials):
		writeError(w, http.StatusUnauthorized, "invalid email or password")
	case errors.Is(err, auth.ErrEmailTaken):
		writeError(w, http.StatusConflict, "email is already registered")
	case errors.Is(err, auth.ErrInvalidEmail):
		writeError(w, http.StatusBadRequest, "enter a valid email address")
	case errors.Is(err, auth.ErrWeakPassword):
		writeError(w, http.StatusBadRequest, "password must be at least 8 characters")
	case errors.Is(err, auth.ErrInviteInvalid):
		writeError(w, http.StatusBadRequest, "this invitation is invalid, expired, or already used")
	case errors.Is(err, auth.ErrGuestDailyLimit):
		writeError(w, http.StatusTooManyRequests, "guest access is used up for today; try again tomorrow")
	case errors.Is(err, auth.ErrGuestRenewal):
		writeError(w, http.StatusGone, "guest sessions cannot be renewed")
	case errors.Is(err, auth.ErrSubscription):
		writeError(w, http.StatusPaymentRequired, "an active $15/month subscription is required")
	case errors.Is(err, auth.ErrAccountSuspended):
		writeError(w, http.StatusForbidden, "this account is suspended; contact support")
	case errors.Is(err, auth.ErrTokenInvalid):
		writeError(w, http.StatusBadRequest, "this link is invalid, expired, or already used")
	case errors.Is(err, auth.ErrSessionNotFound):
		writeError(w, http.StatusUnauthorized, "session is not valid")
	case errors.Is(err, auth.ErrPasswordBusy):
		w.Header().Set("Retry-After", "1")
		writeError(w, http.StatusServiceUnavailable, "password service is busy; retry shortly")
	default:
		slog.Error("auth request failed", "error", err)
		writeError(w, http.StatusInternalServerError, "authentication service error")
	}
}

func formatOptionalTime(value *time.Time) string {
	if value == nil {
		return ""
	}
	return value.UTC().Format(time.RFC3339)
}

func (s *Server) handlePremiumTrialSeen(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAccount(w, r)
	if !ok {
		return
	}
	seenAt, err := s.auth.MarkPremiumTrialNoticeSeen(r.Context(), session.UserID)
	if err != nil {
		s.writeAuthError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"seenAt": seenAt.UTC().Format(time.RFC3339)})
}

func (s *Server) writeSession(w http.ResponseWriter, status int, session auth.Session) {
	clockFormat := session.ClockFormat
	if clockFormat != "24h" {
		clockFormat = "12h"
	}
	writeJSON(w, status, SessionResponse{
		User:                   User{ID: session.UserID, Name: session.Name, Role: session.Role, Email: session.Email},
		Mode:                   session.Mode,
		SubscriptionStatus:     session.SubscriptionStatus,
		Premium:                session.Premium,
		DesktopMode:            session.DesktopMode,
		DesktopGap:             session.DesktopGap,
		Accent:                 session.Accent,
		UIScale:                session.UIScale,
		ClockFormat:            clockFormat,
		OnboardingCompleted:    session.OnboardingCompleted,
		BillingExempt:          session.BillingExempt,
		EmailVerified:          session.EmailVerified,
		PremiumTrialEndsAt:     formatOptionalTime(session.PremiumTrialEndsAt),
		PremiumTrialNoticeSeen: session.PremiumTrialNoticeSeen,
		ExpiresAt:              session.ExpiresAt.UTC().Format(time.RFC3339),
		ServerNow:              s.now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) setSessionCookie(w http.ResponseWriter, token string, session auth.Session) {
	maxAge := int(time.Until(session.ExpiresAt).Seconds())
	if maxAge < 1 {
		maxAge = 1
	}
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   s.cfg.SecureCookies,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   maxAge,
		Expires:  session.ExpiresAt,
	})
}

func (s *Server) clearCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   s.cfg.SecureCookies,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0),
	})
}

func (s *Server) sessionToken(r *http.Request) (string, bool) {
	cookie, err := r.Cookie(CookieName)
	if err != nil || cookie.Value == "" {
		return "", false
	}
	return cookie.Value, true
}

func (s *Server) clientIP(r *http.Request) string {
	if s.cfg.TrustProxy {
		if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
			return strings.TrimSpace(strings.Split(forwarded, ",")[0])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil {
		return host
	}
	return r.RemoteAddr
}

func (s *Server) withHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

func (s *Server) withCSRF(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			next.ServeHTTP(w, r)
			return
		}
		if origin := r.Header.Get("Origin"); origin != "" && !s.originAllowed(origin) {
			writeError(w, http.StatusForbidden, "origin is not allowed")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) originAllowed(origin string) bool {
	if origin == "" {
		return false
	}
	if s.cfg.AppOrigin != "" && origin == s.cfg.AppOrigin {
		return true
	}
	for _, allowed := range s.cfg.AllowedOrigins {
		if allowed == origin {
			return true
		}
	}
	return false
}

func (s *Server) withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/v1/connect/") {
			next.ServeHTTP(w, r)
			return
		}
		origin := r.Header.Get("Origin")
		if origin != "" && s.originAllowed(origin) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Last-Event-ID")
			w.Header().Set("Access-Control-Max-Age", "600")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(status int) {
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}

func (w *statusWriter) Write(body []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	return w.ResponseWriter.Write(body)
}

func (w *statusWriter) Flush() {
	if flusher, ok := w.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (w *statusWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

func (s *Server) withLogging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		requestID := strings.TrimSpace(r.Header.Get("X-Request-ID"))
		if len(requestID) == 0 || len(requestID) > 64 {
			random := make([]byte, 8)
			if _, err := rand.Read(random); err == nil {
				requestID = hex.EncodeToString(random)
			} else {
				requestID = strconv.FormatInt(start.UnixNano(), 36)
			}
		}
		w.Header().Set("X-Request-ID", requestID)
		recorder := &statusWriter{ResponseWriter: w}
		next.ServeHTTP(recorder, r)
		slog.Info("request",
			"request_id", requestID,
			"method", r.Method,
			"path", r.URL.Path,
			"status", recorder.status,
			"duration", time.Since(start).Round(time.Millisecond).String(),
		)
	})
}

func decodeJSON(w http.ResponseWriter, r *http.Request, destination any) bool {
	return decodeJSONLimit(w, r, destination, 8192)
}

func decodeJSONLimit(w http.ResponseWriter, r *http.Request, destination any, limit int64) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit)).Decode(destination); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}
