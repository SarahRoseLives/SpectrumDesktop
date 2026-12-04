package feedback

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"forgedesktop/api/internal/store"
)

func TestFeedbackLifecycle(t *testing.T) {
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

	email := "feedback-test-" + time.Now().Format("20060102150405.000000000") + "@forge.local"
	otherEmail := "feedback-test-other-" + time.Now().Format("20060102150405.000000000") + "@forge.local"
	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email LIKE 'feedback-test-%@forge.local'`)
		_, _ = pool.Exec(context.Background(), `DELETE FROM rate_limits WHERE bucket LIKE 'feedback.create:%'`)
	}()
	var userID, otherID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash) VALUES ($1, 'Feedback Tester', 'x')
		RETURNING id::text
	`, email).Scan(&userID); err != nil {
		t.Fatalf("create user: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (email, name, password_hash) VALUES ($1, 'Other Tester', 'x')
		RETURNING id::text
	`, otherEmail).Scan(&otherID); err != nil {
		t.Fatalf("create other user: %v", err)
	}

	service := New(pool)
	report, err := service.Create(ctx, userID, CreateInput{
		Kind:    "bug",
		Title:   "The waterfall stops",
		Details: "The waterfall freezes after about a minute on the RTL-SDR source.",
		Context: Context{
			AppID:          "spectrum-sdr",
			AppName:        "Spectrum SDR",
			AppVersion:     "0.6.3",
			Workspace:      2,
			ReleaseVersion: "test-release",
			UserAgent:      "test-browser",
			Viewport:       "1280x800",
			WebUSB:         true,
			WebSerial:      true,
			WebAssembly:    true,
			SecureContext:  true,
		},
	})
	if err != nil {
		t.Fatalf("create feedback: %v", err)
	}
	if report.ID == "" || report.Status != "new" || report.Priority != "normal" {
		t.Fatalf("unexpected report: %+v", report)
	}
	if report.Context.AppName != "Spectrum SDR" || report.Context.Workspace != 2 {
		t.Fatalf("context was not saved: %+v", report.Context)
	}
	if !report.Context.WebUSB || !report.Context.WebSerial || !report.Context.WebAssembly || !report.Context.SecureContext {
		t.Fatalf("browser capabilities were not saved: %+v", report.Context)
	}

	mine, err := service.ListForUser(ctx, userID, 10)
	if err != nil {
		t.Fatalf("list my feedback: %v", err)
	}
	if len(mine) != 1 || mine[0].ID != report.ID {
		t.Fatalf("unexpected account reports: %+v", mine)
	}
	other, err := service.ListForUser(ctx, otherID, 10)
	if err != nil {
		t.Fatalf("list other feedback: %v", err)
	}
	if len(other) != 0 {
		t.Fatalf("other account saw feedback: %+v", other)
	}

	adminReports, err := service.ListAdmin(ctx, "new", "bug", 10)
	if err != nil {
		t.Fatalf("list admin feedback: %v", err)
	}
	var foundAdmin bool
	for _, candidate := range adminReports {
		if candidate.ID == report.ID && candidate.ReporterEmail == email {
			foundAdmin = true
		}
	}
	if !foundAdmin {
		t.Fatalf("admin report missing from list: %+v", adminReports)
	}

	updated, err := service.UpdateAdmin(ctx, userID, report.ID, UpdateInput{
		Status:       stringPtr("triaged"),
		Priority:     stringPtr("high"),
		InternalNote: stringPtr("Check the FFT worker teardown."),
	})
	if err != nil {
		t.Fatalf("update feedback: %v", err)
	}
	if updated.Status != "triaged" || updated.Priority != "high" {
		t.Fatalf("unexpected updated report: %+v", updated)
	}
	if updated.InternalNote != "Check the FFT worker teardown." {
		t.Fatalf("internal note not saved: %+v", updated)
	}

	adminMessage, err := service.AddAdminMessage(ctx, userID, report.ID, "Thanks, this is reproducible.")
	if err != nil {
		t.Fatalf("add admin message: %v", err)
	}
	if adminMessage.AuthorRole != "admin" || adminMessage.Body == "" {
		t.Fatalf("unexpected admin message: %+v", adminMessage)
	}
	reporterMessage, err := service.AddReporterMessage(ctx, userID, report.ID, "It still happens after a restart.")
	if err != nil {
		t.Fatalf("add reporter message: %v", err)
	}
	if reporterMessage.AuthorRole != "reporter" {
		t.Fatalf("unexpected reporter message: %+v", reporterMessage)
	}

	mine, err = service.ListForUser(ctx, userID, 10)
	if err != nil {
		t.Fatalf("reload my feedback: %v", err)
	}
	if mine[0].Status != "triaged" || len(mine[0].Messages) != 2 {
		t.Fatalf("thread not visible: %+v", mine[0])
	}
	if mine[0].LastMessageRole != "reporter" {
		t.Fatalf("last message role not saved: %+v", mine[0])
	}

	var audited, messaged int
	if err := pool.QueryRow(ctx, `
		SELECT count(*) FILTER (WHERE action = 'admin.feedback.update'),
		       count(*) FILTER (WHERE action = 'admin.feedback.message')
		FROM audit_log WHERE subject = $1
	`, report.ID).Scan(&audited, &messaged); err != nil {
		t.Fatalf("count audit: %v", err)
	}
	if audited != 1 || messaged != 1 {
		t.Fatalf("unexpected feedback audit events: update=%d message=%d", audited, messaged)
	}

	summary, err := service.Summary(ctx)
	if err != nil {
		t.Fatalf("summary: %v", err)
	}
	if summary.NewCount != 0 || summary.OpenCount != 1 || summary.AwaitingAdmin != 1 {
		t.Fatalf("unexpected summary: %+v", summary)
	}

	if _, err := service.UpdateAdmin(ctx, userID, report.ID, UpdateInput{
		Status: stringPtr("closed"),
	}); err != nil {
		t.Fatalf("close feedback: %v", err)
	}
	if _, err := service.AddReporterMessage(ctx, userID, report.ID, "One more note."); !errors.Is(err, ErrClosed) {
		t.Fatalf("expected closed report to reject messages, got %v", err)
	}
	if _, err := service.AddAdminMessage(ctx, userID, report.ID, "One more admin note."); !errors.Is(err, ErrClosed) {
		t.Fatalf("expected closed report to reject admin messages, got %v", err)
	}

	for i := 0; i < 4; i++ {
		if _, err := service.Create(ctx, userID, CreateInput{
			Kind:    "suggestion",
			Title:   "A useful suggestion",
			Details: "Please add a little more detail to this test suggestion.",
		}); err != nil {
			t.Fatalf("create feedback %d: %v", i, err)
		}
	}
	if _, err := service.Create(ctx, userID, CreateInput{
		Kind:    "suggestion",
		Title:   "Another useful suggestion",
		Details: "This report should be blocked by the shared feedback rate limit.",
	}); !errors.Is(err, ErrRateLimited) {
		t.Fatalf("expected rate limit, got %v", err)
	}
	if _, err := service.Create(ctx, userID, CreateInput{
		Kind:    "invalid",
		Title:   "Invalid kind",
		Details: "This should not be accepted by the feedback service.",
	}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("expected invalid kind, got %v", err)
	}
}

func stringPtr(value string) *string {
	return &value
}
