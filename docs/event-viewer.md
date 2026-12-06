# Event Viewer

Event Viewer is the account-scoped history for decoded radio events across
SpectrumDesktop decoder apps. It is a Windows Event Viewer-like catalog app:
sources on the left, a filterable event table in the center, and structured data
plus raw details on the right.

## Status

Implemented locally as `event-viewer@0.1.0` and published to the local catalog as
an admin/all test candidate. The Go service, shell bridge, app, and decoder
adapters are in the working tree. It has not been promoted or deployed to
production.

## Scope

- Server-backed event history in Postgres, private to the signed-in account.
- Free retention: 30 days and 100,000 events.
- Premium retention: 90 days and 300,000 events. Oldest events are evicted first.
- Free users see a Premium hint in Event Viewer; it opens the Spectrum Premium
  app. The Premium app lists the extended 90-day/300,000-event history as a
  benefit.
- Browser/source filters: decoder app, level, time range, and text search.
- Event detail: observed/received timestamps, source app/version, event type,
  level, frequency, channel, protocol, JSON data, and raw text.
- Live refresh while the app is visible; load older pages with a cursor.
- Clear the account's entire history with an in-app confirmation.
- Save a selected event to Signal Library through the standard shell-owned
  save dialog. The saved entry keeps the original decoder as its source app;
  event metadata includes the event ID and original type.
- Automatic capture from approved first-party decoder apps.

Deferred: export, per-app recording toggles, admin access to another account's
events, attachments, IQ/audio, and automatic retention beyond the 90-day Premium
window.

## Architecture

```text
Decoder app iframe
  forge:eventlog:append (batched)
        ↓ MessagePort
Shell DynamicApp
        ↓ same-origin session API
Go eventlog service
        ↓
event_log_events (Postgres)

Event Viewer app iframe
  forge:eventlog:list / get / clear
        ↓ shell bridge
Go eventlog service

Event Viewer app iframe
  forge:eventlog:save
        ↓ shell fetches the account-owned event and opens the library dialog
Signal Library (source app = original decoder)
```

The shell binds `sourceAppId` and `sourceAppVersion`; an app cannot select another
catalog app identity. Decoder apps receive only `eventlog.write`. Event Viewer
receives `eventlog` and `library`. Event Viewer and source apps never receive
database or API credentials.

## Data model

Migration `0031_event_log` creates `event_log_events`:

| Field | Notes |
| --- | --- |
| `id` | UUID primary key |
| `user_id` | account owner; cascades on account deletion |
| `schema_version` | versioned event envelope, currently `1` |
| `source_app_id` / `source_app_version` | shell-bound source identity |
| `event_type` | app-defined dotted type, e.g. `pocsag.page` |
| `level` | `info`, `warning`, or `error` |
| `observed_at` | decoder timestamp |
| `received_at` | server timestamp; used for retention and ordering |
| `frequency_hz` / `center_hz` | optional positive integers |
| `channel` / `protocol` | free-form labels |
| `summary` | short display text, up to 500 characters |
| `data` | JSON object, up to 8 KiB |
| `raw` | optional text, up to 4 KiB |

Indexes cover account/time ordering, account/source queries, and account/level
queries. The event log is private; there is no public, Connect, or admin content
surface.

## Entry points and quick save

- Decoder windows with `eventlog.write` expose a titlebar history button that opens Event Viewer. The account menu also has an Event history item.
- Event Viewer detail has `[ quick save ]` for a one-click Signal Library entry with prefilled summary, frequency, protocol, source app, and event metadata. The full `[ save to signal library ]` dialog remains available for editing title, notes, and tags.
- Quick save uses the same free/Premium library quota and preserves the original decoder source.

## Retention and caps

- Retention uses `received_at`, not client `observed_at`.
- The current plan is applied on every list/get request and in the hourly cleanup
  job. A Premium downgrade immediately hides events older than 30 days; cleanup
  later deletes them.
- A free-to-Premium upgrade cannot restore events that were already deleted.
- Batch insert counts the current rows under a per-user advisory lock and evicts
  the oldest rows when the new batch would exceed the current cap.
- Cleanup deletes expired rows and trims over-cap rows oldest-first.
- Events are retained until account deletion or the user clears the log, subject
  to the retention window.

## API

All routes require an account session.

- `POST /api/v1/account/event-log` with `{ "events": [...] }`, max 50 events.
- `GET /api/v1/account/event-log?q=&appId=&level=&from=&to=&before=&limit=`
- `GET /api/v1/account/event-log/{id}`
- `DELETE /api/v1/account/event-log`

The list response contains `events`, `sources`, `total`, `retentionDays`, and
`cap`. Appends are rate-limited per account (120 requests per minute). The API
rejects malformed sizes, levels, timestamps, and non-existent source apps.

## Shell protocol

Capability names:

- `eventlog.write` — decoder apps may append events.
- `eventlog` — Event Viewer may list, inspect, clear, and prepare events for
  Signal Library.
- `library` — Event Viewer may use the shared Signal Library save dialog.

Messages:

- `forge:eventlog:append` → `forge:eventlog:appended`
- `forge:eventlog:list` → `forge:eventlog:state`
- `forge:eventlog:get` → `forge:eventlog:detail`
- `forge:eventlog:clear` → `forge:eventlog:cleared`
- `forge:eventlog:save` → shell fetches the event and opens the Signal Library
  save dialog; the app receives `forge:library:saved`,
  `forge:library:cancelled`, or `forge:library:error`
- `forge:eventlog:error`

The shared app helper batches up to 20 events or 500 ms, caps its local queue at
200 events, and drops oldest events rather than blocking the decoder. Apps do not
retry aggressively; the UI keeps working if history is unavailable.

Saving an event requires a positive frequency. The shell uses the event's
original `sourceAppId`/`sourceAppVersion` for the Signal Library entry and stores
the event ID, type, source name, channel, protocol, raw text, and data in the
entry metadata. The Event Viewer does not receive library credentials.

## Decoder adapters

| Source | Event types |
| --- | --- |
| POCSAG | `pocsag.page` |
| Spectrum ADSB | `adsb.aircraft` |
| ACARS | `acars.message` |
| ISM | `ism.frame` |
| MeshCore | `meshcore.packet` |
| Trunking | `trunking.grant`, `trunking.call`, `trunking.voice`, `trunking.encrypted` |
| SpectrumITC | `itc.frame` |
| Spectrum Digi | `digi.rx` |
| KissConsole | `kiss.rx` |
| DECT | `dect.voice` (call/voice-level events from existing counters) |
| Inmarsat | `inmarsat.voice` (8400 Aero voice call summary) |

DECT's WASM core currently exposes aggregate packet/voice counters, not
individual packet details. Per-packet DECT events require an upstream DeDECTive
core change and are deferred.

## Privacy and security

- Events are account-private. The server scopes every read, write, and clear by
  the authenticated user ID.
- Event content is not published through Connect or exposed in admin analytics.
- No IQ, audio, screenshots, file bytes, or direct SDR/Hardware objects are
  stored.
- App data is rendered as text/JSON, never HTML.
- The shell validates capabilities and binds source identity. The API also
  rejects source apps that do not exist.
- Account deletion cascades event history.
- The retention and privacy policy must describe decoder-message history before
  broad promotion.

## Testing

- Go service tests cover batch insert, source validation, account isolation,
  list filters, clear, free 30-day cleanup, and Premium 90-day cleanup.
- Playwright covers the Event Viewer source tree, filters, detail data/raw view,
  save-to-Signal-Library flow, free 30-day label, Premium 90-day label, and clear
  confirmation.
- The IQBus synthetic POCSAG E2E verifies a real decoder adapter writes a
  `pocsag.page` event into Event Viewer.
- The event-source fixture is test-only and is never published to production.

```sh
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' \
  go test ./services/api/internal/eventlog
pnpm test:e2e apps/web/e2e/event-viewer.spec.ts
pnpm test:e2e apps/web/e2e/iqbus.spec.ts
```
