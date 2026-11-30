# SpectrumDesktop App Settings Sync

## Purpose

App settings sync lets a Premium account carry app-owned preferences between browsers and devices. It is deliberately separate from shell account preferences in `account_preferences`.

Free accounts keep working with local app storage. The first release does not take existing local settings away; it adds cloud continuity for Premium.

## Scope

- Premium-only cloud reads and writes.
- Local fallback when cloud sync is unavailable.
- Synced apps: Predict, Spectrum Trunking, MeshCore settings only, Spectrum TV, ACARS, SpectrumITC, and Spectrum SDR.
- No realtime push in v1; apps load the cloud copy when opened and save changes as the user makes them.
- Last-write-wins per app. The newest successful save replaces the cloud copy.
- No private MeshCore channel keys in the cloud copy.

## Architecture

Apps do not call a generic settings endpoint directly. All apps share one app origin, so an app-provided app ID would not be trustworthy. The shell brokers every request and binds it to the catalog app identity.

```text
App iframe
  ↕ MessagePort
DynamicApp.svelte (shell)
  ↕ same-origin session request
Go app settings service
  ↕
Postgres app_settings
```

This also keeps the settings API out of CORS and prevents one app from reading another app's namespace.

## Data model

Migration `0026_app_settings.sql` creates `app_settings`:

- `user_id` references `users` and cascades on account deletion
- `app_id`
- `schema_version`
- `revision`
- `data` JSONB, constrained to an object
- `updated_at`
- primary key `(user_id, app_id)`

The service caps each app's payload at 64 KiB, validates the app ID, and verifies the catalog app exists before writing.

## API

Premium account routes:

- `GET /api/v1/account/app-settings`
- `GET /api/v1/account/app-settings/{appId}`
- `PUT /api/v1/account/app-settings/{appId}`
- `DELETE /api/v1/account/app-settings/{appId}`

Free accounts receive `402 Payment Required`. The shell also checks `session.premium` as a UX hint, but the server is authoritative.

`PUT` body:

```json
{
  "schemaVersion": 1,
  "data": {
    "example": "app-owned settings"
  }
}
```

The response includes `appId`, `schemaVersion`, `revision`, `data`, and `updatedAt`.

## Shell protocol

`forge:init` includes:

```json
{ "features": { "appSettingsSync": true } }
```

Messages over the app MessagePort:

- `forge:settings:get` → `forge:settings:state`
- `forge:settings:put` → `forge:settings:saved`
- `forge:settings:error`
- `forge:open-premium` opens the Premium window for local-only upgrade prompts

When `appSettingsSync` is false, the app uses local storage and shows a small notice:

> Your app settings are stored on this device.

> Upgrade to Premium to sync your radio workstation across devices.

## App adapters

- **Predict:** tracked NORAD IDs, observer location/altitude, minimum elevation. Observer location is sensitive account data.
- **Spectrum Trunking:** scanner settings, frequencies, gain/PPM, NAC, filters, audio, and talkgroup labels/policies.
- **MeshCore:** radio settings only, including selected SDR, bias tee, and sample rate. Custom private channel key bytes stay device-local.
- **ACARS:** selected SDR, channel list, and bias tee.
- **SpectrumITC:** selected SDR, gain, and bias tee.
- **Spectrum SDR:** source, VFO/center, sample rate, demod mode/bandwidth, bias tee, PPM, volume/squelch, and per-source gain controls.
- **Spectrum TV:** callsign and non-device-specific defaults.

KissConsole is not a first-wave sync app because it has no durable settings model yet. Device-specific TNC details should remain local when it is added.

## Behavior and conflicts

- On app open, read local settings first, then request the cloud copy.
- If cloud data exists, apply it and update the local cache.
- If no cloud copy exists, upload the current local settings to seed cloud sync.
- Local writes happen immediately; cloud writes are debounced.
- If the API is unavailable, the app continues with local settings.
- If two devices save at the same time, the latest successful save wins.
- Premium lapse stops cloud access but does not delete server data; local settings continue to work.

## UI and premium value

- Settings → Account shows app sync status, the number of synced apps, and the last update.
- Free users see an upgrade explanation there and in affected apps.
- The Spectrum Premium app lists “Sync app settings across devices” as a benefit.
- No app paywall is added; sync is an account benefit, not an app feature gate.

## Security

- Server-side Premium and account authorization.
- App identity is supplied by the shell, not by the app.
- 64 KiB per-app cap and object-only payloads.
- No HTML interpretation.
- No direct app-origin settings API/CORS surface.
- Private MeshCore keys are excluded.
- Account deletion cascades settings.
- Routine writes are not audited to avoid noise; delete/reset can be audited later.

## Testing

- Go service tests: create/list ownership, revision increment, app validation, size cap, account isolation, delete.
- HTTP tests: account authorization, Premium gate, get/put responses.
- Playwright: Premium account syncs Predict settings between two browser contexts.
- Playwright: Free account sees the local-only notice and opens Premium from it.
- Existing Predict, Trunking, MeshCore, TV, Settings, and premium tests remain in the targeted gate.

## Rollout

1. Apply migration `0026_app_settings`.
2. Deploy the shell bridge and Settings/premium UI.
3. Publish Predict `0.1.5`, Trunking `0.2.1`, MeshCore `0.1.3`, and TV `0.1.3` as admin-only candidates.
4. Test cross-device sync with a premium account.
5. Promote app updates after the shell is live.
