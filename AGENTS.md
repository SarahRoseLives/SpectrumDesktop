# AGENTS.md - ForgeDesktop Working Agreement

Read this file first at the start of every session. ForgeDesktop is planned across many sessions and the repository documentation is the source of truth, not chat history.

## Project summary

ForgeDesktop (public brand SpectrumDesktop) is a web desktop environment with free and premium account tiers. Users log in, get a persistent desktop, and run browser-based radio and utility software including SDR tooling, IridiumScope, InmarScope, a CHIRP-like programmer, and a gpredict-like satellite tracker. It is not a Windows or macOS clone. The public visual identity is SpectrumDesktop: a radio-spectrum, polybar/i3-inspired desktop with a radio-tower mark. Internal repository, module, environment, CLI, and app-id names may retain `forge`.

## Locked decisions

| Area                | Decision                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Backend             | Go on Linux                                                                                                           |
| Frontend            | SvelteKit + TypeScript                                                                                                |
| Marketing rendering | SvelteKit SSR + Go API; Go owns business logic                                                                        |
| Dynamic content     | Products, blog, and pages publishable without a deploy                                                                |
| Desktop software    | Runtime app catalog; publish/update/rollback without shell deploy or API restart                                      |
| Desktop model       | Tiling by default, dynamic split tree with master-stack preset                                                        |
| Windowed mode       | Global toggle floats all windows; toggling back restores the tiling tree                                              |
| Workspaces          | 1-9 virtual workspaces with independent layout trees                                                                  |
| SDR                 | WebUSB/WebSerial only; Firefox support must be verified and feature-detected                                          |
| SDR drivers         | RTL-SDR uses the adapted Apache-2.0 WebUSB baseline; HackRF uses the adapted MIT baseline; legal review before launch |
| Storage             | Local disk only; VPS-provider backups                                                                                 |
| Auth                | Email/password now; email backend later                                                                               |
| Accounts            | Free accounts by default; premium is $4.99/month, invites are premium; premium apps have 15-minute daily previews         |
| Deployment          | Single VPS, Docker Compose, Caddy                                                                                     |
| Design              | Extend the `sarahsforge.dev` visual language                                                                          |
| Domain              | Deferred; develop locally with configurable origins                                                                   |

The rationale and consequences for each decision are in `docs/decisions.md`.

## Start-of-session checklist

1. Read `docs/status.md` for the current phase, last session's work, next actions, and blockers.
2. Read `docs/roadmap.md` for phase scope and exit criteria.
3. Read `docs/decisions.md` for accepted and open decisions.
4. Read the domain document for the area being changed:
   - `docs/product.md`
   - `docs/architecture.md`
   - `docs/desktop-shell.md`
   - `docs/app-platform.md`
   - `docs/sdr.md`
   - `docs/dect.md`
   - `docs/trunking.md`
   - `docs/sitesim.md`
   - `docs/security.md`
   - `docs/licensing.md`
   - `docs/operations.md`
   - `docs/testing.md`
5. Run `git status` and inspect recent commits before changing anything.
6. Confirm the task belongs to the current phase, or record why the phase is changing.

## End-of-session checklist

This is mandatory. A session is not finished until the documentation reflects reality.

1. Update `docs/status.md`:
   - current phase and status
   - `Last updated` date
   - what was completed
   - what is in progress
   - exact next actions
   - blockers and risks
   - commands or tests run
   - a new append-only session log entry
2. Update `docs/roadmap.md`:
   - check off completed tasks
   - update phase status
   - do not mark a phase done unless its exit criteria are met
   - add follow-up tasks discovered during the session
3. Update the relevant domain document with any new behavior, constraints, or design.
4. Add any new decision to `docs/decisions.md`. If a decision changed, mark the old one superseded and add the replacement.
5. Update `docs/security.md` and `docs/licensing.md` if the change affects security, dependencies, licensing, or hardware drivers.
6. Record handoff notes clearly enough that a new agent can continue without reading chat history.
7. Never leave a decision only in chat or only in code comments.

## Phase workflow

Phase statuses:

- `planned` - scoped, not started
- `in progress` - active work
- `blocked` - cannot proceed; document the blocker
- `done` - all exit criteria met and documented

Rules:

- Work from the current phase. Do not silently expand scope.
- If a task is required for an earlier phase, finish it there or record the phase change.
- Do not mark a phase `done` based only on intent or partial implementation.
- Every phase must end with tests, documentation updates, and a status update.
- Phase 0 is a spike and decision phase. Spikes are throwaway unless explicitly promoted.
- Phase 7 scope is deliberately deferred. Do not commit to specific software packages until the Phase 5/6 gates.

## Documentation map

| Document                | Purpose                                                             |
| ----------------------- | ------------------------------------------------------------------- |
| `docs/README.md`        | Documentation index and start-here guide                            |
| `docs/status.md`        | Live state, current phase, next actions, blockers, session log      |
| `docs/roadmap.md`       | Phase scope, task checklists, exit criteria                         |
| `docs/decisions.md`     | Locked decisions, open decisions, rationale, status                 |
| `docs/product.md`       | Vision, audience, trial model, product boundaries                   |
| `docs/architecture.md`  | System topology, components, data model, request flows              |
| `docs/desktop-shell.md` | Boot, login, window manager, workspaces, design system              |
| `docs/app-platform.md`  | App bundles, catalog, hot publishing, content admin, sandbox        |
| `docs/sdr.md`           | WebUSB/WebSerial, RTL driver, DSP, browser matrix                   |
| `docs/nanovna.md`       | Spectrum VNA, NanoVNA serial protocol, and OSL calibration          |
| `docs/signal-library.md` | Saved signal discoveries, Signal Library API, and shell save flow |
| `docs/event-viewer.md` | Decoder event history, retention, event schema, and shell event bridge |
| `docs/adsb.md` | Spectrum ADSB, 1090 MHz Mode S decoding, aircraft display, and tests |
| `docs/spectrum-sweep.md` | Wideband hopping, FFT stitching, and waterfall behavior |
| `docs/security.md`      | Threat model, headers, auth, isolation, free-account/trial abuse    |
| `docs/licensing.md`     | GPL, contributor rights, clean-room process, notices                |
| `docs/open-source-audit.md` | GPLv3 publication gates, history audit, and remaining blockers      |
| `docs/inmarscope-benchmark.md` | InmarScope Aero 8400 WASM performance gate                         |
| `docs/operations.md`    | Local dev, deployment, zero-downtime, backups, runbooks             |
| `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSING.md` | Public project, contribution, security, and licensing policy |
| `docs/testing.md`       | Test strategy, golden data, hardware tests, CI gates                |
| `docs/dect.md`          | DeDECTive licensing, architecture, performance findings, next steps |
| `docs/trunking.md`      | Spectrum Trunking P25 control/voice, RadioFoundry licensing, RTL handoff |
| `docs/connect.md`       | Spectrum Connect groups, profiles, activity, moderation, and SSE delivery |
| `docs/activity.md`      | Task Manager presence, fleet visibility, analytics, and retention |
| `docs/feedback.md`      | Account bug reports, suggestions, admin triage, and shell notifications |
| `docs/settings-sync.md` | Cross-device app settings sync, Premium storage, and local fallback |
| `docs/customization.md` | Premium backgrounds, window transparency, and saved named workspaces |
| `docs/meshcore-trx.md` | MeshCoreTRX Pluto+ transceiver, WASM core, and TX safety |

## Architecture guardrails

- Go is the business-logic backend. Keep it a modular monolith until scale requires otherwise.
- SvelteKit SSR is the web tier for marketing and content. The desktop is client-rendered. No Node in production except the SSR web tier.
- Postgres is the source of truth for accounts, sessions, content, catalog, files metadata, and settings.
- Local disk is the only storage for app bundles, media, and user files. Do not introduce MinIO or object storage without an explicit decision.
- Caddy serves public immutable assets and proxies `/api` to Go. Cookies stay first-party through the same-origin `/api` path.
- App bundles are immutable and content-addressed. Publishing is an atomic filesystem rename plus a Postgres transaction.
- New app releases default to admin-only. Promote them through the Admin app; never make a brand-new app visible to everyone by default.
- All new apps are catalog apps, not built-in unless otherwise specified.
- App iframes run on a separate configurable origin. The shell owns WebUSB/WebSerial through the DeviceBroker.
- Assume app JavaScript is copyable. Gate paid functionality with server-side entitlements, not code secrecy.
- No hardcoded domains or origins. Use environment configuration. Local development must work without a domain.
- Keep the desktop layout and settings per account. Free accounts are persistent, not guests.
- No mock product UI. If a feature cannot be backed by real state or APIs yet, omit it from the desktop instead of shipping a placeholder.
- Do not add remote SDR streaming. The selected model is local WebUSB/WebSerial only.
- Every new decoder app must declare `eventlog.write`, use the shared `apps/shared/event-log.js` helper, and emit meaningful events to Event Viewer. Define its event types in the event-viewer documentation and cover at least one adapter path in tests.
- Every catalog app must include a `LICENSE` and, when it contains third-party or adapted code, a `NOTICE.md`/`THIRD_PARTY_NOTICES.md`. Declare credit metadata in `forge.app.json`; see the credits workflow below.

## Security rules

- Never commit secrets, keys, tokens, customer data, or `.env` files.
- Never rotate `FORGE_SESSION_SECRET` in production as routine maintenance or during a deploy. It encrypts Stripe, Resend, and Patreon credentials at rest and is used for stable session/IP hashing. Keep the existing value across deploys. Rotation is a planned migration that requires re-entering those credentials and may invalidate sessions; do it only with explicit approval and a tested recovery plan.
- Validate authorization on every account-scoped API request.
- Use secure, HTTP-only, same-site cookies and CSRF/origin checks.
- Keep strict CSP, Trusted Types where possible, and COOP/COEP for SharedArrayBuffer.
- Treat app iframes as untrusted unless explicitly reviewed. Use capability grants and postMessage RPC.
- Rate-limit login, free signup, premium trials, publishing, and file uploads.
- Record audit events for admin actions, publishing, entitlement changes, and account deletion.
- Follow `docs/security.md` for headers, free-account abuse, premium trial controls, upload handling, and incident response.

## Licensing rules

- Original project code is licensed `GPL-3.0-only`; see `LICENSE` and `LICENSING.md`.
- External contributions are accepted for catalog apps only. Shell, backend, deployment, and platform changes remain owner-maintained; see `CONTRIBUTING.md`.
- Never copy GPL source into clean-room drivers or clean-room apps.
- Record provenance for clean-room work in `docs/licensing.md`.
- `InmarScope` and IridiumScope are Sarah's software, but contributor copyright and third-party dependencies still require review.
- CHIRP-like and gpredict-like software must be clean-room implementations.
- `librtlsdr` and `libhackrf` are GPL-compatible with the project, but the current browser drivers are adapted Apache-2.0 and MIT code. Do not add GPL driver code without a provenance review.
- `iridium-sniffer` uses FFTW, which is GPL. No FFTW code is currently shipped; comply with GPLv3 and record provenance if it is added.
- Add third-party notices when dependencies are introduced.
- No hosted CI is used. Run the local checks before release.

### Credits and notices workflow

The product uses a hybrid model: per-app files are canonical, and the shell provides the user-facing index.

For every new or changed catalog app:

1. Keep the app's `LICENSE` in the app bundle.
2. Add `NOTICE.md` or `THIRD_PARTY_NOTICES.md` when the app uses third-party, adapted, vendored, or relicensed code. Include name, license, URL, and modifications.
3. Add display metadata to `forge.app.json`:

```json
{
  "license": "GPL-3.0-only",
  "copyright": "Copyright (C) 2026 Sarah Rose",
  "sourceUrl": "https://github.com/...",
  "credits": [
    {
      "name": "Third-party project",
      "license": "MIT",
      "url": "https://..."
    }
  ]
}
```

4. Update the repository `THIRD_PARTY_NOTICES.md` and the relevant provenance section in `docs/licensing.md`.
5. Publish the app. The publisher rejects declared `credits` that have no `NOTICE.md`, `THIRD_PARTY_NOTICES.md`, or `NOTICE` file in the bundle.
6. Open the built-in **Credits & licenses** app from the account menu and from the app window context menu to verify the app, credits, license link, source link, and readable notice.
7. Keep runtime attribution (map tiles, vendored assets, services) in the app where the content is used; the shell index does not replace it.

The shell index is backed by `GET /api/v1/credits`; the API reads the canonical notice file from the immutable app bundle. Do not put full license text or secrets into `forge.app.json`, and do not rely on the in-shell page as the only notice for a distributed bundle.

## Git rules

- Do not commit, amend, push, or create pull requests unless the user explicitly asks.
- Stage only intended files and never stage secrets.
- Inspect `git status`, `git diff`, and recent history before committing.
- Keep documentation updates in the same change as the behavior they describe.
- Use concise commit messages that match the repository style once a style exists.

## Testing policy

- Run targeted tests, checks, lint, and builds while implementing.
- Run the full Playwright suite only at a release/deploy gate, immediately before deploying.
- Do not run the full suite for iterative changes unless the user explicitly asks.
- Record the full-suite result in `docs/status.md` as part of the release evidence.

## Commands

The local boot demo is scaffolded. Use the real commands below.

- Setup: `pnpm install`
- Local database: `pnpm db:up`, `pnpm db:down`, `pnpm db:logs`
- Local stack: `pnpm dev:all` (starts Postgres, the Go API, and SvelteKit together)
- Web only: `pnpm dev`
- API only: `pnpm dev:api`
- Frontend checks: `pnpm check`, `pnpm lint`, `pnpm format`
- Frontend build: `pnpm build`
- Browser tests: `pnpm test:e2e`, `pnpm test:e2e:ui`
- Go tests: `TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' go test ./services/api/...`
- Go checks: `go vet ./services/api/...`, `go build ./services/api/...`
- Admin CLI: `go run ./services/api/cmd/forge-admin list|passwd|promote|demote|release`
- Local app publish: `go run ./services/api/cmd/forge-app publish <dir> --visibility admin --rollout 0`
- OpenITC core build: `bash apps/openitc-core/build_web.sh`
- Spectrum Trunking core build: `bash apps/trunking-core/build_web.sh`
- Spectrum TV core build: `bash apps/tv-core/build_web.sh`
- Spectrum TV core check: `node apps/tv-core/check_web.mjs`
- MeshCore core build: `bash apps/meshcore-core/build_web.sh`
- MeshCore core check: `node apps/meshcore-core/check_web.mjs`
- Spectrum Trunking hardware test: `FORGE_TRUNKING_HW=1 pnpm test:e2e apps/web/e2e/trunking.spec.ts --headed`
- Spectrum VNA hardware test: `FORGE_NANOVNA_HW=1 pnpm test:e2e apps/web/e2e/nanovna-hw.spec.ts --headed`
- Spectrum Digi RTTY loopback check: `node apps/digi-app/check_rtty.mjs`
- Spectrum ADSB decoder check: `node apps/adsb-app/check_adsb.mjs`
- Spectrum SDR squelch check: `node apps/sdr-app/check_squelch.mjs`
- Spectrum Digi PSK31 loopback check: `node apps/digi-app/check_psk31.mjs`
- Spectrum Sweep Airspy test: `FORGE_SWEEP_AIRSPY_HW=1 pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts --grep stitches --headed`
- Local load test: `pnpm loadtest:dev -users 24 -concurrency 16 -polls 1000` (loopback API/Postgres only; never production)
- Spectrum TV hardware test: `FORGE_TV_HW=1 pnpm test:e2e apps/web/e2e/tv.spec.ts --headed`
- Deployed app publish: `pnpm app:publish <dir> [--visibility admin|all] [--rollout N]` (builds/transfers locally; source stays local)
- Password reset: `FORGE_NEW_PASSWORD='...' go run ./services/api/cmd/forge-admin passwd <email>`
- Production deploy: `pnpm run deploy [release]`, `pnpm deploy:status`, `pnpm deploy:rollback` (local build + image transfer via `sshm`; server has no source checkout). Use `pnpm run deploy` because `pnpm deploy` is a built-in command.
- Local-only deploy scripts: `pnpm deploy:local`, `pnpm deploy:status:local`, `pnpm deploy:rollback:local`
- Production stack controls: `pnpm stack:down`, `pnpm stack:logs`
- Production backup: `sshm exec SpectrumDesktop 'cd /srv/forge && ./deploy/backup.sh'`
- Production restore: `sshm exec SpectrumDesktop 'cd /srv/forge && ./deploy/restore.sh <dump> [apps archive] [media archive]'`
- Local URLs: `http://127.0.0.1:5173`, `http://127.0.0.1:8080`, `http://127.0.0.1:5173/capabilities`

Notes:

- `scripts/dev.sh` resolves the local Node toolchain. If Node is not on `PATH`, set `FORGE_NODE_BIN` to the toolchain bin directory.
- Root `go test ./...` does not work with the current `go.work` layout; target the module path explicitly.
- Postgres migrations run automatically when the API starts.
- `FORGE_BOOTSTRAP_ADMIN_EMAIL` promotes that account to `admin` on API startup. Set it in the local ignored `.env` or the host environment.
- Release notifications: deploy assets first, then publish a new version from the Admin app or `forge-admin release [version]`. Clients poll the version and prompt for a restart.
- Capacity is not load-tested. Production is a 1 vCPU / 961 MiB host; planning estimate is 150-250 comfortable concurrent desktops and a 300-500 ceiling. Add an Argon2 concurrency gate, throttle session last-seen writes, and run load tests before broad promotion.
- The production-shaped blue/green Compose stack exists, but this local environment cannot create Docker bridge networks. Use the host-network DB helper for development and validate deploy/rollback on the VPS.
- Deploy state lives in the ignored `deploy/runtime/` directory; never commit it.
- Deployment commands and caveats are documented in `docs/operations.md`.

Update this section whenever scripts or ports change.

## Definition of done

A task is done when:

- the implementation matches the relevant domain document, or the document is updated
- tests cover the behavior and pass
- security and licensing implications are reviewed
- app license, notice file, manifest credits, `/api/v1/credits`, and the Credits & licenses view are updated when app dependencies change
- `docs/status.md` and `docs/roadmap.md` reflect the new state
- any new decision is recorded in `docs/decisions.md`
- the next action is unambiguous for the next session

## Deploying and updating production

Development source stays local. The production VPS has no application source checkout; it keeps only `/srv/forge/deploy`, `/srv/forge/.env`, and `/srv/forge/apps`.

Production host: `SpectrumDesktop` (`spectrumdesktop.com`). Provider and network details stay in the private operations record.

Standard release flow:

```text
pnpm check
pnpm lint
pnpm build
pnpm test:e2e
pnpm run deploy <release-tag>
pnpm deploy:status
```

`pnpm deploy` builds the API and web images locally, streams them to the VPS with `sshm`, and runs the blue/green release there with `FORGE_SKIP_BUILD=1`. It starts the inactive color, waits for health, reloads Caddy, drains the old color, and publishes the release notice. Do not publish a release notice before the assets are live.

Do not change `FORGE_SESSION_SECRET` during a release. Deploys must preserve `/srv/forge/.env`; changing the session secret breaks encrypted Stripe/Resend/Patreon settings and the webhook signing secret.

When deploy scripts, Compose, or the Caddy template change, sync those operational assets first:

```text
pnpm deploy:sync
pnpm run deploy <release-tag>
```

The server deploy assets live in `/srv/forge/deploy`; `.env` is root-only. Never copy `.env`, Postgres data, or app bundles into git.

App-only updates do not need a shell release:

```text
pnpm app:publish apps/dect-app --visibility admin --rollout 0
```

`pnpm app:publish` publishes an admin-only CANDIDATE by default without changing LIVE. In Admin → App Catalog, test it with `[ open candidate ]`, then use `[ publish live ]`; `[ withdraw ]` is the emergency path. The command streams the bundle to the server and uses the active API container.

Rollback:

```text
pnpm deploy:rollback
```

Only local-only deployment uses `pnpm deploy:local`, `pnpm deploy:status:local`, and `pnpm deploy:rollback:local`. These require a local Docker Compose stack and are not the production path.

Useful remote checks:

```text
sshm exec SpectrumDesktop 'cd /srv/forge && ./deploy/status.sh'
sshm exec SpectrumDesktop 'cd /srv/forge && docker compose --env-file .env -f deploy/compose.yml --profile blue --profile green logs --tail 100'
curl -fsS https://spectrumdesktop.com/api/v1/health
```

Stripe registration is configured in the admin-only Stripe app. Resend email is configured in the admin-only Resend Email app with an encrypted API key and from/reply-to addresses; verification and password-reset emails now use it. Account signup is free; premium access is an optional `$4.99/month` Stripe subscription. Stripe and Resend secrets are encrypted at rest with keys derived from `FORGE_SESSION_SECRET`; rotating that secret requires re-entering those credentials. Guest mode has been removed; legacy guest endpoints return `410 Gone`.

## Current state

ForgeDesktop is prepared for GPLv3 publication but remains private pending history sanitization and contact-alias setup. It is in Phase 0 (`in progress`) with early Phase 1, Phase 2, Phase 3b, Phase 5, and Phase 6 scaffolding. The local stack uses Postgres-backed accounts, Argon2id passwords, opaque session cookies, free accounts, optional premium subscriptions, server-tracked premium-app trials, an admin app, customer billing tools, account-scoped desktop layout persistence, blue/green deployment scripts, a hot-publishing app catalog, real RTL-SDR/HackRF WebUSB diagnostics, a shell DeviceBroker with a dynamic-app MessagePort IQ bridge, a live MIT DeDECTive dynamic catalog app, and a GPLv3 OpenITC ITC monitor with an RTL bias tee option. The visible brand is SpectrumDesktop; internal `forge` identifiers remain. Spectrum Trunking is a production admin-only candidate (`trunking@0.1.5`) with live RTL-SDR P25 Phase 1 control-channel decode; continuous voice and return-to-control validation are pending. Production release `spectrum-20261206-67` is active green with the 7-day Premium trial enabled; DECT is live as `DECT` 1.0.1. Spectrum Digi `0.2.0` is a local admin-only multi-mode RTTY/PSK31 audio modem with AudioWorklet receive, local TX synthesis, mode-specific loopback self-tests, a click-tuned waterfall, and shell-brokered serial RTS/DTR PTT; real microphone/line/TX/PTT and RF audio validation are pending. The IQBus and POCSAG decoder are planned but not implemented; see `docs/iqbus.md`. The Multi-SDR Test fixture has been removed. Spectrum SDR is live on production at `spectrum-sdr@0.6.21` (all users, 100%) with the squelch fix; `0.6.22` is an admin-only Decode-presets candidate. The SDR app is hardware-validated on an RTL-SDR Blog V4 with a draggable software VFO on the spectrum, drag-to-pan waterfall tuning, resizable FFT, and incremental waterfall. `0.5.0` adds PlutoSDR/PlutoSDR+ support, AD9361 gain and IIOD streaming, signed-12-bit conversion, and source-specific tuning; Pluto, HackRF, and Airspy app paths are not hardware-validated. Customer billing management, premium access, app-update notifications, the login capability panel, cross-workspace app persistence, and 15-second catalog polling are deployed. First-login onboarding, billing-free invitation links, SEO/AEO assets, and 10px gaps around and between tiled windows are deployed. The customer app iframe issue at `www.spectrumdesktop.com` was resolved; customer sessions can open catalog apps. New apps publish admin-only by default, then promote to all users. Account recovery, device management, admin suspension/comp/grace/reset links, shared Postgres rate limits, Stripe webhook dedupe, backup scripts, and legal pages are live on release `spectrum-20261130-53`. The fake SDR, files, and terminal apps have been removed. Free/premium accounts, premium-app previews and paywalls, a tabbed Admin console, admin premium flags, account-scoped 90-150% display scaling, a grouped/searchable app catalog with hardware filters, top-10 app usage on the empty desktop, PWA installability, a password-verified lock screen, drag-to-workspace, per-app error boundaries, DEV badges for admin-only catalog candidates, and the automatic public changelog are live on release 53. OpenITC is live at 0.1.0/all/100% but is not hardware-validated against real ITC traffic. MeshCore 0.1.2 is a live dynamic `decode` app with an MIT MeshCoreSniffer WASM core, RTL-SDR DeviceBroker input, public/private channel keys, chat, nodes, map, and packet inspector; live hardware validation is still pending. KissConsole 0.1.1 is a dynamic catalog app published admin-only; it is not hardware-validated with a real TNC. Predict 0.1.4 is LIVE/all/100% with a Sky View dot visibility fix. Spectrum Connect 0.1.0 is live/all/100% as a group-first `social` catalog app with profiles, public/private groups, single-use invites, durable SSE chat, private-by-default activity, avatars, reports, blocks, and Admin moderation. Legal copy, offline shell caching, monitoring/alerting, the restore drill, and remaining desktop hardening are still open. A fully automatic public changelog is live in release 53: the top bar has a history panel with account-only public shell/app entries, browser-local unread state, and Admin hide/delete corrections; releases 36–38 generated shell entries, and Predict 0.1.4, Spectrum SDR 0.5.0, MeshCore 0.1.2, and DECT 1.0.1 generated app entries, with no historical backfill. Task Manager is live in release 54 with account presence, admin Fleet visibility, and an admin Analytics tab for adoption, session length, device cohorts, and premium/free retention. Threaded feedback is live on release 64: signed-in accounts can submit bug reports/suggestions from the account menu, and admins can exchange messages with reporters until a report is closed. Premium cross-device app settings sync is implemented locally for Predict, Trunking, MeshCore settings, and TV, with local-only free-account notices. Premium background uploads, global window transparency, and saved named workspaces are implemented locally; free customization remains unchanged. MeshCoreTRX is implemented locally for PlutoSDR+ RX and half-duplex TX; Pluto RX hardware validation passes and TX/peer validation is pending. Signal Library V1 is a production admin-only candidate at 0%: a server-backed discovery service plus catalog app and shell-owned save dialog; Spectrum SDR `0.6.16` is its admin-only source candidate, while `0.6.3` remains live. Event Viewer `0.1.0` is a production admin-only candidate with a Postgres event log, 30/90-day free/Premium retention, 100k/300k caps, shell event bridge, and decoder adapters; it can save selected events into Signal Library with the original decoder source. It is not yet promoted to all users. Spectrum ADSB `0.1.0` is a production admin-only candidate with a clean-room DF17/18 ADS-B decoder, Event Viewer `adsb.aircraft` events, RTL reception validated locally, and synthetic 2.4/3/4 MS/s tests; Airspy/RF validation remains pending. Spectrum Sweep `0.1.9` is a production admin-only candidate for wideband Airspy/RTL-SDR/HackRF hopping/stitching with source-specific gain and bias/DC controls; Airspy (10/6 MS/s), RTL, and HackRF hardware sweeps pass. Spectrum TV `0.2.0` is a production admin-only candidate with a default DVB-S mode at 1250.000 MHz (QPSK, 1 Msps, FEC 1/2, 2 MS/s, gain 30, RF amp on), a HackDVBS-compatible worker encoder, live H.264 preview-canvas transport, and a selectable MPEG-2 test transport; NTSC-M remains selectable. DVB-S has not been validated over RF. The shell is release `spectrum-20261206-67` (active green). Inmarsat `0.2.4` is a production admin-only IQ/decode app with real-time WAV playback, SDR-style zoom/pan, click-to-place decoder tuning, Aero 8400 decode, AMBE voice playback, and Event Viewer summaries; the shell has a built-in Credits & licenses app backed by per-app notice files and `/api/v1/credits`; live SDR and Inmarsat-C/EGC are next. Spectrum VNA is published to production as an admin-only `nanovna@0.1.0` candidate for NanoVNA-H/H4 with a generic shell serial lease, guided in-app OSL calibration, SWR/Smith views, and local `.s1p` export; a real NanoVNA-H sweep passes, while real calibration standards and H4/V2 support remain pending. Capacity work is implemented locally: Argon2 concurrency is capped by `FORGE_ARGON2_CONCURRENCY`, session presence writes are throttled, polling is jittered/visibility-aware, and the loopback-only dev load test passes 24 concurrent logins plus 1,000 authenticated catalog requests. The full 100/250/500/1,000 envelope remains pending. See `docs/status.md` for the exact next actions.
