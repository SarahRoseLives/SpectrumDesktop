# Signal Library

Signal Library is the account-scoped discovery store for SpectrumDesktop. It is a
platform service, not an SDR-only feature. Apps submit a discovery candidate
through the shell; the shell owns the save dialog and binds the signed-in account
and catalog app identity.

## V1 scope

- Saved discoveries with frequency, source app/version, signal type, modulation,
  bandwidth, observed time, title, notes, tags, and app-specific metadata.
- Server-backed entries for all signed-in accounts.
- Search by text, source app, tag, and frequency range.
- Edit title, notes, and tags; delete an entry.
- Open the source app from a saved discovery.
- Free quota: 250 entries. Premium quota: 10,000 entries.
- No screenshots, IQ attachments, collections, public sharing, automatic event
  capture, or cloud/local dual storage in V1.

The first source app is Spectrum SDR `0.6.16`. Event Viewer can save a selected
decoder event into Signal Library while preserving the original decoder as the
entry source app; the shell fetches the account-owned event and opens the normal
save dialog. Other source apps follow after the contract is validated.

## Architecture

```text
Spectrum SDR
  forge:library:save
      ↓
Shell save dialog (title, notes, tags)
      ↓
Go Signal Library service
      ↓
signal_library_entries (Postgres)

Signal Library app
  forge:library:list / update / delete / open
      ↓
Shell MessagePort bridge
      ↓
Go Signal Library service
```

- The source app does not receive direct database or API credentials.
- The shell sets `sourceAppId` and `sourceAppVersion`; the app cannot spoof them.
- The shell binds `user_id` from the session on every request.
- The catalog app has the `library` capability. Other apps request it only when
  they need to save a discovery.
- The source app may include a candidate title, notes, tags, and metadata. The
  shell owns the final save form.
- Opening a discovery from the library opens the source app and sends it a
  `forge:library:record` message. Apps that do not handle that message still
  open normally; the record remains in the library.

## Record schema

| Field | Notes |
| --- | --- |
| `id` | UUID |
| `schemaVersion` | `1` |
| `sourceAppId` | catalog app id, bound by the shell |
| `sourceAppVersion` | app version at save time |
| `observedAt` | signal observation time |
| `savedAt` | server save time |
| `frequencyHz` | required positive frequency |
| `centerHz` | optional receiver center |
| `signalType` | free-form signal label |
| `modulation` | free-form modulation label |
| `bandwidthHz` | optional positive bandwidth |
| `title` | 1-160 characters; generated if omitted |
| `notes` | up to 4,000 characters |
| `tags` | up to 20 normalized tags, 32 characters each |
| `metadata` | JSON object, up to 16 KiB |

## API

All routes require an account session.

- `GET /api/v1/account/signal-library?q=&appId=&tag=&minHz=&maxHz=&limit=`
- `POST /api/v1/account/signal-library`
- `GET /api/v1/account/signal-library/{id}`
- `PATCH /api/v1/account/signal-library/{id}`
- `DELETE /api/v1/account/signal-library/{id}`

The list response includes `entries`, `quota`, and `total`. Quotas are enforced
transactionally per account. All reads and writes are account-scoped.

## Shell messages

- `forge:library:save` (source app → shell)
- `forge:eventlog:save` (Event Viewer → shell; shell fetches the event and opens the same save dialog with the original decoder source)
- `forge:library:saved`, `forge:library:error`, `forge:library:cancelled`
- `forge:library:list` (library app → shell)
- `forge:library:state`
- `forge:library:update`, `forge:library:updated`
- `forge:library:delete`, `forge:library:deleted`
- `forge:library:open` (library app → shell)
- `forge:library:record` (shell → source app)

## Security and privacy

- Records are private to the owning account.
- No frequency, location, or discovery data is published through Connect
  activity.
- The server rejects non-existent source apps and invalid records.
- No raw IQ or media is accepted in V1.
- The app iframe never receives another account's records.
- The shell save dialog is the only write path for source apps.

## Tests

```sh
pnpm test:e2e apps/web/e2e/signal-library.spec.ts
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' \
  go test ./services/api/internal/signallibrary
```

The Playwright test saves a Spectrum SDR discovery, searches it, edits it, opens
the source app, and deletes it. The Go test covers ownership isolation, search,
update/delete, validation, and source-app checks.


## Quick save

Event Viewer exposes a one-click quick save that creates a Signal Library entry from a decoded event with default title, frequency, protocol, source app, and event metadata.
