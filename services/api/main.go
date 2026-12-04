package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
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
	"forgedesktop/api/internal/httpapi"
	"forgedesktop/api/internal/mailer"
	"forgedesktop/api/internal/patreon"
	"forgedesktop/api/internal/ratelimit"
	"forgedesktop/api/internal/signallibrary"
	"forgedesktop/api/internal/store"
	"forgedesktop/api/internal/trials"

	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	cfg, err := config.Load()
	if err != nil {
		slog.Error("load config", "error", err)
		os.Exit(1)
	}

	startupCtx, startupCancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer startupCancel()

	pool, err := store.Open(startupCtx, cfg.DatabaseURL)
	if err != nil {
		slog.Error("connect to database", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	if err := store.Migrate(startupCtx, pool); err != nil {
		slog.Error("run database migrations", "error", err)
		os.Exit(1)
	}

	auth.ConfigureArgonConcurrency(cfg.ArgonConcurrency)
	authService := auth.New(pool, cfg.SessionSecret)
	authService.SetPremiumTrialDays(cfg.PremiumTrialDays, cfg.PremiumTrialExcludeDomains, cfg.PremiumTrialExcludePrefixes)
	if cfg.PremiumTrialDays > 0 {
		slog.Warn("premium trial enabled", "days", cfg.PremiumTrialDays, "scope", "member accounts without existing premium")
	}
	changelogService := changelog.New(pool)
	catalogService := catalog.New(pool, cfg.AppsDir, cfg.AppOrigin)
	catalogService.SetChangelog(changelogService)
	desktopService := desktop.New(pool)
	billingService := billing.New(pool, cfg.SessionSecret, cfg.PublicOrigin)
	mailerService := mailer.New(pool, cfg.SessionSecret)
	patreonService := patreon.New(pool, cfg.SessionSecret, cfg.PublicOrigin)
	connectService := connect.New(pool, cfg.MediaDir)
	feedbackService := feedback.New(pool)
	appSettingsService := appsettings.New(pool)
	customizationService := customization.New(pool, cfg.MediaDir)
	signalLibraryService := signallibrary.New(pool)
	eventLogService := eventlog.New(pool)
	activityService := activity.New(pool)
	if cfg.BootstrapAdminEmail != "" {
		found, err := authService.EnsureAdmin(startupCtx, cfg.BootstrapAdminEmail)
		switch {
		case err != nil:
			slog.Warn("bootstrap admin check failed", "error", err)
		case !found:
			slog.Warn("bootstrap admin email was not found", "email", cfg.BootstrapAdminEmail)
		default:
			slog.Info("bootstrap admin ensured", "email", cfg.BootstrapAdminEmail)
		}
	}
	apiServer := httpapi.New(cfg, authService, catalogService, desktopService, billingService, mailerService)
	apiServer.SetTrialService(trials.New(pool))
	apiServer.SetConnectService(connectService)
	apiServer.SetChangelogService(changelogService)
	apiServer.SetFeedbackService(feedbackService)
	apiServer.SetAppSettingsService(appSettingsService)
	apiServer.SetCustomizationService(customizationService)
	apiServer.SetSignalLibraryService(signalLibraryService)
	apiServer.SetEventLogService(eventLogService)
	apiServer.SetActivityService(activityService)
	apiServer.SetPatreonService(patreonService)
	apiServer.SetRateLimiters(
		ratelimit.NewDatabase(pool, "login", 30, time.Minute),
		ratelimit.NewDatabase(pool, "signup", 20, time.Hour),
		ratelimit.NewDatabase(pool, "reset", 10, time.Hour),
	)
	server := &http.Server{
		Addr:              cfg.Addr,
		Handler:           apiServer.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	cleanupCtx, cleanupCancel := context.WithCancel(context.Background())
	defer cleanupCancel()
	go cleanupSessions(cleanupCtx, authService)
	go cleanupRateLimits(cleanupCtx, pool)
	go cleanupActivity(cleanupCtx, activityService)
	go cleanupEventLog(cleanupCtx, eventLogService)
	go billingService.StartReconciliation(cleanupCtx)
	connectService.Start(cleanupCtx)

	errCh := make(chan error, 1)
	go func() {
		slog.Info("forge api listening", "addr", cfg.Addr)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)

	select {
	case err := <-errCh:
		slog.Error("server failed", "error", err)
		os.Exit(1)
	case sig := <-stop:
		slog.Info("shutting down", "signal", sig.String())
	}

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer shutdownCancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		slog.Error("graceful shutdown failed", "error", err)
		os.Exit(1)
	}
}

func cleanupRateLimits(ctx context.Context, pool *pgxpool.Pool) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if _, err := pool.Exec(ctx, `DELETE FROM rate_limits WHERE window_start < now() - interval '2 days'`); err != nil {
				slog.Warn("rate limit cleanup failed", "error", err)
			}
		}
	}
}

func cleanupActivity(ctx context.Context, service *activity.Service) {
	sweep := time.NewTicker(time.Minute)
	cleanup := time.NewTicker(6 * time.Hour)
	defer sweep.Stop()
	defer cleanup.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-sweep.C:
			if err := service.Sweep(ctx); err != nil {
				slog.Warn("activity sweep failed", "error", err)
			}
		case <-cleanup.C:
			if err := service.Cleanup(ctx); err != nil {
				slog.Warn("activity cleanup failed", "error", err)
			}
		}
	}
}

func cleanupEventLog(ctx context.Context, service *eventlog.Service) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := service.Cleanup(ctx); err != nil {
				slog.Warn("event log cleanup failed", "error", err)
			}
		}
	}
}

func cleanupSessions(ctx context.Context, authService *auth.Service) {
	ticker := time.NewTicker(10 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := authService.DeleteExpired(ctx); err != nil {
				slog.Warn("expired session cleanup failed", "error", err)
			}
		}
	}
}
