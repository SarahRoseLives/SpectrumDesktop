# SpectrumDesktop Feedback

## Purpose

Feedback gives every signed-in account a direct path to report a bug or suggest a change. Reports are stored in Postgres and appear in the Admin console. Reports are threaded conversations: the reporter and admins can exchange messages until the report is closed. The surface is text-only and uses the existing shell and Admin app; it does not add a catalog app, public support portal, email notifications, or file attachments.

## User flow

- A `feedback / report a bug` item sits in the account menu beside lock desktop, reset layout, and sign out.
- It opens a shell dialog with two sections: `send feedback` and `my reports`.
- The form supports `bug` and `suggestion` reports, a title, and details.
- The form can attach the current app name/version, active workspace, shell release, browser user agent, viewport, and browser capability flags (`WebUSB`, `WebSerial`, `WebGPU`, `WebAssembly`, `SharedArrayBuffer`, cross-origin isolation, secure context). The user can turn this off.
- Submitting creates a report and moves the dialog to the report history.
- Each report card shows the original details, the conversation thread, and a reply composer. The reporter can reply repeatedly while the report is not closed.
- The reporter sees `admin` and `you` messages, the current status, and priority. Internal notes are never returned to reporters.
- Closed reports hide the reply composer and reject new messages.

## Admin flow

- The Admin app has a `feedback` section with status/kind filters and a `needs reply` filter.
- New reports and reporter replies raise the normal shell notification badge and the Admin notification panel opens the feedback inbox directly. The account menu keeps only the reporter-facing `feedback / report a bug` item.
- The notification/account-menu action opens Admin directly on the feedback section. If Admin is not mounted yet, the selected section is handed off through session storage; an already-mounted Admin app receives a `forge:admin-section` event.
- Each report shows the reporter details, conversation thread, status/priority controls, internal note, and reply composer.
- An admin reply appends a message and moves a `new` report to `triaged`. A reporter reply to a `resolved` report moves it back to `triaged`.
- Admins can close a report; closed reports reject messages from both sides. Changing the status back to an open state re-enables replies.
- Saving report metadata writes `admin.feedback.update`; admin messages write `admin.feedback.message` to the audit log.
- The notification count includes new reports and open reports whose latest message is from the reporter.

Statuses:

- `new` - submitted, not reviewed
- `triaged` - reviewed and categorized
- `planned` - accepted for future work
- `resolved` - addressed
- `closed` - closed without further work

Priorities: `low`, `normal`, `high`.

## Data model

Migration `0025_feedback.sql` creates `feedback_reports`; migration `0032_feedback_threads.sql` adds the conversation thread:

- `feedback_reports`: `id`, `reporter_id`, `kind`, `title`, `details`, `status`, `priority`, `app_id`, `app_version`, `workspace`, `release_version`, `user_agent`, `viewport`, `context`, `internal_note`, `last_message_at`, `last_message_role`, `created_at`, `updated_at`.
- `feedback_messages`: `id`, `report_id`, `author_id`, `author_role` (`reporter`/`admin`), `body`, `created_at`.
- Legacy `admin_reply` columns remain for compatibility and are backfilled into `feedback_messages`; new replies use the thread table.
- Indexes cover admin queue order, a reporter's own history, and message order. Deleting a user cascades their reports and messages.

The shell stores only the current app and release context supplied by the client; it does not collect IP addresses or screenshots.

## API

Account routes require an account session:

- `POST /api/v1/account/feedback`
- `GET /api/v1/account/feedback?limit=20`
- `POST /api/v1/account/feedback/{id}/messages`

Admin routes require `role = admin`:

- `GET /api/v1/admin/feedback?status=&kind=&limit=100`
- `GET /api/v1/admin/feedback/summary`
- `PATCH /api/v1/admin/feedback/{id}`
- `POST /api/v1/admin/feedback/{id}/messages`

List responses include each report's messages. The summary includes `newCount`, `openCount`, `awaitingAdmin`, `attentionCount`, and `latestAt`. The Go `feedback` service owns validation, ownership filtering, closed-report rejection, rate limiting, status/priority transitions, and audit writes. Text fields are trimmed, control characters are removed, and lengths are capped server-side.

## Rate limiting and abuse

- Report creation is limited to 5 reports per account per 24 hours through the shared Postgres `rate_limits` table.
- Reporter messages are limited to 60 per account per hour. Admins are not rate-limited by the reporter bucket.
- Only signed-in account sessions can submit or reply; signed-out users continue to use the configured support/reply-to email.
- Reporters can only read and reply to their own reports. Closed reports reject messages from both reporters and admins.
- The first release has no upload surface.
- Report text is rendered as text nodes, not HTML or Markdown.
- Admins can see reporter name/email for follow-up; reporters cannot see internal notes or other reporters' reports.

## Testing

- Go integration coverage: create/list ownership, admin filtering, status/note updates, threaded admin/reporter messages, closed-report rejection, audit events, summary counts, browser-context persistence, validation, and rate limiting.
- HTTP coverage: account/admin authorization, create response, account/admin message responses, and summary.
- Playwright coverage: submit from the account menu, browser capability context, admin notification badge, notification-panel feedback inbox deep link, threaded admin/reporter replies, needs-reply state, closing a report, and reporter history.
- Run the full Playwright suite only at a deploy gate.
