# SpectrumDesktop App Platform

## Goals

- Add, update, roll back, or remove software without a shell deploy or API restart.
- Publish product pages, blog posts, and pages without a deploy.
- Keep the shell stable while the catalog evolves.
- Isolate app code from the shell and from other accounts.
- Gate paid functionality with server-side entitlements.
- Make first-party apps easy to build and future third-party apps possible.

## Current implementation

The first real app-catalog slice is live:

- `apps`, `app_releases`, and `app_usage` tables; release visibility is `admin` or `all`, with an optional rollout percentage, a `published`/`disabled` status, an app-level `premium` flag, and an admin-editable function category.
- A publisher CLI validates `forge.app.json`, hashes the bundle, writes immutable files under `FORGE_APPS_DIR/<id>/<version>/<sha256>/`, and publishes as `admin` by default.
- The Admin app lists catalog apps and releases. A newer admin-only release is a CANDIDATE while the current LIVE release stays public. Admins can open the candidate, test it, then publish it live; the previous LIVE release becomes PREVIOUS. Disable/enable and app kill switches remain available.
- `/api/v1/catalog` returns the latest eligible release per app. Admins see admin-only releases; other sessions see only `all` releases that pass the rollout hash.
- The shell polls the catalog every 15 seconds in the working tree, groups apps by category in the compact searchable SPECTRUM launcher, and opens them in a sandboxed cross-origin iframe. Version/visibility changes raise an app-update notification with a restart action; production release 09 still uses the previous 60-second poll.
- The example `examples/forge-notes` app (display name `Spectrum Notes`) is published admin-only by default so Sarah can test it, then promote it to everyone from the Admin app.
- SpectrumITC (`openitc`) `0.2.0` is a GPLv3-licensed dynamic SDR app with `sdr.rtl`/`sdr.airspy`. Airspy 3.0/2.5 MS/s IQ is resampled to the ITC core's 2.304 MS/s rate; real ITC hardware validation is still pending.
- MeshCore `0.2.0` is a dynamic `decode` app with `sdr.rtl`/`sdr.airspy`. Airspy input is converted from 12-bit u16 and decimated to the selected 250 kS/s-1 MS/s channel rate. It runs the MIT MeshCoreSniffer PHY/FEC and packet core compiled to WASM in a Web Worker. It includes public/private channel key handling, group chat, adverts/nodes, a located-node map, a packet inspector, and JSON export. It has no SQLite history; settings and channel keys use account-keyed app-origin localStorage. Hardware validation is pending.
- Predict is a GPLv3-licensed dynamic `track` app using satellite.js (MIT) and Leaflet (BSD-2-Clause), with server-proxied 24-hour amateur TLEs. Version `0.1.4` is live at all/100%; `0.1.5` is an admin-only candidate with Premium cross-device settings sync and a free local-only notice. It adds a per-account minimum pass elevation (default 35°) and a 24-hour pass table for all tracked satellites. It defaults to ISS and SO-50; each account can add/remove tracked satellites. Local storage remains the cache and free-account store; Premium sync mirrors it to the account.
- Connect `0.1.0` is a GPLv3-licensed dynamic `social` catalog app for groups, conversations, profiles, activity, and moderation, live at all/100%. It uses the Go `connect` service, durable `connect_events`, SSE delivery, exact-origin credentialed CORS from the app origin, and `FORGE_MEDIA_DIR` for avatars.
- ACARS `0.2.0` is a production admin-only dynamic `decode` app for VHF AM-MSK reception. It uses `sdr.rtl`/`sdr.airspy`, a 2.4 MS/s multi-channel channelizer, 12.5 kS/s AM/MSK demodulation, and an ARINC-style frame parser. Airspy IQ is resampled to 2.4 MS/s. Defaults are 131.525/131.725/131.825 MHz with custom 1-8 channel groups. It is receive-only and deployed as an admin-only candidate.
- ISM `0.1.3` is a production admin-only dynamic `decode` app for 433.92 MHz RTL-SDR OOK reception. It uses `sdr.rtl`, an adaptive pulse slicer, EV1527 remote and AlectoV1 weather decoding, and a generic pulse inspector. No rtl_433 source is included. FSK/Manchester/weather protocols remain future work. It is deployed as an admin-only candidate.
- KissConsole is a dynamic `control` catalog app for Web Serial and Bluetooth LE KISS TNCs. `0.2.1` is an admin-only candidate with connected AX.25 sessions (SABM/UA/DISC, I/RR sequencing, retry timers) alongside UI frames; production `0.1.1` remains the admin-only candidate until the update is published. It never receives raw browser serial/Bluetooth objects. APRS remains out of scope; Spectrum APRS will be a separate app.
- Spectrum Sweep (`spectrum-sweep@0.1.9`) is a production admin-only dynamic `receive` candidate that hops Airspy, RTL-SDR, or HackRF segments and stitches FFTs into a wideband spectrum and waterfall. Airspy, RTL-SDR, and HackRF are hardware-validated. It requests 10 MS/s for Airspy R2 / 6 MS/s on Mini, and exposes source-specific gain and bias/DC power controls. It uses the existing `sdr.airspy`, `sdr.rtl`, and `sdr.hackrf` capabilities and the shell tune/start/stop bridge. No demodulation or recording is included in V1.
- SiteSim `0.1.0` is a production admin-only TX-only dynamic `transmit` app for PlutoSDR+ P25 Phase 1 control-channel transmission. It uses the author-owned MIT native P25 control-channel code, excludes the vendored GPL dsd-neo/mbelib-neo backends and libhackrf test helper, and requires an explicit arm step plus a TX watchdog. Uplink RX is a later clean-room phase. See `docs/sitesim.md`.
- Signal Library (`signal-library@0.1.0`) is a production admin-only dynamic `utilities` app for saved signal discoveries. It has the `library` capability and uses the shell bridge for list/update/delete/open; source apps request `forge:library:save` and the shell owns the save dialog. The Go service stores account-scoped metadata only; screenshots, IQ, collections, sharing, and automation are deferred.
- Spectrum VNA (`nanovna@0.1.0`) is a dynamic `diagnostics` app for NanoVNA-H/H4. It uses a generic shell serial lease and the shell file-save bridge for `.s1p` export. It detects the board/firmware, disables device-stored calibration while connected, captures Open/Short/Load standards, applies one-port OSL correction, and renders SWR/Smith views. It is receive-only and does not flash firmware. V2 protocol support, S21, and TDR are deferred.
- IQBus V1 is implemented: Spectrum SDR publishes one channelized VFO slice as `ci16le` complex IQ and `iqbus` consumer apps subscribe through a shell-owned MessagePort broker. POCSAG is the first consumer. See `iqbus.md`.
- Spectrum ADSB (`adsb@0.1.0`) is a local clean-room 1090 MHz Mode S/ADS-B receiver for RTL-SDR and Airspy. It uses `sdr.rtl`/`sdr.airspy`, runs PPM demodulation and DF17/18 decoding in a Web Worker, displays callsign/position/velocity contacts on a Leaflet map, and emits `adsb.aircraft` events through `eventlog.write`. No 1090 MHz capture is available yet; see `adsb.md`.
- Inmarsat (`inmarsat@0.2.4`) is a production admin-only dynamic `decode` candidate. It ingests local 8-bit or 16-bit stereo WAV IQ, parses the filename center frequency, and plays it in real time with an SDR-style FFT/waterfall view. Wheel zooms around the pointer, drag pans, double-click fits, and click/place tunes the decoder. It optionally decodes one Aero 8400 carrier through the vendored InmarScope/JAERO core. AMBE voice frames are decoded to 8 kHz PCM and played locally; `inmarsat.voice` summaries go to Event Viewer. Live DeviceBroker sources and Inmarsat-C/EGC are next; see `docs/inmarscope-benchmark.md`.
- Event Viewer (`event-viewer@0.1.0`) is a server-backed account-private decoder history app. It has the `eventlog` and `library` capabilities for list/get/clear and saving a selected event into Signal Library; decoder apps use `eventlog.write` to append. Events retain for 30 days free / 90 days Premium with 100k/300k caps. The shell binds source identity and preserves the original decoder as the library source when saving. See `event-viewer.md`.
- Spectrum Digi (`digi@0.2.0`) is a local dynamic multi-mode `decode` audio modem. It currently provides RTTY (ITA2/Baudot, configurable baud/shift/center, reverse mark/space) and BPSK31 (Varicode, differential BPSK, preamble/postamble, polarity inversion, automatic symbol-phase locking). It has a click-tuned waterfall, microphone/line or internal audio input, and local TX synthesis. A built-in loopback self-test routes TX through the Web Audio graph into the RX worklet and verifies decoded text, and serial PTT uses the shell serial lease to toggle RTS or DTR. Audio is never uploaded. QPSK, FEC, and other digital modes are deferred.
- Spectrum Trunking `0.2.2` is a local candidate with `sdr.rtl`/`sdr.airspy`; `0.2.0` remains the production live baseline. The app is a dynamic `decode` catalog app for P25 Phase 1 trunked systems and conventional voice channels. It uses the DeviceBroker, resamples Airspy input to the core's 2.4 MS/s rate, decodes the control channel, follows clear voice grants using learned identifier updates, plays IMBE PCM through an AudioWorklet, filters and holds talkgroups, and supervises/reacquires the control channel from learned primary and SCCB channels. Per-account scanner settings and talkgroup labels persist in app-origin localStorage and mirror to Premium app settings sync. It is live in production at all/100%; `0.1.5` remains available as an admin-only rollback release.
- Spectrum SDR `0.6.16` is a production admin-only candidate. It adds the `library` capability and Save discovery action while retaining IQ recording/playback, Source-drawer controls, USB/LSB, and the large frequency readout. `0.6.3` remains the production live baseline. `0.6.17` is a local candidate that moves Record to Disk and Signal Library from the Source drawer to the Radio drawer and makes the FFT mouse wheel zoom the visible spectrum span instead of changing intensity. It uses the `files` capability for shell-mediated local recording and the browser File API for local playback.
- MeshCoreTRX `0.1.0` is a local dynamic `transmit` app for PlutoSDR/PlutoSDR+ RX and half-duplex MeshCore group/advert TX with SF7-SF12 and CR 4/5-4/8. It uses the shell Pluto DeviceBroker and a WASM core built from MIT MeshCoreTRX source; RX hardware validation passes, TX/peer validation is pending.
- Spectrum TV `0.2.0` is the production admin-only candidate. It adds a default DVB-S mode at 1250.000 MHz with HackDVBS-compatible QPSK/1 Msps/FEC 1/2 encoding, 2 MS/s IQ, a 1.75 MHz baseband filter, live H.264 preview-canvas transport, and a selectable MPEG-2 test transport; NTSC-M remains selectable. It uses `sdr.hackrf.tx` through the DeviceBroker. DVB-S RF reception and NTSC quality validation remain pending before promotion.
- App bundles are immutable and served with long-lived cache headers from the app origin.
- Premium app settings sync is implemented for Predict, Trunking, MeshCore settings, and TV through the shell bridge and `app_settings`; free accounts stay local and see an upgrade notice. See `docs/settings-sync.md`.

Not yet implemented: signed manifests, install records, channels, full entitlement enforcement, compatibility filtering, and catalog SSE. Capability bridges currently cover device IQ/TNC and generic serial streams, shell-mediated HackRF TX, local file recording, and Premium per-app settings sync; notifications, clipboard, and general network RPC remain pending.

## Credits and notices

Every app bundle carries its own `LICENSE` and, when needed, `NOTICE.md` or
`THIRD_PARTY_NOTICES.md`. These files are the canonical legal copy distributed
with the app.

Manifests may declare:

- `license`
- `copyright`
- `sourceUrl`
- `credits[]` with `name`, `license`, and `url`

The publisher requires a notice file when `credits` is non-empty. The account API
exposes visible app credit metadata and readable notices at
`/api/v1/credits`. The built-in **Credits & licenses** app shows platform,
catalog-app, and third-party sections, readable notice text, license/notice
links, and source links. It opens from the account menu and from an app window
context menu filtered to that app.

## App bundle format

A bundle is a directory with a manifest, entry module, assets, and optional workers/WASM.

```text
my-app/
  forge.app.json
  index.html
  assets/
  workers/
  wasm/
```

Example manifest shape:

```json
{
  "schemaVersion": 1,
  "id": "forge.notes",
  "name": "Spectrum Notes",
  "version": "1.0.0",
  "entry": "index.html",
  "icon": "note",
  "accent": "var(--forge-amber)",
  "summary": "Local operator notes saved on this device.",
  "category": "utilities",
  "capabilities": [],
  "window": {
    "defaultWidth": 760,
    "defaultHeight": 540,
    "minWidth": 480,
    "minHeight": 320,
    "resizable": true,
    "preferredMode": "float",
    "singleInstance": true
  }
}
```

Rules:

- Content-addressed, immutable URLs.
- Bundles are served from a separate app origin.
- The manifest is validated against a JSON schema.
- Signatures use Ed25519; the shell can verify the manifest with WebCrypto.
- No absolute imports outside the app bundle except the SDK.
- Bundles are treated as copyable; do not put secrets in them.
- `category` is optional and defaults to `utilities`; new apps seed the app-level category from the manifest.

## Catalog model

Current tables:

- `apps`: id, name, summary, icon, accent, category, premium, enabled, timestamps.
- `app_releases`: app id, version, manifest JSON, bundle path, bundle SHA-256, visibility (`admin`/`all`), rollout percent, status (`published`/`disabled`), published_at.
- `app_usage`: per-account app launch counts and last-used timestamps.
- `app_settings`: per-account, per-app JSON settings for Premium cross-device sync.
- `audit_log`: publish, promote, restrict, enable/disable actions.

Future tables:

- `app_installs`: user id, app id, pinned version, auto-update flag, installed_at.
- Compatibility metadata and signed manifests.

Current controls:

- Admin-only testing by default.
- Promote to `all` with a rollout percentage (the Admin app uses 100%).
- Stable rollout hash per session.
- Per-release disable and per-app kill switch.
- Catalog polling for live updates.
- Previous releases remain on disk for rollback.

Future controls:

- Channels (stable/beta/canary).
- Compatibility filtering by shell version.
- Signed release metadata.
- Catalog SSE.

## Publishing flow

Current flow:

1. Author creates a directory with `forge.app.json` and an entry file.
2. Run `go run ./services/api/cmd/forge-app publish <dir> --visibility admin --rollout 0` locally. On a deployed stack, run `pnpm app:publish <dir>`; admin is the default and publishes a candidate without touching LIVE.
3. The script copies the bundle into the active API container and runs `forge-app`.
4. The publisher validates the manifest, hashes the bundle, copies it to a temp path, and atomically renames it under `apps/<id>/<version>/<sha256>/`.
5. A Postgres transaction upserts the app and release. New releases default to admin-only unless visibility is explicitly set.
6. In the Admin app, use `[ open candidate ]` to test the new version while LIVE remains unchanged. Use `[ publish live ]` only after testing; `[ withdraw ]` is the emergency rollback path.
7. Running shells poll the catalog and add the app to the launcher without a reload.

Failure handling:

- A failed copy or transaction leaves the previous release in place.
- Disabling a release or app hides it from the next catalog response.
- Previous immutable bundles remain on disk for rollback.

## Runtime and sandbox

Current runtime:

- Each app runs in an iframe on a separate configurable app origin (`FORGE_APP_ORIGIN`).
- The iframe uses `sandbox="allow-scripts allow-same-origin allow-forms"`. Because the app origin is separate, the app has its own storage but cannot access the shell origin.
- The shell sends `forge:init` with the app id/version and session identity after `forge:ready`.
- App assets are served with COOP, COEP, CORP, and immutable cache headers.
- The shell owns window chrome and iframe sizing; a transparent overlay protects drag/resize gestures.
- The shell mediates DeviceBroker IQ/TNC and generic serial streams, plus local file recording, over the app MessagePort. File System Access pickers cannot be called from a cross-origin iframe, so the shell opens them from its top-level page.

Future runtime:

- A signed launch token and explicit capability grants.
- postMessage RPC for other files, settings, notifications, clipboard, audio, devices, and window state.
- Strict app CSP and crash recovery UI.
- App install records and offline caching.

Capabilities:

- `usb`
- `serial` (implemented for generic shell-mediated serial devices, including TNCs, Spectrum VNA, and RTS/DTR serial PTT)
- `library` (implemented for the shell-brokered Signal Library save and browse flows)
- `eventlog` (implemented for Event Viewer list/get/clear and event-to-library save preparation)
- `eventlog.write` (implemented for decoder apps appending events)
- `files` (implemented for shell-mediated local IQ recording and Touchstone export)
- `sdr.hackrf.tx` (implemented for shell-mediated HackRF transmit)
- `camera` (implemented for Spectrum TV's local camera input)
- `settings`
- `notifications`
- `clipboard`
- `audio` (implemented for Spectrum Digi microphone/line input; the shell grants iframe microphone permission only when this capability is declared)
- `iqbus` (planned for consumer apps that list and subscribe to published VFO IQ slices)
- `iqbus.publish` (planned for the Spectrum SDR VFO publisher; source identity is shell-injected)
- `network` (only for declared origins; default deny)

Capability prompts are stored per user and app. Denying a capability must degrade gracefully.

## DeviceBroker contract

- Apps never call `navigator.usb` or `navigator.serial` directly.
- The shell opens the device chooser and holds the exclusive lock.
- Apps receive a stream over `MessagePort` or `SharedArrayBuffer`.
- Device ownership survives window focus changes but not app close unless explicitly transferred.
- Multi-tab ownership is resolved with Web Locks and a leader election.
- The DeviceBroker exposes device metadata and health, not raw control transfers by default.
- Serial leases expose read/write streams and optional RTS/DTR control signals. Spectrum Digi uses `forge:serial:signals` for PTT; the app never receives a `SerialPort` object. Apps must release PTT when closing or losing the device.
- If an SDR app starts before a device is granted, the shell opens the device prompt and retries the pending stream after approval; cancellation returns an error to the app.

## Local file save contract

The shell owns local-file writes because a cross-origin app iframe cannot call `showSaveFilePicker`. Spectrum SDR `0.6.x` uses this flow:

1. The app sends `forge:file:save` with an id, suggested name, MIME type, and extension. The shell shows a user-facing save prompt.
2. The user clicks `[ choose location ]`; the shell calls `showSaveFilePicker` on the top-level page and opens a writable stream. A cancelled picker returns `forge:file:cancelled`.
3. The app sends `forge:file:write` with transferred `ArrayBuffer` chunks. The shell queues and writes them in order, acknowledges each write with `forge:file:written`, and caps the queue at 64 MiB.
4. The app sends `forge:file:finish` with small WAV header patches. The shell seeks, writes, closes, and returns `forge:file:closed`; failures return `forge:file:error`. `forge:file:cancel` aborts a pending request or open sink.
5. The app never receives a filesystem handle, and no file bytes are sent to the API. Apps without the `files` capability are rejected by the shell.

## Dynamic content publishing

Fully dynamic marketing content uses the same no-deploy principle.

Content types:

- products
- blog posts
- pages (about, legal, support, etc.)

Content model:

- slug
- title
- summary
- body (Markdown or structured blocks)
- media references
- SEO title, description, and social image
- status: draft, scheduled, published, archived
- version and audit metadata
- optional link to an `app_id` for software products

Admin flow:

1. Create or edit content in the admin UI.
2. Upload media to local disk with a content hash.
3. Preview the rendered page.
4. Publish; Postgres status changes in one transaction.
5. Cache tags are invalidated; the next request renders the new content.
6. Version history allows rollback without a deploy.

Rendering:

- SvelteKit SSR fetches published content from the Go API.
- SEO metadata is rendered server-side.
- Media is served by Caddy from immutable hashed paths.
- Draft and preview content require admin authorization.

## Entitlements

- The catalog may show locked apps to drive upgrades, but launch is always checked server-side.
- Entitlement checks happen on launch and on any protected API call.
- App bundles are public by default. If private bundles become necessary, add short-lived signed URLs as a separate decision.
- Do not hide secrets in bundles; do not rely on obfuscation.

## Service worker and offline behavior

- Cache the shell and installed app bundles by version.
- Serve immutable assets from cache.
- Network-first for navigation and catalog freshness.
- New shell versions prompt for restart rather than forcing a reload.
- App update checks happen on launch and while the desktop is open.
- Old app versions remain available for rollback.

## Testing

- Manifest schema validation.
- Publish/update/rollback integration tests.
- Catalog SSE update test with an active shell.
- Iframe sandbox and capability-denial tests.
- Content draft/publish/preview/rollback tests.
- SEO metadata and cache-invalidation tests.
- Entitlement bypass tests.
- Rollout and kill-switch tests.

## Dynamic app releases and live/dev channels

The catalog keeps immutable versioned bundles. Each app can have multiple releases:

- `CANDIDATE` releases are admin-only and newest. Publishing an update never replaces the current LIVE release.
- `LIVE` releases are visible to free and premium accounts according to rollout.
- `PREVIOUS` releases are older admin-only releases retained for rollback.
- Admins see the latest candidate in their shell; free and premium accounts stay on LIVE until promotion.
- `[ open candidate ]` refreshes the admin catalog and reloads the app window to the candidate.
- Promoting a candidate to LIVE automatically retires the previous LIVE release to PREVIOUS, so each app has one live version.
- Withdrawing a LIVE release is an emergency action, not part of the normal update workflow.
- DECT (`dedective`) is a dynamic catalog app with `sdr.hackrf`. It receives IQ from the shell DeviceBroker over a MessagePort; it does not access WebUSB directly. The user-facing name is `DECT`; `dedective` remains the stable catalog id.
- SpectrumITC is a dynamic catalog app (`openitc`) with `sdr.rtl`/`sdr.airspy`. It receives IQ through the same bridge, resamples Airspy IQ to 2.304 MS/s, requests the bias tee through start options, and runs the ITC decode pipeline in a Worker. Spectrum Trunking (`trunking`) uses the same RTL path, reads the learned P25 identifier plan, sends `forge:sdr:tune` when following a voice grant, and can search learned primary/SCCB control channels after a control loss. Its scanner follower is a separate pure module with hardware-free tests.

## App organization

Apps use one function category:

`receive` -> `decode` -> `control` -> `track` -> `utilities` -> `diagnostics` -> `system`

- New apps seed `apps.category` from `forge.app.json`.
- Admins can change the category from Admin -> App Catalog without republishing; later releases do not overwrite it.
- Hardware support is derived from the capability array, not duplicated in category metadata. IQBus is an interface capability, not a hardware badge; catalog tiles will show `IQ BUS` for either `iqbus` or `iqbus.publish` and the catalog will add an IQ Bus filter.
- `sdr.rtl` shows RTL-SDR, `sdr.hackrf` shows HackRF, and future `sdr.*` or `serial` capabilities add their own labels and filters automatically.
- A multi-hardware app appears once in its category, shows every hardware badge, and matches every supported hardware filter.
- The SPECTRUM launcher searches name, category, and hardware; caps its height and scrolls the grouped list internally.
- The empty desktop keeps a flat, non-scrolling icon grid showing the account's top 10 most-used visible apps, filled from catalog order when needed.
- App opens from the launcher, Welcome, or desktop increment `app_usage`; automatic initial apps do not.

## Premium apps and free previews

Admins can mark any catalog app as premium from the App Catalog. Premium is an app-level flag, not a release-level flag, and all users can see the app when its LIVE release is visible.

- **Premium accounts** get unlimited access. Premium means an active/trialing subscription, a billing-exempt invitation, admin access, or active grace access.
- **Free accounts** get 15 minutes per premium app per UTC day. Time counts while the app window is open, including on inactive workspaces.
- The launcher, empty-workspace grid, and Welcome quick cards render a `premium` badge over the app icon's upper-left corner.
- Admin-only candidate releases render a `dev` badge beside the premium badge. The badge disappears when the candidate is promoted to LIVE for all users.
- Opening a premium app as a free account calls `POST /api/v1/account/apps/{id}/trial/start`; closing it calls `/trial/stop`.
- The server tracks `app_trial_usage` per user/app/day and `app_trial_sessions` for the active run. The shell countdown and the server cap are both required.
- At exhaustion, the app content unmounts so SDR/device leases stop, and the window shows a premium paywall with a `$15/month` upgrade checkout.
- Direct app-asset access remains possible because bundles are public. Premium enforcement is a shell/server usage control, not DRM.
