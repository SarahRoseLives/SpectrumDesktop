# SpectrumDesktop Architecture

## System context

```
Browser
  |-- forgedesktop.com (or localhost)
  |     |-- SvelteKit SSR marketing/content
  |     |-- SvelteKit client-rendered desktop shell
  |     `-- /api/* -> Go API
  |
  |-- app origin (configurable)
  |     `-- sandboxed app iframes
  |
  `-- WebUSB / WebSerial devices

VPS
  |-- Caddy (TLS, static assets, /api proxy, release routing)
  |-- SvelteKit web tier (SSR)
  |-- Go API (modular monolith, blue/green)
  |-- Postgres
  |-- Local disk under /srv/forge
  `-- VPS-provider backups
```

## Runtime components

### SvelteKit web tier

- Server-rendered marketing, product, blog, and page content.
- Client-rendered desktop routes under the same application.
- Admin UI for content and catalog management.
- Fetches content from the Go API over the internal network.
- No business logic and no direct database access.

### Go API

Single modular monolith with internal packages:

- `auth`, `session`, `account`, `premium`, `trial`
- `billing`, `entitlements`
- `content`, `catalog`, `apps`, `publisher`
- `files`, `settings`, `admin`, `audit`
- `sdr` browser drivers and DeviceBroker in the trusted shell; the cross-origin IQ, TNC, and local file-save bridges are implemented
- `connect` for groups, profiles, activity, moderation, durable event replay, and SSE
- `patreon` for OAuth account linking, selected-tier entitlement sync, creator-token refresh, and signed member webhooks
- `changelog` for automatic public release/app entries
- `appsettings` for Premium shell-brokered per-app settings with local fallback
- `customization` for Premium background images, window appearance, and saved workspace snapshots
- `activity` for account presence, open-app sessions, fleet visibility, and aggregated usage analytics
- `eventlog` for account-private decoder event history, retention, caps, and the shell event bridge
- `adsb` browser decoder code inside the app bundle; no server-side decoder or IQ upload
- `feedback` for account bug reports, suggestions, admin triage, and notification counts
- `realtime` for catalog/content SSE
- `jobs` for cleanup, webhooks, and usage rollups
- `store` for Postgres; `objectstore` abstraction only if a later decision adds object storage

The Go process owns authorization, data access, publishing transactions, and all background work.

### Postgres

Source of truth for accounts, sessions, premium access, app trials, content, catalog, file metadata, settings, and audit logs. App bundles and media blobs live on local disk.

### Local disk

```
/srv/forge/
  shell/releases/<version>/
  shell/current -> releases/<version>
  apps/<app-id>/<version>/<sha256>/
  media/<sha256>.<ext>
  users/<user-id>/
  backups/
```

- Public shell assets, app bundles, and content media are served by Caddy with immutable cache headers.
- Private user files are streamed by Go after authorization.
- Publishing uses temp path, `fsync`, atomic `rename`, then a Postgres transaction.
- Rollback is a release-pointer change, not a file rewrite.

### Current desktop app set

The live desktop contains only real apps:

- Welcome
- Admin, shown only to admin accounts
- Settings, with real account, session, and hardware capability data
- RTL Test, a trusted built-in WebUSB diagnostic for R820T/R828D RTL-SDR dongles
- SpectrumITC, a dynamic RTL-SDR app that decodes 220 MHz PTC/ITC frames and receives IQ through DeviceBroker
- KissConsole, a dynamic catalog app for AX.25 over KISS through the shell TNC bridge
- Spectrum Sweep, a dynamic wideband receiver that hops and stitches Airspy/RTL/HackRF segments
- Signal Library, a dynamic utilities app backed by a shell-brokered, account-scoped discovery service
- Spectrum VNA, a dynamic NanoVNA-H/H4 analyzer using a generic shell serial lease and local OSL calibration
- Spectrum Digi, a dynamic multi-mode RTTY/PSK31 audio modem using app-local Web Audio/AudioWorklet and shell-brokered serial RTS/DTR PTT
- POCSAG, a dynamic decoder that consumes shell-brokered IQBus VFO slices without hardware capabilities
- Predict, a dynamic satellite tracker using satellite.js and a cached server TLE proxy
- Connect, a dynamic group community app with profiles, invitations, activity, and durable SSE delivery
- Event Viewer, a dynamic account-private decoder history browser with a server-backed event log
- Spectrum ADSB, a dynamic 1090 MHz Mode S/ADS-B receiver with a clean-room worker decoder

Files is intentionally absent until a real VFS exists. RTL Test and HackRF Test use real WebUSB drivers through DeviceBroker. Dynamic apps receive IQ, TNC bytes, or raw serial bytes over the MessagePort bridge; Spectrum VNA uses the generic serial lease. Spectrum Digi keeps audio inside the app origin and uses the serial lease only for RTS/DTR PTT signals. IQBus V1: Spectrum SDR publishes one channelized VFO slice through the shell `IqBusBroker` over a per-subscriber MessagePort; POCSAG consumes it with `iqbus`, never `sdr.*`. The bus is local-only and account/shell scoped. Capability RPC beyond the current device and file bridges remains pending. The shell also brokers the `eventlog`/`eventlog.write` capability for decoder event history; source apps never receive direct API access. Do not reintroduce mock versions.

### Caddy

- TLS termination.
- Static release serving from `shell/current`.
- Immutable caching for `/assets`, `/apps`, and `/media`.
- `/api/*` proxy to the Go API.
- App origin routing for sandboxed iframes.
- Blue/green API upstream health checks.
- Strict security headers, COOP/COEP where needed.

## Current capacity baseline

The current production host is a single 1 vCPU / 961 MiB VPS running Caddy, the SvelteKit web tier, Go API, and Postgres together. Capacity is dominated by shared CPU and memory, not SDR traffic: IQ capture and DSP stay in the browser.

The main server load comes from authenticated API polling and session bookkeeping. An open desktop requests the catalog every 15 seconds and the version every 30 seconds, and each authenticated request rewrites `last_seen_at`. Argon2id signup/login bursts allocate 64 MiB per hash and can exhaust the host. The Go pool defaults to 4 Postgres connections; Postgres allows 100.

The current unverified planning estimate is 150-250 comfortable concurrent desktops and a 300-500 optimistic ceiling. The detailed estimates, scale triggers, and upgrade thresholds live in `docs/operations.md`.

## Repository layout

```
ForgeDesktop/
  apps/web/                 # SvelteKit SSR + desktop shell
  services/api/             # Go API and publisher CLI
  packages/wm/              # tiling/window manager engine
  packages/design-tokens/   # shared visual tokens
  packages/app-sdk/         # manifest, capabilities, RPC client
  packages/sdr-drivers/     # clean-room WebUSB/WebSerial drivers
  packages/wasm/            # DSP and future C/C++ WASM builds
  deploy/                   # Compose, Caddy, scripts
  docs/
```

## Core request flows

### Marketing content

1. Browser requests a product, blog, or page route.
2. Caddy routes to the SvelteKit SSR tier.
3. SvelteKit fetches the published content from the Go API.
4. Go reads Postgres and returns content plus media references.
5. SvelteKit renders HTML and the response is cached with revalidation.
6. Admin publishing writes Postgres and invalidates the relevant cache tags.

### Desktop boot and session

1. Browser loads the shell and mounts the page.
2. The shell applies local preferences and starts real checks in parallel: service worker, `/api/v1/health`, `/api/v1/system/version`, and session restoration.
3. The startup report is an overlay, not a gate: it appears only when checks exceed about 300 ms or fail. It records actual status, duration, and warnings; API/session failures do not block login.
4. Unauthenticated accounts see login immediately; authenticated sessions load layout, settings, catalog, and desktop state.
5. The desktop restores workspace/window state from the account layout and opens the catalog-backed workspace.
6. Free and premium accounts receive the same desktop; premium apps are gated by access checks.

Current auth behavior:

1. Signup or login creates a random session token and stores only its SHA-256 hash in Postgres.
2. The cookie carries the opaque token with HttpOnly and SameSite=Lax.
3. Session lookup joins the user record and rejects expired rows. Account sessions carry `subscription_status` and a derived `premium` flag; free accounts enter the desktop normally.
4. Logout deletes the session row.
5. Free premium-app previews use server-tracked daily usage; premium accounts bypass the trial counter.

### App launch

1. User selects an app in the store or launcher.
2. Shell calls the launch endpoint with the app id and version.
3. Go checks entitlement and compatibility, returns a short-lived launch token.
4. Shell loads the app iframe from the app origin.
5. App posts `forge:ready`; the shell sends `forge:init` with app and session identity.
6. Dynamic apps keep their own origin storage. The shell mediates DeviceBroker IQ/TNC streams and local file recording over the app MessagePort; other capability RPC remains pending.
7. Device requests currently go through DeviceBroker leases for trusted apps and the implemented dynamic-app bridge.

### Hardware data

Current trusted apps:

1. Built-in app requests a device through DeviceBroker.
2. DeviceBroker shows the chooser and calls WebUSB.
3. Broker enforces a cross-tab Web Lock and one lease per device.
4. App receives a broker-owned driver handle and releases it on close.

Implemented catalog-app path:

1. App requests a stream through the shell MessagePort.
2. Shell checks the manifest capability and leases the device through DeviceBroker.
3. The shell opens the browser device picker when needed; IQ or serial data is transferred over `MessagePort`.
4. App performs DSP without direct hardware access.

Local file path:

1. App sends `forge:file:save` to the shell.
2. Shell opens `showSaveFilePicker` from the top-level page after a user click and owns the writable handle.
3. App streams transferred chunks to the shell; the shell writes them in order and patches WAV sizes on close.
4. File bytes never reach the API server, and the app never receives a filesystem handle.

## Data model sketch

Core tables:

- `users`, `sessions`, `apps`, `app_releases`, `app_usage`, `app_trial_usage`, `app_trial_sessions`
- `plans`, `subscriptions`, `entitlements`
- `content_items` for products, blog posts, and pages
- `content_media`
- `apps` with function category, `app_releases` (implemented); future `app_installs`
- `files`, `file_versions`, `file_blobs`
- `settings` with user and app namespaces
- `desktop_layouts` keyed by user, storing the workspace/window JSON (implemented)
- `account_preferences` for onboarding layout, gap, accent, display scale, and completion state
- `account_invites` for hashed, expiring, single-use billing-free account links
- `connect_profiles`, `connect_groups`, `connect_group_members`, `connect_group_invites`, `connect_messages`, `connect_activity`, `connect_events`, `connect_reports`, `connect_blocks`
- `changelog_entries` for automatic public shell/app release history
- `feedback_reports` for account bug reports, suggestions, admin replies, internal notes, and triage state
- `app_settings` for per-account, per-app JSON settings with schema/revision metadata
- `account_backgrounds` and `desktop_workspace_presets` for Premium appearance and desktop snapshots
- `activity_presence`, `activity_app_sessions`, `activity_user_daily`, and `activity_app_daily` for Task Manager presence and usage
- `event_log_events` for account-private decoder event history with plan-based retention and caps
- `publish_tokens`, `audit_log`, `feature_flags`
- `usage_counters`

Conventions:

- UUID primary keys.
- `created_at` and `updated_at` in UTC.
- Soft-delete only where recovery matters.
- JSONB for flexible content and settings payloads.
- Optimistic concurrency with a version column for files and content.

## Zero-downtime delivery

### App or content publish

- Upload to a temporary path.
- Validate and hash.
- Atomic rename into the immutable path.
- Postgres transaction flips the active release or content status.
- Cache invalidation and SSE notification.
- No shell deploy and no API restart.

### Shell and web release

- Build a release-tagged SvelteKit web image with content-hashed assets.
- Start the inactive blue/green web container and wait for health.
- Rewrite the runtime Caddyfile and reload Caddy gracefully.
- Drain the old web container, then stop it and retain it for rollback.
- Publish the release version. Clients poll and show a restart prompt.
- Previous web containers and images are retained for rollback.

### API release

- Build a release-tagged Go API image.
- Start the inactive blue/green API container and wait for the database-backed health check.
- Rewrite the runtime Caddyfile and reload Caddy gracefully; in-flight requests finish.
- Run expand/contract migrations only.
- Drain and stop the old API container after the configured drain window.
- Sessions are DB-backed and survive the switch.
- Retain the previous API container and image for rollback.

## Local development

- No domain is required.
- `127.0.0.1:5173` for SvelteKit.
- `127.0.0.1:8080` for Go.
- `127.0.0.1:5432` for Postgres.
- Vite proxies `/api` to Go.
- `app.localhost:4173` is the planned sandboxed app origin.
- All origins and API bases are environment-configured.
- Local Postgres uses the host-network helper because this environment lacks Docker bridge networking.
- The production-shaped Compose stack (Caddy, web, API, Postgres) is defined in `deploy/`.
- Auth is Postgres-backed with Argon2id passwords and opaque hashed session tokens.

## Security baseline

- Strict CSP, Trusted Types where supported, and COOP/COEP for SharedArrayBuffer.
- HttpOnly, Secure, SameSite cookies.
- CSRF/origin checks on mutations.
- Sandboxed app iframes on a separate origin.
- Signed app bundles and immutable content hashes.
- Server-side authorization for every account-scoped request.
- Rate limits on auth, free signup, premium trials, publishing, and uploads.
- See `security.md` for the full model.

## Observability

- Structured logs with request IDs.
- Metrics for request latency, errors, auth failures, free signup, premium trials, publish operations, and disk usage.
- Alerts for API health, backup status, webhook failures, and disk pressure.
- Frontend error reporting with source maps.
- Audit log for admin and publishing actions.

## Open architecture questions

- Production hostname and app-origin topology.
- Whether the app origin is shared or per-publisher in a future marketplace.
- Backup retention and restore cadence.
- Whether a CDN is added in front of Caddy.
- When a job queue needs a dedicated worker process.
