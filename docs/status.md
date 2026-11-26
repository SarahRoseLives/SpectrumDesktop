# ForgeDesktop Status

Last updated: 2026-11-26

## Current phase

| Field | Value |
|---|---|
| Phase | 0 - Spikes and decisions (`in progress`) |
| Early scaffold | Phase 1 foundation (`in progress`) |
| Auth milestone | Phase 2 Postgres-backed accounts and guest sessions (`in progress`) |
| App milestone | Phase 5 app catalog and hot publishing (`in progress`) |
| Layout milestone | Phase 3b account layout persistence (`in progress`) |
| SDR milestone | Phase 6 RTL-SDR WebUSB diagnostic (`in progress`) |
| Implementation | Local stack plus blue/green deploy, release notices, hot app catalog, account layouts, and real RTL-SDR hardware test |
| Local URL | http://127.0.0.1:5173 |
| API URL | http://127.0.0.1:8080 |
| Database | Postgres at 127.0.0.1:5432 |

## Compact snapshot

- Local stack is running: Postgres container, Go API on `127.0.0.1:8080`, Vite on `127.0.0.1:5173`.
- Private GitHub repository: https://github.com/SarahRoseLives/ForgeDesktop (`main`).
- Sarah's account `sarah@giddings.me` is `admin`; do not delete it.
- The desktop ships Welcome, Forge Console, Admin, Settings, and RTL Test. Files is intentionally absent.
- RTL Test uses a real WebUSB driver and passed a sample read against the attached RTL-SDR Blog V4 (`0bda:2838`, R828D) in headed Chromium.
- Release updates never reload the desktop automatically. The notification/toast waits for the user to click restart.
- `Forge Notes` is a real hot-published app, currently `admin`/0% visibility, served from the app origin.
- The Admin app can promote Forge Notes to all users, restrict it, disable releases, and kill the app.
- Paid account layouts persist in Postgres: windows, floating geometry, per-workspace trees, modes, z-order, active window, and active workspace survive reload. Guests remain ephemeral.
- Release marker `rtl-test` is published. The shell shows a restart notification; it does not reload automatically. The user must click restart.
- Blue/green deploy and rollback scripts exist and validate as configuration; they still need a bridge-capable VPS run.
- Playwright is 9 headless tests plus 1 hardware-gated RTL test; Go auth, admin, catalog, and desktop-layout tests pass against Postgres.
- Immediate next step: open RTL Test in Sarah's desktop and run the hardware test; then promote Forge Notes and validate deploy/rollback on the VPS.

## What was completed

- Installed and pinned Node `26.13.1` with pnpm `10.24.0` in the local forge toolchain.
- Created the root pnpm workspace and Go workspace.
- Added `apps/web` (SvelteKit + TypeScript + adapter-node), `services/api` (Go), `packages/wm`, and `packages/design-tokens`.
- Built the forge design tokens, boot splash, login/signup and guest entry, desktop shell, tiling window manager prototype, sample apps, and the `/capabilities` probe.
- Added Playwright smoke coverage for boot, guest, signup/login/logout, tiling/windowed mode, drag-to-swap, divider resize, and capability checks.
- Added COOP/COEP headers; SharedArrayBuffer and cross-origin isolation are active in development.
- Replaced the demo session with Postgres-backed auth:
  - users, sessions, and audit tables
  - embedded migrations that run on API startup
  - Argon2id password hashing
  - opaque session tokens with only SHA-256 hashes stored
  - signup, login, logout, session lookup, guest creation, and one guest renewal
  - Origin checks on mutations and per-IP in-memory rate limits
- Reworked the login screen for real login and account creation; removed the local-storage demo fallback.
- Added a real Forge Console backed by admin/account APIs; removed the fake terminal.
- Removed the fake SDR, Files, and Terminal apps. Files will return only when backed by a real storage API; SDR returned with a real WebUSB driver and RTL Test.
- Added the admin role, admin bootstrap, server-authorized admin APIs, and the Admin app:
  - overview counts
  - user promotion/demotion
  - session revocation
  - audit log
  - release notices
- Added self-service password change in Settings.
- Added the `forge-admin` CLI for list, passwd, promote, demote, and release notices.
- Added DB-backed release notices: public version endpoint, Admin publish action, 30-second client polling, restart notification, and restart toast.
- Added a real update notification bell and restart flow. Polling also refreshes on visibility and immediately after an admin publishes.
- Added zero-downtime blue/green deployment:
  - Compose profiles for `blue` and `green` API/web containers
  - immutable release-tagged images
  - API and web health checks
  - generated Caddyfile and graceful Caddy reload
  - drain, old-color stop, retained containers for rollback
  - `deploy/deploy.sh`, `deploy/rollback.sh`, and `deploy/status.sh`
  - automatic release notice after a successful switch
  - `pnpm deploy`, `pnpm deploy:rollback`, `pnpm deploy:status`
- Corrected the bootstrap admin account mapping after login failed due to an email mismatch; the account is admin.
- Added the first real app-catalog slice:
  - `apps` and `app_releases` migrations
  - `forge-app` publisher CLI with immutable local-disk bundles
  - Admin-only publishing by default
  - `GET /api/v1/catalog` with visibility and rollout filtering
  - Admin APIs for promote, restrict, disable, and kill switch
  - Admin app catalog management UI
  - cross-origin sandboxed dynamic app iframe with `forge:init` handshake
  - app-origin asset serving with immutable caching, COOP/COEP/CORP
  - real `examples/forge-notes` app, currently admin-only
  - app catalog polling in the shell
- Added catalog tests for admin-only visibility, promotion, and kill switch, plus Playwright coverage for launching a dynamic app.
- Added the first real SDR path:
  - built-in RTL Test app with WebUSB device selection, live log, controls, sample results, and error states
  - adapted Apache-2.0 `rtlsdr.js` driver for R820T/R828D tuners with explicit WebUSB cleanup
  - hardware test against the attached RTL-SDR Blog V4 (`0bda:2838`, R828D) in headed Chromium: actual sample capture passed
  - release notices remain manual; no automatic shell reload
  - hardware test is gated by `FORGE_RTL_HW=1` and runs headed because the WebUSB chooser cannot be driven in headless mode
- Added account desktop-layout persistence:
  - `desktop_layouts` table keyed by user with cascade delete
  - `GET`/`PUT /api/v1/account/desktop` with account-only authorization and a 256 KiB cap
  - server-side layout envelope validation
  - client restore with app/tree/rect sanitization and bounds clamping
  - debounced autosave plus `pagehide`/visibility keepalive flush
  - user-menu layout status: saved, saving, offline, or guest-ephemeral
  - Playwright coverage for floating windows, per-workspace windows, and active workspace across reload
- Added a production-shaped Docker stack:
  - `deploy/compose.yml`: Caddy, SvelteKit, Go API, Postgres
  - `deploy/Caddyfile.template` with API routing and security headers
  - API and web Dockerfiles
  - both images build successfully
  - Compose configuration validates
- Added `scripts/db-dev.sh` for the local Postgres container. It uses host networking because this environment cannot create Docker bridge networks.
- Added `scripts/dev.sh` startup that brings up Postgres, the API, and the web tier together.
- Verified:
  - `pnpm check`, `pnpm lint`, `pnpm build`
  - `pnpm test:e2e` - 9 passed, RTL hardware test skipped by default
  - `FORGE_RTL_HW=1 pnpm test:e2e --grep "RTL Test reads" --headed` - 1/1 passing with the connected Blog V4
  - `go test ./services/api/...` with `TEST_DATABASE_URL` - including auth, admin, catalog, and desktop-layout integration tests
  - `go vet ./services/api/...`
  - Docker image builds and Compose config validation
- Measured the browser matrix:
  - Chromium `158.0.8127.88`: WebUSB, WebSerial, Web Locks, OPFS, WebAssembly, SharedArrayBuffer, and cross-origin isolation supported; WebGPU has no adapter in headless mode.
  - Firefox `160.0.1`: WebSerial, SharedArrayBuffer, cross-origin isolation, Web Locks, OPFS, and WebAssembly supported; WebUSB and WebGPU are not exposed.

## In progress

- Email verification, password reset, passkeys, plans, and entitlements are not implemented.
- The blue/green Compose stack has not been run end-to-end in this environment because Docker bridge networking is unavailable. Images build, Compose config validates, the Caddyfile validates, and the scripts pass syntax checks; validate deploy and rollback on the VPS or a bridge-capable host.
- Rate limiting is in-memory and per-process. Move it to Postgres or Redis before running multiple API instances.
- Account-scoped files and general settings sync are still Phase 4 work. Desktop layout persistence is implemented.
- The DeviceBroker spike is not built. The app iframe and catalog are live.
- The RTL driver is validated on one RTL-SDR Blog V4 / R828D unit. More tuner variants, long-run stability, hotplug, and multi-tab device ownership remain.
- DeviceBroker is not built; the trusted built-in RTL Test owns WebUSB directly. Dynamic/third-party apps must not get direct hardware access before DeviceBroker.
- VFS and Files are not built; the fake Files app was removed.
- Marketing product/blog/page content admin is not built. App catalog publishing is live.
- Local disk layout, CI, staging, and backup restore drills are still pending. Blue/green deploy and rollback scripts exist but need VPS validation.
- PWA behavior, full accessibility audit, visual regression, and broader SDR hardware coverage are pending.
- WebGPU still needs a normal, non-headless Chromium check.

## Next actions

1. Open RTL Test in Sarah's desktop and run the hardware test against the Blog V4.
2. Rearrange Sarah's workspace, refresh, and confirm the floating windows and active workspace restore.
3. Test Forge Notes in Sarah's admin session, then use the Admin app to promote it to all users.
4. Run `pnpm deploy`, `pnpm deploy:status`, and `pnpm deploy:rollback` on the VPS or a bridge-capable host to validate the full switch, drain, rollback, cookies, and COOP/COEP end to end.
5. Add plans, entitlements, email verification/reset, and a mail interface.
6. Add app signatures, install records, channels, compatibility filtering, and capability RPC.
7. Add the dynamic content admin for products, blog, and pages.
8. Move rate limiting to a shared store before adding more API instances.
9. Add DeviceBroker, then extend the RTL driver to full tuning/DSP and a catalog SDR app.
10. Build the real VFS/Files implementation and general settings sync.
11. Add CI, staging, and the backup restore drill.
12. Add visual regression, keyboard, hotplug, and more hardware variants.

## Blockers and risks

| Item | Type | Notes |
|---|---|---|
| Docker bridge networking here | Environment | Local containers cannot get bridge endpoints. Use host-network DB for dev; validate Compose on the VPS. |
| Email flows | Deferred | No verification, reset, or email provider yet. |
| In-memory rate limits | Constraint | Per-process only; not suitable for blue/green or multiple instances. |
| Firefox WebUSB | Confirmed gap | Firefox `160.0.1` lacks WebUSB; Chromium/Edge is the SDR target per D-029. |
| WebGPU | Risk | Headless Chromium returned no adapter; confirm in a normal browser session. |
| RTL hardware coverage | Risk | First hardware pass is one Blog V4 / R828D. More tuners, disconnect handling, and long runs are unverified. |
| DeviceBroker | Risk | RTL Test is trusted shell code with direct WebUSB. Dynamic apps still need the broker before hardware access. |
| No domain yet | Constraint | Local origins only; Caddy production TLS waits for the domain. |
| Provider backups | Risk | Restore drill still needs to be documented and tested. |
| Password reset | Risk | Self-service password change exists; email-based reset is still pending. |

## Open decisions

- Domain and production hostname.
- Pricing, tiers, and billing launch timing.
- Email provider.
- Admin roles and publisher portal.
- Phase 7 app priority.
- HackRF driver legal review; RTL Apache notice/compliance review is recorded in D-037.
- Node production runtime for the SSR web tier (container or host).
- Shared rate-limit store (Postgres or Redis).

## Commands and tests run

```text
pnpm check
pnpm lint
pnpm build
pnpm test:e2e
FORGE_RTL_HW=1 pnpm test:e2e --grep "RTL Test reads" --headed
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' go test ./services/api/...
go vet ./services/api/...
go run ./services/api/cmd/forge-admin release rtl-test
FORGE_APPS_DIR=./data/apps go run ./services/api/cmd/forge-app publish examples/forge-notes --visibility admin --rollout 0
docker compose -f deploy/compose.yml --profile blue config
docker run --rm --network host -v "$PWD/deploy/runtime:/etc/caddy" caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
bash -n deploy/deploy.sh deploy/rollback.sh deploy/status.sh
```

Results: all checks and tests pass; Playwright is 9 headless tests plus the hardware-gated RTL test (1/1 on the attached Blog V4); the Go auth/admin/catalog/desktop-layout integration tests pass against Postgres; both Docker images rebuild successfully. Deploy scripts, Compose profiles, and the generated Caddyfile validate locally; the full switch/rollback still needs a bridge-capable host.

Local processes used during this session:

```text
Postgres  forge-postgres container, 127.0.0.1:5432
Go API    http://127.0.0.1:8080
Web       http://127.0.0.1:5173
```

## Session log

### 2026-11-25 - Planning and documentation

- Inspected the empty repository and relevant local source projects.
- Reviewed the `sarahsforge.dev` visual language and palette.
- Planned the product, architecture, phases, window manager, app platform, dynamic content, SDR stack, security, licensing, operations, and testing.
- Locked decisions and created `AGENTS.md` plus the `docs/` set.
- No code was written.

### 2026-11-26 - Phase 0/1 boot demo

- Installed the local Node/pnpm toolchain.
- Created the monorepo scaffold, design tokens, Go API, and SvelteKit app.
- Implemented the boot splash, login, guest entry, desktop shell, tiling window manager prototype, and sample apps.
- Added the temporary HMAC demo session and local fallback.
- Added local dev scripts and documentation updates.
- Verified checks, lint, build, Go tests, and Go vet.
- Opened the browser at http://127.0.0.1:5173.

### 2026-11-26 - Capability probe and Playwright

- Added the `/capabilities` browser and device probe.
- Added COOP/COEP headers for cross-origin isolation and SharedArrayBuffer.
- Added Playwright with Chromium smoke tests.
- Measured Chromium `158.0.8127.88` and Firefox `160.0.1`; Firefox lacks WebUSB and WebGPU in this build.
- Re-ran checks, lint, build, Go tests, Go vet, and Playwright.

### 2026-11-26 - Postgres auth and Docker foundation

- Replaced the demo session with Postgres-backed users, sessions, and audit data.
- Added migrations, Argon2id hashing, opaque hashed session tokens, guest renewal, Origin checks, and rate limits.
- Reworked the login screen for signup/login; removed the local demo fallback.
- Added Playwright account signup/logout/login and updated the suite.
- Added Postgres auth integration tests.
- Added the production-shaped Compose stack, Caddy config, and Dockerfiles.
- Built both images and validated the Compose config.
- Added the local host-network Postgres helper and updated `pnpm dev:all`.
- Recorded the Firefox SDR scope decision as Chromium/Edge target.

### 2026-11-26 - No-mock pass, admin control, and release notices

- Removed the fake SDR, Files, and Terminal apps.
- Replaced Terminal with a real Forge Console backed by account/admin APIs.
- Added the admin role, bootstrap admin, admin APIs, and real Admin app.
- Added self-service password change and the forge-admin CLI.
- Added release-version storage, the Admin publish action, client polling, restart notification, and restart toast.
- Added admin and release tests; Playwright is 8/8.
- Corrected the admin account email mapping after the login failure.
- Updated the no-mock policy in `AGENTS.md` and `docs/decisions.md`.

### 2026-11-26 - Zero-downtime deployment

- Added blue/green Compose profiles for the API and web tiers.
- Added release-tagged image builds, health waits, generated Caddyfile, graceful Caddy reload, drain, rollback, and release-notice publishing.
- Added `deploy/deploy.sh`, `deploy/rollback.sh`, `deploy/status.sh`, and the runtime state files.
- Validated shell syntax, Compose configuration, the Caddyfile, and both Docker images. Full deploy/rollback validation waits for the VPS.

### 2026-11-26 - App catalog and hot publishing

- Added the catalog schema, publisher CLI, immutable bundle storage, and app-asset origin.
- Added visibility/rollout, admin promote/restrict/disable, and the kill switch.
- Added the real Forge Notes example app, admin-only by default.
- Added dynamic app loading through a cross-origin sandboxed iframe.
- Added catalog integration tests and Playwright coverage for launching a dynamic app.
- Added app assets to the blue/green deploy path and app publishing commands.

### 2026-11-26 - Account desktop layout persistence

- Added `desktop_layouts` plus account-only GET/PUT layout APIs with size and envelope validation.
- Restored windows, floating geometry, split trees, modes, z-order, active window, and active workspace after reload.
- Added debounced autosave, keepalive flush on hide/unload, and a real saved/saving/offline indicator.
- Kept guest layouts ephemeral.
- Added Go HTTP/service tests and a Playwright workspace/floating-window reload test.

### 2026-11-26 - RTL-SDR WebUSB diagnostic

- Added the built-in RTL Test app and adapted the Apache-2.0 `rtlsdr.js` driver to TypeScript/WebUSB.
- Added R820T/R828D I2C probing, live USB logs, sample-rate/frequency controls, IQ capture statistics, and explicit cleanup.
- Verified a real sample read from the attached RTL-SDR Blog V4 (`0bda:2838`, R828D) in headed Chromium.
- Added a hardware-gated Playwright test.
- Published release marker `rtl-test`; the shell shows a restart notification and never reloads automatically.
- Recorded the driver licensing and provenance in `THIRD_PARTY_NOTICES.md`, `docs/licensing.md`, and D-037.

### 2026-11-26 - Private GitHub repository

- Committed the initial implementation as `2e81973`.
- Created the private GitHub repo `SarahRoseLives/ForgeDesktop` under `sarahroselives@protonmail.com`.
- Pushed `main`; the working tree is clean and tracks `origin/main`.
- `.env`, local data, runtime deploy state, build output, and dependencies remain ignored.

## Handoff notes

Read `AGENTS.md`, then this file, `roadmap.md`, `decisions.md`, and the domain document for the task.

The stack now requires Postgres. The demo session is gone. Local development starts with `pnpm dev:all`, which brings up the host-network Postgres helper, API, and web tier. The production-shaped blue/green Compose stack must be validated on a bridge-capable host or the VPS. The no-mock policy is active: Files stays hidden until real storage exists; RTL Test is real hardware code. Admin, release, app-catalog, account-layout, and RTL diagnostic flows are tested. Paid layouts are stored in `desktop_layouts`; guests are ephemeral. Forge Notes is published admin-only and ready for Sarah to test, then promote from the Admin app. Next: confirm RTL Test and layout restore in Sarah's session, validate deploy/rollback on the VPS, then add DeviceBroker, full SDR/DSP, email/entitlements, marketing content admin, and VFS.
