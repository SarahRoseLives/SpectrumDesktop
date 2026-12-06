# SpectrumDesktop Roadmap

This document is the phase plan and task checklist. `docs/status.md` is the short live-state view.

## Status legend

- `planned` - scoped, not started
- `in progress` - active work
- `blocked` - cannot proceed; blocker documented in `status.md`
- `done` - all exit criteria met

Do not mark a phase `done` based on partial implementation. Update the status and checkboxes as work lands.

## Phase overview

| Phase                               | Status        | Effort  | Depends on       | Exit summary                                                               |
| ----------------------------------- | ------------- | ------- | ---------------- | -------------------------------------------------------------------------- |
| 0 - Spikes and decisions            | `in progress` | S       | Planning         | Browser, driver, iframe, content, and restore feasibility recorded         |
| 1 - Foundation and release plumbing | `in progress` | M       | Phase 0          | Local stack, local checks, atomic static deploy, API blue/green, backups             |
| 2 - Identity, plans, entitlements   | `in progress` | M       | Phase 1          | Free accounts, premium plan, trials, account UI, audit                    |
| 3a - Desktop shell                  | `in progress` | L       | Phase 2          | Boot, login, top bar, workspaces, notifications, settings, PWA             |
| 3b - Tiling window manager          | `in progress` | L       | Phase 3a         | Split tree, master preset, mouse gestures, floating mode, persistence      |
| 4 - VFS and persistence             | `planned`     | M       | Phase 3b         | Files, settings, quotas, cross-device sync                                 |
| 5 - App catalog and dynamic content | `in progress` | L       | Phase 4          | Hot-publish apps and marketing content without deploy                      |
| 6 - SDR and hardware                | `in progress` | XL      | Phase 5          | RTL/HackRF WebUSB diagnostics, DSP, WebGPU/WebGL2, demo IQ, Firefox matrix |
| 7 - First software packages         | `planned`     | XL      | Phase 6          | HackRF, first-party apps, ports, clean-room CHIRP/gpredict                 |
| 8 - Monetization and pre-launch     | `planned`     | M       | Phase 5, Phase 6 | Stripe, email, legal, security review, beta readiness                      |
| 9 - Launch and iterate              | `planned`     | Ongoing | Phase 8          | Stable paid operation                                                      |

Effort is indicative for one experienced developer and is not a schedule commitment.

## Phase 0 - Spikes and decisions

Goal: prove the risky parts before committing to implementation.

- [ ] Verify WebUSB on the stated Firefox build, Chrome, and Edge. Chromium and Firefox `160.0.1` measured; Edge and real hardware pending. Firefox does not expose WebUSB on this build.
- [ ] Verify WebSerial on Firefox, Chrome, and Edge. Firefox and Chromium measured; Edge pending.
- [ ] Verify WebGPU vs WebGL2/WASM fallback behavior on the target browsers. Firefox lacks it; Chromium headless returned no adapter; real-browser check pending.
- [x] Prototype the tiling engine: split tree, master preset, drag-to-swap, drag-to-split, float-all mode. Split/swap/divider/float-all are inspected; split drop needs automated coverage.
- [ ] Prototype a cross-origin app iframe with `postMessage`, SharedArrayBuffer, and a fake DeviceBroker.
- [x] Spike SvelteKit SSR + Go API + Postgres locally without a domain.
- [x] Produce initial design tokens from the `sarahsforge.dev` palette and typography.
- [x] Add the `/capabilities` probe and Playwright smoke coverage for boot, login, tiling, windowed mode, drag, and divider resize.
- [x] Assess RTL-SDR feasibility and document licensing. D-037 selects the adapted Apache-2.0 browser baseline; add a real hardware sample test.
- [ ] Spike a dynamic product page rendered from Postgres through SvelteKit SSR.
- [ ] Spike an atomic local-disk app publish, catalog update, and rollback.
- [ ] Document the VPS-provider backup restore drill.
- [ ] Record Phase 0 findings in `docs/decisions.md`; promote only validated spikes.

Exit criteria:

- Browser and hardware risks are measured, not assumed.
- Clean-room driver feasibility and fallback are documented.
- Tiling, app iframe, and dynamic content approaches are validated or rejected.
- No legal blocker prevents Phase 1.
- Phase 1 scope is updated from findings.

## Phase 1 - Foundation and release plumbing

Goal: a working local and staging platform with zero-downtime release mechanics.

- [x] Create the monorepo: `apps/web`, `services/api`, `packages/*`, and `deploy/*`.
- [x] Install and pin the toolchain: Go, Node LTS, pnpm, Docker.
- [x] Scaffold the SvelteKit SSR shell and client-rendered desktop route.
- [ ] Add marketing pages and content routes to the SSR tier.
- [x] Scaffold the Go API with configuration, health checks, structured logging, and graceful shutdown.
- [x] Add Docker Compose: Caddy, SvelteKit web tier, Go API, Postgres. Images build; end-to-end Compose needs a bridge-capable host.
- [x] Add migration tooling and an initial schema baseline.
- [ ] Define `/srv/forge` local-disk layout and permissions.
- [ ] Implement atomic static release publishing with a `current` symlink. Superseded for now by blue/green web containers.
- [x] Implement Go API blue/green release behind Caddy health checks.
- [x] Add blue/green web deploys and rollback scripts.
- [ ] Add CI for Go tests, frontend checks, builds, and migrations. Deferred by D-109: hosted CI is not affordable; local checks are the gate.
- [ ] Add staging configuration and secret handling.
- [x] Add backup and restore scripts; document the provider-backed restore process.
- [ ] Run the restore drill on a clean staging host.
- [x] Create the initial design-token package.

Exit criteria:

- One command starts the local stack.
- A staging deploy completes without dropping requests.
- Static and API rollback are documented and tested.
- Local checks pass; hosted CI is deferred by D-109.
- `docs/operations.md` and `AGENTS.md` contain the real commands.

## Phase 2 - Identity, plans, and entitlements

Goal: free and premium accounts, recovery, and premium-app trials.

- [x] Add users, passwords (Argon2id), sessions, and secure cookies.
- [x] Add signup, login, and logout.
- [x] Add self-service password change.
- [x] Add session/device listing, revocation, email verification, and email-based password reset.
- [x] Add CSRF/origin checks and shared Postgres-backed auth rate limiting.
- [x] Add a global Argon2 concurrency gate with overload behavior; the local loadtest covers concurrent logins.
- [x] Add free account signup and persistent free-account desktops.
- [x] Derive premium access from paid subscriptions, invitations, admin, and grace access.
- [x] Add server-tracked 15-minute-per-app, per-UTC-day premium previews.
- [x] Add admin-managed premium app flags and premium badges.
- [x] Open premium paywalls through a desktop premium-info window before Stripe Checkout.
- [x] Add Patreon OAuth account linking and admin-selected Patreon tiers that grant premium.
- [ ] Add Turnstile and coarse device signals.
- [ ] Add plans and entitlements data model.
- [x] Add Premium cross-device app settings sync with shell-to-Go storage, local fallback, and free-account upgrade notices.
- [x] Add account settings and free/premium plan UI.
- [x] Add first-login desktop customization and account preferences.
- [x] Add Premium custom backgrounds, window transparency, and saved named full-desktop workspaces while keeping free customization unchanged.
- [x] Add admin bootstrap via CLI/env, admin APIs, and audit events. Signup/login and admin actions are audited.
- [x] Add a Resend configuration app with encrypted API key storage and test sends.
- [x] Add real verification/reset email flows using Resend.
- [x] Add admin suspension/restoration, complimentary access, grace access, and one-time support reset links.
- [ ] Add customer email/name change and account data export/deletion.

Exit criteria:

- Free signup, login, premium upgrade, trial exhaustion, and logout are covered by end-to-end tests.
- Account-scoped API requests cannot access another account's data.
- Premium trials are enforced server-side, not only in the client.
- Email verification and password recovery work end to end with Resend.

## Phase 3a - Desktop shell

Goal: the desktop exists and feels like the SpectrumDesktop identity.

- [x] Add boot sequence and free/premium login entry.
- [x] Rebrand the visible shell to SpectrumDesktop with a radio-tower/spectrum-wave logo and remove fake tray icons.
- [x] Add the top bar: workspace numbers, layout mode, clock, notifications, account.
- [x] Add 1-9 workspaces with independent state.
- [x] Add window chrome, launcher/start menu, and notifications.
- [x] Add shell feedback submission, admin triage, and new-report notifications.
- [x] Add threaded feedback conversations, closed-report reply blocking, a needs-reply filter, and notification-panel admin feedback inbox access.
- [x] Remove mock apps and inert settings; ship only real console, admin, settings, and update notifications.
- [x] Add settings shell, themes, wallpaper, and lock/logout.
- [ ] Add PWA offline shell caching. Manifest, icons, installability, and a no-cache service worker are implemented.
- [x] Add account-scoped interface text/display scaling with 90-150% presets.
- [x] Track app launches and show the account's top 10 used apps on the empty desktop.
- [x] Add Task Manager with account presence, open apps, durations, admin Fleet visibility, and admin analytics for adoption, session length, device cohorts, and premium/free retention.
- [ ] Audit admin access to individual-user activity detail and validate heartbeat/analytics volume at the 250-500 concurrent desktop gate.
- [x] Add KissConsole as a dynamic catalog app with a serial/BLE TNC bridge, KISS codec, connected AX.25 sessions, and AX.25 UI send/receive.
- [x] Add Predict with satellite.js, Leaflet map, TLE proxy, pass planning, Doppler, and footprints.
- [x] Add MeshCoreTRX as a PlutoSDR/PlutoSDR+ MeshCore transceiver app using MIT MeshCoreTRX PHY/engine work and a WASM core.
- [ ] Hardware-validate MeshCoreTRX Pluto+ TX and group/advert exchange against a real MeshCore peer. RX hardware validation passes.
- [ ] Hardware-validate KissConsole with real serial and BLE TNCs, including Bluetooth Classic SPP exposed as a serial port.
- [ ] Build Spectrum APRS as a separate APRS app for position, status, messaging, and map behavior; keep KissConsole free of APRS-specific logic.
- [ ] Add keyboard focus management, ARIA roles, and reduced-motion support.
- [ ] Add responsive single-column fallback for narrow screens.
- [x] Add Playwright smoke tests for boot, login, free-account, and desktop.
- [ ] Add a performance budget.

Exit criteria:

- A user can log in, open and focus windows, switch workspaces, and log out.
- Reload restores the session and the shell state.
- Free-account plan state and premium-app trials are visible and enforced.
- Accessibility and performance budgets pass.

## Phase 3b - Tiling window manager

Goal: a mouse-driven tiling desktop with a global floating mode.

- [x] Implement the pure TypeScript layout tree and commands.
- [x] Implement dynamic split tree with a master-stack preset.
- [x] Implement tiling titlebar drag for swap and drag-out-to-float.
- [x] Implement tiling titlebar drag for split drops and move-to-workspace drops.
- [x] Implement divider drag with minimum-size clamping. Divider double-click reset is pending.
- [x] Implement floating move, resize, z-order, and maximize; apps cannot be minimized.
- [ ] Add floating edge snapping.
- [x] Implement the global `[ TILING ]` / `[ WINDOWED ]` toggle that floats all windows.
- [x] Implement per-window float overrides and drag-out-to-float.
- [x] Implement drop ghosts and iframe-safe drag overlays.
- [x] Persist layout, floating geometry, active workspace, and mode per account.
- [ ] Add browser-safe keyboard equivalents.
- [ ] Add property tests for layout invariants.
- [x] Add Playwright pointer-drag tests for swap and divider resize.
- [ ] Add visual regression and keyboard tests.
- [x] Add Playwright coverage for floating windows, per-workspace windows, and active workspace across reload.
- [x] Add a right-click app menu with `open in new window`, which opens an authenticated standalone app browser tab.

Exit criteria:

- Tiling has no overlap and no orphan windows under all tested operations.
- Toggling windowed mode and back restores the tiling tree.
- Layout survives reload and re-login for paid accounts.
- Free-account layout persists.
- Interaction remains smooth with at least 15 windows.

## Phase 4 - VFS and persistence

Goal: files and settings feel like a real account-scoped operating system.

- [ ] Define the virtual filesystem metadata model.
- [ ] Add OPFS for large binaries and IndexedDB for metadata/settings.
- [ ] Add server-side file and settings APIs with authorization and quotas.
- [ ] Add local-first sync with version checks and conflict copies.
- [ ] Add file manager and text editor.
- [ ] Add upload, download, move, rename, delete, trash, and restore.
- [ ] Add export/import.
- [ ] Add general settings sync. Desktop-layout sync and per-app Premium settings sync are implemented.
- [ ] Add quota UI and server-side enforcement.
- [ ] Add backup/restore tests for file metadata and blobs.

Exit criteria:

- Paid files and settings persist across reload and devices.
- Quotas cannot be bypassed through the API.
- Free-account data is scoped and retained until deletion.
- Conflict behavior is documented and tested.

## Phase 5 - App catalog and dynamic content

Goal: add or update software and marketing content without downtime.

- [x] Define `forge.app.json` manifest and validation rules. JSON Schema and signatures remain pending.
- [ ] Add app SDK and capability RPC contract. The current handshake only passes app and session identity.
- [ ] Add app bundle builder with deterministic output. The publisher hashes an existing directory.
- [x] Add publisher CLI: validate, hash, atomically store, and publish. Signing and app-version rollback remain pending.
- [ ] Add Ed25519 publisher signing and verification.
- [x] Add `apps` and `app_releases` tables with admin/all visibility and rollout. Channels remain pending.
- [x] Add per-release disable and app kill switch.
- [ ] Add version compatibility filtering.
- [ ] Add catalog SSE updates. The shell polls the catalog for now.
- [x] Add a compact searchable catalog grouped by function with hardware filters and badges.
- [x] Allow admins to recategorize catalog apps without republishing.
- [ ] Add full app store UI. The launcher and Admin catalog panel are live.
- [x] Add cross-origin sandboxed app iframes and session handshake.
- [ ] Add capability prompts and RPC.
- [ ] Add DeviceBroker contract for USB/serial requests.
- [ ] Add app service-worker caching and offline launch behavior.
- [ ] Add products, blog posts, and pages content models.
- [ ] Add admin CRUD, drafts, preview, publish, version history, and audit.
- [ ] Add media upload and local-disk public media serving.
- [ ] Add SEO metadata and cache invalidation for dynamic content.
- [x] Add catalog integration tests for admin visibility, promotion, and kill switch.
- [x] Add Playwright coverage for launching a dynamic app.
- [ ] Add rollback and live catalog refresh tests.

Exit criteria:

- A new app can be published while users are active; no shell deploy or API restart occurs.
- An app update and rollback are visible without a page reload.
- A product page, blog post, and static page can be published without a deploy.
- App iframes cannot reach shell internals without capabilities.
- Paid apps are entitlement-gated server-side.
- Shell/API deployments are not required for catalog or content changes.

## Phase 6 - SDR and hardware

Goal: real browser-based radio with browser WebUSB drivers.

- [x] Implement the shell DeviceBroker: chooser, permissions, hotplug, locks, multi-tab ownership.
- [x] Implement the RTL-SDR WebUSB driver from the Apache-2.0 `rtlsdr.js` baseline, including R820T/R828D probing.
- [x] Add the built-in RTL Test hardware diagnostic and verify sample capture on an RTL-SDR Blog V4.
- [ ] Validate the RTL driver across more dongles, tuner variants, long runs, and hotplug.
- [x] Replace direct trusted-shell WebUSB with DeviceBroker ownership.
- [x] Add the cross-origin DeviceBroker IQ stream and capability bridge for dynamic apps; validate it on hardware.
- [x] Add the HackRF TX path, exclusive DeviceBroker TX lease, and `sdr.hackrf.tx` capability.
- [x] Build the Spectrum TV NTSC-M transmitter app as an admin-only candidate.
- [x] Add a default DVB-S mode at 1250 MHz with HackDVBS-compatible QPSK/FEC 1/2 encoding, live H.264 preview-canvas transport, and a bundled MPEG-2 test transport.
- [ ] Validate DVB-S receiver lock and picture/audio with the lab setup and external-clocked HackRF; verify long-run pacing and transport loop behavior.
- [x] Add a generic shell WebSerial serial-device lease for TNC and Spectrum VNA use.
- [x] Implement Spectrum VNA for NanoVNA-H/H4 with S11 sweeps, guided in-app OSL calibration, SWR/Smith views, and local Touchstone export.
- [ ] Validate Spectrum VNA OSL with real Open/Short/Load standards and a known antenna; validate NanoVNA-H4 and add a V2 protocol adapter.
- [ ] Implement serial radio and rotator profiles on the generic serial lease.
- [x] Add the Spectrum SDR DSP worker/WASM module and dynamic app (local DEV).
- [x] Validate Spectrum SDR IQ streaming on RTL-SDR hardware (Blog V4; FFT/waterfall/audio, AM/NFM/WFM, draggable software VFO).
- [x] Add USB/LSB demodulation with 2.4/3 kHz bandwidth and sideband rejection; native core and RTL hardware mode-switch checks pass.
- [x] Add a large scroll/click digit frequency readout synchronized with VFO tuning.
- [x] Add a draggable VFO on the spectrum, drag-to-pan center tuning on the waterfall, user-resizable FFT height/dB zoom, and smooth incremental waterfall rendering.
- [x] Publish Spectrum SDR LIVE after review.
- [x] Add RTL bias tee control through the DeviceBroker lease.
- [x] Add the SpectrumITC WASM decoder and dashboard dynamic app (local catalog and production admin candidate).
- [ ] Implement SharedArrayBuffer ring buffers with COOP/COEP.
- [ ] Implement WebGPU spectrum/waterfall with WebGL2/WASM fallback.
- [x] Implement WebAudio/AudioWorklet demod audio in Spectrum SDR (local DEV).
- [x] Fix Spectrum SDR squelch to gate on smoothed pre-demod channel power with hysteresis; add the WASM squelch check.
- [x] Implement local IQ recording and playback in Spectrum SDR. Recording uses a shell-owned RF64 WAV sink; playback supports WAV, raw IQ, and complex-float files. OPFS projects remain deferred.
- [ ] Add bundled demo IQ recordings and a synthetic signal generator for free accounts.
- [ ] Validate local IQ recording/playback across RTL/HackRF/Airspy/Pluto and long recordings >4 GiB; add recording from file playback if requested.
- [ ] Add Firefox, Chrome, and Edge capability detection and UX.
- [ ] Add hardware-in-the-loop tests and a 30-minute stability run.
- [ ] Benchmark sample rates, CPU, memory, and dropped samples.

Exit criteria:

- Live spectrum, waterfall, and demod work in the supported browser matrix.
- A free account can experience SDR with demo IQ without owning hardware.
- Device permissions and multi-tab locking behave predictably.
- Driver licensing and provenance are documented.

## Phase 7 - First software packages

Goal: prove the ecosystem with real apps.

- [ ] Decide the app priority order from Phase 5/6 findings.
- [ ] Add internal utility apps: terminal, file manager, text editor, system monitor.
- [ ] Validate Spectrum SDR on hardware, then promote the DEV catalog release LIVE.
- [x] Start SiteSim as a TX-only PlutoSDR+ P25 control-channel transmitter; RX is deferred to a clean-room phase.
- [ ] Hardware-validate SiteSim control-channel TX on PlutoSDR+ with a subscriber/SDR decoder and dummy load/attenuator.
- [x] Extract the native MIT SiteSim P25 TX core into `apps/sitesim-core`; exclude vendored GPL dsd-neo/mbelib-neo and the GPL libhackrf test helper.
- [x] Build SiteSim Site Config, Control Channel, broadcast log, arm/start/stop, and TX watchdog with a no-hardware core test; Pluto hardware validation remains.
- [ ] Add a clean-room uplink/ISP receiver and site responses after TX validation; do not link dsd-neo/mbelib-neo.
- [ ] Spike safe WebUSB Pluto full-duplex before any composite CC+voice repeat work.
- [ ] Port IridiumScope core and UI integration.
- [x] Benchmark the InmarScope Aero 8400 WASM DSP path at 2.048 MS/s. One channel at -432.875 kHz: native RTF 0.312, WASM RTF 0.375, 5,550 voice frames and 382 decoded frames; gate passed.
- [x] Benchmark InmarScope 4/8-channel load and Chromium Worker execution: one/four pass, eight is at real time; 2.4 MS/s performance-only passes for one/four. Cap the first release at four decoders and one monitored voice channel.
- [ ] Validate 2.4 MS/s decode with a signal-preserving capture or resampler before relying on that path.
- [x] Add per-app credit metadata, notice validation, `/api/v1/credits`, and the shell Credits & licenses app.
- [x] Add the Inmarsat catalog app (`inmarsat@0.2.4`, production admin-only candidate) with real-time WAV IQ playback, SDR-style zoom/pan, click-to-place decoder tuning, Aero 8400 decode, and AMBE voice playback.
- [x] Add the InmarScope Aero 8400 decoder core to Inmarsat, with AMBE voice playback and `inmarsat.voice` event output.
- [ ] Add Inmarsat-C/EGC decoding to Inmarsat before live SDR sources.
- [ ] Port InmarScope DSP/decoders and UI integration.
- [x] Add the DeDECTive single-channel decoder core and live HackRF probe as the user-facing DECT app.
- [x] Add Signal Library V1: account-scoped saved discoveries, shell-owned save dialog, PSDR integration, list/search/edit/delete, and source-app open.
- [x] Add Spectrum Sweep V1 for Airspy/RTL/HackRF wideband segment hopping, worker FFT, stitching, and waterfall.
- [x] Add Spectrum Digi RTTY audio modem with ITA2/Baudot, AudioWorklet receive, local TX synthesis, click-tuned waterfall, audio loopback self-test, and serial RTS/DTR PTT.
- [x] Add Spectrum Digi BPSK31 with Varicode, differential BPSK, polarity inversion, automatic phase locking, and PSK31 loopback/sample validation.
- [ ] Hardware-validate Spectrum Digi RTTY/PSK31 microphone/line input, TX audio into a radio, and RTS/DTR PTT with a real serial interface; then decide on the next audio mode.
- [x] Hardware-validate Spectrum Sweep on Airspy, RTL-SDR, and HackRF.
- [ ] Tune Airspy settle/overlap quality and add optional display normalization before wider publication.
- [ ] Attach optional waterfall thumbnails, collections, and automatic event capture after the V1 metadata flow is validated.
- [ ] Keep upstream DeDECTive ImGui/SDL2 UI and wideband mode deferred.
- [x] Package DECT (`dedective`) as a dynamic catalog app with DEV/LIVE releases and a DeviceBroker IQ bridge.
- [x] Port SpectrumITC to a dynamic catalog app with a Worker/WASM ITC decoder, beacon map, WIU board, and bias tee option.
- [x] Implement Spectrum Connect as a group-first dynamic `social` app with profiles, public/private groups, invitations, chat, durable SSE, activity, avatars, reports, blocks, and Admin moderation.
- [ ] Load-test Connect SSE, validate media backup/restore, QA the deployed admin-only `connect@0.1.0` candidate, then promote.
- [ ] Validate the SpectrumITC admin candidate against real ITC traffic on an RTL-SDR, then promote it.
- [ ] Validate the dynamic DECT bridge and voice/audio with an attached SDR.
- [x] Add Spectrum Trunking (`trunking`) with P25 Phase 1 control-channel decode on RTL-SDR.
- [x] Validate P25 voice-grant follow and IMBE decode with return-to-control on a live clear call.
- [ ] Observe live encrypted-grant skipping and confirm audible voice playback on the lab system.
- [ ] Promote Spectrum Trunking from an admin candidate after voice validation.
- [x] Add P25 conventional-channel mode, talk-group filtering, scanner hold/skip, and per-account scanner settings.
- [ ] Hardware-validate conventional P25 monitoring with a known lab channel.
- [x] Add control-channel supervision, PPM correction, and SCCB/primary reacquisition with a previous-channel fallback.
- [ ] Defer P25 Phase 2/TDMA, simulcast/LSM equalization, recording, and history.
- [ ] Keep full-band DECT scanning deferred unless WASM threading/SIMD proves real-time.
- [ ] Replace FFTW in iridium-sniffer with a permissive FFT or record GPL compliance.
- [x] Add the ACARS VHF multi-channel AM-MSK receiver and ARINC-style frame parser as a local candidate.
- [x] Add the ISM 433.92 MHz clean-room OOK receiver and EV1527 decoder as an admin candidate.
- [ ] Validate ISM against real remotes/weather sensors and add FSK/Manchester protocols before promotion.
- [x] Define the shell-owned IQBus contract: `iqbus`/`iqbus.publish` capabilities, VFO channel descriptors, `ci16le` frames, MessagePort fan-out, limits, and lifecycle.
- [x] Add a Spectrum SDR IQ Bus share control and one VFO channelizer publisher at 25/50 kS/s.
- [x] Add IQ BUS capability badges and catalog filter for bus-consuming and bus-publishing apps.
- [ ] Build the `pocsag` POCSAG decoder as an `iqbus` consumer with numeric/alpha messages, address filtering, and no direct SDR access. Decoder, address-prefix filtering, and synthetic E2E are implemented; real-RF validation remains.
- [x] Add no-hardware IQBus E2E using Spectrum SDR IQ-file playback and synthetic POCSAG vectors.
- [x] Add Spectrum ADSB `0.1.0` with a clean-room Mode S/ADS-B worker decoder, callsign/position/velocity display, map, and `adsb.aircraft` Event Viewer events.
- [ ] Capture 1090 MHz IQ at 2.4 MS/s or higher and hardware-validate Spectrum ADSB on RTL-SDR/Airspy before promotion.
- [ ] Add ADS-B surface position, Comm-B, and richer aircraft status after hardware validation.
- [x] Add Event Viewer V1 with a Postgres event log, 30/90-day free/Premium retention, 100k/300k caps, shell event bridge, source/level/time/text filters, detail JSON/raw, live refresh, clear, and decoder adapters.
- [x] Save selected Event Viewer events into Signal Library while preserving the original decoder source app and event metadata.
- [ ] Validate Event Viewer with real decoder traffic, confirm retention/cap eviction under local load, and review the privacy notice before promotion.
- [ ] Add CSV/JSON event export and per-app capture controls after V1 validation.
- [ ] Extend the DeDECTive core to expose per-packet metadata; DECT V1 logs call/voice events only.
- [ ] Implement clean-room CHIRP-like radio programming.
- [ ] Implement clean-room gpredict-like satellite tracking.
- [x] Add a HackRF WebUSB diagnostic from the MIT `hackrf.js` baseline and verify RX on a HackRF One.
- [x] Start/stop Spectrum TV NTSC transmission on a HackRF One at cable channel 58.
- [ ] Validate HackRF across firmware/board variants, NTSC television reception, DVB-S reception, RF cleanliness, and long-run stability.
- [ ] Publish each app through the catalog with rollback and licensing review.

Exit criteria:

- Each shipped app has a product page, catalog release, tests, and licensing notes.
- Ports do not require shell changes.
- Clean-room provenance is recorded for CHIRP/gpredict and drivers.

## Phase 8 - Monetization and pre-launch

Goal: ready to charge and operate.

- [x] Add Stripe Checkout, $15/month registration, encrypted admin credentials, and signed webhook handling.
- [x] Add the Stripe Billing Portal, in-app cancel/resume, and subscription-status UI.
- [x] Add inactive-customer billing-only access and reactivation Checkout.
- [x] Add admin customer search, plan status, Stripe resync, cancel/resume, and session revocation.
- [x] Add one-time billing-free invitation links for customers.
- [x] Add SEO/AEO metadata, structured data, sitemap, robots, and an Open Graph image.
- [x] Add a development-only one-time 7-day Premium trial with lazy login activation, a one-time welcome dialog, and test-account domain exclusion. This is not a production plan.
- [ ] Add a full plans/entitlements matrix. Free accounts and the single premium plan are implemented.
- [ ] Add automatic dunning/payment-failure handling and related emails. Admin grace access is implemented.
- [x] Add the email provider and verification/password reset flows.
- [x] Add terms, privacy, acceptable use, and refund pages. Counsel review remains pending.
- [ ] Complete the security review and threat-model checklist.
- [ ] Run load and capacity tests at 100/250/500/1,000 concurrent desktops plus login/signup bursts, and record the supported envelope. Local 24-user/1,000-poll smoke test passes; full envelope pending.
- [x] Throttle session last-seen writes before broad promotion.
- [ ] Right-size production: 2 vCPU / 4 GB for 500+ concurrent desktops, 4 vCPU / 8 GB for 1,000+.
- [ ] Run backup restore and disaster-recovery drills.
- [ ] Add metrics, alerts, uptime checks, and frontend error reporting. Request IDs, shared rate limits, and Task Manager activity analytics are implemented.
- [ ] Run a closed beta and record launch blockers.

Exit criteria:

- Subscription lifecycle works in Stripe test mode.
- Entitlements match the active subscription.
- Restore and incident runbooks are tested.
- Beta feedback is triaged into launch or post-launch work.

## Phase 9 - Launch and iterate

Goal: stable paid operation.

- [ ] Launch to paid users.
- [ ] Monitor activation, free-to-premium conversion, errors, and costs.
- [ ] Maintain app/content publishing and rollback.
- [ ] Expand the catalog based on demand.
- [ ] Revisit marketplace, third-party apps, and remote SDR only with explicit decisions.

## GPLv3 publication readiness

Goal: make the repository safe to publish without changing production behavior.

- [x] License original project and app code under `GPL-3.0-only`.
- [x] Preserve upstream MIT, ISC, Apache-2.0, BSD, and zlib notices.
- [x] Replace proprietary app license text; add root license and licensing matrix.
- [x] Audit all reachable history for credentials, `.env` files, runtime state, database dumps, and customer data.
- [x] Sanitize current documentation of personal production contact details and the VPS address.
- [x] Add README, CONTRIBUTING, and SECURITY.
- [x] Record that external contributions are app-only; shell and backend remain owner-maintained.
- [ ] Filter history or publish a fresh sanitized repository. Old commits still contain the removed contact details and VPS address.
- [ ] Create and monitor `support@spectrumdesktop.com`; the legal pages use it.
- [ ] Complete legal, trademark, and fork-naming review.
- [ ] Re-run the local release checks after publication-specific changes.
- [ ] Change GitHub visibility only after the gates above; no hosted CI is planned because of cost.

## Cross-phase workstreams

These are never "finished" in a single phase:

- Documentation: every behavior change updates the relevant doc and `status.md`.
- Security: review headers, auth, isolation, uploads, free-account abuse, and trial controls each phase.
- Licensing: record dependencies, provenance, and notices as they are introduced.
- Testing: add tests with each feature; keep the local check gates current.
- Operations: keep deployment, backup, and restore instructions current.
