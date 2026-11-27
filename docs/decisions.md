# ForgeDesktop Decisions

This is the durable decision log. A decision is not real until it is recorded here.

Status values:

- `accepted` - current direction
- `open` - unresolved; do not build around a guess without recording one
- `superseded` - replaced by a later decision; keep for history
- `rejected` - considered and declined

## Accepted decisions

| ID | Decision | Rationale and consequences |
|---|---|---|
| D-001 | Go backend on Linux | Matches the existing ecosystem and VPS deployment model. Keep it a modular monolith until scale requires otherwise. |
| D-002 | SvelteKit + TypeScript frontend | One frontend stack for marketing and the desktop, with strong animation and component ergonomics. |
| D-003 | SvelteKit SSR web tier plus Go API | Dynamic product, blog, and page content needs server rendering for SEO and social previews. Node is limited to the web tier; Go owns business logic. |
| D-004 | Postgres is the source of truth | Accounts, sessions, content, catalog, files metadata, settings, and audit data live in Postgres. Local browser storage is a cache, not the authority for paid accounts. |
| D-005 | Local disk only for primary storage | App bundles, media, and user files live under `/srv/forge`. Do not introduce MinIO, R2, or object storage without a new decision. |
| D-006 | VPS-provider backups | The hosting provider supplies backups. Still document and test an application-level restore drill; provider snapshots alone do not prove recoverability. |
| D-007 | Single VPS with Docker Compose and Caddy | Simple, auditable deployment. Caddy handles TLS, static assets, `/api` proxying, and release routing. |
| D-008 | Tiling by default with a dynamic split tree and master-stack preset | Gives the i3-like feel users expect from the brand while supporting mouse-driven splits, swaps, and resizing. |
| D-009 | Global windowed mode floats all windows | One clear toggle in the top bar. Floating geometry is preserved and the tiling tree is restored when toggling back. Per-window float overrides also exist. |
| D-010 | 1-9 virtual workspaces | Matches the existing site's workspace bar and gives each workspace an independent layout tree and mode. |
| D-011 | Runtime app catalog with hot publishing | New apps and updates are immutable bundles plus an atomic catalog flip. No shell deploy or API restart is required. |
| D-012 | Products, blog, and pages are dynamic content | Admin edits are stored in Postgres, rendered through SvelteKit SSR, and published without a deploy. Media lives on local disk. |
| D-013 | App iframes run on a separate configurable origin | Provides real isolation from the shell. Capabilities and postMessage RPC are required to reach shell services. |
| D-014 | The shell owns WebUSB/WebSerial through the DeviceBroker | Centralizes permission UX, device locking, and multi-tab ownership. Apps receive data streams, not direct hardware access. |
| D-015 | WebUSB/WebSerial only; no remote SDR streaming | The product targets local hardware. Do not add an rtl_tcp/SDR++ remote path without an explicit decision. |
| D-016 | Clean-room RTL-SDR first, HackRF later | Superseded for RTL-SDR by D-037. Avoids shipping GPL driver code; HackRF remains a later feasibility gate. A GPL source-download fallback still requires a new decision. |
| D-017 | Firefox support is new and must be feature-detected | Superseded by D-029 after measurement. Runtime capability detection remains mandatory. |
| D-018 | Email/password auth now; email backend later | Superseded by D-053. Email/password auth shipped first; verification and reset are now implemented with Resend. |
| D-019 | 15-minute server-enforced guest demo | Superseded by D-059. Guest mode was replaced by persistent free accounts. |
| D-020 | Design extends the `sarahsforge.dev` language | Superseded by D-043. Reuse the palette, monospace labels, polybar/workspace motif, and tiled panes, now through the SpectrumDesktop radio-spectrum identity. |
| D-021 | Domain is deferred; origins are configurable | Develop locally without a domain. No hardcoded hostnames. App origin and API base come from environment configuration. |
| D-022 | App JavaScript is treated as copyable | Paid functionality is gated by server-side entitlements. Do not rely on code secrecy. Signed URLs are a later option, not a v1 requirement. |
| D-023 | Phase 7 app scope is deliberately deferred | Decide which ports/apps ship after Phase 5 and Phase 6. Avoid committing to CHIRP/gpredict/IridiumScope/InmarScope sequencing too early. |
| D-024 | Node runs only as the SSR web tier in production | The desktop remains client-rendered. Go owns all business logic, data access, and background jobs. |
| D-025 | App and content publishing use local-disk atomic writes | Immutable content-addressed app paths, temp-file uploads, `fsync`, atomic rename, then a Postgres transaction. Rollback is a pointer change. |
| D-026 | Phase 0/1 uses temporary HMAC-signed demo sessions | Superseded by D-028. The demo path is removed; it must not be restored for production. |
| D-027 | Set COOP/COEP through the SvelteKit server hook | Cross-origin isolation is required for SharedArrayBuffer. The SSR hook sets `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`; Caddy mirrors this in production. Consequences: cross-origin embeds need CORP, and the app iframe origin must be configured explicitly. |
| D-028 | Postgres-backed opaque sessions and Argon2id passwords | Users and sessions live in Postgres. Cookies carry random opaque tokens; only their SHA-256 hashes are stored. Passwords use Argon2id. Guest sessions were later removed by D-059; account sessions remain revocable by deleting the row. Email verification and password reset are implemented by D-053. |
| D-029 | Chromium/Edge is the SDR target; Firefox is best-effort shell and WebSerial | Measurements on Firefox `160.0.1` showed no WebUSB or WebGPU, while WebSerial, SharedArrayBuffer, and isolation work. Chromium and Edge support the required SDR APIs. Revisit Firefox if a later build exposes `navigator.usb`. |
| D-030 | No mock UI features; ship real behavior or omit the feature | Fake SDR, fake files, placeholder terminals, inert toggles, and static notifications were removed. A feature must be backed by real state or APIs, or it must not appear in the desktop. Clearly labeled test fixtures belong in tests, not the product UI. |
| D-031 | Admin role with server-authorized admin APIs and a real admin app | The `users.role` field supports `admin` and `member`. Admin endpoints require an admin session. Admins can promote/demote users, revoke sessions, read the audit log, and publish release notices. Self-demotion and removing the last admin are blocked. A bootstrap admin email is promoted on API startup. |
| D-032 | Release notices use a DB-backed system version and client polling | The admin app sets `release_version` after assets are deployed. Clients poll `/api/v1/system/version` every 30 seconds, on visibility change, and immediately after an admin publishes. A changed version shows a restart notification and toast. The shell never reloads automatically; the user clicks restart to load the new assets. |
| D-033 | Zero-downtime deploys use blue/green containers and a Caddy reload | API and web tiers run as blue/green Compose profiles. The deploy script builds immutable release-tagged images, starts the inactive color, waits for health, rewrites the Caddyfile, reloads Caddy gracefully, drains the old color, then publishes the release notice. Old containers are stopped but retained for rollback. |
| D-034 | Database migrations must be expand/contract | A blue/green deploy may run old and new API code briefly at the same time. Additive migrations only; destructive changes wait for a later release after old code is gone. |
| D-035 | App releases publish admin-only first, then promote by visibility and rollout | The publisher writes an immutable local bundle and records an `app_releases` row. New releases default to `admin`/0%. Admins promote to `all` with a rollout percentage. The catalog is filtered server-side; app assets are publicly served from the app origin. Admin-only is a catalog gate, not file secrecy. |
| D-036 | Account desktop layouts are per-user JSONB with debounced client autosave | Paid accounts store workspace trees, windows, geometry, modes, z-order, and active workspace in `desktop_layouts`. The shell restores and sanitizes the payload, clamps geometry, and autosaves on change with a keepalive flush. Every account persists; guest mode was removed by D-059. This satisfies the Phase 3b reload requirement without browser storage as the authority. General settings sync remains Phase 4 work. |
| D-037 | RTL-SDR uses an adapted Apache-2.0 `rtlsdr.js` WebUSB driver | The driver is permissively licensed, browser-capable, and supports R820T/R828D dongles without linking GPL `librtlsdr`. The trusted shell DeviceBroker now owns WebUSB. Apache copyright/license notices are retained and provenance is recorded in `THIRD_PARTY_NOTICES.md`. A GPL source-download model remains a separate future decision. |
| D-038 | HackRF uses an adapted MIT `hackrf.js` WebUSB diagnostic | The MIT USB protocol layer avoids linking GPL `libhackrf`. The trusted shell DeviceBroker now owns WebUSB. MIT copyright/license notices are retained. The first scope is board discovery and RX IQ testing; TX and sweep require separate validation. |
| D-039 | DeviceBroker is the shell's exclusive hardware owner | Trusted built-in apps acquire broker leases instead of opening WebUSB directly. Web Locks prevent cross-tab ownership, and one lease per device prevents intra-tab collisions. The cross-origin IQ stream/capability bridge is the next layer for catalog apps. |
| D-040 | DeDECTive is MIT clean-room and narrowband-first | The DECT implementation is Sarah's original clean-room work. gr-dect2 is a protocol reference only; no source is incorporated. The first browser app targets narrowband/hopping; full-band 18.432 MS/s is deferred until WASM threading/SIMD proves real-time. The full ImGui/SDL2 UI is the next port. |
| D-041 | Built-in apps can be catalog-gated | Superseded by D-042 for DeDECTive. Built-ins can still be gated for other apps if needed. |
| D-042 | DeDECTive is a dynamic app with DEV/LIVE releases | DeDECTive is published as `dedective` with an immutable bundle and receives HackRF IQ through the shell DeviceBroker. Admin-only releases are DEV; all-user releases are LIVE. Promoting LIVE retires the previous LIVE release to DEV. This allows code updates without a shell deploy or restart. |
| D-043 | Public product brand is SpectrumDesktop | The shell UI, boot/login, wordmark, logo, favicon, wallpaper, copy, and user-facing app labels use SpectrumDesktop and a radio-spectrum identity: radio tower with spectrum waves, cyan/green/amber/magenta signal colors, and no fake tray icons. Supersedes D-020. The repository, Go module, `@forge/*` packages, `FORGE_*` environment variables, CLI names, deployment paths, and existing app IDs remain internal `forge` identifiers to avoid migrations; do not rename them without a separate decision. |
| D-046 | Resend is the email provider, configured from an admin-only app | The admin-only Resend app stores the Resend API key encrypted at rest with a key derived from `FORGE_SESSION_SECRET`, plus from address, from name, and reply-to. It can send a real test email. Verification and password-reset email flows now use this configuration (D-053). |
| D-047 | Spectrum SDR is a proprietary dynamic catalog app | The SDR client is a closed-source dynamic app using the shell DeviceBroker for RTL-SDR IQ. It reuses Sarah's original SignalScope DDC/AM/NFM/WFM DSP, adds a new WASM FFT/audio/browser layer, and excludes all GPL/AGPL and third-party decoder code. RTL-SDR is first; AM/NFM/WFM are the initial demodulators; IQ recording is deferred. DEV releases are admin-only; promotion is a separate catalog action. |
| D-045 | Registration is a $15/month Stripe subscription with encrypted admin credentials | Superseded by D-059. Stripe remains the premium provider, with encrypted credentials and signed webhook reconciliation. |
| D-044 | Initial production uses apex shell and www app origin | The initial deployment serves the shell at `https://spectrumdesktop.com` and app bundles at `https://www.spectrumdesktop.com` because `app.spectrumdesktop.com` has no DNS record. Caddy obtains automatic Let's Encrypt certificates for both hosts. `www` is not the canonical site; it redirects non-asset paths to the apex. Move to a dedicated app hostname when DNS is available, without changing the app bridge or capability model. |

| D-048 | Guest access is one 15-minute grant per IP per UTC day | Superseded by D-059. Guest mode was removed in favor of free accounts and per-app premium previews. |
| D-049 | Customers self-manage plans; admins manage customer billing | Customers see plan status and renewal/cancellation state in Settings and can use Stripe Billing Portal or in-app cancel/resume. Inactive customers can log into a billing-only screen and reactivate through Checkout. Admins get customer search, plan status, Stripe resync, cancel/resume, and session revocation. Administrator accounts are exempt from plans. Customer and admin changes are audited; no impersonation. |

| D-050 | First-login onboarding persists layout, gap, and accent preferences | New accounts choose tiled/windowed layout, a gap (default 20px), and an accent color before entering the desktop. Preferences live in `account_preferences`; existing accounts are backfilled complete, while new and invited accounts are onboarded once. |
| D-051 | Billing-free access uses single-use admin invitation links | Admins can create a seven-day, single-use invitation link. The server stores only its SHA-256 hash, creates a `member` account with `billing_exempt=true`, and never requires Stripe. Raw links are shown once, removed from the browser URL after reading, and audited. |
| D-052 | Static SEO/AEO metadata for the client-rendered shell | Social and search crawlers receive static title, description, canonical, Open Graph/Twitter, robots, sitemap, and JSON-LD metadata from `app.html`; `og-image.png` is served from local disk. The SPA remains client-rendered. |
| D-053 | Account recovery uses one-time hashed tokens with live session revocation | Email verification and password reset use `account_action_tokens` with SHA-256 token hashes, expiry, purpose separation, and single use. Password reset revokes all sessions; password change preserves the current session and revokes the rest. Session lookup reads the live `users.role`, and role changes revoke the target's sessions. |
| D-054 | Rate limits are shared in Postgres | Login, signup, premium-trial, and password-recovery limits use fixed windows in `rate_limits`, keyed by hashed client identifiers. Limits survive restarts and blue/green switches. In-memory limiters remain only for unit tests and legacy wiring. |
| D-055 | Admin support controls are explicit, audited, and reversible | Admins can suspend/restore accounts, revoke sessions, grant/remove complimentary access, grant grace access, and create one-time password-reset links. Suspension blocks login and deletes sessions. Self-suspension and silent impersonation are not supported. |
| D-056 | Published app updates use candidates and preserve the current LIVE release | Publishing a new version defaults to an admin-only CANDIDATE and does not change LIVE. Admins test the candidate from the Admin app; promotion atomically moves it to LIVE and retains the previous LIVE release as PREVIOUS. Emergency withdrawal is separate. |
| D-057 | The lock screen verifies the current password server-side | Lock is available to account sessions only. `POST /api/v1/account/unlock` verifies the password with the existing Argon2id hash and login rate limit, then keeps the same session. The overlay is a privacy barrier, not a security boundary against someone with browser developer tools. |
| D-058 | PWA installability without offline shell caching | The shell serves a manifest, icons, and a no-cache service worker so SpectrumDesktop can be installed without service-worker caching delaying release assets. Offline shell caching requires a separate decision and update strategy. |
| D-059 | Free accounts replace guest sessions; premium is an upgrade | Signup creates a persistent free account without Stripe. Free accounts use regular apps and retain layout/settings. Premium is derived from active/trialing subscription, invitation `billing_exempt`, admin role, or unexpired grace access. Cancelled/lapsed paid accounts fall back to free rather than a billing-only gate. Guest creation is removed; legacy endpoints return `410 Gone`. Invite accounts remain premium. |
| D-060 | Premium is an app-level flag | Admins mark catalog apps premium. All eligible users see the app and its badge; premium accounts have unlimited access. The flag is on `apps`, not individual releases, so candidates and LIVE releases inherit it. |
| D-061 | Free premium-app previews are server-tracked per app/day | Free accounts get 15 minutes per premium app per UTC day. `app_trial_usage` records charged seconds and `app_trial_sessions` tracks active runs; start/stop endpoints serialize per user/app. The shell countdown is backed by server usage, and app content unmounts when the preview ends. App assets remain public, so this is a product access control rather than DRM. |
| D-062 | OpenITC is a proprietary dynamic app from relicensed SarahRose source | The ITC channelizer and PHY/FEC decoder are SarahRose's original OpenITC work, relicensed by the copyright owner for SpectrumDesktop. The browser build ships only the user-authored DSP/decoder and a new WASM/dashboard wrapper; it does not include the native GUI, librtlsdr, libusb, ZeroMQ, SQLite, GLFW, ImGui, or ImPlot. The app uses `sdr.rtl`, runs decode in a Web Worker, and maps beacons with runtime Esri World Imagery tiles. |
| D-063 | RTL bias tee is controlled through the DeviceBroker lease | Supported RTL-SDR dongles use RTL2832U GPIO 0 for the bias tee. Dynamic apps request it through `forge:sdr:start`; the shell opens the device with `biasTee` set to the app's choice. The driver drives GPIO 0 only when requested, preserves the Blog V4 GPIO 5 band control, and turns the bias tee off when the lease closes. OpenITC defaults the option off for safety. |

## Open decisions

| ID | Question | Needed by | Notes |
|---|---|---|---|
| O-001 | Production domain and hostnames | Before production deploy | Local dev uses `localhost` and `app.localhost`. |
| O-002 | Pricing, tiers, and entitlements matrix | Phase 8 | Free accounts are live; premium is $15/month per D-045/D-059. Additional tiers/entitlements remain open. |
| O-003 | When to enable Stripe | Phase 8 | Resolved by D-045/D-059: admins enter credentials in the Stripe app; free signup works without Stripe and premium upgrades use Checkout. |
| O-004 | Email provider | Phase 8, earlier if reset is needed | Resolved by D-046: Resend, configured in the admin app. |
| O-005 | Self-serve publisher portal | Phase 5 | Admin roles exist; the admin app and CLI cover early operations. A publisher portal is still open. |
| O-006 | Phase 7 app priority and v1 catalog | After Phase 5/6 gates | IridiumScope, InmarScope, CHIRP-like, gpredict-like, utilities. |
| O-008 | HackRF driver legal review | Phase 6 | RTL uses D-037; HackRF still needs a feasibility and licensing decision. |
| O-009 | Application-level backup retention and restore cadence | Phase 1 | Provider backups exist; define RPO/RTO and restore tests. |
| O-010 | Third-party app marketplace | Post-launch | Not part of the first platform. |
| O-011 | Remote SDR fallback | Post-launch, only if browser support fails | Currently rejected by D-015. |
| O-012 | GPL source-download section | Before shipping any GPL component | A source-download section can support GPL compliance, but combined-work boundaries, notices, build instructions, and legal review still apply. The current RTL driver is Apache-2.0 (D-037), so this is not needed for it. |
| O-013 | Production capacity and scale-up path | Before broad promotion | Current 1 vCPU / 1 GB host is estimated at 150-250 comfortable concurrent desktops (300-500 ceiling), with no load test. Decide when to move to 2 vCPU / 4 GB or 4 vCPU / 8 GB and whether Postgres moves off the VPS. |

## Decision format

When adding a decision:

1. Choose the next `D-` or `O-` ID.
2. State the decision and the rationale.
3. Record the consequences and any follow-up work.
4. If replacing a decision, mark the old one `superseded` and link its replacement.
5. Update `docs/status.md` if the decision changes the current phase or next actions.
