# SpectrumDesktop Feedback

## Purpose

Feedback gives every signed-in account a direct path to report a bug or suggest a change. Reports are stored in Postgres and appear in the Admin console. The first release is text-only and uses the existing shell and Admin surface; it does not add a catalog app, public support portal, email notifications, or file attachments.

## User flow

- A `feedback / report a bug` item sits in the account menu beside lock desktop, reset layout, and sign out.
- It opens a shell dialog with two sections: `send feedback` and `my reports`.
- The form supports `bug` and `suggestion` reports, a title, and details.
- The form can attach the current app name/version, active workspace, shell release, browser user agent, viewport, and browser capability flags (`WebUSB`, `WebSerial`, `WebGPU`, `WebAssembly`, `SharedArrayBuffer`, cross-origin isolation, secure context). The user can turn this off.
- Submitting creates a report and moves the dialog to the report history.
- The reporter sees the current status and any admin public reply. Internal notes are never returned to reporters.

## Admin flow

- The Admin app has a `feedback` section with status and kind filters.
- New reports raise the normal shell notification badge and add an item to the notification panel.
- The item opens Admin directly on the feedback section. If Admin is not mounted yet, the selected section is handed off through session storage; an already-mounted Admin app receives a `forge:admin-section` event.
- Admins can set status and priority, write an internal note, and write one public reply.
- Saving a report writes `admin.feedback.update` to the audit log.
- The notification count is based on reports whose status is still `new`; triaging, resolving, or closing reports clears the count.

Statuses:

- `new` - submitted, not reviewed
- `triaged` - reviewed and categorized
- `planned` - accepted for future work
- `resolved` - addressed
- `closed` - closed without further work

Priorities: `low`, `normal`, `high`.

## Data model

Migration `0025_feedback.sql` creates `feedback_reports`:

- `id`, `reporter_id`
- `kind`, `title`, `details`
- `status`, `priority`
- `app_id`, `app_version`, `workspace`, `release_version`
- `user_agent`, `viewport`, `context` JSONB (including browser capability flags)
- `admin_reply`, `admin_reply_at`, `admin_reply_by`
- `internal_note`
- `created_at`, `updated_at`

Indexes cover admin queue order and a reporter's own history. Deleting a user cascades their reports. The shell stores only the current app and release context supplied by the client; it does not collect IP addresses or screenshots.

## API

Account routes require an account session:

- `POST /api/v1/account/feedback`
- `GET /api/v1/account/feedback?limit=20`

Admin routes require `role = admin`:

- `GET /api/v1/admin/feedback?status=&kind=&limit=100`
- `GET /api/v1/admin/feedback/summary`
- `PATCH /api/v1/admin/feedback/{id}`

The Go `feedback` service owns validation, ownership filtering, rate limiting, status/priority transitions, and audit writes. Text fields are trimmed, control characters are removed, and lengths are capped server-side.

## Rate limiting and abuse

- Report creation is limited to 5 reports per account per 24 hours through the shared Postgres `rate_limits` table.
- Only signed-in account sessions can submit; signed-out users continue to use the configured support/reply-to email.
- The first release has no upload surface.
- Report text is rendered as text nodes, not HTML or Markdown.
- Admins can see reporter name/email for follow-up; reporters cannot see internal notes or other reporters' reports.

## Testing

- Go integration coverage: create/list ownership, admin filtering, status/reply/note updates, audit event, summary counts, browser-context persistence, validation, and rate limiting.
- HTTP coverage: account/admin authorization, create response, and summary.
- Playwright coverage: submit from the account menu, browser capability context, admin notification badge, Admin feedback deep link, status/reply save, and reporter history.
- Run the full Playwright suite only at a deploy gate.
