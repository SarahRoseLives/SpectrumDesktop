# SpectrumDesktop Documentation

This directory is the source of truth for SpectrumDesktop (repository/internal name: ForgeDesktop). Chat history is not documentation.

## Start here

1. `AGENTS.md` - working agreement, session checklists, and document maintenance rules.
2. `status.md` - current phase, completed work, next actions, blockers, session log.
3. `roadmap.md` - phase scope, task checklists, and exit criteria.
4. `decisions.md` - accepted and open decisions.
5. `open-source-audit.md` - GPLv3 publication readiness, history audit, and remaining blockers.
6. The domain document for the area being changed.

## Document map

| Document           | Read when                                                                 |
| ------------------ | ------------------------------------------------------------------------- |
| `status.md`        | Beginning every session                                                   |
| `roadmap.md`       | Planning work or changing phase scope                                     |
| `decisions.md`     | Changing architecture, adding dependencies, or resolving open questions   |
| `product.md`       | Changing audience, positioning, trial model, or product boundaries        |
| `architecture.md`  | Changing system topology, data model, storage, or request flows           |
| `desktop-shell.md` | Changing boot, login, window manager, workspaces, or visual design        |
| `app-platform.md`  | Changing app bundles, catalog, publishing, sandboxing, or dynamic content |
| `activity.md`      | Changing presence, Task Manager, fleet analytics, or activity retention |
| `feedback.md`      | Changing bug reports, suggestions, admin feedback triage, or notifications |
| `settings-sync.md` | Changing cross-device app settings sync, premium storage, or local fallback |
| `customization.md` | Changing premium backgrounds, window transparency, or saved workspaces |
| `meshcore-trx.md` | MeshCoreTRX Pluto+ transceiver, WASM core, and TX safety |
| `connect.md`       | Changing Connect groups, profiles, activity, moderation, or SSE delivery  |
| `ism.md`           | Changing ISM 433 MHz reception, OOK decoding, or EV1527 support          |
| `acars.md`         | Changing VHF ACARS reception, channelization, or MSK framing             |
| `nanovna.md`       | Changing Spectrum VNA, NanoVNA serial protocol, or OSL calibration       |
| `signal-library.md` | Changing saved signal discoveries, library API, or shell save flow      |
| `event-viewer.md`  | Changing decoder event history, retention, event schema, or shell event bridge |
| `adsb.md`          | Changing Spectrum ADSB, 1090 MHz Mode S decoding, or aircraft display |
| `spectrum-sweep.md` | Changing wideband hopping, stitching, FFT, or waterfall behavior   |
| `iqbus.md`          | Changing IQBus channels, VFO slices, or cross-app IQ subscribers   |
| `sdr.md`           | Changing WebUSB/WebSerial, drivers, DSP, or browser support               |
| `trunking.md`      | Changing Spectrum Trunking, P25 control/voice, or RTL handoff             |
| `sitesim.md`       | Changing the SiteSim P25 site simulator, Pluto full-duplex, or TX safety |
| `security.md`      | Changing auth, sessions, headers, sandboxing, uploads, or guest limits    |
| `licensing.md`     | Adding dependencies or touching GPL, clean-room, or contributor code      |
| `open-source-audit.md` | Preparing a public release or reviewing publication blockers          |
| `inmarscope-benchmark.md` | InmarScope Aero 8400 WASM performance gate                          |
| `operations.md`    | Changing local development, deployment, backups, or runbooks              |
| `testing.md`       | Adding tests or changing CI gates                                         |

## Current state

Phase 0 is in progress with early Phase 1, Phase 2, Phase 3b, Phase 5, and Phase 6 scaffolding. A local stack runs at `http://127.0.0.1:5173` with a Go API at `http://127.0.0.1:8080` and Postgres auth. The Admin, Stripe, and Resend Email apps are active, the first hot-published app (`Spectrum Notes`) is admin-only in the catalog, account layouts restore windows and workspaces after reload, the built-in RTL Test and HackRF Test read IQ samples through the shell DeviceBroker, DECT (`dedective`, upstream DeDECTive) is a dynamic catalog app live to all users as `DECT`, SpectrumITC is an admin-only ITC dynamic candidate with an RTL bias tee option, the browser/device probe is at `http://127.0.0.1:5173/capabilities`, and Settings includes account-scoped 90-150% display scaling, the SPECTRUM catalog is grouped and searchable with hardware filters, the empty desktop shows the top 10 used apps, KissConsole handles AX.25 connected sessions and UI frames over serial/BLE KISS TNCs, Predict provides satellite tracking and pass predictions, Spectrum Connect provides group discovery, conversations, profiles, private activity, durable SSE delivery, and moderation, Spectrum Trunking provides P25 Phase 1 control decode, scanner filters/hold/skip, conventional monitoring, control-channel reacquisition, and voice handoff; `0.2.0` is a production admin-only candidate while `0.1.5` remains live. Signed-in accounts can submit bug reports and suggestions from the account menu; admins receive a shell notification and triage them in Admin. Shell feedback is live in release 49. KissConsole 0.2.1, Predict 0.1.5, Trunking 0.2.1, MeshCore 0.1.3, and TV 0.2.0 are admin-only production candidates. Premium cross-device app settings sync, background uploads, window transparency, and saved named workspaces are live in release 49; Spectrum APRS is the future separate APRS app. MeshCoreTRX is implemented locally for PlutoSDR+ MeshCore RX and half-duplex TX; Pluto RX hardware validation passes, TX/peer validation is pending. Task Manager is built into the shell with account presence, admin Fleet visibility, and an admin Analytics tab for adoption, session length, device cohorts, and premium/free retention. The Playwright suite covers the core account, catalog, hardware, feedback, activity, Predict, Connect, trunking, Spectrum VNA, Signal Library, and Spectrum Sweep flows. Spectrum TV `0.2.0` is a production admin-only candidate with a default DVB-S mode at 1250.000 MHz, a HackDVBS-compatible worker encoder, live H.264 preview-canvas transport, and a selectable MPEG-2 test transport; NTSC-M remains selectable. Spectrum Sweep `0.1.9` is an admin-only production candidate for Airspy/RTL-SDR/HackRF wideband hopping. Signal Library `0.1.0` is an admin-only production candidate for saved SDR discoveries with a shell-owned save dialog and a 250/10,000 free/Premium quota; Spectrum SDR `0.6.16` is its admin-only source candidate. Spectrum VNA is an admin-only production `nanovna@0.1.0` diagnostics app for NanoVNA-H/H4 with guided in-app OSL calibration; real calibration standards and V2 support remain to be validated. The product UI has no mock SDR, files, terminal, or placeholder settings. Blue/green deploy, rollback, and release-notice scripts are in `deploy/`; validate them on the VPS because this local environment cannot create Docker bridge networks. IQBus V1, Spectrum SDR VFO publishing, and the POCSAG decoder are implemented locally; see `iqbus.md`. SiteSim `0.1.0` is a production admin-only TX-only Pluto P25 control-channel simulator; see `sitesim.md`. Event Viewer is implemented locally with a Postgres event log, 30/90-day retention, 100k/300k caps, and adapters for POCSAG, ACARS, ISM, Spectrum ADSB, MeshCore, Trunking, SpectrumITC, Digi, KissConsole, and DECT voice/call events; see `event-viewer.md`. Spectrum ADSB `0.1.0` is a local 1090 MHz Mode S/ADS-B receiver with a clean-room decoder and synthetic IQ tests; no 1090 MHz capture is present yet. See `status.md` for the exact state and next actions.

## Documentation rules

- Update the relevant document in the same change as the code or decision it describes.
- Never record a decision only in chat or only in source comments.
- Use ISO dates (`YYYY-MM-DD`).
- Append new session-log entries instead of rewriting history.
- Keep `status.md` short enough to read at the start of every session.
- Move durable rationale out of `status.md` into the relevant domain document or `decisions.md`.
