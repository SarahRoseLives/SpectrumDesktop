# SpectrumDesktop Testing

## Principles

- Test behavior that would break the desktop, account isolation, publishing, or hardware path.
- Prefer automated tests for invariants; use hardware-in-the-loop where the browser cannot be simulated.
- Golden data is required for DSP and publishing flows.
- Every phase exit includes tests and a documented test run.

## Current test state

Run on 2026-11-29 with RTL-SDR and HackRF attached for the hardware checks:

| Check                                                                 | Result                                                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `pnpm check`                                                          | Pass, 0 errors and 0 warnings                                                               |
| `pnpm lint`                                                           | Pass                                                                                        |
| `pnpm build`                                                          | Pass                                                                                        |
| `pnpm test:e2e`                                                       | Pass, 79 headless tests; 23 hardware-gated/environment tests skipped by default.                                    |
| `FORGE_RTL_HW=1 pnpm test:e2e --grep "RTL Test reads" --headed`       | Pass, 1 hardware test on RTL-SDR Blog V4 / R828D                                            |
| `FORGE_RTL_HW=1 pnpm test:e2e apps/web/e2e/sdr.spec.ts --grep "records IQ to a local disk WAV" --headed` | Pass: records live RTL IQ through the shell file sink and verifies the RF64 WAV metadata |
| `FORGE_HACKRF_HW=1 pnpm test:e2e --grep "HackRF Test reads" --headed` | Pass, 1 hardware test on HackRF One                                                         |
| `FORGE_TV_HW=1 pnpm test:e2e apps/web/e2e/tv.spec.ts --headed`        | Starts/stops a real HackRF DVB-S transmission at 1250 MHz; requires external clocking for receiver validation |
| `FORGE_FAKE_CAMERA=1 pnpm test:e2e apps/web/e2e/tv.spec.ts` | Pass: Spectrum TV switches to NTSC-M, acquires a fake camera stream in the app iframe, and selects the camera source |
| `pnpm test:e2e apps/web/e2e/ism.spec.ts` | Pass: synthetic EV1527 and AlectoV1 decode + ISM catalog/app load; RTL hardware test is opt-in |
| `pnpm test:e2e apps/web/e2e/acars.spec.ts` | Pass: ARINC frame parser and ACARS multi-channel app load |
| `pnpm test:e2e apps/web/e2e/activity.spec.ts` | Pass: Task Manager session view, admin Fleet, and Analytics adoption/device/premium panels |
| `pnpm test:e2e apps/web/e2e/feedback.spec.ts` | Pass: account submission, browser capability context, admin notification, notification-panel feedback inbox deep link, threaded admin/reporter replies, needs-reply state, closing, and reporter history |
| `pnpm test:e2e apps/web/e2e/premium-trial.spec.ts` | Pass: lazy trial session, one-time popup, theme quick-apply, Settings → Customize/Plan, verification prompt, premium filter, and no popup after reload when seen |
| `pnpm test:e2e apps/web/e2e/app-settings.spec.ts` | Pass: Premium Predict settings sync across browser contexts; free local-only notice and Premium open |
| `pnpm test:e2e apps/web/e2e/customization.spec.ts` | Pass: free advanced lock; Premium background upload, opacity persistence, and workspace save/apply |
| `node apps/meshcore-trx-core/check_web.mjs` | Pass: MeshCoreTRX WASM init, identity, group TX, and TX buffer clear |
| `pnpm test:e2e apps/web/e2e/meshcore-trx.spec.ts` | Pass: catalog load, Pluto permission prompt, TX arming controls; RX hardware gate passes with `FORGE_MESHCORETRX_HW=1` |
| `pnpm test:e2e apps/web/e2e/kiss-codec.spec.ts` | Pass: AX.25 UI, connected-mode control frames, and KISS codec round-trips |
| `pnpm test:e2e apps/web/e2e/kiss.spec.ts` | Pass: serial/BLE UI frames and a connected AX.25 session with I/RR exchange and disconnect |
| `pnpm test:e2e apps/web/e2e/nanovna.spec.ts` | Pass: mocked NanoVNA connect, sweep, guided OSL calibration, .s1p save, and shell serial/file prompts |
| `node apps/digi-app/check_rtty.mjs` | Pass: Baudot shifts, synthesized RTTY loopback at 45.45/50/75/100 Bd; optional Sigidwiki sample decodes with reverse mark/space |
| `node apps/digi-app/check_psk31.mjs` | Pass: PSK31 Varicode, differential BPSK loopback, polarity inversion; optional Sigidwiki sample decodes with center 1510 Hz and inverted polarity |
| `pnpm test:e2e apps/web/e2e/digi.spec.ts` | Pass: RTTY and PSK31 catalog/mode load, both TX-to-RX AudioWorklet loopbacks, mocked serial RTS PTT, and (with `FORGE_FAKE_CAMERA=1`) microphone/line RX input |
| `FORGE_NANOVNA_HW=1 pnpm test:e2e apps/web/e2e/nanovna-hw.spec.ts --headed` | Pass on NanoVNA-H firmware 1.2.50: real serial connect, detection, and live S11 sweep |
| `pnpm loadtest:dev -users 24 -concurrency 16 -polls 1000` | Pass locally: 24/24 logins and 1,000/1,000 catalog polls; login p95 1.75 s, poll p95 26 ms |
| `pnpm test:e2e apps/web/e2e/signal-library.spec.ts` | Pass: SDR saves a discovery, library search/edit/open/delete; free account quota; Record and Signal Library are asserted inside the Radio drawer, not Source |
| `pnpm test:e2e apps/web/e2e/sdr.spec.ts --grep "wheel zooms"` | Pass: Spectrum SDR FFT wheel zoom changes the visible span and restores it |
| `node apps/sdr-app/check_squelch.mjs` | Pass: low-RF noise is muted, high-RF noise opens the gate, and squelch-off passes audio |
| `pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts` | Pass: catalog app loads with Airspy selected |
| `FORGE_SWEEP_AIRSPY_HW=1 pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts --grep stitches --headed` | Pass: real Airspy 100-110 MHz wideband sweep, stitched waterfall, stop |
| `FORGE_SWEEP_RTL_HW=1 pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts --grep "RTL-SDR sweep" --headed` | Pass: real RTL-SDR 100-110 MHz wideband sweep |
| `FORGE_SWEEP_HACKRF_HW=1 pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts --grep "HackRF" --headed` | Passes with an enumerated HackRF |
| `TEST_DATABASE_URL=... go test ./services/api/internal/signallibrary` | Pass: ownership isolation, search, update/delete, validation, source-app checks |
| ACARS sample | The supplied Sigidwiki IQ sample produced the expected `VQ-BKV`, `TC-JSN`, and `VQ-BRE` messages through the AM/MSK demodulator |
| `node apps/tv-core/check_web.mjs`                                     | Pass: 16 MS/s NTSC/VSB WASM generation and modulation range               |
| Live H.264 MPEG-TS | Pass: generated PAT/PMT/PES/PCR transport decodes in ffprobe/ffmpeg; browser WebCodecs worker encodes preview frames |

| `FORGE_DECT_HW=1 pnpm test:e2e --grep "DECT decodes" --headed`       | Requires HackRF + DECT signal; dynamic bridge validation pending                            |
| `FORGE_TRUNKING_HW=1 pnpm test:e2e apps/web/e2e/trunking.spec.ts --headed` | Pass with RTL-SDR + P25 control channel at 771.18125 MHz                                    |
| `FORGE_TRUNKING_HW=1 FORGE_TRUNKING_VOICE=1 pnpm test:e2e apps/web/e2e/trunking.spec.ts --headed` | Pass: decoded voice frames and returned to control on the lab system                       |
| `FORGE_TRUNKING_CONV_HW=1 FORGE_TRUNKING_CONV_HZ='<MHz>' pnpm test:e2e apps/web/e2e/trunking.spec.ts --headed` | Requires RTL-SDR + a conventional P25 voice channel; pending a lab frequency               |
| `TEST_DATABASE_URL=... go test ./services/api/...`                    | Pass, including auth, catalog, desktop-layout, feedback, app-settings, and customization integration |
| `go vet ./services/api/...`                                           | Pass                                                                                        |
| Docker image builds                                                   | API and web images build                                                                    |
| Compose config                                                        | Valid for blue/green profiles                                                               |
| Deploy scripts                                                        | `bash -n` pass                                                                              |
| Caddyfile                                                             | `caddy validate` pass                                                                       |
| Firefox capability probe                                              | Run via geckodriver; WebUSB and WebGPU absent on `160.0.1`, WebSerial and isolation present |

Playwright covers:

- boot splash to login and free-account desktop
- free account signup and premium plan state
- account signup, logout, and login
- admin user list, role fixture, release notice, restart toast, and release reset
- dynamic app launch from the catalog, iframe handshake, local note save, and app promotion
- tiling/windowed mode with window restoration
- account floating windows, per-workspace windows, active workspace, and geometry across reload
- drag-to-swap
- divider resize
- capability probe API rows and COOP/COEP isolation
- RTL Test and HackRF Test WebUSB selection and real IQ sample capture through DeviceBroker (hardware-gated, headed)
- DECT dynamic catalog app loads from the catalog and decodes single-channel packets through the DeviceBroker bridge (hardware-gated, headed)
- Spectrum Trunking loads, opens the RTL-SDR directly through DeviceBroker, decodes live P25 control signaling, and can wait for live voice frames plus return-to-control (hardware-gated, headed)
- Spectrum SDR selects `IQ file` as a Source, hides hardware controls, and opens a local WAV IQ file to stream it through the DSP/spectrum pipeline, pause/stop, and close it without hardware
- Spectrum SDR exposes USB/LSB modes with the 2.4 kHz default and switches them while receiving on RTL-SDR
- Startup diagnostics appear only for slow or failed startup; a fast start reaches login without a boot overlay, and an API failure remains visible while login proceeds
- IQBus V1 publishes a Spectrum SDR VFO from IQ-file playback and decodes a synthetic BCH-valid 1200-baud POCSAG message (`123456` / `12345`) in POCSAG; catalog coverage checks the IQ BUS badge/filter
- Manual reference check: Sigidwiki `POCSAG_IQ.wav` decodes `THIS IS A TEST PERIODIC PAGE SEQUENTIAL NUMBER 2379` at 512 baud at the default VFO with the 50 kS/s slice; the real 439.9875 MHz capture decodes `PORTAPACK` at 1200 baud. This exercises cross-batch assembly, BCH correction, auto polarity, and alpha selection
- The large frequency readout formats the VFO, increments on digit click, scrolls, decrements on right-click, and stays synchronized with the VFO input
- Spectrum SDR builds and parses RF64 WAV metadata and infers raw IQ formats without hardware
- Spectrum SDR records live RTL IQ through a mocked shell-owned save sink and validates the RF64 header, ds64 sizes, and metadata (hardware-gated, headed)
- Trunking scanner logic is covered without hardware: voice-loss timeout regression, grant hijack prevention, allow/block filters, hold/skip, unit calls, identifier resolution, SCCB/primary control search with previous-channel fallback, and conventional no-return behavior
- Trunking account settings (control frequency, gain, PPM, NAC, filter, audio) persist across a desktop reload
- The top bar clock defaults to 12-hour time, switches to 24-hour from the clock or Settings, always shows UTC, and persists across reload
- SpectrumITC loads its Worker/WASM decoder, enables Start after the device bridge is ready, defaults the bias tee off, and surfaces a cancelled RTL permission prompt. Airspy output is resampled to the core's 2.304 MS/s rate.
- Accessibility scale selection applies immediately, saves to the account, survives a reload without the local cache, and keeps the 125% root zoom
- Right-clicking a launcher app, empty-desktop app, or titlebar opens a context menu under the pointer (including at 150% UI scale); `open in new window` opens an authenticated standalone app browser tab without the boot screen
- The shared Patreon app shows account linking to members and hides the credential/tier configuration section from non-admins; the admin view exposes Patreon setup fields
- Patreon OAuth linking, active selected-tier entitlement, session premium, webhook revocation, invalid signatures, and disconnect are covered by the Go integration test
- Spectrum SDR renders correctly in the standalone app tab with its own iframe handshake and DeviceBroker context; the standalone boot screen is skipped
- ACARS loads with the three default channels, 2 MHz bandpass summary, and bias tee enabled by default; Airspy input is resampled to 2.4 MS/s
- ISM loads at 433.920 MHz with the RTL bias tee enabled by default for an inline LNA; its synthetic EV1527 frame decoder and catalog UI tests pass
- Spectrum TV defaults to DVB-S at 1250.000 MHz with QPSK/FEC 1/2, a 2 MS/s sample rate, gain 30, and live H.264 preview-canvas transport; the MPEG-2 test transport and NTSC-M remain selectable. The hardware test starts/stops DVB-S through the `sdr.hackrf.tx` DeviceBroker lease; the fake-camera test covers the live camera and NTSC iframe permission paths.
- Catalog groups by category, caps and scrolls internally, focuses search, filters RTL/HackRF/Airspy/Pluto/no-radio, and checks multi-hardware badges on Spectrum SDR
- The empty desktop shows the top used app first after repeated launches; usage API tests cover ordering and limits
- KISS/AX.25 codecs round-trip; mocked Web Serial and Web Bluetooth transports send and receive AX.25 UI frames
- Spectrum VNA connects over a mocked serial lease, auto-sweeps, captures Open/Short/Load, applies OSL correction, writes a Touchstone `.s1p`, and presents the shell serial/file prompts; the hardware-gated test connects a real NanoVNA-H and renders a live S11 sweep
- Spectrum Digi loads from the catalog, switches between RTTY and PSK31, runs each TX synthesizer through the Web Audio graph and RX AudioWorklet, decodes the loopback text, toggles RTS PTT through the shell serial bridge, and opens a fake microphone/line input when `FORGE_FAKE_CAMERA=1` is set
- Predict loads mocked TLEs, defaults to ISS + SO-50, resolves a Maidenhead grid square, adds a satellite from the configuration panel, and recalculates selected pass details

Go integration coverage:

- Argon2id hash and verify
- signup, duplicate email, login, wrong password
- password change and old-password rejection
- session lookup and deletion
- free signup and premium trial limits
- API health, free signup, login, session, logout, CSRF, and auth errors through a fake service
- admin authorization, overview, and release endpoints
- catalog publishing, admin-only visibility, promotion, and kill switch
- desktop layout save/load, tamper rejection, and user cascade cleanup
- DeviceBroker lease/open/close paths, exercised through both hardware diagnostics and the direct Spectrum Trunking hardware start
- Dynamic app catalog loading and the DeviceBroker MessagePort error path (no-device start)
- RTL/HackRF driver helper logic is covered by hardware end-to-end tests; unit tests for protocol math are pending

Not yet covered: load/capacity testing, visual regression, keyboard workspace switching, RTL/HackRF/Airspy/Pluto variants for IQ recording/playback, recordings larger than 4 GiB, hotplug/multi-tab broker tests, HackRF TX/sweep, long-run SDR stability, real-browser WebGPU, Edge, PWA behavior, accessibility audits, and the full blue/green deploy/rollback on a bridge-capable host. IQBus/POCSAG coverage now includes the no-hardware IQ-file playback → POCSAG subscription, synthetic POCSAG decoding, catalog IQ BUS badge/filter, and a real 439.9875 MHz `PORTAPACK` capture; broker capability denial, channel lifecycle, multi-subscriber fan-out, and slow-consumer drops still need dedicated automated tests. Spectrum Trunking still needs a live encrypted-grant observation, conventional voice on a known channel, a listening check of voice audio, and a 30-minute stability run.

Run local end-to-end tests with the dev stack available:

```text
pnpm test:e2e
pnpm test:e2e:ui
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' go test ./services/api/...
```

Free signup is the normal account path; Stripe is only used for premium upgrades. Playwright `globalSetup` starts the local Postgres helper, publishes the `Spectrum Notes` example (`examples/forge-notes`) as admin-only, and publishes SpectrumITC, Predict, KissConsole, Spectrum SDR, Spectrum TV, ACARS, ISM, MeshCore, and Spectrum Trunking live for app-load coverage unless `FORGE_SKIP_DB=1` is set. A page fixture clears `rate_limits` before each test so the suite's signup/login coverage does not trip production rate limits. There is no test App in the user-visible catalog. `globalTeardown` removes Playwright/e2e test accounts, test audit entries, dynamic test apps, and resets the release version, app premium flags, Spectrum Notes/SpectrumITC/Predict/Spectrum SDR/Spectrum TV/ACARS/ISM/Spectrum Trunking visibility. The admin test promotes a disposable account through the local Docker Postgres fixture and toggles an app premium flag.

Playwright uses the system Chromium at `/usr/bin/chromium` by default. Override it with `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.

The hardware tests must run headed because the WebUSB chooser is not available in headless Chromium. They use Chrome DevTools `DeviceAccess` to select the attached dongle. Run them only when the matching hardware is attached.

## Test pyramid

### Unit tests

- Go packages: auth, sessions, premium derivation, app trials, catalog, files, publishing transactions.
- Svelte components and stores.
- TypeScript window-manager commands.
- Manifest schema validation.
- DSP math kernels.

### Property and invariant tests

Window manager:

- no orphan windows
- no overlap in tiling mode
- valid split ratios
- exactly one workspace owner per window
- close/split/swap preserve a valid tree
- toggle floating and back restores the tree

Files and settings:

- version conflict behavior
- quota accounting
- path traversal rejection

### Load and capacity tests

No load test has been run against production. The capacity numbers in `docs/operations.md` are architectural estimates based on the current 1 vCPU / 1 GB host, 0.1 requests/sec per open desktop, and Argon2id memory use.

Required before broad promotion:

- Run a 30-minute soak at 100, 250, 500, and 1,000 simulated desktop sessions. Each session authenticates, polls the catalog every 15 seconds, polls the version every 30 seconds, and occasionally saves a layout.
- Run signup/login bursts to exercise Argon2 concurrency and verify the host does not OOM or swap heavily.
- Run cold and warm app-asset load bursts.
- Measure p50/p95/p99 latency, error rate, CPU, RSS, swap, Postgres connections, and write latency.
- Suggested pass criteria: no OOM kills, error rate below 0.1%, API p95 below 300 ms, and sustained CPU below 70% at the target concurrency.

Run the test against staging or a production clone first. Do not stress production without explicit approval. Use k6 or vegeta and keep the scripts under `scripts/load/` when implemented.

### Integration tests

- Go API with a real Postgres instance, preferably in Docker.
- Login, session, free/premium access, trial, and admin flows.
- App publish, update, rollback, kill switch.
- Content draft, preview, publish, and rollback.
- Cache invalidation and SSE updates.
- File upload, download, authorization, and quota enforcement.
- Stripe webhook handling with signed test events, including base64 signatures, timestamp tolerance, and duplicate-event claims.
- Billing recovery: subscription period-end fallback and email-based/admin reconciliation.

### End-to-end tests

Playwright, primary browser Chromium:

- login, logout, free signup, premium trial
- open, focus, move, resize, close windows
- workspace switching and moving windows between workspaces
- tiling swap, split, divider resize
- global tiling/windowed toggle
- file manager and editor basics
- app store install, launch, update prompt
- content publish reflected on the public page

Run a smaller smoke suite in the verified Firefox build and Edge.

### Visual regression

- Boot, login, desktop, tiling layout, floating layout, settings, app store, product page.
- Capture at defined viewport sizes.
- Review changes intentionally; do not auto-accept.

## DSP and SDR testing

- Golden IQ vectors with expected demodulated output.
- Deterministic tests for FFT, filtering, decimation, and demodulation.
- Browser matrix:
  - Chrome
  - Edge
  - verified Firefox build
- Hardware-in-the-loop:
  - RTL-SDR variants
  - HackRF One RX diagnostics
  - serial radio and rotator when implemented
- Failure tests:
  - permission denied
  - device disconnect
  - device busy in another tab
  - dropped samples
  - unsupported browser
- Stability:
  - 30-minute run with audio and waterfall
  - memory and CPU measurement
  - no UI thread blocking

## App and content publishing tests

- Publish a new app while a shell is active.
- Verify catalog SSE updates without reload.
- Verify no shell deploy and no API restart are required.
- Verify entitlement gating.
- Verify sandbox isolation and capability denial.
- Verify rollback and kill switch.
- Verify product, blog, and page publish/rollback without a deploy.
- Verify SEO metadata in server-rendered HTML.
- Verify media cache invalidation.

## Security testing

- Authorization tests for every account-scoped endpoint.
- CSRF/origin tests.
- Session fixation and rotation tests.
- Rate-limit tests for login, signup, and premium trials.
- Upload type, size, and path traversal tests.
- CSP and header checks.
- App iframe escape tests.
- Dependency and container scans.
- Backup restore test before launch.

## Performance budgets

- Shell boot to usable desktop.
- Login to desktop.
- Window drag/resize frame rate with 15-20 windows.
- App iframe load time.
- Publish-to-visible latency for catalog and content.
- SDR sample-rate and memory benchmarks.

## CI gates

Planned:

- Go format, vet, tests, and build.
- Frontend typecheck, lint, unit tests, and build.
- Migration validation.
- Docker image builds.
- Playwright smoke tests.
- Dependency and vulnerability scans.
- Documentation check: `status.md` updated for the session.

## Test data

- Synthetic accounts and content only.
- No real customer data in staging or test fixtures.
- Demo IQ recordings must be licensed for distribution.
- Stripe test mode only outside production.

## Open testing questions

- Which hardware variants are available for the initial test matrix.
- Whether browser automation can exercise WebUSB or requires manual hardware tests.
- Whether to add a hosted device farm.
- Which performance numbers become release blockers.

## Spectrum Connect

- Go tests cover callsign/grid normalization, activity throttle buckets, and exact-origin credentialed CORS preflight.
- Playwright covers two-account group discovery, joining, live SSE chat, profile persistence, activity visibility, private-group non-discovery, and single-use invitation redemption.
- Before promotion, load-test SSE connection/replay behavior and validate avatar media in backup/restore.

## KissConsole

- Codec tests cover KISS escaping, UI frames, SABM/UA/DISC control frames, I frames, and RR supervisory frames.
- Browser tests cover serial and BLE UI send/receive plus a mocked connected session: SABM, UA, I-frame exchange, RR acknowledgement, and DISC.
- KissConsole deliberately has no APRS parser or APRS-specific defaults; Spectrum APRS is a separate planned app.

## Advanced customization

- Go tests cover private background upload/get/delete, PNG/JPEG decoding and re-encoding, preset CRUD, duplicate names, invalid layouts, and account isolation.
- HTTP tests cover Premium gates for backgrounds and workspace presets.
- Playwright covers the free locked state, Premium background upload and wallpaper application, window opacity persistence, and saved workspace create/apply.
- The full suite was run at the deploy gate: 70 passed, 14 hardware/environment-gated skipped.

## MeshCoreTRX

- `node apps/meshcore-trx-core/check_web.mjs` verifies the MIT MeshCoreTRX WASM core initializes identity, builds group TX, and clears its TX buffer.
- `meshcore-trx.spec.ts` verifies catalog loading, Pluto permission prompting, and explicit TX arming in the browser.
- PlutoSDR+ RX hardware validation passes at 3.84 MS/s. The supplied 250 kS/s capture decodes `Testing` and `got it`. TX and MeshCore peer validation remain pending.
- The full suite was not rerun for this app-only addition; targeted checks are recorded above.

## App settings sync

- Go tests cover app-settings create/list ownership, revision increments, app validation, object-only payloads, the 64 KiB cap, account isolation, and deletion.
- HTTP tests cover account authorization, the Premium gate, and get/put response shapes.
- Playwright creates a Premium account, changes Predict observer settings in one browser context, and verifies a second context receives them.
- Playwright verifies a free account sees the local-only notice and can open Spectrum Premium from it.
- The targeted app gate covers Predict, Trunking settings, MeshCore load, and TV controls. The full suite was not rerun because AGENTS.md reserves it for a release gate.

## Feedback

- Go tests cover create/list ownership, admin filtering, status/priority/public reply/internal note updates, audit events, summary counts, browser capability context, validation, and the 5-per-day rate limit.
- HTTP tests cover account/admin authorization, create responses, and summary data.
- Playwright covers account-menu submission, browser capability context, the admin notification badge, the notification-panel feedback inbox deep link, threaded admin/reporter replies, the needs-reply state, closing a report, and the reporter seeing the result.
- The full suite was run at the advanced-customization deploy gate: 70 passed, 14 hardware/environment-gated skipped.

## Public changelog

- Go tests cover idempotent shell entries, hide/list behavior, and automatic new-app/app-update generation from catalog promotion.
- Playwright verifies the top-bar changelog button, unread dot, public entry rendering, hidden-entry exclusion, and local seen-state persistence.

| `pnpm test:e2e apps/web/e2e/event-viewer.spec.ts` | Pass: decoder-history titlebar entry, filters, detail, quick save to Signal Library, premium retention |
| `pnpm test:e2e apps/web/e2e/sdr.spec.ts --grep "decode presets"` | Pass: Spectrum SDR opens the matching decoder app through the validated launch bridge |
