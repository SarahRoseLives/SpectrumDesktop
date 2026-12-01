# Spectrum Activity and Task Manager

Task Manager is a built-in app for account activity and admin fleet visibility. It
shows what the current desktop is running and, for admins, what signed-in users
are running now and how the platform is used over time.

## Scope

Tracked:

- App IDs, window IDs, workspace numbers, open/close times, focused time.
- Browser client presence, visibility, coarse device class, and auth session.
- Daily user activity and per-app daily aggregates.

Not tracked:

- Window titles, file names, frequencies, IQ, chat/message content, keystrokes,
  page URLs, or application content.

There is no customer opt-out. The privacy policy contains the notice. Admin
access is restricted to the admin role and individual-user detail access should
be audited before broad launch.

## Presence

The shell creates a random client ID per tab in `sessionStorage` and sends a
heartbeat every 30 seconds, on visibility changes, and on `pagehide` via
`sendBeacon`.

Heartbeat payload:

```json
{
  "clientId": "uuid",
  "visibility": "visible",
  "workspace": 2,
  "activeAppId": "spectrum-sdr",
  "activeWindowId": "win-...",
  "apps": [{ "windowId": "win-...", "appId": "spectrum-sdr", "workspace": 2 }]
}
```

The server binds the user and auth session from the cookie. It upserts
`activity_presence`, opens/closes `activity_app_sessions`, and updates daily
rollups transactionally. Heartbeats are capped at 20 per user per minute.

Online means the last heartbeat is within 90 seconds. Sweeps close open app
sessions whose last heartbeat is older than two minutes and remove stale
presence. Raw app sessions are retained for 90 days; daily aggregates for one
year.

## Data model

- `activity_presence`: one row per `(session_id, client_id)`.
- `activity_app_sessions`: one row per open window; closed rows retain history.
- `activity_user_daily`: user/day first and last seen, active seconds, launches,
  and a premium snapshot.
- `activity_app_daily`: user/day/app launches, open seconds, focused seconds.

## API

Customer:

- `POST /api/v1/account/activity/heartbeat`
- `GET /api/v1/account/activity`

Admin:

- `GET /api/v1/admin/activity/overview`
- `GET /api/v1/admin/activity/users?online=1&limit=100`
- `GET /api/v1/admin/activity/users/{id}`
- `GET /api/v1/admin/activity/analytics?days=30`

All customer results are scoped to the authenticated user. Every admin route
uses the existing admin guard.

## Task Manager UI

- **This session**: current workspace, active app, open apps, durations, today's
  usage, recent app usage, and account clients.
- **Fleet** (admin): online now, active today/7d, returning users, app hours,
  average app session, current app distribution, online-user table, and per-user
  detail.
- **Analytics** (admin): dynamic insight cards, app adoption, launches vs average
  session, premium/free returning rates, and device cohorts with skew indexes.
  Examples of discoverable patterns include high Spectrum SDR adoption, high
  MeshCore trial counts, long Spectrum TV sessions despite fewer launches,
  Chromebook-specific app skew, and premium retention versus free.

## Definitions

- **Online**: heartbeat within 90 seconds.
- **Active time**: visible heartbeats, capped per heartbeat interval.
- **Returning**: active on more than one distinct day in the selected period.
- **Adoption**: distinct users who opened an app divided by active users in the
  period.
- **Device index**: app share within a device cohort divided by overall app
  share. `2.0×` means the cohort uses the app at twice the overall rate.

## Tests

- `pnpm test:e2e apps/web/e2e/activity.spec.ts`
- Admin overview integration is covered by `apps/web/e2e/admin.spec.ts`.
- Full-suite release gate only.
