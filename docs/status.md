# SpectrumDesktop Status

Last updated: 2026-12-06

## Current phase

| Field            | Value                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| Phase            | 0 - Spikes and decisions (`in progress`)                                                                     |
| Early scaffold   | Phase 1 foundation (`in progress`)                                                                           |
| Auth milestone   | Phase 2 free/premium accounts and app previews (`in progress`)                                                |
| App milestone    | Phase 5 app catalog and hot publishing (`in progress`)                                                       |
| Layout milestone | Phase 3b account layout persistence (`in progress`)                                                          |
| SDR milestone    | Phase 6 RTL-SDR and HackRF WebUSB diagnostics (`in progress`)                                                |
| DECT milestone   | Phase 7 DECT dynamic catalog app (`in progress`)                                                             |
| Implementation   | Production blue/green deploy with account recovery, admin support, customer billing, and live SDR/DECT apps |
| Local URL        | http://127.0.0.1:5173                                                                                        |
| API URL          | http://127.0.0.1:8080                                                                                        |
| Database         | Postgres at 127.0.0.1:5432                                                                                   |

## Compact snapshot

- Local stack is running: Postgres container, Go API on `127.0.0.1:8080`, Vite on `127.0.0.1:5173`.
- Task Manager is live in release 54. Signed-in clients send a 30-second activity heartbeat with app IDs, window IDs, workspace, visibility, and a coarse device class; no titles, files, frequencies, or content. The user view shows this session; admins get Fleet presence and an Analytics tab for adoption, launches vs session length, device skew, and premium/free returning rates.
- Activity migration `0029_activity` and cohort migration `0030_activity_cohorts` are applied locally. Raw app sessions are retained 90 days, daily aggregates one year, and stale presence is swept after two minutes. There is no opt-out; the privacy policy contains the notice.
- Production is live at https://spectrumdesktop.com (Debian 13, Docker Compose, Caddy automatic HTTPS). App bundles use `https://www.spectrumdesktop.com` as the separate app origin. The server keeps deploy assets and app data only; development source stays local.
- RTL-SDR Blog V4 and PlutoSDR are attached; Spectrum SDR RTL hardware validation passes for live IQ, FFT/waterfall, audio, AM/NFM/WFM, a draggable software VFO, waterfall drag-to-pan, a mouse-resizable FFT, and the left-sidebar/right-spectrum layout. HackRF diagnostics and Spectrum Sweep receive are validated; DECT hardware remains unvalidated in this session. PlutoSDR RX hardware validation passes at 3.84 MS/s after correcting the AD9361 phy/DMA sample-rate split; TX remains unvalidated. MeshCore advert reception reached the new app over RTL-SDR; the advert-event JSON serializer extra-quote bug is fixed in 0.1.2 and live retest is pending.
- GitHub repository: https://github.com/SarahRoseLives/ForgeDesktop (`main`). The repository remains private; GPLv3 publication prep is applied locally and publication gates remain. See `docs/open-source-audit.md`.
- The production admin account is the only admin; administrator accounts do not need a plan. Do not delete it.
- The desktop ships Welcome, Admin, Stripe, Resend Email, Settings, Patreon, RTL Test, and HackRF Test. SpectrumITC is live at `openitc@0.1.0` (all users, 100%): RTL-SDR through the DeviceBroker, a Worker/WASM ITC decoder, beacon map, WIU board, frame log, and an off-by-default RTL bias tee option. It still needs real ITC hardware/signal validation. **Spectrum SDR** is live on production at `spectrum-sdr@0.6.3` (all users, 100%) with RTL-SDR/HackRF/Airspy/PlutoSDR source selection, AD9361 gain and IIOD streaming, signed-12-bit IQ conversion, source-specific controls, IQ recording/playback, USB/LSB, the 12-digit scroll/click VFO readout, and the left-sidebar/right-spectrum layout. `0.6.2`, `0.6.1`, and `0.6.0` are admin-only rollback releases. Pluto, HackRF, and Airspy recording/playback paths remain hardware-validation items. MeshCore `0.1.2` is live/all/100% as a `decode` app with an MIT MeshCoreSniffer WASM core, RTL-SDR DeviceBroker input, public/private channel keys, chat, nodes, map, and packet inspector. Hardware validation is still pending. DECT (`dedective@1.0.1`) is live to all users and now displays as `DECT` in production. Spectrum Trunking `0.2.0` is live on production at all/100% with P25 Phase 1 control decode, scanner filters/hold/skip, conventional monitoring, PPM/NAC, per-account persistence, AudioWorklet, and control-channel reacquisition. `0.1.5` is an admin-only rollback release. On the lab system, control decode and live voice-frame decode with return-to-control pass; audible voice playback, live encrypted-grant skipping, and conventional hardware validation remain. The Multi-SDR Test fixture has been removed from the catalog and repository; catalog coverage uses Spectrum SDR's real multi-hardware badges. **Spectrum TV** `0.2.0` is published to production as an admin-only candidate with DVB-S as the default at 1250.000 MHz with HackDVBS-compatible QPSK/1 Msps/FEC 1/2, 2 MS/s IQ, a 1.75 MHz baseband filter, gain 30, RF amp on, and live H.264 preview-canvas transport; a selectable MPEG-2 test transport retains audio. NTSC-M remains selectable with its WASM VSB core and camera path. The DVB-S encoder was compared against HackDVBS, the live H.264 MPEG-TS decodes locally, and the fake-bridge path sustained 25 fps, but RF reception and long-run pacing are not yet validated. The live-camera E2E test and DVB-S default-control E2E pass; the live MPEG-TS was validated with ffprobe/ffmpeg, but RF reception is pending. **ACARS** `0.1.0` is a production admin-only multi-channel VHF AM-MSK receiver for RTL-SDR at 2.4 MS/s, with defaults 131.525/131.725/131.825 MHz, custom 1-8 channel groups, and bias tee on for the inline LNA. The supplied Sigidwiki IQ sample decodes `VQ-BKV`, `TC-JSN`, and `VQ-BRE`; real-RF multi-channel validation is pending. **ISM** `0.1.3` is a production admin-only 433.92 MHz OOK receiver with an adaptive pulse slicer, EV1527/AlectoV1 decoding, a generic pulse inspector, and RTL bias tee enabled by default for the inline LNA. It is deployed as an admin-only candidate and has no real 433 MHz device validation yet.
- RTL Test and HackRF Test use real WebUSB drivers through the shell DeviceBroker and passed hardware sample reads in headed Chromium: RTL-SDR Blog V4 (`0bda:2838`, R828D) and HackRF One (`1d50:6089`).
- Release updates never reload the desktop automatically. The notification/toast waits for the user to click restart.
- `Spectrum Notes` (internal app id `forge.notes`) is a real hot-published app, currently `admin`/0% visibility, served from the app origin.
- The Admin app can promote Spectrum Notes to all users, restrict it, disable releases, and kill the app.
- Account layouts persist in Postgres: windows, floating geometry, per-workspace trees, modes, z-order, active window, and active workspace survive reload. Free and premium accounts both persist.
- Settings -> Accessibility provides account-scoped 90-150% display scaling. It applies immediately, persists in `account_preferences.ui_scale`, survives reload/session restore, and normalizes drag/drop/divider coordinates.
- The top bar clock defaults to 12-hour local time with AM/PM. Clicking it, or Settings → Desktop, switches the account to 24-hour time; a 24-hour UTC clock sits beside it in cyan. The preference is stored in `account_preferences.clock_format` (migration 0022).
- The SPECTRUM catalog groups apps by function, derives RTL/HackRF badges from capabilities, supports multi-hardware apps, and uses a compact searchable scroll area. The empty desktop is a flat, non-scrolling grid showing the account's top 10 used apps. Deployed in release 28.
- KissConsole `0.2.1` is a production admin-only `control` candidate using the shell TNC MessagePort bridge. It adds generic AX.25 connected sessions (SABM/UA/DISC, I/RR/RNR/REJ, window one, retries) alongside UI frames and removes APRS-specific defaults. Serial/BLE transport and session flow are mocked in tests; real TNC hardware is not yet validated. APRS is deferred to the separate Spectrum APRS app.
- Predict 0.1.4 is LIVE/all/100% with the Sky View visibility fix (the SVG tracking dot was hidden by CSS even when a satellite was above the horizon). Config remains localStorage-only per browser/account.
- Spectrum Connect 0.1.0 is live/all/100% as a group-first `social` catalog app. It includes profiles with optional unique callsigns/grids/avatars, public and invite-only private groups, discovery, roles, invitations, group chat, durable `connect_events` with SSE replay and polling fallback, private-by-default activity with previews/throttles, reporting, blocking, and an Admin moderation tab. Exact-origin credentialed CORS was added for the app origin.
- The account-only public changelog is live: automatic shell/app entries, a top-bar history panel next to the bell, browser-local unread state, and Admin hide/delete corrections. Releases 36–38 generated shell entries; Predict 0.1.4, Spectrum SDR 0.5.0, MeshCore 0.1.2, and DECT 1.0.1 generated app entries. No historical backfill was created.
- Shell feedback is live in release 49 and now supports threaded reporter/admin conversations until a report is closed. Signed-in accounts submit bug reports or suggestions from the account menu with optional app/workspace/release/browser/capability context; report history shows status, priority, and the full thread. Admins get a bell badge/notification, notification-panel access to the feedback inbox, a `needs reply` filter, status/kind filters, priority, internal notes, and inline replies. Migration `0025_feedback` is applied in production; `0032_feedback_threads` is applied locally and is not deployed. The shared 5-per-day report limit remains; reporter messages are limited to 60/hour.
- Premium app settings sync is live in release 49 for Predict, Trunking, MeshCore, and TV. Release 51 extends it to ACARS `0.2.2`, SpectrumITC `0.2.1`, Spectrum SDR `0.6.15`, Trunking `0.2.5`, and MeshCore `0.2.3`, published as admin-only candidates; free accounts keep local settings and see the local-only Premium prompt.
- Spectrum VNA `0.1.0` is a production admin-only dynamic `diagnostics` candidate for NanoVNA-H/H4. It runs S11 sweeps through a generic shell serial lease, guides Open/Short/Load calibration, renders SWR/Smith views, and exports `.s1p` locally. It is validated on a NanoVNA-H (firmware 1.2.50, 101 points, 50 kHz–900 MHz) with mocked calibration/export and a real hardware sweep. Real OSL standards, H4, and V2 remain unvalidated.
- IQBus V1 is implemented locally: the shell broker/capabilities, one Spectrum SDR VFO channelizer publisher, per-subscriber MessagePort fan-out with acknowledgements/queue limits, IQ BUS catalog badges/filter, and a clean-room POCSAG consumer that never receives SDR hardware access. The synthetic no-hardware IQ-file E2E passes. See `docs/iqbus.md`.
- The boot page is now a conditional real startup diagnostics overlay: normal fast starts go straight to login/desktop; if startup exceeds about 300 ms or fails, a small wordmark and actual shell/preferences/service-worker/API/release/session/browser/capability/viewport/network checks appear with measured durations and warning/error states. No fake progress timer, minimum hold, or decorative boot art. API/session failures continue to login.
- Spectrum Digi `0.2.0` is a local admin-only multi-mode dynamic `decode` audio modem candidate. It supports RTTY (ITA2/Baudot) and BPSK31 (Varicode, differential BPSK, polarity inversion, automatic phase locking) with local TX synthesis, a click-tuned waterfall, microphone/line or internal loopback input, serial RTS/DTR PTT, and mode-specific audio loopback self-tests. The Sigidwiki RTTY and PSK31 samples decode locally (PSK31 at center 1510 Hz, inverted polarity). Real microphone/line, TX audio into a radio, and PTT hardware validation remain pending. It is local-only and not deployed.
- Capacity guardrails are implemented locally: Argon2 hashing is capped by `FORGE_ARGON2_CONCURRENCY` (default 2) with a 503/Retry-After overload path, session `last_seen_at` writes are throttled to five minutes, and release/catalog/changelog/feedback polling is jittered and visibility-aware. The local `pnpm loadtest:dev` seeded 24 users and completed 1,000 authenticated catalog requests with 0 failures (login p95 1.75 s; poll p95 26 ms) on the development host. The full 100/250/500/1,000 envelope remains pending.
- Spectrum ADSB `0.1.0` is a production admin-only dynamic `decode` candidate: clean-room Mode S PPM/CRC/DF17-18/CPR decoding in a Web Worker, RTL-SDR/Airspy 1090 MHz input, callsign/position/velocity table, Leaflet map, and `adsb.aircraft` Event Viewer events. Synthetic 2.4/3/4 MS/s tests and the app-load E2E pass. RTL reception works locally; Airspy uses 10 MS/s on R2 / nearest supported rate on Mini and resamples to 4 MS/s, with a stronger sensitivity setting and lower preamble threshold. RTL reception works locally; Airspy uses 10 MS/s on R2 / nearest supported rate on Mini with 4 MS/s worker resampling and a sensitivity gain of 21. No 1090 MHz IQ capture is present in `~/IQ`; Airspy/RF validation is pending. See `docs/adsb.md`.
- Event Viewer `0.1.1` is a production admin-only candidate with decoder-history entry points and quick-save; `0.1.0` remains live to all users. It has a server-backed `event_log_events` table, 30-day free / 90-day Premium retention, 100k/300k caps, hourly cleanup, source/level/time/text filters, detail JSON/raw views, live refresh, clear confirmation, selected-event save to Signal Library preserving the original decoder source, and a free-account Premium hint for 90-day/300,000-event history. Decoder adapters are wired for POCSAG, ACARS, ISM, Spectrum ADSB, MeshCore, Trunking, SpectrumITC, Digi, KissConsole, and DECT voice/call events; per-packet DECT remains deferred. Migration `0031_event_log` is applied in production. See `docs/event-viewer.md`.
- Signal Library `0.1.0` is a production admin-only dynamic `utilities` app and platform service. It saves account-scoped signal discoveries from Spectrum SDR through a shell-owned dialog, supports frequency/app/tag/text search, edit/delete, source-app open, and free quota 250/Premium 10,000. The SDR `0.6.16` candidate adds the `library` capability. Records are metadata-only; screenshots, IQ, collections, sharing, and automatic capture are deferred.
- Release 65 deploys trial value improvements: six built-in desktop themes, one-click trial-dialog themes, account-menu/notification/standalone trial visibility, a premium app filter, decoder-history titlebar actions, Event Viewer quick-save, and SDR decoder presets. No trial lifecycle email or demo IQ per scope.
- Premium trial is active on both dev and production: `FORGE_PREMIUM_TRIAL_DAYS=7`, with automated test-account prefixes excluded on dev. Eligible free accounts get one lazy 7-day trial on next login/session restore; new signups get it at signup; a one-time floating dialog opens after onboarding with a Settings → Customize action. Production was enabled on 2026-12-03; 12 existing free accounts had started trials at verification.
- Spectrum SDR `0.6.22` is a production admin-only candidate with Decode presets; `0.6.21` is live to all users at 100% with the squelch fix. Record to Disk, Signal Library, and the new IQ Bus share control live in the Radio drawer; the Source drawer retains source selection, device controls, IQ playback, and hardware settings. The Pluto source now uses the AD9361-valid 3.84/1.92/0.96 MS/s rates; the previous 10/5/2.5 MS/s values were rejected by the Pluto TX/RX DMA sampling_frequency write with EINVAL. The VFO channelizer publishes `ci16le` slices at the DDC's actual rate (50 kS/s default, about 51.2 kS/s at 1.024 MS/s, so the POCSAG signal can sit off-center inside the slice). The FFT mouse wheel zooms the visible spectrum span around the pointer instead of changing intensity.
- POCSAG `0.1.2` is a production admin-only dynamic `decode` catalog app with only the `iqbus` capability. It lists IQ Bus channels, subscribes over a dedicated MessagePort, decodes numeric/alpha POCSAG with BCH correction and auto polarity at auto/512/1200/2400 baud, supports partial pages when the address codeword is damaged, filters repeated phase decodes by majority, has address-prefix filtering, a local message log, and frame acknowledgements. It never receives `sdr.*` or direct hardware access. The Sigidwiki `POCSAG_IQ.wav` reference decodes the expected 512-baud alpha page at the default VFO with the 50 kS/s slice; the 439.9875 MHz real capture decodes `PORTAPACK` at 1200 baud.
- SiteSim `0.1.0` is a production admin-only dynamic P25 Phase 1 TX-only control-channel app ported from `~/Projects/sitesim` (MIT author code) on PlutoSDR+. It has a guarded arm/start/stop flow, amateur-band validation, a WASM TX core, and a no-hardware core test; Pluto hardware validation and the clean-room RX phase remain. Vendored GPL dsd-neo/mbelib-neo and the GPL libhackrf test helper are excluded. Full-duplex and voice repeat are later. See `docs/sitesim.md`.
- Restart now shows a 2-second branded overlay (Spectrum emblem, wordmark, RESTARTING, progress bar, and Applying system updates) before reloading. Update notifications and the desktop update toast use the same path.
- Spectrum Sweep `0.1.9` is a production admin-only dynamic `receive` candidate for wideband Airspy/RTL-SDR/HackRF hopping and FFT stitching. Airspy, RTL-SDR, and HackRF are hardware-validated. Airspy requests 10 MS/s for R2 and falls back to 6 MS/s on Mini; RTL uses 2.4 MS/s; HackRF uses 8 MS/s. Gain and bias/DC controls are available for all three sources. The waterfall updates once per completed pass. Settings are local; no demodulation, recording, cloud history, or automatic detection.
- Premium advanced customization is live in release 49: one private re-encoded background image, a 70-100% global window opacity, and up to 20 saved named full-desktop workspaces. Free accounts keep the existing customization and see the advanced section locked. Migration `0027_advanced_customization` is applied.
- MeshCoreTRX `0.1.4` is published as an admin-only production candidate and is a PlutoSDR/PlutoSDR+ MeshCore transceiver: MIT MeshCoreTRX WASM core, 3.84 MS/s Pluto RX with 250 kS/s decimation, group text/adverts, contacts, packets, SF7-SF12, CR 4/5-4/8, explicit TX arming, and half-duplex Pluto TX. Pluto RX/TX and real MeshCore peer exchange now pass; the supplied 250 kS/s IQ capture passes. RX uses an in-channel band detector and burst-complete decode; TX/RX state colors are TX red/RX green. Companion/repeater role changes now apply live. Promote only after admin hardware retest.
- Settings navigation remains reachable in narrow windows via horizontal tabs; the Plan tab is visible to customers.
- First-login customization, one-time billing-free invitations, SEO/AEO metadata and sitemap, and the 10px default gap around and between tiled windows are deployed. Existing accounts were backfilled as onboarding-complete. Settings → Customize is deployed.
- The login screen has no local host prompt and reports WebUSB, WebSerial, WebAssembly, and SharedArrayBuffer; production reports all four ready.
- Windows in inactive workspaces remain mounted and hidden, so SDR apps, workers, WebUSB leases, and audio continue across workspace switches.
- The shared built-in Patreon app is deployed in release 45 with OAuth linking, an admin-only credential/tier configuration section, pasted creator access/refresh tokens, campaign discovery from the creator token, selected paid-tier entitlement, encrypted secrets, and signed membership webhooks. Migration `0023_patreon` is applied. It is configured and a Patreon link has been validated; see `docs/operations.md` for setup and remaining operational checks.
- Customer plan management is deployed: Settings shows plan status and Stripe Billing Portal, in-app cancel/resume toggles `cancel_at_period_end`, inactive customers get a billing-only reactivation screen, and Admin has customer search, plan status, Stripe sync, cancel/resume, session revocation, suspension, complimentary access, grace access, and one-time reset links.
- Account recovery is deployed: email verification, self-serve password reset, signed-in device listing/revocation, and live role enforcement. Password changes preserve the current session and revoke the others; role changes revoke target sessions.
- Account signup is free. Premium is an optional `$4.99/month` Stripe upgrade; invite accounts and admins are premium. Guest creation was removed and legacy guest endpoints return `410 Gone`.
- App frames now use a revised asset path (`/app-assets/_v2/...`) to bypass browser-cached responses from the duplicate-CORP era, and app HTML is served with `Cache-Control: no-cache`. Customer sessions load DECT and Spectrum SDR from both `www.spectrumdesktop.com` and the `:8443` fallback.
- Licensing: original project code is GPL-3.0-only; app wrappers and original cores are GPLv3; upstream-derived components retain MIT/ISC/Apache-2.0/BSD/zlib notices. Shell and backend contributions remain owner-maintained; external contributions are app-only. No hosted CI.
- Production accounts: one admin account and one demo customer account are used for billing UI validation.
- Free account registration needs no payment. Premium is an optional `$4.99/month` Stripe subscription; the admin-only Stripe app stores encrypted credentials, and the admin-only Resend app is configured with `no-reply@spectrumdesktop.com`, an operations reply-to address, and encrypted credentials. Verification and reset emails use it.
- Capacity baseline is not load-tested: the production VPS is 1 vCPU / 961 MiB, with an estimated 150-250 comfortable concurrent desktops and a 300-500 optimistic ceiling. Argon2 signup bursts, per-request session writes, and synchronized polling are the main risks.
- Production release marker `spectrum-20261206-67` is published; the active color is green, blue (release 66) is stopped but retained for rollback. DECT (`dedective`) 1.0.1, Spectrum SDR 0.6.21, Predict 0.1.4, Connect 0.1.0, SpectrumITC 0.1.0, MeshCore 0.1.2, and Spectrum Trunking 0.2.0 are live/all/100%; KissConsole 0.2.2, Spectrum ADSB 0.1.0, Predict 0.1.5, Spectrum Trunking 0.2.6, MeshCore 0.2.4, Spectrum TV 0.2.0, ACARS 0.2.3, SpectrumITC 0.2.2, Spectrum SDR 0.6.22, SiteSim 0.1.0, Event Viewer 0.1.1, POCSAG 0.1.3, Signal Library 0.1.0, Spectrum Sweep 0.1.9, ISM 0.1.4, MeshCoreTRX 0.1.4, Digi 0.2.1, DECT 1.0.2, Spectrum VNA 0.1.0, and Inmarsat 0.2.4 are admin-only production candidates. Credits & licenses is a built-in shell app backed by `/api/v1/credits`. Free and premium accounts, admin-managed premium app flags, a desktop Premium info window before Stripe Checkout, server-tracked 15-minute per-app previews, a redesigned tabbed Admin console, account recovery, admin support controls, legal pages, shared rate limits, webhook dedupe, app candidate workflow, admin-only DEV badges, lock screen, drag-to-workspace, per-app error boundaries, PWA installability, catalog categories/search, accessibility scaling, top-used app tracking, and shell feedback are deployed. SpectrumITC, Connect, MeshCore 0.1.2, Spectrum Trunking 0.2.0, and Spectrum SDR 0.6.3 are live; the newer KissConsole, Predict, Trunking, MeshCore, TV, ACARS, SpectrumITC, Spectrum SDR, and Spectrum VNA releases are admin-only candidates.
- Blue/green deployment is validated on the production VPS; release `spectrum-20261127-09` switched from blue to green with healthy containers and Caddy traffic.
- The full Playwright suite passes 95 headless tests plus 24 hardware/environment-gated skips, including Spectrum ADSB, Event Viewer, POCSAG IQBus-to-Event-Viewer coverage, the Premium trial/theme/collection flow, and the SDR decoder preset flow. The targeted Event Viewer/Premium suite also passes (3 tests). The targeted IQBus/catalog/desktop suite passes 29 tests. Coverage includes feedback, cross-browser app settings sync, advanced customization, Spectrum TV live DVB-S control/camera coverage, Airspy receive smoke tests, and the skipped-by-default HackRF DVB-S TX test. The Go Patreon integration test covers OAuth, linking, selected-tier premium, webhook revocation, invalid signatures, and disconnect; the right-click browser-tab and standalone-SDR tests are included (RTL Test, HackRF Test, DECT decode, DECT permission, Spectrum SDR RTL, Spectrum SDR recording, Spectrum SDR HackRF, Spectrum SDR Airspy, Spectrum SDR Pluto, Spectrum Trunking control/voice, and Spectrum Trunking conventional); Go auth, security, billing, admin, catalog, trials, desktop-layout, and Connect tests pass against Postgres. The trunking control and voice hardware gates and the RTL IQ recording gate pass on the lab system; the conventional gate needs a known channel.
- Inmarsat `0.2.4` is published to the production catalog as an admin-only `decode` candidate. It has real-time 8/16-bit WAV IQ playback, SDR-style wheel zoom/drag pan/double-click fit, click-to-place decoder tuning, an Aero 8400 OQPSK/AeroL decoder, AMBE voice to 8 kHz PCM with Web Audio playback, and `inmarsat.voice` Event Viewer summaries. Live SDR and Inmarsat-C/EGC are next.
- InmarScope WASM gate: one Aero 8400 channel at 2.048 MS/s measured at 0.375 real-time factor (2.7x headroom) with 5,550 voice frames and 382 decoded frames; Chromium one-channel RTF 0.296, four-channel 0.598, eight-channel 1.03. First release should cap at four decoders and one monitored voice channel. See `docs/inmarscope-benchmark.md`.
- Credits & licenses is live in the shell as a built-in app with platform, app, third-party, and readable-notice views; app manifests now support license/copyright/source/credits metadata and `/api/v1/credits`.
- Inmarsat next: verify `inmarsat@0.2.4` as a production admin candidate, including 8-bit/16-bit IQ decode, audio playback, and Event Viewer summaries, then add live DeviceBroker plus Inmarsat-C/EGC.
- Publication prep: run the history rewrite/fresh-repository step, create `support@spectrumdesktop.com`, complete legal/trademark review, and only then change GitHub visibility.
- Immediate next step: manually test the new trial themes, notice coverage, premium app filter, Event Viewer history/quick-save, verification prompt, and SDR decoder presets in dev. Then manually test the development Premium trial with a real free account (use an account whose email does not begin with an excluded test prefix), confirm the popup once, Customize/Plan behavior, and expiry. Then verify threaded feedback in a production admin session (reply both directions, close, notification count), then hardware-test `spectrum-sdr@0.6.21` squelch before promotion. Then test Event Viewer as an admin candidate with real decoder traffic and at least one real POCSAG/ACARS/ISM event, confirm the 30/90-day cutoffs and cap eviction, review the event privacy notice, then promote if approved. Audit admin access to individual-user activity detail, run a heartbeat/analytics volume check, and review the no-opt-out privacy notice. Then test Spectrum TV 0.2.0 DVB-S at 1250.000 MHz with the external-clocked HackRF and lab receiver, verify live H.264 lock/picture and the MPEG-2 test transport audio, and check long-run pacing; then revalidate the NTSC cable-58 path. Confirm audible Spectrum Trunking voice playback, observe live encrypted-grant skipping, and hardware-validate conventional monitoring with the lab channel; then review remaining hardware gaps. Also retest the live MeshCore 0.1.2 app with a real advert and group text, fix any remaining packet-event/decoder edge case, and complete its hardware validation. Test the released 10px outer/inter-tile gap in customer sessions. Also finish PlutoSDR hardware validation after a clean replug and diagnose the pipe-reset timeout if it persists. Then run the logical backup restore drill on a clean staging host and add uptime/error monitoring. Capacity is a launch gate: bound Argon2 concurrency, throttle session writes, and load test before broad promotion. SpectrumITC needs real ITC hardware/signal validation before promotion to all users. Complete the remaining Spectrum SDR hardware/recording checks after the live `0.6.3` promotion. Verify the new release-51 admin candidates on production hardware before promoting them. Validate Spectrum VNA OSL with real standards and a known antenna, then test H4/V2 support before wider publication.

## What was completed

- Added hybrid credit handling: per-app license/notice files, manifest credit metadata, a `GET /api/v1/credits` API, and a built-in Credits & licenses app reachable from the account menu and app context menu.
- Added and published local `inmarsat@0.2.4` as an admin-only `decode` app with real-time WAV IQ playback, SDR-style zoom/pan, click-to-place decoder tuning, Aero 8400 decode, AMBE voice playback, and `inmarsat.voice` Event Viewer summaries.
- Benchmarked the InmarScope Aero 8400 WASM path at 2.048 MS/s: native RTF 0.312, WASM RTF 0.375 for one channel, with 5,550 voice frames and 382 decoded frames. Chromium one/four/eight-channel RTFs are 0.296/0.598/1.03; 2.4 MS/s performance-only RTFs are 0.345/0.576 for one/four channels. First-release decoder cap required.
- Prepared the repository for GPLv3 publication: root/app licenses, licensing matrix, README, contribution policy, security policy, and a publication audit.
- Sanitized current docs and legal pages of personal production contact details and the VPS address; the legal pages now use `support@spectrumdesktop.com`.
- Audited all reachable history for credentials and production data. No live credentials or tracked customer/database/runtime data were found; old commits still need history filtering or a fresh public repository.
- Added built-in Premium themes, broader trial visibility, premium app discovery, Event Viewer history entry points and quick-save, email-verification prompt, and Spectrum SDR decoder presets.
- Added a development-only one-time 7-day Premium trial with lazy login activation, session/billing/Event Viewer entitlement integration, a one-time welcome dialog, Settings → Customize handoff, and test-account domain exclusion.
- Added threaded feedback conversations with reporter/admin messages, closed-report reply blocking, a `needs reply` filter, an attention count, and notification-panel admin feedback inbox access.
- Fixed Spectrum SDR squelch to gate on smoothed pre-demod channel power instead of AGC-normalized audio RMS; added `check_squelch.mjs`, bumped to `0.6.21`, and published it to production as admin-only at 0%.
- Added Event Viewer `0.1.0` locally with a Postgres event log, 30/90-day retention, 100k/300k caps, cleanup, source/level/time/text filters, detail JSON/raw, live refresh, clear confirmation, and save-to-Signal-Library preserving original decoder sources.
- Added `eventlog`/`eventlog.write` shell capabilities and the shared app event client; wired adapters for POCSAG, ACARS, ISM, MeshCore, Trunking, SpectrumITC, Digi, KissConsole, and DECT voice/call events.
- Added and deployed SiteSim `0.1.0` as an admin-only TX-only P25 control-channel app on PlutoSDR+, with an MIT source core, guarded arm/start/stop, and no GPL dsd-neo/mbelib-neo/libhackrf code.
- Implemented and deployed IQBus V1: shell broker/capabilities, Spectrum SDR `0.6.20` VFO channelizer publisher, per-subscriber MessagePorts with acknowledgements and queue limits, IQ BUS catalog badges/filter, and the clean-room POCSAG `0.1.2` consumer. Synthetic IQ-file -> bus -> POCSAG E2E and a real 439.9875 MHz `PORTAPACK` page pass locally; both apps are admin-only production candidates.
- Added a 2-second branded restart overlay that shows SpectrumDesktop is restarting and applying updates before the page reloads.
- Documented the shell-owned IQBus and POCSAG contract in `docs/iqbus.md`, including the V1 `ci16le` VFO slice contract, capability model, MessagePort fan-out, limits, security, app badges/filter, testing, and implementation phases.
- Reworked the boot page into a conditional real startup diagnostics overlay and centralized startup checks in `+page.svelte`; removed the fake timer, minimum hold, decorative SVGs, glow, and duplicate probes.
- Added Spectrum Digi `0.2.0` with RTTY and BPSK31 modes, mode-specific settings, AudioWorklet receive, local TX synthesis, click-tuned waterfall, TX-to-RX loopback self-tests, microphone/line input, and serial RTS/DTR PTT.
- Added PSK31 Varicode/differential-BPSK TX and RX, preamble/postamble, polarity inversion, automatic symbol-phase locking, resync, and PSK31 sample/loopback validation.
- Added shell microphone permission for the `audio` capability and the `forge:serial:signals` bridge for RTS/DTR serial PTT; no raw serial object reaches the app.
- Added the built-in Task Manager with account presence, admin Fleet visibility, open-app durations, and an Analytics tab for adoption, session length, device cohorts, and premium/free retention.
- Added Spectrum TV `0.2.0` DVB-S mode at 1250.000 MHz with HackDVBS-compatible QPSK/FEC 1/2 encoding, 2 MS/s IQ, live H.264 preview-canvas transport, a selectable MPEG-2 test transport, and NTSC-M fallback.
- Added Spectrum Sweep V1 for wideband Airspy/RTL/HackRF hopping, FFT stitching, and a rolling waterfall, with a hardware-validated Airspy 100-110 MHz sweep.
- Added Signal Library V1 with a server-backed discovery service, shell-owned save dialog, catalog browser, and Spectrum SDR `0.6.16` save/open integration; both are now admin-only production candidates.
- Added Argon2 concurrency gating, session-presence write throttling, jittered polling, and a loopback-only development load test harness.
- Added Spectrum VNA (`nanovna@0.1.0`) for NanoVNA-H/H4 with guided OSL calibration, SWR/Smith charts, local Touchstone export, and a real NanoVNA-H hardware sweep.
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
  - signup, login, logout, session lookup, and one daily guest grant
  - Origin checks on mutations and per-IP in-memory rate limits
- Reworked the login screen for real login and account creation; removed the local-storage demo fallback.
- Added a real Forge Console backed by admin/account APIs; removed the fake terminal.
- Removed the fake SDR, Files, and Terminal apps. Files will return only when backed by a real storage API; SDR returned with real WebUSB drivers and RTL/HackRF Test.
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
- Added shell-level account feedback: `feedback_reports` plus migration `0025_feedback`, a Go feedback service, account/admin APIs, a user-menu dialog with report history, an admin notification badge and deep link, and the Admin feedback inbox.
- Added zero-downtime blue/green deployment:
  - Compose profiles for `blue` and `green` API/web containers
  - immutable release-tagged images
  - API and web health checks
  - generated Caddyfile and graceful Caddy reload
  - drain, old-color stop, retained containers for rollback
  - `deploy/deploy.sh`, `deploy/rollback.sh`, and `deploy/status.sh`
  - automatic release notice after a successful switch
  - `pnpm deploy`, `pnpm deploy:rollback`, `pnpm deploy:status` (now local build + `sshm` transfer)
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
- Added the shell DeviceBroker:
  - singleton shell service with RTL/HackRF filters and device discovery
  - `navigator.locks` ownership across tabs and one lease per device
  - hotplug/disconnect cleanup and typed busy/permission/open errors
  - RTL Test and HackRF Test migrated from direct WebUSB to broker leases
  - hardware tests still pass through the broker for both devices
  - cross-origin IQ stream/capability bridge remains pending for dynamic apps
- Added the HackRF diagnostic:
  - built-in HackRF Test app with WebUSB selection, board/firmware/serial info, configurable center/rate/gains, live log, and RX sample statistics
  - adapted MIT `hackrf.js` protocol layer to TypeScript/WebUSB
  - hardware test against the attached HackRF One (`1d50:6089`) in headed Chromium: real RX sample capture passed
  - MIT notice and license retained
- Added the first DeDECTive slice:
  - DeDECTive is MIT clean-room; gr-dect2 is a protocol reference only
  - built a narrowband DeDECTive WASM core from the existing decoder
  - added a live HackRF DECT probe with US/EU channels, packet/part/voice counters, G.721 PCM, and WebAudio
  - verified live packet decode and recorded narrowband voice frames
  - kept the probe admin-only pending source publication and the full app port
  - full-band 18.432 MS/s is deferred because single-thread WASM is ~5× slower than real time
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
  - `pnpm test:e2e` - 10 passed, 3 hardware tests skipped by default
  - `FORGE_RTL_HW=1 pnpm test:e2e --grep "RTL Test reads" --headed` - 1/1 passing with the connected Blog V4
  - `FORGE_HACKRF_HW=1 pnpm test:e2e --grep "HackRF Test reads" --headed` - 1/1 passing with the connected HackRF One
  - `FORGE_DECT_HW=1 pnpm test:e2e --grep "DECT decodes" --headed` - previously passed on built-in probe; dynamic bridge not yet hardware-validated
  - `go test ./services/api/...` with `TEST_DATABASE_URL` - including auth, admin, catalog, and desktop-layout integration tests
  - `go vet ./services/api/...`
  - Docker image builds and Compose config validation
- Measured the browser matrix:
  - Chromium `158.0.8127.88`: WebUSB, WebSerial, Web Locks, OPFS, WebAssembly, SharedArrayBuffer, and cross-origin isolation supported; WebGPU has no adapter in headless mode.
  - Firefox `160.0.1`: WebSerial, SharedArrayBuffer, cross-origin isolation, Web Locks, OPFS, and WebAssembly supported; WebUSB and WebGPU are not exposed.

## In progress

- SpectrumITC is live/all/100% but is not hardware-validated against ITC traffic. Its core scan width is 7 of 27 channels per 250 ms chunk, giving roughly a one-second full sweep.
- Capacity and load testing are not complete. The current 1 vCPU / 1 GB host is estimated at 150-250 comfortable concurrent desktops; no load test has been run, and concurrent Argon2 signup/login can exhaust memory. See `docs/operations.md`.
- Passkeys/MFA, a full plans/entitlements matrix, and automatic dunning remain open. Free/premium accounts, app previews, email verification, password reset, device management, and legal pages are deployed.
- The blue/green Compose stack has not been run end-to-end in this environment because Docker bridge networking is unavailable. Images build, Compose config validates, the Caddyfile validates, and the scripts pass syntax checks; validate deploy and rollback on the VPS or a bridge-capable host.
- Account-scoped files and shell-wide general settings sync are still Phase 4 work. Desktop layout persistence and Premium per-app settings sync are implemented.
- DeviceBroker core is implemented for trusted shell apps, and the dynamic-app MessagePort IQ bridge is built. DECT HackRF permission prompting and IQ streaming are hardware-validated; live packet/voice decode still depends on the test signal.
- RTL Test and HackRF Test are validated on one device each; the DECT single-channel core was validated on one test setup. The dynamic bridge is not yet hardware-validated. More variants, disconnect handling, and long runs remain.
- DECT is a dynamic catalog app with a DEV/LIVE release flow. The current app is single-channel and works well; the upstream ImGui/SDL2 UI and wideband mode are deferred.
- Spectrum Trunking is live at all/100% as `trunking@0.2.0` with P25 Phase 1 control decode, scanner filters/hold/skip, conventional mode, PPM/NAC, persistence, AudioWorklet, and control-channel reacquisition. `0.1.5` remains an admin-only rollback release. The control channel at 771.18125 MHz validates NAC/WACN/system/RFSS, identifier updates, adjacent-site separation, and live voice frames with return-to-control. Audible playback, encrypted-grant skipping, and conventional hardware validation remain.
- Spectrum SDR `0.6.3` is LIVE at all/100% with shell-mediated local IQ recording and File-API playback, USB/LSB, the `IQ file` Source layout, and the 12-digit scroll/click VFO readout. Recording writes RF64 WAV with a custom metadata chunk and device-native IQ bytes; playback supports WAV, raw IQ, and complex float with pause/stop/seek. The shell owns the save picker because Chromium blocks File System Access in cross-origin iframes. `0.6.2`, `0.6.1`, and `0.6.0` remain admin-only rollback releases.
- The Multi-SDR Test E2E fixture and its local catalog entry have been removed. Catalog coverage now uses Spectrum SDR, which genuinely supports RTL/HackRF/Airspy/Pluto.
- DeviceBroker owns WebUSB for trusted built-in apps. Trusted dynamic apps request IQ through the MessagePort bridge; missing permission now opens the shell device prompt and retries the pending stream after approval. Third-party/capability RPC grants remain pending.
- VFS and Files are not built; the fake Files app was removed.
- Marketing product/blog/page content admin is not built. App catalog publishing is live.
- Local disk layout, CI, staging, and an executed backup restore drill are still pending. Logical backup/restore scripts exist; blue/green deploy and rollback are validated on the VPS. Legal copy is live and should receive counsel review.
- Account display scaling is implemented; full keyboard, screen-reader, reduced-motion, and contrast audits remain pending. PWA offline shell caching, visual regression, and broader SDR hardware coverage are also pending.
- WebGPU still needs a normal, non-headless Chromium check.

## Next actions

1. Run the full 100/250/500/1,000 concurrent-desktop load envelope plus signup/login bursts; the local 24-user/1,000-poll smoke test passes.
2. Record the supported production envelope and right-size the host if the measured capacity is below the intended user count.
3. Hardware-validate the live SpectrumITC release against real ITC traffic on an RTL-SDR, including bias tee.
4. Retest the live MeshCore 0.1.2 app with a real advert and group text; fix any remaining decoder/event edge case and complete hardware validation.
5. Hardware- and data-validate Predict against current Celestrak TLEs, then check pass/Doppler values against an independent tracker.
6. Add account-scoped Predict satellite preferences if cross-device tracking is required.
7. Hardware-validate KissConsole `0.2.1` connected sessions and UI frames with a serial KISS TNC and a BLE TNC; test Bluetooth Classic SPP exposed as a serial port.
8. Validate DECT live voice/audio with the two test phones.
9. Keep the upstream DeDECTive ImGui/SDL2 UI and wideband deferred; the supported browser path is single-channel.
10. Add the same automatic device-prompt flow to future dynamic SDR apps.
11. Load-test the live Connect 0.1.0 SSE path, validate avatar/media backup restore, and run two-account production QA.
12. Verify the already-deployed automatic public changelog continues to create entries for future shell releases and public app promotions; do not backfill history.
13. Build the minimal VFS and Files app.
14. Test Spectrum Notes in Sarah's admin session, then use the Admin app to promote it to all users.
15. Validate a rollback and a second no-downtime release through the local `pnpm deploy` workflow.
16. Add customer email/name change, account export/delete, passkeys/MFA, and a full plans/entitlements matrix.
17. Add app signatures, install records, channels, compatibility filtering, and capability RPC.
18. Add the dynamic content admin for products, blog, and pages.
19. Review legal pages with counsel and add a public support contact if different from the reply-to address.
20. Extend the RTL/HackRF drivers to full tuning/DSP and a catalog SDR app.
21. Build the real VFS/Files implementation and general settings sync.
22. Add CI, staging, external uptime checks, metrics, and the executed backup restore drill.
23. Add visual regression, keyboard, hotplug, and more hardware variants.
24. `DECT 1.0.1` is live/all/100%; keep the upstream DeDECTive UI and wideband deferred.
25. Keep the full upstream DeDECTive UI and full-band DECT scanning deferred.
26. Confirm audible Spectrum Trunking voice playback, observe live encrypted-grant skipping, and validate conventional monitoring with the lab channel; then confirm the live `0.2.0` release on the lab system.
27. Keep P25 Phase 2/TDMA, simulcast, recording, and history deferred; add a conventional channel list only if requested.
28. Complete Spectrum SDR `0.6.3` hardware validation with a >4 GiB RF64 recording and an actual OS save-location round trip on the remaining SDRs.
29. Register `https://spectrumdesktop.com/api/v1/patreon/callback` in a Patreon API v2 client, enter the client/creator credentials, use **find campaign** instead of looking for a campaign ID, save the paid tier selection, configure the webhook, and run a real Patreon link/sync test; do not select the free Patreon tier.
30. Add admin session detail, audit filtering/export, and automated dunning/grace messaging.
31. Add a dedicated `apps.spectrumdesktop.com` DNS record and move the app origin off `www` as a longer-term isolation improvement.
32. Add production metrics, alert delivery, frontend error tracking, and cert-renewal checks.
33. Validate Spectrum TV `0.2.0` DVB-S at 1250.000 MHz with the external-clocked HackRF and lab receiver: confirm H.264 live lock/picture and the MPEG-2 test transport audio, then check long-run pacing. Recheck the NTSC cable-58 path, spectral cleanliness, RF filtering, and RF amp before publishing or promoting.
34. Validate ISM `0.1.3` with the bias-teed RTL-SDR and a real 433.92 MHz OOK device; inspect pulse widths, confirm EV1527/AlectoV1 decode, then add clean-room FSK/Manchester/weather protocols before promotion.
35. Validate ACARS `0.1.0` on real 131 MHz traffic with the bias-teed RTL-SDR, including custom channel groups, adjacent-channel rejection, and message CRC/parity behavior before promotion.
36. Verify the production feedback flow in an admin session: bell badge, Admin deep link, account report history, and triage save. Keep email notifications and attachments as separate follow-up decisions.
37. Build Spectrum APRS as a separate APRS app; do not add APRS conventions to KissConsole.
38. Verify cross-device Premium app settings sync against the pending shell and the Predict 0.1.5, Trunking 0.2.5, MeshCore 0.2.3, TV 0.1.3, ACARS 0.2.2, SpectrumITC 0.2.1, and Spectrum SDR 0.6.15 candidates; promote after hardware validation.
39. Verify free locked customization, Premium background upload, opacity persistence, and saved workspace apply against production release 49.
40. MeshCoreTRX PlutoSDR+ TX/RX and group/advert exchange are validated against a real MeshCore peer and `0.1.4` is published admin-only. Validate role switching and RX latency in the production candidate, then promote.
41. Validate Spectrum VNA `0.1.0` with real Open/Short/Load standards and a known antenna; verify the in-app OSL result against the device or a reference analyzer before promoting.
42. Validate Spectrum VNA on NanoVNA-H4 and add a NanoVNA V2 protocol adapter before advertising wider device support.
43. Validate production Signal Library `0.1.0` with Spectrum SDR `0.6.16` save/search/edit/open, then decide on thumbnail attachments, collections, and other source-app integrations; promote only after hardware and quota checks.
44. Test the admin-only Spectrum Sweep `0.1.9` candidate on production, then tune segment settling/overlap quality and optional display normalization before promotion; Airspy, RTL-SDR, and HackRF hardware validation passes.
45. Hardware-validate Spectrum Digi RTTY/PSK31: microphone/line input from a radio, TX audio into the radio with monitor/TX levels, and serial RTS/DTR PTT timing with a real interface. Then promote the local admin-only `digi@0.2.0` candidate when the audio and PTT paths are checked.
46. Validate IQBus V1 and POCSAG with more real POCSAG RF captures and add broker capability-denial/fan-out/slow-consumer tests. The shell broker, Spectrum SDR `0.6.20` publisher, IQ BUS badges/filter, POCSAG consumer, synthetic E2E, Sigidwiki reference, and a real 439.9875 MHz `PORTAPACK` page pass locally. Do not deploy until the bus and POCSAG are validated across more traffic.
47. Hardware-validate SiteSim `0.1.0` control-channel TX on PlutoSDR+ with a subscriber or SDR decoder and a dummy load/attenuator; keep the app admin-only. Then add the clean-room uplink/ISP receiver and site responses. Keep GPL dsd-neo/mbelib-neo and libhackrf out of the bundle.

## Blockers and risks

| Item                          | Type          | Notes                                                                                                                                            |
| ----------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Docker bridge networking here | Environment   | Local containers cannot get bridge endpoints. Use host-network DB for dev; validate Compose on the VPS.                                          |
| Firefox WebUSB                | Confirmed gap | Firefox `160.0.1` lacks WebUSB; Chromium/Edge is the SDR target per D-029.                                                                       |
| WebGPU                        | Risk          | Headless Chromium returned no adapter; confirm in a normal browser session.                                                                      |
| Connect SSE capacity          | Risk          | Connect SSE/replay is covered by two-account E2E but not load-tested; avatar media backup/restore and 7-day replay retention still need a production-shaped drill. |
| Hardware coverage             | Risk          | First passes are one Blog V4 / R828D, one HackRF One, and one DECT test setup. More variants, disconnect handling, and long runs are unverified. Spectrum TV TX start/stop passes and the live H.264 MPEG-TS decodes locally, but DVB-S receiver validation and NTSC picture/RF quality are not yet validated. ISM has synthetic decoder coverage but no real 433 MHz device validation yet. ACARS has sample-IQ coverage but no live multi-channel RTL validation yet. |
| DECT rollout                  | Risk          | The single-channel decoder is live to all users; the 1.0.1 name change is an unpublished source candidate, and dynamic-bridge voice/audio validation remains. |
| DeviceBroker bridge           | Verified      | DECT requests HackRF permission through the shell and streams IQ after approval; live DECT voice still needs a call/test signal.                    |
| DECT wideband                 | Deferred      | 18.432 MS/s is ~3.9× slower than real time in native single-thread code (~5× in WASM); single-channel operation is the supported path.               |
| Spectrum Trunking voice       | Verified      | `0.2.0` decodes live voice frames and returns to control on the lab system. Audible playback, live encrypted-grant skipping, and conventional hardware validation remain. |
| No domain yet                 | Constraint    | Local origins only; Caddy production TLS waits for the domain.                                                                                   |
| Provider backups              | Risk          | Logical backup/restore scripts are implemented and a production dump exists; the restore drill has not been run.                                |
| Legal review                  | Risk          | Terms, privacy, acceptable-use, and refund pages are live but still need counsel review and confirmed business entity/jurisdiction details.      |
| Monitoring                    | Risk          | Request IDs and health checks exist; metrics, alerts, uptime monitoring, and frontend error tracking are still pending.                          |
| Capacity unverified           | Risk          | The 1 vCPU / 1 GB host is estimated at 150-250 comfortable concurrent desktops (300-500 ceiling). The local 24-user/1,000-poll smoke test passes; the full 100/250/500/1,000 envelope is pending. |
| Argon2 burst memory           | Mitigated     | Each password hash allocates 64 MiB. A global `FORGE_ARGON2_CONCURRENCY` gate (default 2) and 503 overload path are implemented; full burst load remains to be recorded. |
| Session write amplification   | Mitigated     | `last_seen_at` is updated at most once per five minutes per process/session; full polling load remains to be recorded. |
| SpectrumITC signal validation     | Risk          | The decoder/dashboard/bias tee path is built and loads locally, but no real ITC signal has been captured or decoded in SpectrumDesktop yet.             |
| Local IQ recording            | Risk          | Spectrum SDR `0.6.x` recording requires Chromium File System Access; the RTL path and a mocked shell save pass. HackRF/Airspy/Pluto, >4 GiB RF64 files, and a real OS picker round trip remain unvalidated before promotion. |
| KissConsole TNC validation    | Risk          | Serial and BLE paths are tested with browser mocks only. Real serial/BLE TNC behavior and Bluetooth Classic SPP exposure are unverified.                  |
| Predict TLE availability      | Risk          | The server proxy depends on Celestrak and keeps a 24-hour in-memory cache. A process restart refetches; no persistent cache exists.                      |
| Predict config sync           | Risk          | Tracked-satellite selection is localStorage-only per browser/account, not synced across devices. Add an account-scoped preference if needed.               |

## Open decisions

- Domain and production hostname.
- Pricing, tiers, and billing launch timing.
- Admin roles and publisher portal.
- Phase 7 app priority.
- HackRF TX/firmware work and future driver licensing; RTL/HackRF browser notices are recorded in D-037/D-038.
- Node production runtime for the SSR web tier (container or host).
- Shared rate-limit store (Postgres or Redis).
- Production capacity and scale-up timing; see O-013 in `docs/decisions.md`.

## Commands and tests run

```text
pnpm check
pnpm lint
pnpm test:e2e apps/web/e2e/feedback.spec.ts
pnpm test:e2e apps/web/e2e/app-settings.spec.ts
pnpm test:e2e apps/web/e2e/customization.spec.ts
node apps/meshcore-trx-core/check_web.mjs
pnpm test:e2e apps/web/e2e/meshcore-trx.spec.ts
pnpm test:e2e
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' go test ./services/api/internal/customization ./services/api/internal/desktop
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' go test ./services/api/internal/appsettings ./services/api/internal/httpapi
pnpm run deploy spectrum-20261129-47
pnpm run deploy spectrum-20261129-48
pnpm run deploy spectrum-20261130-49
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' go test ./services/api/internal/feedback ./services/api/internal/httpapi
go vet ./services/api/...
pnpm test:e2e
pnpm test:e2e apps/web/e2e/sdr.spec.ts --grep "local IQ WAV|WAV IQ containers"
FORGE_RTL_HW=1 pnpm test:e2e apps/web/e2e/sdr.spec.ts --grep "records IQ to a local disk WAV" --headed
pnpm test:e2e apps/web/e2e/openitc.spec.ts
pnpm test:e2e apps/web/e2e/meshcore.spec.ts
bash apps/openitc-core/build_web.sh
bash apps/meshcore-core/build_web.sh
node apps/meshcore-core/check_web.mjs
FORGE_RTL_HW=1 pnpm test:e2e --grep "RTL Test reads" --headed
FORGE_HACKRF_HW=1 pnpm test:e2e --grep "HackRF Test reads" --headed
FORGE_DECT_HW=1 pnpm test:e2e --grep "DECT decodes" --headed
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' go test ./services/api/...
go vet ./services/api/...
go run ./services/api/cmd/forge-admin release spectrum-reskin
pnpm run deploy spectrum-20261128-42
pnpm app:publish apps/sdr-app --visibility admin --rollout 0
./scripts/deploy-remote.sh spectrum-20261127-33
./scripts/publish-app-remote.sh apps/openitc-app --visibility admin --rollout 0
./scripts/publish-app-remote.sh apps/predict-app --visibility admin --rollout 0
./scripts/publish-app-remote.sh apps/kiss-app --visibility admin --rollout 0
sshm exec SpectrumDesktop 'cd /srv/forge && ./deploy/backup.sh'
curl -fsS https://spectrumdesktop.com/api/v1/health
curl -fsS https://spectrumdesktop.com/
FORGE_APPS_DIR=./data/apps go run ./services/api/cmd/forge-app publish examples/forge-notes --visibility admin --rollout 0
docker compose -f deploy/compose.yml --profile blue config
docker run --rm --network host -v "$PWD/deploy/runtime:/etc/caddy" caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
bash -n deploy/deploy.sh deploy/rollback.sh deploy/status.sh deploy/backup.sh deploy/restore.sh
```

Results: `pnpm check`, `pnpm lint`, `pnpm build`, the full Playwright suite (70 passed, 14 hardware/environment-gated skipped), and the Go app-settings/customization/feedback/HTTP tests, `go vet`, and Go API build pass; the MeshCoreTRX core check and app E2E pass. Release `spectrum-20261130-49` is live on green; blue (release 48) is stopped but retained. Migrations `0026_app_settings` and `0027_advanced_customization` are applied. The latest five app updates are published as admin-only candidates and their HTML assets return 200.

Local processes used during this session:

```text
Postgres  forge-postgres container, 127.0.0.1:5432
Go API    http://127.0.0.1:8080
Web       http://127.0.0.1:5173
```

## Session log

### 2026-12-06 - Release 67: Inmarsat and credits

- Deployed `spectrum-20261206-67`; active green, previous blue 66, health/version OK.
- Added Inmarsat `0.2.4` with real-time WAV IQ playback, SDR-style zoom/pan, click-to-place decoder tuning, Aero 8400 decode, AMBE voice playback, and `inmarsat.voice` events. Published to production as admin/0%.
- Added hybrid credits: per-app license/notice files, manifest credit metadata, `GET /api/v1/credits`, and the built-in Credits & licenses app in the account menu and app context menu.
- Full Playwright suite: 95 passed, 24 hardware/environment-gated skips. `pnpm check`, `pnpm lint`, `pnpm build`, and Go catalog/HTTP tests pass.

### 2026-12-05 - Credits and licenses

- Added `license`, `copyright`, `sourceUrl`, and `credits` manifest fields; publishing validates a notice file when credits are declared.
- Added `GET /api/v1/credits` with account-visible app metadata, license/notice links, and readable notices.
- Added the built-in `credits` app with platform, catalog-app, and third-party sections, search, readable notice expansion, and app filtering.
- Wired the account menu and app window context menu to open credits.
- Verified the endpoint and shell UI in Chromium; Inmarsat appears with InmarScope/JAERO/libcorrect/mbelib credits.

### 2026-12-05 - Inmarsat Aero 8400 voice decoder

- Added `apps/inmarsat-core`, vendoring InmarScope GPLv3 DDC/JAERO/AeroL and mbelib ISC AMBE code into a WASM core.
- Added Aero 8400 decoding, AMBE voice to 8 kHz PCM, Web Audio playback, volume, lock/Eb/N0/voice/audio stats, and `inmarsat.voice` Event Viewer summaries.
- Added real-time IQ pacing, wheel zoom anchored at the pointer, drag pan, double-click fit, and click-to-place/retune decoder selection.
- Verified real-time 5 s playback (~5.3 s wall), 200 voice frames / 2.8 s scheduled audio, live retune while playing, and the Event Viewer bridge append path with a synthetic shell port.
- Verified 8-bit and 16-bit local captures: 175 voice frames / 2.5 s audio from the 5 s 8-bit fixture, 75 voice frames from the 3 s 16-bit fixture, with no page errors.
- Published `inmarsat@0.2.4` to the local dev catalog as admin/0%. Live SDR and Inmarsat-C/EGC remain next.

### 2026-12-05 - Inmarsat IQ source app

- Added `apps/inmarsat-app` as `inmarsat@0.1.1`, name `Inmarsat`, category `receive`.
- Implemented local WAV PCM IQ intake for 8-bit and 16-bit stereo, WAVE_FORMAT_EXTENSIBLE support, filename center-frequency parsing, and a manual center override.
- Added a Web Worker FFT path with progress, cancellation, spectrum, and scrolling waterfall; IQ stays local.
- Verified in Chromium with a real Inmarsat IQ capture: file inspection, processing, FFT rows, spectrum, and waterfall render without page errors.
- Published to the local dev catalog as admin/0%. Live SDR sources and the decoder are not part of this slice.

### 2026-12-05 - InmarScope Aero 8400 WASM benchmark

- Built a throwaway Emscripten harness from InmarScope DDC, JAERO OQPSK, and AeroL code; excluded native UI, SDR libraries, SQLite, WebView2, audio, and recording.
- Measured 164.72 s of known-good 2.048 MS/s IQ at -432.875 kHz: native 51.41 s (RTF 0.312), WASM 61.75 s (RTF 0.375). WASM produced 5,550 voice frames and 382 decoded frames.
- Gate passes for one and four channels; eight channels hit real time. Chromium RTFs are 0.296/0.598/1.03 for one/four/eight channels; 2.4 MS/s performance-only run is 0.345/0.576 for one/four. Cap the first release at four decoders and one monitored voice channel.
- See `docs/inmarscope-benchmark.md`.

### 2026-12-05 - GPLv3 publication preparation

- Relicensed original project and app code under GPL-3.0-only; upstream MIT/ISC/Apache/BSD/zlib components retain their notices.
- Replaced proprietary app license files, added the root GPLv3 license, `LICENSING.md`, README, CONTRIBUTING, and SECURITY.
- Audited all reachable history: no private keys, live API tokens, webhook secrets, `.env`, deploy runtime, database dumps, or customer files were found. Old commits contain previous personal contact details and a VPS address, so public history must be filtered or rebuilt.
- Removed personal production contact details and the VPS address from the current documentation; legal pages now use `support@spectrumdesktop.com` and the alias must be created before deployment.
- No CI added by decision. Repository visibility was not changed.

### 2026-12-05 - Release 66: Premium price correction

- Changed the Premium price from `$15/month` to `$4.99/month` across Checkout, billing surfaces, terms, Stripe admin display, product docs, and tests.
- Deployed `spectrum-20261205-66`; active blue, previous green 65, health/version OK.
- New Stripe Checkout sessions use `$4.99/month`. One existing Stripe subscription remains on its original `$15/month` price until migrated in Stripe.
- Targeted Premium E2E passes; `pnpm check`, `pnpm lint`, and `pnpm build` pass. No full-suite rerun for this copy-only correction.
- Committed as `9a34756` (`Record release 66 and Premium price correction`) and pushed with the GPLv3 publication-prep change.

### 2026-12-05 - Release 65: trial value and decoder handoff

- Deployed `spectrum-20261204-65`; active green, previous blue 64, health/version OK.
- Published `event-viewer@0.1.1` and `spectrum-sdr@0.6.22` as admin-only production candidates at 0%; `event-viewer@0.1.0` and `spectrum-sdr@0.6.21` remain live/all/100%.
- Migration `0034_desktop_themes` applied in production; the production API still has `FORGE_PREMIUM_TRIAL_DAYS=7`.
- Full suite: 95 passed, 24 hardware/environment-gated skips. `pnpm check`, `pnpm lint`, `pnpm build`, Go tests, `go vet`, and `go build` pass.
- Not committed.

### 2026-12-04 - Trial value, history, and decoder handoff

- Added built-in desktop themes (`0034_desktop_themes`) with a six-theme Settings gallery and one-click trial-dialog themes.
- Expanded trial visibility into the account menu, notifications, and standalone app tabs; standalone app history/verification prompts are covered.
- Added a premium launcher filter, trial-dialog DECT/SpectrumITC/ACARS links, and an unverified-email account-menu action.
- Added decoder titlebar history buttons, an account-menu Event history item, and Event Viewer quick-save to Signal Library.
- Added Spectrum SDR Decode presets that open ADS-B, ACARS, DECT, SpectrumITC, or Spectrum Sweep through the shell app-open bridge.
- Excluded per user answer: trial lifecycle email, demo IQ, and mobile activation path.
- Full suite: 95 passed, 24 hardware/environment-gated skips. `pnpm check`, `pnpm lint`, Go tests, `go vet`, and `go build` pass.
- Local only; not committed or deployed. Production remains release `spectrum-20261203-64` with trials enabled.

### 2026-12-03 - Enable production Premium trials

- Added `FORGE_PREMIUM_TRIAL_DAYS` to the production API environment through `deploy/compose.yml` and synced the deploy assets.
- Set production `FORGE_PREMIUM_TRIAL_DAYS=7`; production exclusion lists are empty.
- Recreated the active blue API container with the release-64 image and verified `premium trial enabled days=7`.
- Production schema already had `0033_premium_trials`; 12 existing free accounts had started trials at verification.
- No new shell release was built; the shell remains `spectrum-20261203-64`.

### 2026-12-03 - Release 64: development trial code

- Committed `1234950` (`Add decoder history, ADSB, threaded feedback, and dev trials`) and pushed `main`.
- Deployed `spectrum-20261203-64`; active blue, previous green 63, health/version OK.
- Migration `0033_premium_trials` applied in production; production trial flag is unset and no production trials were started.
- Feedback message route and premium-trial seen route both return 401 unauthenticated.
- Full deploy-gate suite: 94 passed, 24 hardware/environment-gated skips.

### 2026-12-03 - Development 7-day Premium trial

- Added migration `0033_premium_trials` with `premium_trial_started_at`, `premium_trial_ends_at`, `premium_trial_notice_seen_at`, and `premium_trial_eligible`.
- Added `FORGE_PREMIUM_TRIAL_DAYS` (default 0) and test-account exclusion settings; local `.env` is set to `7` and excludes the Playwright/onboarding/e2e/auth/sdr-e2e prefixes.
- Eligible free members get one lazy, card-free 7-day trial on login/session restore; new free signups get it at signup.
- Trial status feeds session premium, billing, Event Viewer retention, and the admin `premium · trial` label.
- Added a one-time shell floating trial dialog with premium benefits, a Settings → Customize action, and account-scoped seen tracking.
- Added `POST /api/v1/account/premium-trial/seen`, Go tests for eligibility/idempotence/expiry/seen/excluded accounts, billing-trial tests, HTTP coverage, and the Playwright trial flow.
- Full suite: 94 passed, 24 hardware/environment-gated skips. `pnpm check`, `pnpm lint`, `pnpm build`, Go tests, `go vet`, and `go build` pass.
- Local only; not committed or deployed. Production trial flag remains unset.

### 2026-12-03 - Release 63: threaded feedback and SDR squelch

- Deployed `spectrum-20261203-63`; active green, previous blue 62, health/version OK.
- Deployed threaded feedback (`0032_feedback_threads`) with account/admin messages, closed-report reply blocking, needs-reply attention, and notification-panel admin inbox access.
- Published Spectrum SDR `0.6.21` to production as admin-only at 0%; squelch now uses pre-demod channel power with hysteresis.
- Full deploy-gate suite: 93 passed, 24 hardware/environment-gated skips. `pnpm check`, `pnpm lint`, `pnpm build`, Go tests, `go vet`, and `go build` pass.
- Production verification: migration table present, release marker/health OK, feedback message route returns 401 unauthenticated, app candidate at admin/0%, home/manifest 200.

### 2026-12-03 - Remove feedback inbox account-menu link

- Removed the admin-only `feedback inbox` item from the account dropdown. Admins reach the inbox through the notification panel or the Admin app feedback section.
- Updated the feedback Playwright test to open the inbox from the notification panel.
- Validation: `pnpm check`, `pnpm lint`, and `pnpm test:e2e apps/web/e2e/feedback.spec.ts` pass.

### 2026-12-03 - Threaded feedback conversations

- Added migration `0032_feedback_threads`: `feedback_messages`, last-message state, and legacy admin-reply backfill.
- Added account/admin message endpoints and service methods with ownership checks, closed-report rejection, reporter message rate limiting, and `admin.feedback.message` audits.
- Admin replies move `new` to `triaged`; reporter replies to `resolved` move it back to `triaged`.
- Added threaded reporter history/composers, an Admin inline thread/composer, a `needs reply` filter, and a persistent admin `feedback inbox` account-menu shortcut with an attention count.
- Updated notification attention to include open reports whose latest message is from the reporter.
- Validation: `TEST_DATABASE_URL=... go test ./services/api/...`, `go vet ./services/api/...`, `go build ./services/api/...`, `pnpm check`, `pnpm lint`, and `pnpm test:e2e apps/web/e2e/feedback.spec.ts` pass. The local API restarted and migration `0032_feedback_threads` is applied.
- Not committed or deployed.

### 2026-12-03 - Spectrum SDR squelch fix

- Reworked Spectrum SDR squelch to measure smoothed pre-demod channel power instead of AGC-normalized audio RMS. The previous gate could not distinguish noise because the AM/NFM/SSB AGC normalized both signal and noise to similar audio levels.
- Added 1 dB hysteresis around the slider threshold.
- Added `apps/sdr-app/check_squelch.mjs`, bumped the source candidate to `spectrum-sdr@0.6.21`, and published it to the local catalog as admin-only at 0%; it is not deployed to production.
- Validation: `bash apps/sdr-core/build_web.sh`, `node apps/sdr-app/check_squelch.mjs`, `pnpm check`, `pnpm lint`, and the targeted Spectrum SDR local-IQ E2E pass. The local candidate is published admin-only at 0%.
- Next: open/test the local `spectrum-sdr@0.6.21` candidate on real RTL-SDR/NFM traffic, then publish it to production as admin-only before promotion.

### 2026-12-03 - Release 62: Spectrum ADSB

- Deployed `spectrum-20261202-62`; active blue, previous green 61, health OK.
- Published `adsb@0.1.0` as an admin-only production candidate at 0%.
- Switched the map to keyless OpenStreetMap tiles, fixed Web Mercator projection, and added high-contrast aircraft labels.
- Raised the Airspy ADS-B path to 10 MS/s on R2 / nearest supported rate on Mini, with 4 MS/s resampling and sensitivity gain 21.
- Full deploy-gate suite: 93 passed, 24 hardware/environment-gated skips.

### 2026-12-02 - Spectrum ADSB V1

- Added `adsb@0.1.0` with a clean-room 1090 MHz Mode S/ADS-B decoder, 2.4/3/4 MS/s synthetic PPM tests, RTL-SDR/Airspy controls, contact table, Leaflet map, and Event Viewer `adsb.aircraft` events.
- Added `apps/adsb-app/check_adsb.mjs`, the app-load Playwright test, docs, decision D-103, AGENTS decoder-event rule, and the `eventlog.write` integration.
- Reviewed `~/IQ`: no 1090 MHz capture is present, so RF/hardware validation remains blocked on a 1090 MHz recording at 2.4 MS/s or higher.
- Validation: decoder check, app-load E2E, `pnpm check`, `pnpm lint`, and `pnpm build` pass. Not committed or deployed.

### 2026-12-02 - Event Viewer and event-to-library save

- Added migration `0031_event_log` and the Go `eventlog` service: account-scoped batch append, list/get/clear, 30-day free / 90-day Premium retention, 100k/300k caps, hourly cleanup, source validation, and app rate limiting.
- Added the `eventlog`/`eventlog.write` shell bridge, API client, `apps/event-viewer-app`, and the shared `apps/shared/event-log.js` batching helper.
- Added automatic event adapters to POCSAG, ACARS, ISM, MeshCore, Trunking, SpectrumITC, Digi, KissConsole, and DECT. DECT emits voice/call events from its existing counters; per-packet DECT needs the upstream core.
- Event Viewer supports source/level/time/text filters, detail JSON/raw, live refresh, clear confirmation, saving an event into Signal Library with the original decoder as source and event metadata attached, and a free-account Premium hint for 90-day/300,000-event history. The Premium app lists the extended history as a benefit.
- Fixed the shell bridge double-attach race by reusing one MessagePort per iframe; this prevents immediate app requests from being sent on a replaced port.
- Hardened admin catalog rendering against an app with no releases/capabilities and cleaned up the eventlog test fixture app.
- Validation: `pnpm check`, `pnpm lint`, `pnpm build`, Event Viewer/Premium E2E (3), POCSAG IQBus -> Event Viewer E2E (1), admin E2E (1), and Go eventlog/HTTP/catalog tests pass.
- Full deploy-gate suite passed 92 headless tests with 24 hardware/environment-gated skips.
- Deployed `spectrum-20261202-61`; active green, previous blue 60, health OK, `event-log` route returns 401 without auth. Published `event-viewer@0.1.0`, `pocsag@0.1.3`, `acars@0.2.3`, `ism@0.1.4`, `meshcore@0.2.4`, `trunking@0.2.6`, `openitc@0.2.2`, `digi@0.2.1`, `kissconsole@0.2.2`, and `dedective@1.0.2` as admin-only candidates. Event Viewer is not yet promoted to all users.

### 2026-12-02 - SiteSim TX-only control channel

- Built `apps/sitesim-core` from the author-owned MIT P25 C4FM/frame/TSBK sources; excluded dsd-neo, mbelib-neo, libhackrf, and SoapySDR.
- Added a bounded WASM TX scheduler and worker sink at 3.84 MS/s with Pluto i16le12 output.
- Added `sitesim@0.1.0` as an admin-only dynamic `transmit` app with site identity/channel plan, explicit arm, amateur-band validation, attenuation, start/stop, broadcast log, frame count, and pagehide/worker/device stop cleanup.
- Added a no-hardware worker test that configures the core and asserts control-channel IQ frames are generated, plus a guarded-controls UI test.
- Pluto hardware validation, fake-shell full TX flow, clean-room RX, site responses, activity, full-duplex, and voice repeat remain open.
- Committed `20d10f9` (`Add SiteSim TX app and fix Pluto rates`) and pushed `main`.
- Deployed `spectrum-20261202-60`; active blue, previous green 59, health OK. Published Spectrum SDR `0.6.20`, SiteSim `0.1.0`, and POCSAG `0.1.2` as admin-only candidates at 0%.
- Validation: `pnpm check`, `pnpm lint`, `pnpm build`, SiteSim E2E (2 tests), and the full Playwright suite (90 passed, 24 gated skips) pass. Pluto hardware TX remains unvalidated.

### 2026-12-02 - SiteSim TX-first kickoff and licensing boundary

- Changed the first SiteSim deliverable to PlutoSDR+ control-channel TX only; uplink RX and site responses are deferred to a clean-room phase.
- Documented the port boundary in `docs/sitesim.md`: reuse the author-owned MIT native P25/control-channel sources, exclude vendored GPL dsd-neo/mbelib-neo and the GPL libhackrf test helper, and defer voice repeat/IMBE.
- Avoided the unresolved full-duplex WebUSB endpoint problem for V1. The existing Pluto TX bridge is sufficient for the first control-channel app.
- Added the TX watchdog/arm requirements, decision D-101, roadmap tasks, the AGENTS/docs index entries, and the licensing provenance note. No SiteSim code has been copied or published yet.

### 2026-12-02 - Stripe billing recovery and reconciliation

- A live customer paid through Checkout but remained free: Stripe webhook deliveries were returning `400 invalid stripe webhook signature`, and no webhook events had been recorded.
- Linked the customer's Stripe customer/subscription IDs, active status, and current period end in Postgres; recorded `billing.reconcile`; verified the account is premium on subsequent session lookup.
- Recreated the Stripe webhook endpoint and rotated the signing secret; verified a correctly signed replay of the real `checkout.session.completed` event returned `200` and recorded exactly once.
- Added automatic reconciliation of completed Checkout sessions from the last 30 days every 15 minutes using `client_reference_id`/`reactivation_user_id`; missed reactivation webhooks now link without manual DB work.
- Added email-based Stripe customer lookup to Admin customer sync, and added support for Stripe's newer `items.data[].current_period_end` shape.
- Added webhook failure warnings without logging secret material, unit coverage for the period-end fallback and UUID recovery path, and an operations runbook for secret rotation and delivery checks.
- Committed `08ac41a` (`Recover Stripe billing and reconcile missed webhooks`) and pushed `main`.
- Deployed `spectrum-20261201-59`; active color green, previous blue 58, health OK. `go test ./services/api/...`, `go vet`, `pnpm check`, `pnpm lint`, and `pnpm build` pass.

### 2026-12-01 - IQBus V1, POCSAG, and release 55

- Committed `dae19ef` (`Add IQBus, POCSAG decoder, and restart overlay`) and pushed `main`.
- Deployed `spectrum-20261201-55`; active color is green, previous blue release 54 retained. Health is OK and the release marker is live.
- Published Spectrum SDR `0.6.19` and POCSAG `0.1.2` to production as admin-only candidates at 0%.

- Added `IqBusBroker` with account/shell scope, `iqbus`/`iqbus.publish` checks, one V1 channel, up to eight subscribers, 64 KiB frames, 256 KiB queues, drop-oldest backpressure, acknowledgements, channel updates, and lifecycle cleanup.
- Added the `DynamicApp` MessagePort bridge (`forge:iqbus:*`) and fixed app-message origin/source validation so one dynamic app cannot consume another app's `forge:ready` or control messages.
- Added the Spectrum SDR `0.6.19` VFO channelizer using the existing DDC, `ci16le` output, actual-rate descriptor updates, Radio-drawer share control, subscriber count, and IQBus lifecycle tied to playback/receiver state.
- Added the POCSAG `0.1.2` catalog app with only `iqbus`: channel list/subscribe, auto/512/1200/2400 baud, automatic polarity, BCH correction, partial-page recovery, majority filtering, numeric/alpha decoding, local log, and data acknowledgements.
- Added IQ BUS capability badges and a catalog hardware-filter entry, plus POCSAG catalog coverage.
- Added `apps/web/e2e/iqbus.spec.ts`: synthetic 1200-baud POCSAG WAV -> Spectrum SDR IQ playback -> VFO publish -> POCSAG subscription -> `123456` / `12345` decode. Passes.
- Added the 2-second restart overlay (`RestartScreen.svelte`) with the Spectrum emblem, wordmark, progress bar, and update caption on a pure black background before reload.
- The Sigidwiki `POCSAG_IQ.wav` reference passed: decoder carries a message across POCSAG batch syncs, corrects BCH errors, auto-detects polarity, and selects alpha payloads; it decoded `THIS IS A TEST PERIODIC PAGE SEQUENTIAL NUMBER 2379` at 512 baud at the default VFO with the 50 kS/s slice.
- The 439.9875 MHz real capture with page-after-page traffic decodes `PORTAPACK` at 1200 baud through the same IQBus path. Partial pages whose address codeword is damaged are retained when repeated; per-phase garbage is filtered by a two-hit majority rule.
- Validation: `pnpm check`, `pnpm lint`, `pnpm build`, the targeted IQBus/catalog/desktop suite (29 tests), and the full Playwright suite (88 passed, 24 gated skips) pass. Deployed release `spectrum-20261201-55` (active green, previous blue 54); health and version markers are OK. Published Spectrum SDR `0.6.19` and POCSAG `0.1.2` as admin-only candidates at 0%.

### 2026-12-01 - Conditional realistic startup diagnostics

- Replaced the animated boot splash with a conditional plain diagnostic overlay and small monochrome wordmark; fast starts bypass it.
- Moved boot probes into `+page.svelte` so API health, release metadata, session restore, service-worker registration, and browser capability checks are measured once and shown with actual status/duration.
- Added warning/error states for API, session, isolation, and capability failures; the overlay appears for failures and login/desktop still proceeds underneath.
- Added explicit session-restore result handling and moved service-worker registration into the measured startup path.
- Updated the boot tests for slow-start overlay, fast-start bypass, and API-failure login path.
- Validation: targeted startup E2E passes (3 tests) and the full `desktop.spec.ts` passes (26 tests). No deployment, catalog publish, or full-suite run.

### 2026-12-01 - IQBus and POCSAG plan

- Documented the planned IQBus as a shell-owned, account-scoped local VFO slice bus in `docs/iqbus.md`.
- Locked V1 scope: one shared Spectrum SDR VFO, free access, `ci16le` complex IQ at 25 kS/s default/50 kS/s, per-subscriber MessagePort fan-out, and a SharedArrayBuffer ring deferred.
- Defined `iqbus` consumer and `iqbus.publish` source capabilities, channel descriptors, frame metadata, request/response messages, queue limits, drop behavior, lifecycle, and security boundaries.
- Defined the planned `pocsag` app as an `iqbus`-only dynamic `decode` consumer with numeric/alpha messages, address filtering, baud auto/512/1200/2400, polarity control, and no direct SDR access.
- Planned IQ BUS capability badges and catalog filter, plus no-hardware IQ-file E2E and synthetic POCSAG test vectors.
- No implementation, deployment, catalog publish, or full-suite run. Code changes are a separate phase.

### 2026-12-01 - Spectrum SDR drawer layout and FFT zoom

- Moved Record to Disk and Signal Library from the Source drawer to the Radio drawer in `apps/sdr-app/index.html`.
- Bumped the local Spectrum SDR candidate to `0.6.17`; IQ playback and source/hardware controls remain under Source.
- Added a Signal Library regression assertion that both controls are inside the Radio drawer and absent from Source.
- Replaced FFT-wheel intensity adjustment with pointer-anchored spectrum zoom (1-32x), visible-span labeling, zoom-aware grid/VFO/click mapping, and waterfall reset on zoom.
- Added a Spectrum SDR wheel-zoom regression test. `pnpm lint`, the targeted Signal Library E2E, and the targeted wheel-zoom E2E pass. Published `spectrum-sdr@0.6.17` to the local catalog as admin-only at 0%. No commit, deployment, or full-suite run.

### 2026-12-01 - Spectrum Digi PSK31 multi-mode

- Bumped `digi` to `0.2.0` and added BPSK31 as the second mode alongside RTTY.
- Added `apps/digi-app/varicode.js` with the published 128-character PSK31 Varicode table and `apps/digi-app/psk31.js` for differential BPSK encode/decode, idle preamble, steady postamble, polarity inversion, and automatic symbol-phase search.
- Added a bounded PSK31 receive lock that buffers the signal, selects the best symbol phase from the alphanumeric Varicode score, preserves Varicode parser state across the lock boundary, and exposes a resync control.
- Added mode-specific UI: RTTY baud/shift/reverse controls, PSK31 carrier/invert/resync controls, mode-aware waterfall markers, meters, labels, and persisted per-mode center frequencies.
- Added `apps/digi-app/check_psk31.mjs`: synthesized PSK31 loopback and Varicode pass; the Sigidwiki PSK31 sample decodes with center 1510 Hz and inverted polarity.
- Extended `apps/web/e2e/digi.spec.ts` with a PSK31 mode-switch/loopback test; RTTY, PSK31, and mocked RTS PTT pass. `FORGE_FAKE_CAMERA=1` additionally covers microphone/line input.
- No production deployment, shell release, full-suite gate, or catalog promotion was performed. The local admin candidate remains unpublished outside the local catalog.

### 2026-12-01 - Spectrum Digi RTTY audio modem

- Added `apps/digi-app` `digi@0.1.0`, a GPLv3-licensed dynamic `decode` app.
- Implemented ITA2/Baudot letters/figures, RTTY start/stop framing, audio FSK synthesis, and a quadrature demodulator with start-bit framing.
- Added AudioWorklet RX capture and an internal TX -> Web Audio graph -> RX worklet loopback self-test; the waterfall is click-tuned.
- Added microphone/line input and internal loopback source selection; audio remains inside the app origin and is not uploaded.
- Added serial RTS/DTR PTT through the shell's new `forge:serial:signals` bridge, with active-low, lead, tail, connection, and test controls. The app never receives a `SerialPort` object.
- Added the `audio` iframe permission for apps that declare it, and app-asset `Permissions-Policy` headers.
- Validated the decoder against the public Sigidwiki RTTY 170 Hz / 45.45 Bd sample locally (center 1000 Hz, reverse mark/space); no sample audio is bundled.
- Added `apps/digi-app/check_rtty.mjs`; 45.45/50/75/100 Bd synthesized loopback and Baudot shifts pass.
- Added `apps/web/e2e/digi.spec.ts`: 3 tests pass with `FORGE_FAKE_CAMERA=1` for catalog load/audio loopback, mocked serial RTS PTT, and microphone/line input; 2 pass without fake media. Targeted KissConsole and Spectrum VNA serial tests also pass (6 total).
- `go test ./services/api/...`, `go vet ./services/api/...`, `go build ./services/api/...`, `pnpm check`, `pnpm lint`, and `pnpm build` pass. No production deployment, shell release, full-suite gate, or catalog promotion was performed.
- Published `digi@0.1.0` to the local catalog as an admin-only candidate at 0%. Real microphone/line, TX-audio, and serial PTT hardware validation remain next.

### 2026-12-01 - Task Manager and activity analytics

- Added `activity_presence`, `activity_app_sessions`, `activity_user_daily`, and `activity_app_daily` via migrations `0029_activity` and `0030_activity_cohorts`.
- Added the Go `activity` service: heartbeat ingestion, session/app reconciliation, stale sweeps, account activity, admin fleet users/detail, and admin analytics.
- Added shell presence tracking with a 30-second heartbeat, visibility changes, pagehide beacon, per-tab client IDs, and a coarse device class.
- Added the built-in Task Manager app:
  - This Session: current workspace, active app, open apps, durations, recent app usage, and clients.
  - Fleet: online now, active today/7d, returning users, app hours, average session, current app distribution, user list, and user detail.
  - Analytics: dynamic insight cards, app adoption, launches vs average session length, premium/free returning rates, and device cohort skew indexes.
- Added online/active stats and a Task Manager link to the Admin overview.
- Added privacy-policy notice for activity collection; recording is app ID, workspace, timestamps, duration, and coarse device class only. No opt-out is provided.
- Validation: `go test ./services/api/...`, `pnpm check`, `pnpm lint`, `pnpm build`, full Playwright suite (81 passed, 23 gated skips), targeted `activity.spec.ts` (2 passed), and `admin.spec.ts` pass.
- Committed `2b3f54f` (`Start clean-room Spectrum Iridium`) and `c80fd7e` (`Add Task Manager activity analytics`); pushed `main`.
- Deployed release `spectrum-20261201-54` (active blue, previous green 53), verified health, and confirmed migrations `0029_activity`/`0030_activity_cohorts` in production. No catalog app publish was needed.

### 2026-12-01 - Spectrum Iridium decoder

- Added a local-file Spectrum Iridium catalog app and WASM core.
- Implemented WAV 8-bit stereo IQ intake, spectrum, waterfall, and processing progress.
- Removed the temporary GPL reference pipeline; the Spectrum Iridium app is being rebuilt as a clean-room decoder. The current build is the local IQ/spectrum foundation.
- Added a local FFT shim instead of shipping FFTW.
- Validated 5 seconds of the supplied 3.4 GB / 10 MS/s recording: 1,604 bursts, 589 successful frames, 452 parsed messages, including IRA/IBC/IDA/ITL/VOC/VO6/LCW records. One-second runs also decode.
- Voice audio remains deferred; raw voice payloads are recognized. The future voice decoder will be a separately reviewed AGPL component and is not included.
- Removed the temporary `iridium@0.1.0` catalog entry and local bundle on request. The clean-room source remains in `apps/iridium-app` and `apps/iridium-core`; it is not published or committed. The GPL reference has been removed; clean-room decoder work continues.

### 2026-12-01 - Spectrum Sweep production candidate

- Published `spectrum-sweep@0.1.9` to production as an **admin-only** candidate at 0%.
- Confirmed the production release row is `visibility=admin`, `rollout=0`; it is not visible to free or Premium users until Sarah promotes it.
- Verified `index.html`, `app.js`, `sweep-worker.js`, and `forge.app.json` return 200 on the app origin. No shell release was needed.
- Validation: targeted app-load and narrow-window tests pass (2 passed, 3 hardware-gated skipped); Airspy, RTL-SDR, and HackRF hardware sweeps were previously validated.

### 2026-11-30 - Signal Library and Spectrum SDR production candidates

- Published `signal-library@0.1.0` to production as an admin-only candidate at 0%.
- Published `spectrum-sdr@0.6.16` to production as an admin-only candidate at 0%; `0.6.3` remains live/all/100%.
- The shell release `spectrum-20261130-53` already contains the library bridge and backend migration.
- Verified production app assets for both bundles return 200 on the app origin. No shell release was needed.
- Validation: app publish completed; full suite remains 79 passed / 23 gated skips; no hardware validation for the new SDR/library flow yet.

### 2026-11-30 - Spectrum TV DVB-S

- Added default DVB-S at 1250.000 MHz using HackDVBS defaults: VGA gain 30, RF amp enabled, 2 MS/s IQ, 1.75 MHz baseband filter, QPSK, 1 Msps, FEC 1/2, roll-off 0.35.
- Ported the DVB-S scramble/RS(204,188)/interleave/convolutional/QPSK/RRC pipeline to a Web Worker and added lookup tables adapted from HackDVBS. The first packet is byte-identical to the Go reference; 200 packets match within 1 LSB.
- Added live DVB-S transport: the preview canvas (pattern or camera) is encoded with WebCodecs H.264 at 640x480/25 fps, muxed into MPEG-TS with PAT/PMT, PES timestamps, and PCR, then passed through the DVB-S encoder. Live mode is video-only.
- Retained a locally generated 30-second 640x480/30 fps MPEG-2 test transport with 1 kHz MP2 audio and a 920 kbps CBR mux as a selectable fallback for MPEG-2-only receivers.
- Updated the TV UI, E2E coverage, manifest, README, SDR/platform/security/licensing/testing docs, and roadmap.
- Validation: generated live H.264 MPEG-TS decodes cleanly in ffprobe/ffmpeg; browser worker produced 65,536 IQ samples (131,072 bytes) from live frames; a fake shell bridge started the live DVB-S path, sustained 25 fps, acknowledged 113 TX blocks, and stopped; targeted DVB-S UI and live-camera E2E pass; `pnpm check`, `pnpm lint`, `pnpm build`, and the full Playwright suite (79 passed, 23 gated skips) pass.
- The connected KissConsole session test now waits for the I-frame write instead of sampling immediately; the one pre-deploy full-suite failure was a test race, and the isolated and full reruns pass.
- Committed `b97d85c` (`Harden KissConsole session E2E wait`) and `c6d727c` (`Add Spectrum TV live DVB-S transmit`); pushed `main`.
- Deployed release `spectrum-20261130-53` (active green, previous blue 52), verified health, and published Spectrum TV `0.2.0` as an admin-only production candidate at 0%.

### 2026-11-30 - Spectrum Sweep V1

- Added the `spectrum-sweep@0.1.9` dynamic receive app, `sweep-worker.js`, local settings, range presets, per-pass waterfall updates, and 2,048-bin stitched spectrum.
- Airspy is the default and first validated source. The app requests 10 MS/s (R2) and falls back to 6 MS/s on Mini, exposes per-source gain and bias/DC controls, waits for the device stream, uses tune acknowledgements, hops segment centers, FFTs in a worker, maps the central 80% of each segment into the wideband view, and updates the waterfall once per completed pass.
- RTL-SDR and HackRF use the same shell DeviceBroker path; their hardware sweeps pass.
- Validation: targeted app-load/narrow-window, real Airspy, and real RTL-SDR tests pass; HackRF support is confirmed manually. The full suite is a pre-deploy gate and was not rerun after final tuning. Pushed as `5ca8596`; not deployed.

### 2026-11-30 - Signal Library V1

- Added migration `0028_signal_library.sql`, the Go `signallibrary` service, account-scoped HTTP routes, quotas, search, validation, and ownership isolation tests.
- Added the `signal-library` catalog app with list/search/detail/edit/delete/open-source flows.
- Added the shell-owned save dialog and MessagePort contract (`forge:library:*`), plus SDR `0.6.16` Save discovery integration and record-open handling.
- Free accounts are server-backed with 250 entries; Premium has 10,000. No screenshots, IQ, collections, sharing, or automatic capture in V1.
- Validation: full Playwright suite passes 77/20; `pnpm check`, `pnpm lint`, `pnpm build`, `go test ./services/api/...`, and `go vet ./services/api/...` pass. Pushed as `4894b9b`; not deployed.

### 2026-11-30 - Release 52: capacity guardrails and Spectrum VNA

- Full Playwright suite: 76 passed, 20 hardware/environment-gated skipped. `pnpm check`, `pnpm lint`, `pnpm build`, `go test ./services/api/...`, and `go vet ./services/api/...` pass.
- Deployed `spectrum-20261130-52`; active color blue, previous green release 51 retained. Health is OK and `FORGE_ARGON2_CONCURRENCY=2` is present in the production API container.
- Published Spectrum VNA `0.1.0` to production as an admin-only candidate at 0%; it is not promoted.
- Remaining: full 100/250/500/1,000 load envelope, real VNA OSL standards/antenna validation, H4/V2 support, and production candidate QA.

### 2026-11-30 - Capacity hardening and dev load test

- Added a context-aware global Argon2 gate with `FORGE_ARGON2_CONCURRENCY` (default 2), bounded queue wait, and 503/Retry-After overload responses for login, signup, password change, unlock, and billing registration paths.
- Throttled `sessions.last_seen_at` updates to at most once per five minutes per process/session while keeping expiry and suspension checks on every lookup.
- Added jittered, visibility-aware polling for catalog/version/changelog/admin feedback instead of fixed synchronized intervals.
- Added the loopback-only `forge-loadtest` command and `pnpm loadtest:dev`; it seeds test users directly in the local database, resets local login/signup rate-limit buckets, tests concurrent logins, and exercises authenticated catalog polling.
- Development load result: 24 users, 16 concurrent logins, 1,000 catalog requests. Login: 24/24 ok, p50 1.36 s, p95 1.75 s, max 1.79 s. Catalog polls: 1,000/1,000 ok, p50 17.6 ms, p95 26.3 ms, max 32.3 ms.
- Full Playwright suite: 76 passed, 20 hardware/environment-gated skipped. `pnpm check`, `pnpm lint`, `pnpm build`, `go test ./services/api/...`, and `go vet ./services/api/...` pass. Full 100/250/500/1,000 load envelope and production validation remain pending.
- No production load test, commit, or deploy was performed.

### 2026-11-30 - Spectrum VNA app

- Added the generic shell serial lease and the `nanovna@0.1.0` dynamic `diagnostics` app.
- The app detects NanoVNA-H/H4, disables device-stored calibration, scans raw S11, guides Open/Short/Load capture, applies one-port OSL correction, renders SWR/Smith views, and exports Touchstone `.s1p` through the shell file-save bridge.
- Validated against the attached NanoVNA-H (USB `0483:5740`, firmware `1.2.50`, 101 points, 50 kHz–900 MHz). A real hardware sweep and the mocked connect/calibrate/export flow pass.
- `pnpm check`, `pnpm lint`, `pnpm build`, targeted catalog/KissConsole/Spectrum VNA tests, and the headed hardware test pass.
- Limitations: real OSL standards and antenna validation, NanoVNA-H4, NanoVNA V2, S21, TDR, firmware flashing, cloud history, and V2 protocol support are pending.
- Commit and production publish are not performed yet.

### 2026-11-30 - Release 51: Airspy receive and radio settings sync

- Fixed the Airspy real-ADC front end, added Airspy source selection to ACARS, SpectrumITC, MeshCore, and Spectrum Trunking, and applied the corrected IQ path to Spectrum SDR.
- Fixed radio app settings persistence: loaded Trunking source state, dispatched settings replies in ACARS/SpectrumITC/Spectrum SDR, and declared Spectrum SDR settings state. Added cross-browser Premium sync tests for ACARS, SpectrumITC, Spectrum SDR, and Trunking.
- Full Playwright release gate: 75 passed, 19 hardware/environment-gated skipped. One transient Predict sky-dot visibility failure passed on isolated rerun and the full suite passed on rerun.
- `pnpm check`, `pnpm lint`, `pnpm build`, and targeted settings E2E pass; committed and pushed `9b01359`.
- Deployed `spectrum-20261130-51`; active color green, previous blue release 50 retained. Health is OK and app-candidate rows are published at admin/0%.
- Published production admin candidates: ACARS `0.2.2`, SpectrumITC `0.2.1`, Spectrum SDR `0.6.15`, Spectrum Trunking `0.2.5`, and MeshCore `0.2.3`. Live app versions are unchanged; promotion remains pending hardware validation.

### 2026-11-30 - SDR app settings persistence

- Added local settings seeds and Premium cloud settings sync to ACARS, SpectrumITC, Trunking, and Spectrum SDR; MeshCore already had sync.
- Persisted source selection, bias tee, tuning, sample rate, mode/bandwidth, and per-source gain controls where applicable.
- ACARS/SpectrumITC now use the shared shell settings bridge and local fallback.
- Trunking snapshots now include the selected SDR source.
- Spectrum SDR is `0.6.15`; ACARS `0.2.2`; SpectrumITC `0.2.1`; Trunking `0.2.5`; MeshCore `0.2.3`.
- Fixed Trunking source restore, ACARS/SpectrumITC/Spectrum SDR MessagePort settings dispatch, and missing Spectrum SDR settings-state declarations.
- Validation: check, lint, build, and cross-browser Premium settings tests pass for ACARS, SpectrumITC, Spectrum SDR, and Trunking; the full suite is the deploy gate.

### 2026-11-30 - Airspy real-ADC IQ conversion

- Identified the Airspy frequency offset: the USB stream is real 12-bit ADC data at 2× the selected IQ rate on an Fs/4 IF, not interleaved IQ. The app was treating it as IQ.
- Added the real-to-complex front end in the shell; dynamic apps now receive normalized `u8` IQ at the selected rate. BrowSDR was used as a behavioral reference only; no BrowSDR code was copied.
- Verified the conversion against a native Airspy raw capture; the P25 core decodes the converted stream.
- Spectrum SDR is `0.6.14`; local app-load E2E, check, lint, and build pass. Hardware retest is pending.

### 2026-11-30 - Airspy receive support and SpectrumITC rename

- Renamed the user-facing `openitc` app to `SpectrumITC` while keeping the catalog id `openitc`.
- Added `sdr.airspy` to ACARS, SpectrumITC, MeshCore, and Spectrum Trunking, with RTL-SDR/Airspy source selectors.
- SpectrumITC converts Airspy 12-bit u16 IQ and resamples 3.0/2.5 MS/s to the ITC core's 2.304 MS/s rate. A native Airspy Mini capture at 221.050 MHz with bias tee decoded a CNTL packet through the exact browser path.
- ACARS resamples Airspy IQ to 2.4 MS/s; Spectrum Trunking resamples to 2.4 MS/s; MeshCore converts Airspy 12-bit u16 and decimates to its selected 250 kS/s-1 MS/s core rate.
- App versions: ACARS `0.2.0`, SpectrumITC `0.2.0`, MeshCore `0.2.0`, Spectrum Trunking `0.2.3`.
- Validation: local app-load E2E, `pnpm check`, `pnpm lint`, and `pnpm build` pass. Airspy hardware smoke tests were blocked by local Chromium WebUSB device permissions; real decode retest is pending for ACARS, MeshCore, and Spectrum Trunking.

### 2026-11-30 - Release 50: login layout, MeshCoreTRX role, deploy

- Fixed the login hero so it cannot run under the auth pane; the heading now caps at 68px and switches to two lines below 1360px. Added a 1280px layout regression test.
- MeshCoreTRX now applies companion/repeater role changes to the running WASM worker without reopening the app; local app is `0.1.4`.
- Full Playwright suite: 72 passed, 15 hardware/environment-gated skipped. `pnpm check`, `pnpm lint`, and `pnpm build` pass.
- Deployed `spectrum-20261130-50`; active color blue, health healthy, version/health markers verified, and production login layout checked at 1440px and 1280px.
- Published MeshCoreTRX `0.1.4` to production as an admin-only candidate (`admin`/0%); it is not promoted to all users.
- Commits: `6f9e920` (catalog-test fixes), `69f7c82` (login overlap), plus the earlier MeshCoreTRX commits through `a79945f`.

### 2026-11-30 - MeshCoreTRX live role switching

- Added `mcx_set_role` to the WASM core and exported it.
- The app now sends role changes to the running worker; repeater/companion no longer requires closing and reopening the app.
- Bumped the local app to `0.1.4`.
- Validation: core check including role switching, `pnpm check`, `pnpm lint`, `pnpm build`, and targeted `meshcore-trx.spec.ts` pass.
- Hardware role revalidation is pending; the active app currently holds the Pluto.

### 2026-11-30 - MeshCoreTRX in-channel RX trigger

- Replaced the broadband RMS trigger with the MeshCoreSniffer in-channel band detector (DC blocker plus one-pole low-pass at the LoRa bandwidth). A 62.5 kHz signal averaged over the 250 kHz decimated stream was too weak to trigger reliably, so RX often waited for the one-second fallback scan.
- Kept burst-complete decode and the one-second fallback; increased SF7 capture to 250 kS/s x 1 s and retained SF-scaled windows.
- Bumped the local app to `0.1.3`.
- Validation: core check, synthetic TX-to-RX roundtrip, `pnpm check`, `pnpm lint`, `pnpm build`, and targeted `meshcore-trx.spec.ts` pass. Live MeshCore retest is pending.
- Hardware RX E2E remains blocked while the active app holds the Pluto.

### 2026-11-30 - MeshCoreTRX latency and burst decoding

- Reduced TX IQ generation from ~539 ms to ~126 ms with a rotating-phasor chirp generator and one output reservation.
- Replaced decode-on-every-40-ms with burst-complete decoding plus a one-second fallback scan; this prevents the WASM worker from backing up on noise and removes the 30-second RX delay.
- RX capture windows now scale with SF; synthetic SF7 decode latency is ~70-120 ms after burst completion.
- Raised state publishing to 10 Hz, shortened the post-TX cyclic guard to 75 ms, and made transmitting state red while receiving stays green.
- Local app bumped to `0.1.2`.
- Validation: core check, `pnpm check`, `pnpm lint`, `pnpm build`, and targeted `meshcore-trx.spec.ts` pass. Hardware RX E2E could not run because the Pluto was held by the active app session.
- Real MeshCore peer RX/TX works; remaining RX latency needs live validation after reload.

### 2026-11-30 - MeshCoreTRX Pluto transceiver app

- Added `apps/meshcore-trx-app` and `apps/meshcore-trx-core` from SarahRoseLives/MeshCoreTRX MIT source.
- Added a WASM core for MeshCoreTRX LoRa modulation/demodulation, MeshCore engine/build, identity, Ed25519, 3.84 MS/s decimation, group text, adverts, contacts, packets, and TX buffer generation.
- Added `sdr.pluto.tx`, Pluto IIO TX configuration and `WRITEBUF`, explicit TX arming, SF7-SF12, CR 4/5-4/8, and half-duplex RX/TX cycling through the shell DeviceBroker.
- Added app catalog/E2E registration and source/NOTICE/licensing documentation.
- Validation: `node apps/meshcore-trx-core/check_web.mjs` and targeted `meshcore-trx.spec.ts` pass; `FORGE_MESHCORETRX_HW=1 ... --headed` receives PlutoSDR IQ on hardware. The supplied 250 kS/s IQ capture decodes `Testing` and `got it` through the browser DSP path. TX and MeshCore peer validation remain pending. Not published or deployed. The Pluto RX configure path now sets the AD9361 phy to 30.72 MS/s and DMA channels to the requested rate. TX attribute writes now target the TX device with OUTPUT direction; CR is passed into init/configure; outgoing state is posted before WASM TX IQ modulation so the chat updates immediately. RX now writes A_BALANCED, 200 kHz RF bandwidth, and FDD mode; TX holds the cyclic buffer for the waveform duration before closing it.

### 2026-11-30 - Admin premium source badges

- Customer labels now distinguish `premium · comp`, `premium · patreon`, `premium · grace`, and `premium · stripe` so admins can identify monthly versus Patreon access at a glance.
- Custom wallpapers now hide the default grid, scanline, glow, and wordmark decoration.
- Added admin E2E coverage for a Patreon-premium member badge.
- Validation: full Playwright suite (70 passed, 14 hardware/environment-gated skipped), `pnpm check`, `pnpm lint`, and `pnpm build` pass.
- Committed `77b2333` (`Fix custom wallpaper overlays and admin premium labels`) and pushed `main`; deployed `spectrum-20261130-49`.

### 2026-11-29 - Premium advanced customization

- Added migration `0027_advanced_customization`: window opacity, one private account background, and named full-desktop workspace presets.
- Added the Go customization service and Premium-gated APIs for background upload/get/delete and preset list/get/create/delete.
- Background uploads accept JPEG/PNG, cap at 10 MB, reject oversized dimensions, strip metadata, re-encode to bounded JPEG, and serve privately with ETag/cache headers.
- Added shell wallpaper loading, global window opacity, free advanced-section lock, Premium background/opacity controls, and saved named workspace save/apply/delete.
- Added Premium benefits: custom desktop backgrounds, window transparency controls, and saved named workspaces.
- Validation: full Playwright suite (70 passed, 14 hardware/environment-gated skipped), customization/app-settings Go and HTTP tests, `pnpm check`, `pnpm lint`, and `pnpm build` pass.
- Committed `a50483c` (`Add premium sync and advanced customization`) and pushed `main`; deployed `spectrum-20261129-48`.

### 2026-11-29 - Premium app settings sync

- Added migration `0026_app_settings` and the Go `appsettings` service with per-account/per-app JSON objects, revision counters, 64 KiB caps, catalog-app validation, deletion, and account cascade.
- Added Premium-only account APIs and shell MessagePort bridging; app identity comes from the catalog, not from app-provided IDs.
- Added cross-device adapters for Predict (`0.1.5`), Trunking (`0.2.1`), MeshCore (`0.1.3`, settings only with private keys excluded), and TV (`0.1.3`).
- Added local fallback and free-account notices: “Your app settings are stored on this device.” with a Premium upgrade action.
- Added the Premium benefit “Sync app settings across devices” and Settings → Account sync status.
- Validation: app-settings Go/HTTP tests pass; targeted app-settings/Predict/Trunking/MeshCore/TV E2E pass; `pnpm check`, `pnpm lint`, and `pnpm build` pass.
- Deployed with shell release 48; published Predict 0.1.5, Trunking 0.2.1, MeshCore 0.1.3, and TV 0.1.3 as admin-only candidates.

### 2026-11-29 - KissConsole AX.25 sessions and UI scope

- Split KissConsole into generic `UI frame` and connected `session` modes; removed the APRS destination default and APRS-specific path hint.
- Fixed the mode panels being overridden by flex CSS so only the selected form is visible; this removes the doubled compose height and the outer app scrollbar at normal window sizes. Bumped the local app to `0.2.1`.
- Added AX.25 control frame support (SABM/SABME/UA/DISC/DM/FRMR/UI), I/RR/RNR/REJ sequencing, window-one flow control, retransmit timers, and inbound session handling.
- Bumped the local app to `0.2.1`; production remains `0.1.1` until publish/promotion. APRS is deferred to a separate Spectrum APRS app.
- Validation: targeted KissConsole codec/session/UI tests pass. Published `kissconsole@0.2.1` as an admin-only candidate with release 48.

### 2026-11-29 - Shell feedback and admin triage

- Added migration `0025_feedback` and the Go `feedback` service with reporter-scoped reports, status/priority, optional app/release context, one admin public reply, internal notes, summary counts, validation, auditing, and a shared 5-per-day creation limit.
- Added account/admin routes: create/list feedback, admin list/summary, and admin update. Extended the HTTP service interface and tests for authorization and response handling.
- Added the account-menu feedback dialog and report history, including optional technical context with app/workspace/release/browser/capability detection (WebUSB, WebSerial, WebGPU, WebAssembly, SharedArrayBuffer, cross-origin isolation, secure context) and status/reply display.
- Added admin notification polling, a bell badge/panel item, and a deep link to the new Admin feedback tab. Admins can filter by status/kind, set priority, write internal notes, and reply.
- Validation: `pnpm check`, `pnpm lint`, `pnpm build`, the full Playwright suite (64 passed, 14 hardware/environment-gated skipped), Go feedback/HTTP tests, `go vet`, and Go API build pass.
- Committed `88018c3` (`Add shell feedback and admin triage`) and pushed `main`.
- Deployed `spectrum-20261129-47`; green is active and blue (release 46) is stopped but retained. Health, version, unauthenticated feedback/admin authorization responses, and migration `0025_feedback` verified.
- Published ACARS `0.1.0` and ISM `0.1.3` to production as admin-only candidates at 0%; app HTML/JS assets return 200. Both remain unpromoted pending hardware validation.

### 2026-11-29 - ACARS multi-channel receiver

- Added `apps/acars-app`: RTL-SDR 2.4 MS/s multi-channel ACARS receiver with 1-8 user channels, default 131.525/131.725/131.825 MHz, per-channel complex NCO/integrate-and-dump to 12.5 kS/s, AM envelope, 1800 Hz MSK/NRZI demodulation, and ARINC-style framing.
- Added a source/parser UI with channel activity, mode/tail/ACK/label/block/text/raw fields, custom channel validation, and a live RTL bias tee toggle defaulting **on** for the inline LNA.
- The supplied Sigidwiki `ACARS_IQ.wav` sample was converted to 12.5 kS/s audio for validation; the decoder produced the `VQ-BKV` and `TC-JSN` messages matching the reference traffic. No acarsdec source was copied or linked.
- Validation: targeted `acars.spec.ts` and `ism.spec.ts` tests pass. Full Playwright suite was not run because AGENTS.md requires it only as a pre-deploy gate. Live multi-channel RTL reception remains to be tested.
- Not committed or deployed. ACARS is local `0.1.0` and unpromoted.

### 2026-11-29 - ISM 433 MHz receiver, EV1527, and AlectoV1

- Added `apps/ism-app`: an RTL-SDR 433.92 MHz OOK receiver with an adaptive magnitude slicer, bounded pulse capture, EV1527/AlectoV1 decoding, pulse scope, message deduplication, and a generic edge inspector.
- Added `apps/web/e2e/ism.spec.ts` with synthetic EV1527 and AlectoV1 frame tests plus catalog/app load coverage. ISM is published to the local catalog as `0.1.3` admin/all depending on test setup; it is not a production deploy.
- AlectoV1 bit-field layout was inferred from the supplied `Alecto_wx.mp3`: 8-bit id, signed 12-bit temperature (0.1 °C), 10-bit humidity, and 6 raw flag/check bits.
- ISM declares `sdr.rtl`, uses the shell DeviceBroker, and has no transmit capability. Bias tee defaults **on** for the attached inline LNA and remains live-toggleable.
- Clean-room provenance: no rtl_433 source was copied or linked. The first release is OOK/ASK + EV1527 + AlectoV1; FSK, Manchester, other Acurite, Oregon, LaCrosse, Nexus, Fine Offset, TPMS, and wireless M-Bus remain future work.
- Validation: targeted ISM EV1527/AlectoV1 decoder and UI tests pass. Full Playwright suite was not run because AGENTS.md now requires it only as a pre-deploy gate. Real 433 MHz signal validation is still required.

### 2026-11-29 - Spectrum TV NTSC transmit app

- Added the `transmit` app category with migration `0024_transmit_category` and the `sdr.hackrf.tx` capability/hardware badge.
- Extended the adapted HackRF WebUSB driver with TX mode, bulk endpoint writes, VGA gain, RF amp/bias controls, and explicit stop/close behavior.
- Added the shell DeviceBroker TX lease path: `forge:sdr:tx:start`, `forge:sdr:tx:write`, `forge:sdr:tx:stop`, block acknowledgements, capability checks, and device permission retry. Apps never receive raw USB access.
- Built `apps/tv-app` and `apps/tv-core`: a WASM NTSC-M generator, worker wrapper, color-bar/camera preview, call-sign overlay, 1 kHz FM audio, cable-channel presets, arm confirmation, and a hard stop. Default is cable 58 at video 427.250 MHz / audio 431.750 MHz.
- Changed the initial NTSC output to the standard 16 MS/s HackRF rate, corrected blanking/black/white/sync levels and horizontal timing, and added an independently designed 0.75/4.2 MHz VSB low-pass stage after the first television report was weak. Bumped the candidate to 0.1.1.
- Hardware validation: the attached HackRF One started and stopped a real NTSC transmission at cable 58; browser TX block acknowledgements advanced. Camera permission was fixed by adding capability-scoped `allow="camera"` to the dynamic-app iframe; Spectrum TV now selects the camera source and a fake-camera E2E test passes. Television picture/audio quality, flicker, RF cleanliness, long-run underruns, and the RF amp path still need bench validation.
- Validation: Spectrum TV WASM check, `pnpm check`, `pnpm lint`, `pnpm build`, Go tests, full Playwright suite (57 headless passed, 13 hardware/environment-gated skipped); fake-camera test also passes, and the `FORGE_TV_HW=1` TX test pass.
- Committed `925945d` (`Add Spectrum TV HackRF transmitter`) and pushed `main`.
- Deployed `spectrum-20261128-46`; blue is active, green (release 45) is retained. Migration `0024_transmit_category` applied and created the `transmit` category.
- Published `spectrum-tv@0.1.2` to production admin-only at 0%; app HTML/WASM assets return 200. The app remains unpromoted pending television/RF validation.

### 2026-11-29 - Patreon configuration validation and campaign discovery

- Prevented incomplete Patreon configuration saves: the service now requires client ID, campaign ID, and a client secret, and the admin form reports the missing fields instead of allowing a partial save that later fails with “patreon is not configured”.
- Disabled tier loading, webhook setup, and member sync until the configuration is complete and a creator token is present.
- Added campaign discovery: admins enter the creator token and click **find campaign**; the API calls Patreon `/campaigns`, fills the campaign ID automatically when there is one campaign, and shows a selector when there are several. Patreon does not expose the campaign ID in its UI.
- Validation: Go Patreon integration test passes including campaign discovery and incomplete-settings rejection; `pnpm check`, `pnpm lint`, `pnpm build`, and the targeted Patreon admin Playwright test pass.
- Committed `72f33be` (`Validate Patreon configuration fields`) and `ed5ee1a` (`Find Patreon campaign from creator token`), pushed `main`.
- Deployed `spectrum-20261128-45`; green is active and prior color blue is retained. No app release was published.

### 2026-11-29 - Patreon OAuth supporter access

- Added `0023_patreon` with settings, linked-account, OAuth-state, selected-tier, webhook-secret, and `users.patreon_active` storage.
- Added the Go `patreon` service and Patreon API v2 client: OAuth identity exchange, creator token refresh, campaign tiers, paginated campaign members, HMAC-MD5 webhook verification, tier matching, link conflict handling, disconnect, and full/member sync.
- Added the shared built-in `Patreon` app. Members see link/status/refresh/disconnect; only admins see client credentials, creator tokens, campaign ID, tier checkboxes, redirect URI, webhook setup, and sync controls. Added the optional Patreon step to the welcome wizard with OAuth-state/sessionStorage resume.
- Active selected Patreon tiers grant premium with no Patreon grace period; `users.patreon_active` feeds session premium derivation and billing UI. One Patreon identity can link to only one account. Free/tier selection is controlled by the admin; no free Patreon tier is selected by default.
- Added Patreon setup and security docs, plus Patreon admin visibility and Go OAuth/sync/webhook tests.
- Validation: Go tests pass including the new Patreon integration test; `pnpm check`, `pnpm lint`, `pnpm build`, and the full Playwright suite pass (56 headless, 11 hardware-gated skipped).
- Committed `2ff7160` (`Add Patreon OAuth supporter access`) and pushed `main`.
- Deployed `spectrum-20261128-43`; green is active, blue (release 42) is stopped but retained for rollback. Migration `0023_patreon` applied; patreon settings/account/state tables and callback route verified. The shell changelog generated `shell:spectrum-20261128-43`.
- Patreon is not configured yet. Next: register the production callback in the Patreon v2 client, enter credentials and paid tier selection in the Patreon app, configure the webhook, and run a real link/sync test.

### 2026-11-29 - Release 42: premium info window, VFO readout, and signup copy

- Committed `a8d8498` (`Add premium info window and large VFO readout`) and pushed `main`.
- Deployed `spectrum-20261128-42`; blue is active, green (release 41) is stopped but retained for rollback. Health, release marker, and Caddy upstreams verified.
- Published `spectrum-sdr@0.6.3` to production as an admin-only candidate. `0.6.2` remains LIVE at all/100%; `0.6.3` adds the 12-digit scroll/click VFO readout and generated no public app entry.
- Premium app trial/paywall controls now open the floating Spectrum Premium info window; its upgrade button starts Stripe Checkout. The free signup CTA now says `[ create free account ]`.
- Tests: targeted premium, signup, and Spectrum SDR tests pass; `pnpm check`, `pnpm lint`, and `pnpm build` pass. Full suite was not rerun for this small shell/app update.
- Next: hardware-validate and promote `spectrum-sdr@0.6.3`.

### 2026-11-29 - Premium app paywall opens a desktop info window

- Added the built-in floating `Spectrum Premium` window with the $15/month price, benefits, free-preview explanation, and an upgrade button that starts Stripe Checkout.
- Premium app trial bars and exhausted paywalls now open this window instead of redirecting directly to Stripe. The window is hidden from non-admin catalog lists and is reused/focused for repeated requests.
- Updated the premium E2E test to open the info window from both the trial bar and exhausted paywall, assert price/benefits, and verify the upgrade action is available.
- Tests: `pnpm check`, `pnpm lint`, and the premium E2E test pass. The free signup CTA now says `[ create free account ]` instead of `[ continue to checkout ]`; the signup E2E test asserts the label. Full suite not rerun; not committed or deployed.

### 2026-11-29 - Spectrum SDR large frequency readout

- Added a 12-digit grouped VFO readout to the Spectrum SDR header, with insignificant leading digits dimmed.
- Scroll over a digit tunes that place; left-click increments, right-click decrements, Shift applies 10 steps, and arrow keys work when a digit has focus. The readout stays synchronized with the Radio input, spectrum/waterfall tuning, and playback.
- Added no-hardware coverage that clicks, scrolls, and right-clicks the readout and verifies VFO sync.
- Bumped Spectrum SDR to `0.6.3`. `pnpm check` and `pnpm lint` pass and the targeted Spectrum SDR test passes. Full suite not rerun per request; not committed or published.

### 2026-11-29 - Release 41: SSB, standalone app tabs, and full-suite deploy

- Ran the full Playwright suite: 55 headless tests passed, 11 hardware-gated tests skipped by default.
- Committed `0e81db6` (`Add SSB demodulation and standalone app tabs`) and pushed `main`.
- Deployed `spectrum-20261128-41`; green is active, blue (release 40) is stopped but retained for rollback. Health, release marker, and Caddy upstreams verified.
- Published `spectrum-sdr@0.6.2` to production as an admin-only candidate. `0.6.1` remains LIVE at all/100%; the candidate adds USB/LSB and the 0.6.2 app has no public changelog entry.
- The shell release generated `shell:spectrum-20261128-41`; the previously promoted `0.6.1` generated `Spectrum SDR updated`.
- The standalone app tab skips boot, opens from right-click menus at the pointer (including at 150% UI scale), and is covered by desktop and Spectrum SDR tests.
- Next: hardware-validate USB/LSB and recording on HackRF/Airspy/Pluto, then promote `0.6.2`.

### 2026-11-28 - Right-click apps to open a standalone browser tab

- Right-clicking a SPECTRUM launcher app, an empty-desktop app, or a window titlebar now opens a focused app menu with `open` and `open in new window`.
- `open in new window` opens an authenticated standalone app tab at `/?app=<id>&standalone=1`. The tab skips layout restore/autosave, onboarding, the boot screen, the top bar, and window chrome; it renders the app below a slim standalone bar with `[ open desktop ]`.
- Added a reusable `AppContextMenu` with pointer positioning that accounts for account CSS zoom, viewport clamping, outside-click/Escape dismissal, keyboard focus, and existing design-token styling. Added launcher/empty-desktop hints.
- Tests: `pnpm check`, `pnpm lint`, `pnpm build`, and the full Playwright suite pass (55 headless, 11 hardware-gated skipped); the Spectrum SDR test verifies the boot screen is absent and the menu lands at the pointer at 150% scale.
- Not committed or deployed. No app version change; this is shell code.

### 2026-11-28 - Spectrum SDR USB/LSB demodulation

- Added USB/LSB to the WASM DSP core. `SsbDemod` is new SpectrumDesktop code: a 257-tap complex sideband band-pass, slow AGC, one-pole DC block, and real audio extraction. The opposite sideband is rejected before audio output.
- Added 2.4 kHz default and 3 kHz SSB bandwidth options, five mode buttons, one-sided VFO passband shading for USB (upper) and LSB (lower), and mode defaults in the app.
- Validated the standalone filter and the full WASM path with synthetic ±1 kHz complex tones: USB RMS 0.2474 vs LSB 0.0060 at +1 kHz, and LSB 0.2474 vs USB 0.0060 at −1 kHz.
- Hardware: the RTL-SDR mode-switch test passes switching AM/NFM/USB/LSB while receiving; audio remains active. No known SSB signal was available for an intelligibility/listening test.
- Tests: `pnpm check`, `pnpm lint`, `pnpm build`, the full Playwright suite (55 headless, 11 hardware-gated skipped), the headed RTL mode-switch test, and native SSB/WASM checks pass.
- Docs updated: SDR, app-platform, testing, roadmap, licensing, SDR app/core READMEs, and this status. The app is bumped to `0.6.2`; not committed or published.

### 2026-11-28 - Spectrum SDR IQ controls moved into the Source drawer

- Removed the separate `IQ File` drawer. Added `IQ file` to the Source selector; selecting it hides hardware source controls and shows the local playback controls. The recording controls stay visible for live hardware sources (and are disabled with a switch-source hint while IQ file is selected).
- Added a 0.6.1 app manifest/version bump. Committed `380b8a0` (`Make IQ file a Spectrum SDR source`) and pushed `main`; published `spectrum-sdr@0.6.1` to production as an admin-only candidate at 0%. No shell release was needed because the shell bridge was already deployed with release 40.
- Tests: `pnpm check`, `pnpm lint`, `pnpm build`, and the full Playwright suite pass (53 headless, 11 hardware-gated skipped); the headed RTL recording test also passes. Production was verified: `0.6.0` is LIVE/all/100%, `0.6.1` is admin/0%, and the 0.6.0 promotion generated `Spectrum SDR updated`.

### 2026-11-28 - Spectrum SDR local IQ recording and playback

- Added local IQ recording to Spectrum SDR `0.6.0` without server storage. The shell owns `showSaveFilePicker` and the writable file because Chromium blocks File System Access pickers in cross-origin iframes; the app streams ordered chunks over the existing app MessagePort. The app never receives a filesystem handle.
- Added a `files` capability and a shell file-save contract (`forge:file:save|opened|write|written|finish|closed|error|cancelled|cancel`) with a 64 MiB shell queue, 32 MiB app write-ahead cap, user-visible save prompt, cancellation, and queued writes.
- Recording writes RF64 WAV with device-native IQ bytes (RTL `u8`, HackRF `i8`, Airspy `u16le12`, Pluto `i16le12`), a custom `sdr ` JSON metadata chunk (format, rate, center, source, timestamp), and patched ds64 sizes/sample count on close. Files can exceed 4 GiB.
- Added local IQ playback with File API slicing and real-time pacing: WAV metadata/standard PCM/float WAV, raw u8/i8/s16le/12-bit/f32, pause, stop, seek, format/rate/center overrides, and the same DSP/audio/spectrum path. Playback blocks hardware start and center tuning; live hardware is stopped when a file opens.
- Added `apps/sdr-app/wav.js` (RF64 writer/patcher/parser, raw format inference), worker formats `i16le` and `f32le`, an IQ File drawer, and the local recording/playback UI.
- Tests: `pnpm check`, `pnpm lint`, `pnpm build`, and the full Playwright suite pass (53 headless, 11 hardware-gated skipped). Added no-hardware WAV playback and metadata tests plus a headed RTL recording test with a mocked shell save sink; the RTL recording test passes. The prior SignalFlow work was removed before this session's changes.
- Docs updated: `docs/sdr.md`, `docs/app-platform.md`, `docs/architecture.md`, `docs/security.md`, `docs/testing.md`, `docs/roadmap.md`, `docs/decisions.md` (D-047 note, D-075), and this status.
- Committed `aec0e50` (`Add local IQ recording and playback to Spectrum SDR`) and pushed `main`.
- Deployed `spectrum-20261128-40`; blue is active, green (release 39) is stopped but retained for rollback. Health and release version verified; the shell changelog generated `shell:spectrum-20261128-40`.
- Published `spectrum-sdr@0.6.0` to production as an admin-only candidate at 0%; `0.5.0` remains LIVE at all/100%, and the admin candidate correctly generated no app changelog entry. App manifest and assets verified on `www.spectrumdesktop.com`.
- Next: hardware-validate recording/playback on HackRF/Airspy/Pluto, test a >4 GiB RF64 file, and perform a real OS save-picker round trip before promotion. `0.5.0` remains LIVE.

### 2026-11-28 - Top bar 12h/24h clock and UTC

- Added an account-scoped `clock_format` preference (migration `0022_clock_format.sql`, default `12h`). Session and account-preferences responses now include `clockFormat`; old or missing values normalize to `12h`.
- The top bar local clock defaults to 12-hour time, toggles to 24-hour on click, and persists through the account preferences API. A separate 24-hour UTC clock sits beside it in cyan.
- Settings → Desktop has the same 12H/24H control; both controls stay in sync in the current session.
- Lock screen uses the same local format. Added a Playwright clock test for defaults, toggling, Settings sync, UTC, and reload persistence.
- No push or deploy was performed for this change.

### 2026-11-28 - Spectrum Trunking 0.2.0 scanner candidate

- Reworked the WASM core: serving vs adjacent site events, primary/SCCB/adjacent channel references, AMBTC network/RFSS PDU decode through `p25_mbt_status`, per-call lifecycle using unit timestamps, one `call` event per call/LC change, unit-grant addresses, and a NAC filter (`tr_set_nac`).
- Added `apps/trunking-app/follower.js`, a pure scanner state machine: per-result voice timeout fix, active-call grant-hijack prevention, allow/block filters, talkgroup labels, hold, 5-minute skip, unit-call toggle, conventional monitor, control supervision, and a previous-control fallback so search cannot strand on a dead SCCB.
- Added AudioWorklet playback, 131 KB IQ blocks, rAF UI coalescing, PPM and NAC controls, talkgroup/filter tabs, per-call counters, back-to-control/skip/hold actions, and per-account settings/talkgroup persistence.
- Tests: 50 headless Playwright tests now pass (9 trunking logic tests plus a settings reload test), with 10 hardware-gated tests. `pnpm check`, `pnpm lint`, and `pnpm build` pass; the WASM core was rebuilt.
- Hardware: control decode passes on `771.18125 MHz` with gain `47.2 dB` and bias tee on (`NAC 0x348`, `WACN 0xBEE00`, system `0x348`, RFSS 2 site 9). `FORGE_TRUNKING_VOICE=1` observed decoded voice frames and a return to control.
- Still open: audible voice playback confirmation, a live encrypted-grant observation, conventional hardware validation with a known channel, and a 30-minute stability run. `0.1.5` remains live/all/100%; `0.2.0` is a production admin-only candidate.
- Committed `6db4c08` (`Add Spectrum Trunking scanner and conventional monitor`) and pushed `main`.
- Published `trunking@0.2.0` to production at admin/0%; production users remain on `0.1.5` all/100%. No shell release was needed because this is an app-only update.

### 2026-11-28 - DECT rename, Multi-SDR cleanup, and Spectrum Trunking P25 control decode

- Renamed the user-facing DeDECTive app to `DECT` (catalog id stays `dedective`), removed the `Narrowband DECT probe` label, and bumped the source manifest to `1.0.1`; the production rename is not published yet.
- Removed the Multi-SDR Test fixture, its local bundle, catalog row, and E2E publishing/assertions. Catalog hardware coverage now uses Spectrum SDR's real RTL/HackRF/Airspy/Pluto capabilities.
- Added `apps/trunking-app` (`trunking@0.1.5`) and `apps/trunking-core`: RadioFoundry MIT P25 Phase 1 physical/FEC/trunking code plus ISC mbelib IMBE, with notices and no dsd-neo code.
- Added the RTL manual-gain register path, defaulting Spectrum Trunking to 47.2 dB with bias tee on.
- Hardware-validated live P25 control decode at `771.18125 MHz`: NAC `0x348`, WACN `0xBEE00`, system `0x348`, RFSS 2, identifier updates, and grant-channel resolution.
- Added pending grant resolution when the identifier arrives after the grant, and the voice-follow/return-to-control state machine. Counters now stay cumulative across control/voice retunes so the UI does not look empty after returning.
- Fixed silent voice: the IMBE decoder's MBE state/frame/scratch pointers were null; they are now allocated and initialized. Verified against the Sigidwiki P25 CQPSK voice IQ sample: native 702 voice frames; compiled app WASM 243 frames in six seconds (38,880 PCM samples, RMS 4869), clear `ALGID 0x80`.
- Fixed fragmented live audio: a lost voice sync was ending the call immediately. The app now waits for the no-voice timeout and re-arms it on each decoded frame. The voice timeout no longer fires once and stops checking.
- Added a 4x default software audio gain with a tanh soft limiter, independent of the volume slider.
- Preserved the learned identifier plan, NAC, WACN, system, RFSS, and site across control/voice retunes, so returning to control does not require relearning the band plan and grants resolve immediately.
- Validation: `pnpm check`, `pnpm lint`, `pnpm build`, the full Playwright suite (40 headless passed, 9 hardware-gated skipped), the live `FORGE_TRUNKING_HW=1` control-decoding test, and the external P25 voice-sample decode pass.
- Committed `eb7e35e` (`Add Spectrum Trunking P25 app and rename DECT`) and pushed `main`.
- Deployed `spectrum-20261127-38`; blue is active, green (release 37) is retained for rollback. Published DECT `1.0.1` live/all/100% and Spectrum Trunking `0.1.5` admin-only/0%. Production health and release marker verified; the catalog shows `DECT` and `Spectrum Trunking`.
- Next: verify continuous live voice, return-to-control, and encrypted-grant skipping, then promote Trunking from Admin → App Catalog.

### 2026-11-28 - 10px tile gaps around and between windows

- Changed the default tiled window gap from 20px to 10px.
- The tiled layout now insets the usable stage by the gap on all four sides, so every tile has the same gutter at the outer edges as between neighboring tiles. Dividers, drop targets, and divider dragging use the same inset bounds.
- Added migration 0021 to change the `account_preferences.desktop_gap` default and reset rows still carrying the old 20px default.
- Updated onboarding, Settings → Customize copy, design tokens, and the gap explanation.
- Fixed KissConsole's narrow single-column layout so the compose footer is not covered by the log panel; app source bumped to 0.1.1.
- Validation: Go tests and vet pass; check, lint, build, and 48 Playwright tests pass (40 headless, 8 hardware-gated skipped).
- Committed and pushed `bbd6ced` (`Use 10px gaps around tiled windows`) and `7d79017` (`Fix KissConsole narrow layout`).
- Deployed `spectrum-20261127-37`; green is active, blue is retained for rollback. Migration 0021 set the account default to 10 and updated the old 20px rows; production now shows 0 rows at 20.
- Published KissConsole `0.1.1` as an admin-only candidate; 0.1.0 remains the previous admin release. The candidate generated no public changelog entry.
- Release 37 generated its shell changelog entry. MeshCore 0.1.2 was promoted to live/all/100% after its admin publish and generated a `New app: MeshCore` entry.

### 2026-11-28 - MeshCore dynamic app

- Added `apps/meshcore-core`, adapting MeshCoreSniffer commit `99a0590` (MIT): LoRa PHY/FEC, MeshCore packet parsing, SHA-256/HMAC/AES, and Ed25519 verification compiled to WASM.
- Added `apps/meshcore-app` (`meshcore@0.1.2`) as a dynamic `decode` app with `sdr.rtl`, a Web Worker core, channel keys, chat, advert/node map, packet inspector, and JSON export.
- Added a public MeshCore channel key plus private 16/32-byte key management; settings and keys use account-keyed app-origin localStorage.
- Added MIT/zlib/BSD/CC BY-SA notices and documented that no librtlsdr, ImGui, SQLite, or native GUI code is bundled.
- Added MeshCore to E2E catalog/load coverage and a Node core check for module loading, public channel hash `0x11`, and silence handling.
- Live advert reception surfaced a packet-event JSON parse failure at position 771. The nearby-excerpt diagnostic identified an extra quote after `"nodeType":1`; the advert serializer is fixed in `0.1.2`. The core still guards non-finite numbers, and live advert/text retest is pending.
- Committed and pushed `da5cfa4` (`Add MeshCore dynamic app`). Published `meshcore@0.1.2` to production admin-only at 0%; no shell release was needed.
- Verified the production catalog row and app-origin HTML/manifest. The admin-only candidate generated no changelog entry.

### 2026-11-28 - Release 36: Spectrum SDR PlutoSDR+ candidate

- Committed and pushed `46f2c98` (`Add PlutoSDR support to Spectrum SDR`).
- Deployed `spectrum-20261127-36`; blue is active, green is retained for rollback, and the release notice is live.
- Published Spectrum SDR `0.5.0` as an admin-only candidate at 0%; `0.4.0` remains LIVE/all/100%.
- Verified health, release version, the 0.5.0 manifest/assets on the app origin, and the catalog rows: 0.5.0 admin/0% and 0.4.0 all/100%.
- The public changelog generated `shell:spectrum-20261127-36`; the admin-only 0.5.0 candidate correctly generated no app entry.
- PlutoSDR streaming remains hardware-blocked by the IIO pipe-reset control timeout; a clean replug and direct USB diagnosis are the next steps. `0.5.0` is not promoted to all users.

### 2026-11-27 - Spectrum SDR PlutoSDR+

- Added PlutoSDR/PlutoSDR+ (`0456:b673`) IIOD-over-USB support through the DeviceBroker.
- Added IIO context parsing, AD9361 phy/RX-LO attributes, 10/5/2.5 MS/s rates, 325-3800 MHz tuning, AD9361 gain, and signed-12-bit IQ conversion.
- Added `sdr.pluto`, the PLUTO catalog badge/filter, and Pluto source controls.
- Fixed the shared Connect SDR routing so Pluto (and other non-RTL sources) request the selected device instead of falling back to the RTL-SDR filter.
- Fixed Pluto tuning to write the RX_LO channel instead of the first output channel (TX_LO), and preserved MHz entry to 1 Hz instead of rounding to 1 kHz.
- Fixed the Pluto Start hang by using the IIO interface's separate command and streaming endpoint pairs; device `OPEN`/`TIMEOUT`/`READBUF` now run on the second pipe, matching libiio's USB layout, instead of the control pipe used for context and attribute commands.
- Added USB transfer timeouts so a stalled Pluto command or read reports an error instead of leaving Start stuck.
- Added Pluto connection cleanup on failed open and skip redundant configuration reselection. Current hardware blocker: the IIO pipe-reset vendor control request times out before the context is read, leaving the USB interface in a claimed/wedged state; a clean replug is required before further diagnosis.
- Bumped Spectrum SDR to 0.5.0. Check, lint, build, and the full suite pass (38 headless, 8 hardware-gated skipped). Hardware streaming is not validated.

### 2026-11-27 - Predict 0.1.4 candidate

- Committed and pushed `9191243` (`Fix Predict sky view dot visibility`).
- Published Predict `0.1.4` to production as an admin-only candidate at 0%; `0.1.3` remains LIVE/all/100%.
- Verified the candidate rows and HTML/JS/CSS assets; no shell release was needed for this app-only fix.
- The public changelog correctly did not add an entry because the candidate is not public.

### 2026-11-27 - Predict Sky View visibility fix

- Fixed the Sky View tracking dot: removing the inline `display:none` left the CSS rule in effect, so elevated satellites still rendered no dot.
- The dot now switches to `display:inline` when elevation is at or above the horizon.
- Added an E2E regression check that positions the observer under a propagated ISS subpoint, selects ISS, and verifies the sky dot is visible while the below-horizon label is hidden.
- Bumped Predict to 0.1.4. Check, lint, and the Predict E2E test pass; not published or deployed.

### 2026-11-27 - Release 35: automatic public changelog

- Committed and pushed `8642a2d` (`Add automatic public changelog`).
- Deployed `spectrum-20261127-35`; green is active, blue is retained for rollback, and the release notice is live.
- Migration 0020 applied and the release notice generated `Desktop update spectrum-20261127-35` with two public bullet items.
- Verified health/version and that the changelog API returns `401` without an account session.
- App promotions and Admin hide/delete corrections are live; no historical backfill was created.

### 2026-11-27 - Automatic public changelog

- Added migration 0020 and the `changelog_entries` projection with idempotent `source_key` values.
- Added the Go `changelog` service and automatic generation from shell release notices and public app promotions at `all`/100%/published.
- Added account-only `GET /api/v1/changelog`, Admin list/hide/delete endpoints, and audit coverage.
- Added the top-bar history button, unread dot, floating panel, and browser-local last-seen state.
- Added Admin → Changelog correction controls with no manual authoring.
- Added Go tests for shell idempotency/hide/list and new-app/app-update generation; Playwright covers unread state, public rendering, and hidden-entry exclusion.
- Validation: Go tests, check, lint, build, and 38 headless Playwright tests (7 hardware-gated skipped) pass. Not deployed; no historical backfill.

### 2026-11-27 - Release 34: Spectrum SDR Airspy

- Committed and pushed `3799cfc` (`Add Airspy R2 and Mini support to Spectrum SDR`).
- Deployed `spectrum-20261127-34`; blue is active, green is retained for rollback, and the release notice is live.
- Published Spectrum SDR `0.4.0` admin-only at 0%; RTL-SDR/HackRF/Airspy sources, Airspy bias tee, HackRF high rates, realtime pan, and drawers are in the candidate.
- Verified health/version, the 0.4.0 app assets, and the catalog rows: 0.4.0 admin/0% and 0.2.2 live/all/100%.
- Airspy hardware streaming/bias tee and HackRF high-rate streaming remain hardware-validation items. Spectrum SDR 0.4.0 is not promoted to all users.

### 2026-11-27 - Spectrum SDR Airspy R2/Mini and bias tee

- Added Airspy R2/Mini source support with firmware sample-rate discovery, model detection, linearity gain, and raw 12-bit IQ conversion.
- Added Airspy GPIO1 pin 13 bias tee control through DynamicApp and the DeviceBroker; off by default and disabled on lease close.
- Added Airspy hardware capability, catalog badge/filter support, driver license notices, and hardware-gated E2E coverage.
- Bumped Spectrum SDR to 0.4.0. Check, lint, build, and the full Playwright suite pass (37 headless, 7 hardware-gated skipped). The browser device chooser did not complete automation for the attached Airspy, so hardware streaming/bias tee validation remains pending.

### 2026-11-27 - Spectrum SDR HackRF high sample rates

- Added source-specific sample-rate options: RTL-SDR 2.4/2.048/1.024 MS/s; HackRF 20/16/10/8/5/2.4/2.048 MS/s.
- Added larger HackRF transfer blocks for high-rate streaming.
- Bumped Spectrum SDR to 0.3.1. Check, lint, build, and the SDR UI E2E test pass. HackRF high-rate hardware validation remains pending; no publish or deploy.

### 2026-11-27 - Spectrum SDR source picker and HackRF

- Added RTL-SDR/HackRF source selection with source-specific controls.
- Added HackRF LNA/VGA gain, RF amp, antenna power, wider tuning range, and signed-i8 to centered-u8 conversion in the DSP worker.
- Added HackRF retune coalescing to match the RTL drag-pan behavior.
- Added Spectrum SDR `sdr.hackrf` capability and the HACKRF catalog badge.
- Bumped Spectrum SDR to 0.3.0. Full Playwright suite: 37 passed, 6 hardware-gated skipped. `0.3.0` is not published or deployed; HackRF app hardware validation remains pending.

### 2026-11-27 - Spectrum SDR realtime waterfall pan

- Coalesced RTL center-frequency retunes so drag tuning applies the newest frequency instead of replaying a backlog after release.
- Shifted the visible FFT trace locally on each waterfall drag event while the PLL retunes, keeping spectrum labels and content aligned in real time.
- Reduced the pan retune interval from 90 ms to 50 ms and kept final-flush behavior on pointer release.
- `pnpm check`, lint, build, and the SDR UI E2E test pass. Hardware drag behavior still needs a real-device validation pass; no publish or deploy.

### 2026-11-27 - Spectrum SDR ImGui-style drawers

- Reworked the left sidebar into collapsible Dear ImGui-style Source and Radio drawers.
- Replaced the mode select with radio buttons; NFM selects a 12.5 kHz default bandwidth, AM 10 kHz, and WFM 200 kHz.
- Only implemented demodulators (AM, NFM, WFM) are exposed; unsupported modes are not shown as mock controls.
- The SDR bias-tee E2E test now verifies drawer visibility and mode-radio behavior. Check/lint and the test pass. Not published or deployed.

### 2026-11-27 - Spectrum SDR bias tee and header cleanup

- Added an off-by-default RTL bias tee control to Spectrum SDR with a 5 V antenna-port warning.
- Added live `forge:sdr:bias-tee` control through DynamicApp and the DeviceBroker RTL driver; failures do not stop the receiver.
- Bias tee is disabled automatically when the RTL lease closes; the UI shows armed/on/off state.
- Removed the redundant `Live receiver` heading from the app header.
- Bumped Spectrum SDR to 0.2.3. The non-hardware bias tee E2E test passes; full suite passed 37/42 with five hardware-gated tests skipped. Not published or deployed.

### 2026-11-27 - Release 33: Connect and Predict candidates

- Deployed `spectrum-20261127-33`; green is active, blue is retained for rollback, and the release notice is live.
- Applied Connect migrations 0018-0019 and added the `social` category in production.
- Published Connect `0.1.0` admin-only at 0% and Predict `0.1.3` admin-only at 0%; Predict `0.1.2` remains LIVE.
- Verified health/version, credentialed CORS preflight for the app origin, Connect/Predict assets, app categories, and schema migrations.
- Added and verified the `/srv/forge/media` bind mount and writable `FORGE_MEDIA_DIR`; release 33 corrects the missing media mount in release 32.
- Added the development-only localhost-to-127.0.0.1 redirect to prevent host-mismatched session cookies from making Connect appear signed out.
- Connect remains admin-only; SSE load testing, media restore drilling, and two-account production QA remain before promotion.

### 2026-11-27 - Connect localhost session fix

- Diagnosed Connect's `[ offline ] no active session` as a local host mismatch: the shell was open at `localhost:5173` while app assets used `127.0.0.1:8080`, so the cross-site Connect API request did not receive the host-scoped session cookie.
- Added a development-only SvelteKit redirect from `localhost:5173` to `127.0.0.1:5173`, preserving path/query and keeping shell/app API requests same-site.
- Verified the redirect with curl; check and lint pass. Reload the shell tab if it was opened at `localhost`.

### 2026-11-27 - Spectrum Connect v1 core

- Added `docs/connect.md` as the source of truth for the approved group-first product and durable SSE design.
- Added migrations 0018-0019: profiles, groups, memberships, invitations, messages, activity, blocks, reports, avatars, durable events, and the `social` app category.
- Added the Go `connect` service and HTTP API: profiles, discovery, group management, invitations, messages, activity, reports, blocks, live streaming, replay/sync, avatar upload/serving, and Admin moderation endpoints.
- Added exact-origin credentialed CORS for `/api/v1/connect/*`, app-origin CSRF acceptance, SSE flushing through Caddy, and `FORGE_MEDIA_DIR`.
- Built the group-first Connect dynamic app and Admin Connect report tab. Added Predict satellite activity hooks and app-launch activity tracking.
- Extended backups/restores to include media.
- Validation: Go tests, vet, Svelte check, lint, build, and 36 Playwright tests plus five hardware-gated tests pass. Two Connect E2E tests cover cross-account live chat/activity and private-group invitation isolation. Connect is not published or deployed.

### 2026-11-27 - Predict minimum elevation and pass table

- Added a per-account minimum pass elevation setting to Predict, defaulting to 35°, clamped to 0-90°, and persisted in app localStorage with the tracked-satellite config.
- Added `[ tracking ]` / `[ passes ]` views in the detail panel. The pass table covers the next 24 hours for every tracked satellite and shows AOS, LOS, maximum elevation, and duration.
- Pass filtering uses maximum elevation at or above the configured threshold; AOS/LOS remain at the 0° horizon. The selected satellite's next AOS/LOS and map HUD now honor the same threshold.
- Bumped Predict to 0.1.3. `apps/web/e2e/predict.spec.ts` covers the default, pass table, and persistence; it passes locally. Not published or deployed.

### 2026-11-27 - Release 31: catalog DEV badges

- Deployed `spectrum-20261127-31`; green is active, blue is retained for rollback, and the release notice is live.
- Admin-only catalog candidate releases now render an amber `dev` badge in the SPECTRUM launcher, empty-workspace grid, and Welcome quick cards.
- The badge disappears after promotion to LIVE; premium and dev badges share a stack when both apply.
- Verified health, release version, and the deployed web bundle/CSS contain the badge styles. Changes remain uncommitted.

### 2026-11-27 - Catalog DEV badges

- Added an amber `dev` badge to admin-only catalog candidates in the SPECTRUM launcher, empty-workspace grid, and Welcome quick cards.
- Candidate apps show `premium` and `dev` side by side; promoting the release to LIVE removes the `dev` badge.
- Extended the admin E2E test to verify the badge before promotion and its absence afterward.
- `pnpm check` and `pnpm lint` pass; admin, catalog, and premium E2E tests pass. Not deployed.

### 2026-11-27 - Remove Spectrum Console

- Removed the built-in Spectrum Console app, its launcher/Welcome/Settings entry points, and its saved-layout restoration.
- The default guest layout is now Welcome + Settings; admins get Welcome + Admin.
- Updated desktop E2E coverage for the two-window default and used RTL Test for tiling/divider checks.
- Deployed `spectrum-20261127-08`; production launcher/window count verified without the app.

### 2026-11-27 - Spectrum SDR local DEV

- Added `apps/sdr-core` (SignalScope-derived DDC/demod + new FFT/browser core) and `apps/sdr-app` (GPLv3-licensed dynamic catalog app).
- Added RTL continuous receive, RTL options in DeviceBroker, RTL IQ bridge support, and a shell device-permission prompt.
- Added AM/NFM/WFM, spectrum/waterfall, AudioWorklet audio, squelch/volume, and RTL controls.
- Published `spectrum-sdr@0.1.0` to the local catalog as admin-only/DEV; no server deployment.
- Native DSP smoke test passed. RTL-SDR Blog V4 hardware validation passes: Spectrum SDR streams 1,048,576 bytes in the RTL Test diagnostic, renders FFT/waterfall, produces audio, switches AM/NFM/WFM, and tunes with a draggable software VFO.

### 2026-11-27 - Spectrum SDR VFO and rendering performance

- Added a draggable software VFO inside the captured RTL span. In-span movement applies a WASM DDC offset and does not retune hardware; moving outside the span or double-clicking recenters the hardware.
- Made the FFT height mouse-resizable with a divider and added wheel-controlled dB zoom. Reduced the default FFT share so the waterfall gets more space.
- Smoothed the FFT in the DSP core (fast attack/slow decay), smoothed the app trace, and switched the displayed trace to averaged bins.
- Reworked the waterfall into incremental two-buffer scrolling, coalesced rendering through requestAnimationFrame, and only repaint it when a row or geometry changes.
- Hardware-validated on the RTL-SDR Blog V4 in headed Chromium: VFO drag, FFT resize, painted waterfall, and receiving/audio state. Tuned 102.5 MHz WFM and measured live AudioWorklet output (RMS ~0.14, peak ~0.49). No long animation frames were observed during a 2-second sample. `apps/web/e2e/sdr.spec.ts` covers the flow.
- Published the local admin-only DEV bundle `spectrum-sdr@0.2.0`; it is not deployed.
- Added waterfall drag-to-pan in `spectrum-sdr@0.2.2`: horizontal drags on the waterfall retune the hardware center frequency on the fly while preserving the VFO offset; retunes are throttled during the drag and flushed on release. The spectrum keeps the direct VFO drag. The RTL driver pauses outstanding bulk reads while retuning and resets the USB buffer before resuming, which prevents the I2C control-transfer stall found during the first pass. `apps/web/e2e/sdr.spec.ts` covers both gestures and verifies the stream stays in `receiving`.

### 2026-11-27 - Release 29: KissConsole and Predict

- Committed and pushed `08022e8` (`Add KissConsole and Predict apps`).
- Deployed `spectrum-20261127-29`; green is active, blue is retained for rollback, and the release notice is live.
- KissConsole is live as a built-in control app with Web Serial/BLE KISS transports, AX.25 UI framing, and console logging.
- Published Predict `0.1.2` admin-only at 0%; the bundle is 296 KB and HTML/JS/WASM/Leaflet assets return 200.
- Deployed the fixed Celestrak amateur TLE proxy with a 24-hour server cache, stale fallback, and public CORS.
- Verified health/version, TLE cache headers, and production categories including Predict under `track`.
- Real TNC and independent orbital/pass validation remain pending.

### 2026-11-27 - Release 30: catalog KissConsole

- Committed and pushed `a08bf98` (`Move KissConsole into the app catalog`).
- Deployed `spectrum-20261127-30`; blue is active, green is retained for rollback, and the release notice is live.
- Removed the built-in KissConsole from the shell; it is now a dynamic `control` catalog app with a shell TNC MessagePort bridge.
- Published KissConsole `0.1.0` admin-only at 0%; the 44 KB bundle and its HTML/JS/CSS assets return 200.
- Verified environment health/version and production categories including KissConsole under `control`.
- Real serial/BLE TNC hardware validation and promotion to all users remain pending.

### 2026-11-27 - KissConsole catalog conversion

- Removed KissConsole from the built-in app set and moved it to `apps/kiss-app`.
- Added the MessagePort TNC bridge to DynamicApp for serial/BLE open, write, data, close, and permission prompts.
- Added the dynamic `kissconsole` catalog app with the same AX.25/KISS console UI and serial/BLE transports.
- Updated E2E tests to open the catalog app and exercise the shell TNC permission prompt.
- The production built-in app remains until the next deploy; the dynamic app is not deployed.

### 2026-11-27 - Predict

- Added Predict as a dynamic `track` catalog app.
- Used satellite.js 7.2.0 (MIT) for SGP4/SDP4, transforms, Doppler, sun, and shadow calculations.
- Used Leaflet 1.9.4 with the Wikimedia Commons world map image (CC BY-SA 4.0).
- Added map subpoints, footprints, selected ground track, sky plot, observer grid-square/browser location, pass prediction, Doppler, signal delay/loss, and sun/shadow state.
- Defaulted tracking to ISS and SO-50; added per-account add/remove configuration and local persistence.
- Added a fixed Celestrak amateur TLE proxy with a 24-hour in-memory cache and stale fallback; manual TLE import remains available.
- Added E2E coverage with mocked TLEs and real satellite.js calculations; not deployed.

### 2026-11-27 - KissConsole

- Added a built-in `control` app for AX.25 UI over KISS with Web Serial and Bluetooth LE transports.
- Extended DeviceBroker with serial/BLE TNC leases; the app never accesses browser serial/Bluetooth objects directly.
- Added KISS escaping/stream decoding and AX.25 UI encode/decode with digipeater paths.
- Added TX/RX/KISS console logging, clear/export, and Bluetooth UUID configuration.
- Added codec tests plus mocked serial and BLE end-to-end send/receive coverage.
- Real TNC hardware validation remains pending; not deployed.

### 2026-11-27 - Release 28: catalog, accessibility, and usage

- Committed and pushed `de0006e` (`Add catalog organization, accessibility scale, and app usage`).
- Deployed `spectrum-20261127-28`; blue is active, green is retained for rollback, and the release notice is live.
- Applied migrations `0015_ui_scale`, `0016_app_categories`, and `0017_app_usage`.
- Verified production categories: spectrum-sdr receive, dedective/openitc decode, forge.notes utilities.
- Verified health/version, public shell 200, and account-only app-usage authorization.
- No app bundle was republished; SpectrumITC remains the admin-only 0.1.0 candidate.

### 2026-11-27 - Top used apps on the desktop

- Added `app_usage` per account/app with launch count and last-used time.
- Added account-only usage record and top-list endpoints.
- Recorded launches from the catalog, Welcome, and desktop; automatic initial apps remain uncounted.
- Empty desktop now shows up to ten visible apps ordered by usage, filled from catalog order when needed, without an inner scrollbar.
- Added Go usage ordering test and Playwright coverage that repeated SpectrumITC launches place it first on the empty desktop.

### 2026-11-27 - App catalog organization

- Added app categories: receive, decode, control, track, utilities, diagnostics, and system.
- Added migration `0016_app_categories`, manifest category seeding, admin category updates, and category/hardware fields in catalog and admin responses.
- Derived hardware badges and filters from capabilities; a multi-capability test app shows RTL and HackRF and matches both filters.
- Rebuilt the SPECTRUM launcher as a compact, height-capped searchable catalog with hardware chips and category sections.
- Kept the empty desktop as a flat icon grid without an inner scrollbar.
- Added E2E coverage for grouping, search, hardware filters, multi-hardware badges, Escape behavior, and empty-desktop layout.
- Added an E2E fixture app and made Spectrum SDR live during the test run.
- Not deployed.

### 2026-11-27 - Accessibility display scale

- Added Settings -> Accessibility with 90%, 100%, 110%, 125%, and 150% display presets.
- Persisted the choice in `account_preferences.ui_scale` through migration `0015_ui_scale`.
- Applied CSS `zoom` before the desktop layout loads, cached the last scale for the pre-login screen, and included `uiScale` in session responses.
- Clamped floating windows when the CSS viewport changes and normalized pointer deltas, drop coordinates, and divider math so drag/resize remain accurate at any scale.
- Added E2E coverage for immediate 125% scaling, account save, reload without the local cache, and floating-window dragging at 125%.
- Ran `pnpm check`, `pnpm lint`, `pnpm build`, 27 headless Playwright tests with 5 hardware-gated skips, and the Go test suite against Postgres.
- Not deployed.

### 2026-11-27 - Release 27 and SpectrumITC admin candidate

- Committed and pushed `613fe12` (`Add free accounts, premium previews, and SpectrumITC`).
- Ran `pnpm check`, `pnpm lint`, `pnpm build`, 26 headless Playwright tests with 5 hardware-gated skips, and the Go test suite against Postgres.
- Deployed `spectrum-20261127-27`; green is active, blue is retained for rollback, and the release notice is live.
- Verified migration `0013_free_premium` and `0014_free_default` applied, health/version report release 27, and the public shell returns 200.
- Published `openitc@0.1.0` to production as an admin-only 0% candidate; the bundle is 132 KB and its HTML/WASM/JS assets return 200 from the app origin.
- No customer sees SpectrumITC until an admin tests it and promotes it.

### 2026-11-27 - SpectrumITC dynamic app

- Ported SarahRose's SpectrumITC 27-channel ITC channelizer/PHY decoder to a GPLv3-licensed WebAssembly core under `apps/openitc-core`.
- Replaced the per-position 64-bit unique-word scan with a sliding-window popcount implementation.
- Added a 7-channel-per-250ms scan scheduler so the browser core stays near real time; a full sweep is about one second.
- Built the full dashboard: Esri beacon map, local/ITC clocks with drift, active-WIU board, frame log, filters, pause/clear/export, and live counters.
- Added RTL bias tee control through `biasTee` on the DeviceBroker stream options; it drives RTL2832U GPIO 0, preserves Blog V4 GPIO 5 band control, and turns the bias tee off when the lease closes.
- Added the SpectrumITC launcher/Welcome entry, local catalog packaging, E2E load/permission coverage, and licensing/provenance docs.
- Verified `pnpm check`, the SpectrumITC E2E test, local app loading, decoder worker readiness, bias tee default-off state, and Esri map tile loading.
- Not deployed and not hardware-validated against real ITC traffic.

### 2026-11-27 - Capacity review

- Measured production: 1 vCPU, 961 MiB RAM (418 MiB available), 2.3 GiB swap with 224 MiB in use, and 14 GB free disk.
- Confirmed Postgres `max_connections=100`, `shared_buffers=128MB`, a 4-connection Go pool, and Argon2id at 64 MiB / 3 iterations / parallelism 2.
- Estimated 150-250 comfortable concurrent desktops and a 300-500 optimistic ceiling; SDR DSP remains client-side.
- Identified Argon2 burst memory, per-request session writes, synchronized polling, and single-CPU contention as the main bottlenecks.
- Added capacity guidance, scale triggers, and load-test requirements to operations, architecture, testing, security, status, roadmap, and AGENTS.md.
- No load test was run and no application code changed.

### 2026-11-27 - Release 26: readable Admin console

- Split the Admin app into overview, customers, apps, and operations sections.
- Replaced the eight-card stat wall with six compact metrics: users, customers, premium, free, sessions, apps.
- Rebuilt customer rows with identity, plan badge, renewal/session/last-seen metadata, and a details action; billing and account actions moved into a structured detail panel.
- Fixed app-catalog action placement and replaced the full-width action fallback with aligned app headers, status chips, and a release table.
- Collapsed older release rows behind `[ show N previous ]`.
- Increased body/button/table typography, contrast, spacing, and responsive behavior.
- Updated the admin E2E flow for section navigation and compact selectors.
- Deployed `spectrum-20261127-26`; blue is active and green is retained for rollback.
- Verified production layout and section navigation with the admin account.

### 2026-11-27 - Release 25: free accounts and premium apps

- Replaced guest sessions with persistent free accounts; guest creation/renewal return `410 Gone`.
- Made signup free and moved `$15/month` premium access to an optional Stripe upgrade.
- Kept invite accounts premium, and made admin/comp/grace access derive premium status.
- Removed the billing-only gate; free accounts use regular apps and persistent layouts.
- Added an app-level premium flag managed by admins, with premium badges in the launcher, empty workspace, and Welcome quick cards.
- Added server-tracked 15-minute per-app/day previews with start/stop endpoints and advisory locking.
- Added a PremiumGuard countdown and paywall that unmounts the app and offers a premium checkout at exhaustion.
- Updated BillingPanel with a Free plan state and premium upgrade action.
- Deployed `spectrum-20261127-25`; green is active and blue is retained for rollback.
- Verified in production: free signup returns `premium:false`, guest endpoint returns 410, admin premium toggle works, and trial start/stop works for a free account.

### 2026-11-27 - Release 24: desktop hardening and PWA

- Unified tiled gap handling across rendering, dividers, drop targets, and divider dragging.
- Moved windows into a dedicated stacking layer and normalized high z-order values so windows cannot cover dividers, drag shields, menus, or the top bar.
- Removed unsupported keyboard shortcut hints from the launcher and docs.
- Implemented drag-to-workspace using the existing `moveToWorkspace`, including floating-window handling and workspace drop highlighting.
- Added per-app Svelte error boundaries with a reload action.
- Added a lock screen that verifies the account password through `POST /api/v1/account/unlock`; guests cannot lock.
- Added a PWA manifest, 192/512 icons, Apple touch icon, and installability service worker. Offline shell caching is still pending.
- Deployed `spectrum-20261127-24`; blue is active and green is retained for rollback.
- Verified production: manifest/icons/service worker serve, service worker registers, drag-to-workspace moves an app, lock rejects a wrong password, and boot reports release `20261127-24`.

### 2026-11-27 - Release 23: real boot diagnostics and app candidates

- Boot logs now report the deployed release from `/api/v1/system/version`, live API/database health, cross-origin isolation, WebUSB availability, and shell startup. Fake kernel/front-end/compositor lines were removed.
- The boot meta line shows the deployed release marker, and failures render `[ -- ]` rather than fake success.
- Admin app catalog now labels the newest admin-only release as `CANDIDATE`; the current LIVE release remains public.
- Added `[ open candidate ]`, which refreshes the admin catalog and opens/reloads the app to the candidate before `[ publish live ]`.
- Dynamic app windows reload to a new candidate for admins while regular users remain on LIVE.
- Replaced the normal `[ make dev ]` path with emergency `[ withdraw ]`.
- Deployed `spectrum-20261127-23`; green is active and blue is retained for rollback.
- Verified production boot shows release `20261127-23`, API/database, isolation, and WebUSB; Admin shows Spectrum Notes as CANDIDATE and open-candidate works.

### 2026-11-27 - Release 22: DeDECTive device permission prompt

- Fixed dynamic SDR apps starting without a granted device: the shell now opens the DeviceBroker permission prompt instead of returning an error.
- The pending stream is retried automatically after the user selects the device. Cancelling returns a real error to the app.
- DeDECTive now prompts for HackRF permission on first capture without requiring the HackRF Test app first.
- Added headless coverage for the prompt/cancel path and a hardware-gated prompt/approve/stream test.
- Deployed `spectrum-20261127-22`; blue is active and green is retained for rollback.
- Validated against the attached HackRF One through the production shell: prompt shown, device selected, stream started, scanning continued.

### 2026-11-27 - Release 21: legal and policy pages

- Added `/terms`, `/privacy`, `/acceptable-use`, and `/refunds` as prerendered pages with plain-language policy copy.
- Added legal and privacy links to the public login footer.
- Deployed `spectrum-20261127-21`; green is active and blue is retained for rollback.
- Legal copy still needs counsel review and confirmed entity/jurisdiction details.

### 2026-11-27 - Release 20: account recovery, admin support, and operations

- Enforced live roles from `users.role` and revoke sessions on role changes.
- Password changes now preserve the current session and revoke other sessions.
- Added email verification, self-serve password reset, and a `/reset` page using one-time hashed tokens.
- Added customer signed-in device listing, per-device revocation, and sign-out-other-devices.
- Added admin suspension/restoration, complimentary access, grace access, and one-time support reset links.
- Added login success/failure/suspended audit events; request IDs are returned as `X-Request-ID`.
- Moved login/signup/guest/reset rate limits to Postgres; duplicate Stripe webhooks are deduped.
- Added `deploy/backup.sh` and `deploy/restore.sh`; wrote a production Postgres and app-bundle backup before deploy.
- Deployed `spectrum-20261127-20`; blue is active and green is retained for rollback.
- Verified production session responses include verification state, account session listing works, `/reset` serves, password recovery accepts requests, and the new migrations exist.

### 2026-11-27 - Release 19: customer-facing Welcome app

- Replaced the Welcome copy that described Postgres auth, the hot-published catalog, and the admin app with a live-radio quick start.
- Added quick launches for Spectrum SDR, DeDECTive, and Settings. Catalog apps appear only when the account can see them; Settings spans the second row when all three are present.
- Removed the Admin quick-launch card. Admins still open Admin from the SPECTRUM launcher.
- Replaced the right rail with workspace/layout persistence, WebUSB readiness, hardware-to-app mapping, and window-control tips. Removed role, session, subsystem, and phase labels.
- Added a Playwright Welcome test covering customer-facing copy, no Admin card, no backend terminology, and launching DeDECTive.
- Deployed intermediate releases 17 and 18, then release 19 with the final card layout; green is active and blue is retained.
- Verified production with a customer session: Spectrum SDR, DeDECTive, and Settings appear; Admin is absent; Spectrum SDR loads its Live receiver frame.

### 2026-11-27 - Release 16: cache-busted app frames

- Replaced the app asset path returned by the catalog with `/app-assets/_v2/...` so browsers that cached a failed frame from the duplicate-CORP period request a fresh URL.
- Kept `/app-assets/...` working for compatibility; the API strips the revision prefix when reading bundles.
- App HTML now returns `Cache-Control: no-cache`; hashed JS/WASM/CSS remain immutable.
- Removed the remaining duplicate Caddy `X-Content-Type-Options` headers from app-asset handlers.
- Deployed `spectrum-20261127-16`; blue is active and green is retained for rollback.
- Production verification with a customer session: DeDECTive and Spectrum SDR load from `_v2` on `www`; DeDECTive loads on the forced `:8443` fallback; `crossOriginIsolated` remains true; loading overlays clear.
- Sarah confirmed the customer app windows no longer show `refused to connect` after release 16.

### 2026-11-27 - Release 15 and app iframe origin fix

- Deployed `spectrum-20261127-15` with Settings customization and app-origin fallback support.
- Confirmed the recurring `www.spectrumdesktop.com refused to connect` was caused by duplicate `Cross-Origin-Resource-Policy` headers from both Caddy and the API; Chrome blocked the app iframe under COEP.
- Removed the duplicate Caddy CORP headers and reloaded Caddy. Verified Spectrum SDR's iframe now loads from `www.spectrumdesktop.com`.
- Added a dedicated app fallback origin at `https://spectrumdesktop.com:8443`, exposed and firewalled, with independent-origin sandboxing so workers remain functional if the www origin fails.
- Opened TCP 8443 and verified the fallback asset origin responds through Caddy.

### 2026-11-27 - Production release 14: Settings customization

- Deployed `spectrum-20261127-14`; blue is active and green is retained for rollback.
- Settings → Customize is live with layout, gap, accent, and custom color controls.
- Verified the production release, API health, deployed Settings code, and OG image.

### 2026-11-27 - Settings customization

- Added Settings → Customize with the same layout, gap, and accent controls as onboarding, plus loading/saving through the preferences API.
- Saving applies the mode across all workspaces, updates the gap, and updates the shell accent.
- Added Playwright coverage for changing preferences after onboarding and surviving reload.

### 2026-11-27 - Production release 13: onboarding, invitations, and SEO/AEO

- Committed and pushed `9a40803` (`Add onboarding, invitations, and SEO/AEO`).
- Deployed `spectrum-20261127-13`; green is active and blue is retained for rollback.
- Migrations `0009_account_preferences` and `0010_account_invites` applied.
- Existing accounts were backfilled as onboarding-complete; new and invited accounts get the wizard.
- Verified the production title, Open Graph/Twitter metadata, JSON-LD, `og-image.png`, sitemap, robots, API health, and new database tables/columns.
- Admin → Invites can now create seven-day billing-free links; each link is single-use and produces a complimentary account.

### 2026-11-27 - Onboarding, invitations, and SEO/AEO

- Added `account_preferences` with first-login layout, gap, accent, and completion state. Existing accounts are backfilled complete; new and invited accounts get the three-step wizard.
- Added 20px default window gaps and global tiled/windowed selection for onboarding.
- Added `account_invites`: seven-day, single-use, hashed invitation links that create `billing_exempt` customer accounts. Admin → Invites generates and lists them; the raw link is shown once.
- Added static Open Graph/Twitter metadata, canonical URL, robots/sitemap, JSON-LD SoftwareApplication/WebSite/FAQ, and a generated `og-image.png`.
- Added inline invite signup handling and a complimentary-account plan state. Invite tokens are removed from the browser URL after being read.
- Checks, build, Go tests/vet, 14 headless Playwright tests, and the Spectrum SDR hardware workspace-switch test pass.

### 2026-11-27 - Releases 11 and 12: emblem, login capabilities, and persistent workspaces

- Committed and pushed `951b565` (`Add customer billing, persistent workspaces, and login capability panel`).
- Deployed `spectrum-20261127-11`, then `spectrum-20261127-12`; green was active for 11 and blue is active for 12.
- Added the new radio-tower emblem to boot/login, removed the `sarah@spectrum` host prompt, and replaced static feature cards with live WebUSB/WebSerial/WebAssembly/SharedArrayBuffer checks.
- Apps in inactive workspaces stay mounted and hidden; hardware validation confirms Spectrum SDR remains `receiving` after switching away and back.
- Fixed duplicate COOP/COEP headers from Caddy plus SvelteKit; production now reports `crossOriginIsolated: true` and SharedArrayBuffer ready.
- Verified production login capabilities are all ready and the shell returns 200.

### 2026-11-27 - Login capability panel and cross-workspace app persistence

- Removed the `sarah@spectrum` prompt from the login header.
- Replaced the static Hardware/Admin/Postgres cards with live WebUSB, WebSerial, WebAssembly, and SharedArrayBuffer checks plus a ready/limited summary.
- Windows from inactive workspaces stay mounted and hidden, preserving app iframes, workers, WebUSB leases, and audio across workspace switches. Added hardware coverage for Spectrum SDR remaining in `receiving`.
- Settings navigation now becomes horizontal tabs below 620px, keeping the Plan tab reachable in narrow customer windows.

### 2026-11-27 - Persistent apps across workspaces

- Windows from inactive workspaces now stay mounted and are hidden rather than destroyed/detached. App iframes, workers, WebUSB leases, and audio continue when switching workspaces.
- Window rects are computed per workspace; only the active workspace receives input and visibility.
- Added hardware coverage that switches away from a running Spectrum SDR and back, verifying it remains in `receiving`.
- Settings navigation now becomes horizontal tabs below 620px, so the Plan tab remains reachable in narrow windows.

### 2026-11-27 - Production release 10: customer billing and daily guest quota

- Deployed `spectrum-20261127-10`; blue is active and green is retained for rollback.
- Migrations `0007_guest_daily_access` and `0008_customer_billing` applied on production.
- Customer billing UI, Stripe Billing Portal/cancel/resume/reactivation, inactive billing-only access, admin customer tools, the daily guest quota, 15-second catalog polling, and app-update notifications are live.
- Verified production health, HTTPS, and the expected user rows. `FORGE_GUEST_DAILY_BYPASS` is not set in production.
- The demo customer's period end is still null until an admin Stripe sync runs. The customer app iframe issue was subsequently resolved.

### 2026-11-27 - Customer billing, guest daily quota, and admin customer tools

- Added one-per-IP-per-UTC-day guest access in `guest_daily_access`; removed guest renewal. Added `FORGE_GUEST_DAILY_BYPASS=1` for local/E2E only.
- Inactive customers now authenticate into a billing-only screen instead of being rejected at login. Catalog and desktop-layout APIs require entitlement; billing/session/logout remain available.
- Added account plan status, Stripe Billing Portal, in-app cancel/resume, and reactivation Checkout endpoints.
- Added admin customer search, plan status/renewal, Stripe resync, cancel/resume, and session revocation. Admin accounts are excluded from plans and customer management.
- Added billing fields (`subscription_cancel_at_period_end`, `subscription_updated_at`) and subscription-created/reactivation webhook reconciliation.
- Go integration tests, HTTP tests, Svelte checks, build, and 11 headless Playwright tests pass.
- This was not deployed at the time; the customer app iframe issue was subsequently resolved.

### 2026-11-27 - Spectrum SDR live and app-update notification

- Sarah promoted `spectrum-sdr@0.2.2` to live/all/100% in production.
- Added a client-side app-update notification: the shell compares visible catalog versions/visibility and shows an app-update toast and notification entry with a restart action.
- Reduced catalog polling from 60 seconds to 15 seconds for app visibility/version changes; shell release notices still poll every 30 seconds.
- Local two-session verification: a guest saw the catalog tile and the app-update toast after a local promotion. This working-tree shell change is not deployed yet.

### 2026-11-27 - Production release 09 and Spectrum SDR deploy

- Committed and pushed `e5ec48d` (`Add Spectrum SDR tuning and remove app minimizing`).
- Deployed `spectrum-20261127-09` from local images through `sshm`; green is active, blue is retained for rollback.
- Verified public health and release status; containers are healthy behind Caddy.
- Published `spectrum-sdr@0.2.2` to the production catalog; it has since been promoted by Sarah to live/all/100%.
- Production still has DeDECTive 1.0.0 at live/all/100%; no subscription or email configuration changed in this release.

### 2026-11-27 - Resend admin app

- Added the admin-only Resend Email app with encrypted API key storage, from/reply-to settings, and real test-email sending.
- Added `email_settings` storage and admin email APIs. Transactional email flows remain pending.
- Verified the sandbox Stripe checkout path returns a `$15/month` Checkout Session after disabling Stripe Managed Payments for the session.

### 2026-11-27 - Stripe billing and paid registration

- Added the admin-only Stripe app for encrypted Stripe secret/publishable/webhook credentials, connection testing, and webhook URL display.
- Added `$15/month` Stripe Checkout registration, server-side checkout completion, and signed webhook reconciliation for subscriptions.
- Added subscription status to users and login gating for non-admin accounts; existing admins remain exempt.
- Added `FORGE_ALLOW_FREE_SIGNUP=1` for local tests only; production registration requires Stripe configuration.
- The existing production account remains the admin. A separate account is used as the active demo customer.

### 2026-11-27 - Local-only development and database migration

- Imported the local `users` and `desktop_layouts` rows into production, including the admin account, so the existing local password works on the server.
- Removed `/srv/forge/ForgeDesktop` from the server; production now contains only `/srv/forge/deploy`, `/srv/forge/.env`, and `/srv/forge/apps`.
- Added local build/transfer deployment: `scripts/deploy-remote.sh`, `scripts/publish-app-remote.sh`, and `scripts/sync-deploy-assets.sh`.
- Migrated Caddy runtime state to `/srv/forge/deploy/runtime`; verified HTTPS, the app origin, the database, and no-downtime blue/green release `spectrum-20261127-02`.
- The server-side deploy path uses `FORGE_SKIP_BUILD=1`; images are built locally and loaded over `sshm`.

### 2026-11-26 - Production deployment

- Installed Docker, Docker Compose, and Git on the SpectrumDesktop VPS.
- Opened TCP 80/443 and UDP 443; configured UFW for public HTTP/HTTPS.
- Copied the repository to `/srv/forge/ForgeDesktop` and created a root-only `.env` with generated Postgres and session secrets.
- Added production Caddy configuration: automatic Let's Encrypt certificates for `spectrumdesktop.com` and `www.spectrumdesktop.com`, HTTP-to-HTTPS redirects, app-assets routing, and the separate app origin.
- Deployed blue release `spectrum-20261126-01` with Postgres, Go API, SvelteKit web, and Caddy; verified health, TLS, the shell, and the app origin.
- Published `dedective@1.0.0` live/all/100% and `forge.notes@1.0.0` (displayed as Spectrum Notes) admin/0%.
- The production admin account remains the only admin; a separate account is the demo customer.
- The local admin account and its desktop layout were imported into production; the server app catalog/release state remains independent.

### 2026-11-26 - SpectrumDesktop rebrand

- Renamed the visible product to SpectrumDesktop across boot, login, desktop, Spectrum Console, Welcome, capabilities, metadata, and sample app labels.
- Replaced the anvil/hammer emblem with a radio-tower mark and spectrum-wave system; updated the favicon and boot decorative motifs.
- Removed the operator prompt from the boot logo.
- Removed nonfunctional WiFi, volume, and API-dot icons from the top taskbar; notifications, clock, and account controls remain.
- Internal `forge` identifiers, package names, environment variables, CLI names, and app IDs are intentionally retained per D-043.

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
- Added migrations, Argon2id hashing, opaque hashed session tokens, guest daily grants, Origin checks, and rate limits.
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

### 2026-11-26 - GitHub repository

- Committed the initial implementation as `2e81973`.
- Created the GitHub repository `SarahRoseLives/ForgeDesktop`.
- Pushed `main`; the working tree is clean and tracks `origin/main`.
- `.env`, local data, runtime deploy state, build output, and dependencies remain ignored.

### 2026-11-26 - HackRF WebUSB diagnostic

- Added the built-in HackRF Test app and adapted the MIT `hackrf.js` USB protocol layer to WebUSB/TypeScript.
- Added board/firmware/serial discovery, sample-rate/frequency/gain controls, and real RX IQ capture statistics.
- Verified a live sample read from the attached HackRF One (`1d50:6089`) in headed Chromium.
- Added a hardware-gated Playwright test and MIT notices.
- Published release marker `hackrf-test`; restart remains manual.

### 2026-11-26 - DeDECTive narrowband probe

- Confirmed DeDECTive as MIT clean-room; gr-dect2 is a protocol reference only.
- Built the narrowband DeDECTive WASM core and added it to a live HackRF probe.
- Validated 299 packets / 186 voice frames / 14,880 PCM samples from a narrowband test capture.
- Added WebAudio PCM playback, US/EU channels, and a live Playwright hardware test.
- Deferred full-band DECT because single-thread WASM is ~5× slower than real time.
- Published release marker `dect-clean-ui` after removing the audio test/enable controls.
- Full ImGui/SDL2 UI, source notes, and catalog packaging remain.

### 2026-11-26 - DeviceBroker

- Added the shell DeviceBroker with RTL/HackRF filters, discovery, hotplug, disconnect cleanup, cross-tab Web Locks, and one lease per device.
- Migrated RTL Test and HackRF Test from direct WebUSB to broker leases.
- Hardware diagnostics still pass through the broker for both devices.
- Cross-origin IQ stream/capability bridge for dynamic apps remains pending.

### 2026-11-26 - DeDECTive license correction

- Reverted DeDECTive and the web wrapper to MIT clean-room licensing per the author.
- Removed GPLv3 source-offer requirements from the DECT app and docs.
- Corrected stale "ported verbatim" comments to reference-only protocol notes.
- DeDECTive remains admin-only as a product rollout decision, not a license gate.

### 2026-11-26 - Hardware and DeDECTive push

- DeDECTive provenance/README/comments corrected and pushed as `cac9b77`.
- ForgeDesktop hardware diagnostics and DeDECTive probe pushed as `3f3ea31`.
- Final local release marker set to `dect-mit-quality`.
- DeDECTive is MIT clean-room; gr-dect2 is a protocol reference only.

### 2026-11-26 - DeDECTive dynamic catalog app

- Published DeDECTive as the dynamic catalog app `dedective`, live at 100%.
- Moved the app bundle to `apps/dect-app/` and the core wrapper to `apps/dect-core/`.
- Added the DeviceBroker MessagePort bridge for HackRF IQ and capability `sdr.hackrf`.
- Replaced the built-in DeDECTive app; catalog releases now support DEV (admin-only) and LIVE (all users) versions.
- Promoting a new LIVE release retires the previous LIVE release to DEV, keeping one live version per app.
- Full ImGui/SDL2 UI parity and broader hardware validation remain pending.

### 2026-11-26 - Dynamic app handshake and bridge checks

- Fixed the dynamic app handshake: Svelte state proxies in `app.capabilities` could not be structured-cloned, so `forge:init` `postMessage` threw. The payload now sends a plain capabilities array.
- Added a no-SDR bridge assertion to the dynamic DeDECTive load test: starting the app surfaces the broker error instead of hanging.
- Extended the Go catalog integration test to cover DEV isolation, LIVE promotion, and retirement of the previous LIVE release.
- Full Playwright suite: 10 passed, 3 hardware-gated tests skipped. The boot/login branding, top-bar cleanup, and updated Spectrum Notes app name are covered.
- `pnpm check`, `pnpm lint`, and `pnpm build` pass; Go tests and vet pass.
- Hardware validation of the dynamic IQ bridge remains blocked on reconnecting an SDR.

### 2026-11-26 - Spectrum SDR streaming fix and no-minimize policy

- Found the RTL WebUSB 2-byte-transfer bug: `numberToBuffer` passed the host byte order directly to `DataView.setUint16` instead of using the RTL register order. `EPA_MAXPKT` was written as `0x0002` instead of `0x0200`, so the dongle emitted 2-byte USB packets.
- Corrected 2- and 4-byte RTL register encoding; RTL Test now reads 1,048,576 bytes for 32 blocks (524,288 IQ samples) and passes the stricter byte-count check.
- Hardware-validated Spectrum SDR in headed Chromium on the RTL-SDR Blog V4: live IQ, FFT, waterfall, audio, AM/NFM/WFM switching, click-to-tune, and the left-sidebar/right-spectrum layout.
- Republished the local admin-only DEV bundle `spectrum-sdr@0.1.1`; it is not deployed.
- Removed app minimization: the titlebar no longer exposes a minimize control, the store no longer has a minimize path, and saved minimized windows restore visibly.
- Added an e2e assertion that windows have no minimize control; hardware RTL test passes headed with `FORGE_RTL_HW=1`.

## Handoff notes

Read `AGENTS.md`, then this file, `roadmap.md`, `decisions.md`, and the domain document for the task.

The stack now requires Postgres. The demo session is gone. Local development starts with `pnpm dev:all`, which brings up the host-network Postgres helper, API, and web tier. The production-shaped blue/green Compose stack must be validated on a bridge-capable host or the VPS. The no-mock policy is active: Files stays hidden until real storage exists; RTL Test and HackRF Test are real hardware code behind DeviceBroker. Admin, release, app-catalog, account-layout, RTL, and HackRF diagnostic flows are tested. Paid layouts are stored in `desktop_layouts`; guests are ephemeral. Spectrum Notes is published admin-only and ready for Sarah to test, then promote from the Admin app. Next: validate Spectrum Trunking continuous live voice, then promote its production admin-only candidate; keep the upstream DeDECTive ImGui/SDL2 UI and wideband mode deferred.
