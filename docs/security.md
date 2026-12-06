# SpectrumDesktop Security

## Threat model

Primary threats:

- XSS from dynamic content, app messages, or user files.
- Cross-account data access through a missing authorization check.
- Malicious or compromised app bundles.
- Free-account abuse, automation, premium-trial evasion, and resource exhaustion.
- Device permission abuse through WebUSB/WebSerial.
- Credential stuffing and session theft.
- Publishing/admin compromise.
- Supply-chain compromise in dependencies or WASM builds.
- Backup loss or unrecoverable corruption.
- Payment webhook forgery or replay.

## Browser and header baseline

- HTTPS only in production.
- Strict Content Security Policy with no unsafe inline scripts.
- Trusted Types where supported.
- `Cross-Origin-Opener-Policy: same-origin` where isolation is required.
- `Cross-Origin-Embedder-Policy: require-corp` or `credentialless` for SharedArrayBuffer.
- The current dev server sets COOP/COEP in `apps/web/src/hooks.server.ts`; production Caddy must mirror the headers. Cross-origin resources need CORP.
- `Cross-Origin-Resource-Policy` configured per asset type.
- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`.
- Frame embedding allowed only for the app origin and only where required.
- Permissions Policy denies unused capabilities by default.

App origin:

- Separate configurable origin from the shell.
- Sandboxed iframe.
- Strict app CSP.
- No access to shell cookies or DOM.
- Capability handshake with the shell.
- Immutable content hashes; app publisher signatures remain pending.

## Authentication and sessions

- Argon2id password hashing with tuned parameters. Current cost is 64 MiB, 3 iterations, and parallelism 2. Concurrent hashes are not globally bounded; on the 1 vCPU / 1 GB host, a login/signup burst can exhaust memory. Add a semaphore before broad promotion.
- Server-side sessions stored in Postgres with opaque random tokens; only SHA-256 hashes are stored in the database.
- HttpOnly, Secure, SameSite cookies.
- New session on login; logout deletes the session row.
- Strict Origin checks on mutating requests.
- Postgres-backed fixed-window rate limits for login, signup, password recovery, and other auth-sensitive actions. Limits survive blue/green switches and API restarts; keys are SHA-256 hashes, not raw IPs.
- Admin accounts are promoted only through the startup bootstrap email or the admin CLI. No public admin registration exists.
- Audit signup, login success/failure, suspended login attempts, password changes/resets, session revocation, admin account changes, billing, invitations, and publishing.
- Email verification and self-serve password reset use one-time hashed tokens with expiry. Password reset and password change revoke sessions; the current session survives a password change but not a reset.
- Admin support can suspend accounts, revoke sessions, grant/remove complimentary access, grant grace access, and create one-time reset links. Suspension blocks login and invalidates existing sessions.
- Passwords use Argon2id with a random 16-byte salt. The demo cookie/local-storage fallback has been removed.
- Self-service password change verifies the current password and records an audit event. The lock screen also verifies the current password through a rate-limited endpoint without creating a new session.
- Admin APIs require `users.role = 'admin'`. Self-demotion and removing the last admin are blocked.
- Admin actions for role changes, suspension/restoration, complimentary access, grace access, support reset links, session revocation, customer plan sync/cancel/resume, invitation creation, and release notices are audited.
- Account invitations store only SHA-256 token hashes, expire after seven days, are single-use, and create a billing-exempt account. The raw token is shown to the admin once and removed from the browser URL after it is read.
- Customer billing is read from Postgres, reconciled from Stripe webhooks, and refreshed by an admin sync action. Stripe Billing Portal handles payment/invoice changes; direct cancel/resume uses the Stripe subscription API. Completed Checkout sessions from the last 30 days are rechecked every 15 minutes so a missed webhook cannot leave a paid account permanently free; admin sync also looks up an unlinked account by email. Webhook signature failures are logged as warnings with no secret material. Stripe period-end fallback reads subscription items for the newer API shape.
- Free accounts can authenticate and use regular apps. Premium apps require a premium account or a server-tracked daily trial; paid lapses fall back to free access.
- Administrator accounts are exempt from plans and are excluded from customer-management views.
- Release notices are admin-only writes; clients read the public version endpoint and must still restart to load deployed assets.
- Account desktop layouts require an account session, are scoped to `sessions.user_id`, are capped at 256 KiB, and are validated before JSONB storage.
- RTL Test is trusted shell code and requests WebUSB through the browser chooser. Dynamic app iframes never receive direct USB access; DeviceBroker capability grants are required before that changes.
- The Predict TLE proxy fetches only a fixed Celestrak URL, caps the response size, times out, and serves a cached copy; it exposes no user-controlled outbound URL.
- KissConsole is trusted shell code. Web Serial ports and Web Bluetooth GATT devices are opened by the DeviceBroker; the app receives only a data/write lease, never raw browser device objects. Bluetooth Classic SPP is supported only when the OS exposes it as a serial port.
- Spectrum Sweep uses the existing local DeviceBroker leases for Airspy, RTL-SDR, and HackRF. It does not receive raw WebUSB access, upload IQ, or request remote SDR streaming; collection and FFT stitching stay in the browser.
- Signal Library records are account-scoped and private. The shell binds the source app and signed-in account; the catalog app cannot read another account’s records. Create quotas are enforced transactionally, source app IDs must exist, and V1 accepts metadata only—no screenshots, IQ, or arbitrary file uploads.
- Spectrum VNA uses the generic shell serial lease for a NanoVNA-H/H4. The app receives raw command/response bytes but no browser serial object, is receive-only, and has no firmware-flashing or RF-transmit path. Touchstone export uses the shell file-save bridge; no measurement data is uploaded.
- Spectrum Digi (RTTY/PSK31) uses app-local Web Audio for received and transmitted modem audio. The app declares `audio`; the shell adds iframe microphone permission only for that capability, and the browser still prompts the user. No audio, decoded text, or settings are uploaded. Internal loopback tests stay in the browser.
- Spectrum Digi serial PTT uses the generic shell serial lease and only requests RTS or DTR signal changes through `forge:serial:signals`. The app never receives a `SerialPort` object. PTT is released on transmit completion, error, and app close/pagehide; the serial lease remains owned by the shell.
- Release notifications never reload the desktop automatically. The user clicks restart, which is required to load new shell assets.
- Argon2id operations are globally capped by `FORGE_ARGON2_CONCURRENCY` (default 2). Requests that cannot acquire a slot within two seconds receive `503` with `Retry-After` instead of piling up memory allocations.
- `sessions.last_seen_at` is updated at most once per five minutes per process/session; expiry and suspension checks still run on every session lookup. Desktop polling is jittered, visibility-aware, and paused while hidden.

## Planned IQBus

- The shell owns the IQBus registry, capability checks, channel identity, and subscriber fan-out.
- Spectrum SDR publishes one channelized VFO slice only with `iqbus.publish`; source app identity is injected by the shell.
- Consumer apps require `iqbus` and receive only their own MessagePort frames. POCSAG must not receive `sdr.*` capabilities or raw WebUSB access.
- Channels are scoped to the signed-in account/session. No IQ reaches Postgres, the Go API, or the network.
- Frame sizes, formats, channel ids, subscriber counts, and per-subscriber queues are bounded; overflow drops oldest frames and reports gaps.
- Producer or consumer close/reload, session logout, or shell teardown destroys channels and subscriptions.
- IQBus is free for all signed-in accounts; publishing remains limited to admin-reviewed catalog apps during V1.

## Spectrum Connect

- Connect is available only to authenticated accounts; verified email is required for group creation, messages, reports, invitations, and uploads.
- Connect API mutations from the app origin use exact-origin CORS with credentials and the existing CSRF origin check. CORS is never wildcarded, and session tokens never appear in URLs.
- SSE notifications are wake-up signals only. Durable `connect_events` rows are authorization-filtered on replay; private-group events and private activity are not returned to non-members or other users.
- Private groups return uniform not-found responses to non-members and never appear in public search or counts.
- Invitations use hashed, expiring, single-use tokens; raw tokens are returned only at creation.
- Messages are plain text with server-enforced length limits and text-only rendering. No raw HTML or Markdown is accepted.
- Activity is private by default with per-category opt-in, server-generated summaries, strict payload allowlists, deduplication, and user/global caps.
- Avatar uploads are capped at 2 MB, decoded as JPEG/PNG, re-encoded to 256x256 JPEG, stripped of metadata, and served with authenticated cache/CORP headers. SVG/GIF are rejected.
- Shared PostgreSQL rate limits cover group creation, joins, invitation redemption, messages, reports, invitations, activity, and avatars.
- Blocks suppress blocked authors' messages and mentions. Admin report resolution, message removal, and group archive are audited.

## Public changelog

- The changelog API requires an account session; it is not exposed to signed-out users yet.
- Entries are generated only from public shell releases and app releases that are live to all users at 100%.
- Admin-only candidates, partial rollouts, disabled releases, and unpublished changes never create public entries.
- Entry content is generated plain text and rendered with text nodes; no HTML or Markdown is accepted.
- Admin hide/delete corrections are authorized to admins and audited.
- Unread state is browser-local and contains no account or personal data.

## Feedback

- Feedback submission is available only to authenticated account sessions; signed-out users use the configured support email.
- Account endpoints filter by `reporter_id`; reporter messages require ownership, and admin endpoints require the live `admin` role.
- Report and message text is trimmed, control characters are stripped, lengths are capped, and rendered as text nodes. No HTML, Markdown, screenshots, or attachments are accepted.
- Closed reports reject messages from both reporters and admins. Reporters cannot see internal notes or other reporters' threads.
- The client may attach the current app, app version, workspace, shell release, browser user agent, viewport, and browser capability flags (`WebUSB`, `WebSerial`, `WebGPU`, `WebAssembly`, `SharedArrayBuffer`, cross-origin isolation, secure context). Users can exclude this context. No IP address or screenshot is captured.
- Creation uses the shared Postgres rate limiter at 5 reports per account per 24 hours; reporter messages are limited to 60 per account per hour.
- Admins can see reporter name/email, internal notes, and the full thread. Reporters receive only their own report, thread, status, and priority.
- Admin status/priority/internal-note updates write `admin.feedback.update`; admin messages write `admin.feedback.message`. Report contents are not copied into audit subjects.
- Deleting a user cascades their feedback reports and thread messages so account removal also removes reporter-owned data.

## Advanced customization

- Custom backgrounds, window transparency, and saved named workspaces require an active Premium account and are enforced server-side.
- Background uploads are limited to 10 MB, JPEG or PNG only, decoded with dimension limits, re-encoded to bounded JPEG, and stripped of metadata. SVG/GIF and arbitrary HTML/CSS are rejected.
- Background files live under `FORGE_MEDIA_DIR` and are served only through an authenticated account route with private cache headers. They are not public Caddy assets.
- Background uploads are rate-limited and replacement removes the previous file.
- Workspace presets use the existing strict layout validator and 256 KB cap, with 20 presets per account and unique names.
- Window opacity is limited to 70-100%. Free accounts resolve to 100 and cannot save advanced values.
- Applying a saved workspace replaces current windows and may interrupt device sessions; the UI warns before applying.

## Activity and admin presence

- The shell sends a heartbeat containing app identifiers, window IDs, workspace numbers, visibility, and a coarse device class. It does not send window titles, file names, frequencies, IQ, chat content, or keystrokes.
- `activity_presence` is keyed by auth session and per-tab client ID. `activity_app_sessions` stores open/close timestamps and focused time; daily tables store aggregates.
- Customer activity routes are account-scoped. Admin activity and analytics routes require the existing admin role.
- Presence is online when the last heartbeat is within 90 seconds; stale presence and open sessions are swept after two minutes.
- Raw app sessions are retained for 90 days and daily aggregates for one year. Account deletion cascades all activity rows.
- There is no opt-out for signed-in desktop activity; the privacy policy contains the notice. Do not expand collection to content, keystrokes, URLs, or file names without a new decision.
- Admin individual-user detail access should be audited before broad launch.

## App settings sync

- App settings sync is available only to Premium accounts and is enforced server-side.
- The shell brokers settings requests over the app MessagePort and binds the app ID from the catalog; app-provided IDs cannot select another app's namespace.
- The settings API is not exposed through app-origin CORS.
- Payloads are JSON objects capped at 64 KiB per app. HTML and arbitrary binary data are not accepted.
- Account deletion cascades all app settings.
- MeshCore private channel key bytes are excluded from cloud sync.
- Predict observer location, Trunking labels, and callsigns are account data; document their storage and provide deletion controls before broad promotion.
- The no-realtime last-write-wins model is a product tradeoff, not an authorization boundary.

## Event Viewer history

- Decoder event history is account-private and stored in `event_log_events`; every read, append, and clear is scoped to the authenticated user ID.
- Decoder apps receive only `eventlog.write`; Event Viewer receives only `eventlog`. The shell binds source app identity, and the API rejects non-existent source apps.
- No IQ, audio, screenshots, file bytes, or hardware objects are accepted. Data is a JSON object capped at 8 KiB and raw text at 4 KiB.
- Free history retains 30 days and 100,000 events; Premium retains 90 days and 300,000 events. Cleanup runs hourly.
- Retention uses server `received_at`; a downgrade hides older events immediately and cleanup removes them. Upgrades do not restore deleted history.
- Appends are rate-limited per account. Oldest events are evicted when the safety cap is reached.
- Event content is not published through Connect and is not exposed to admins; it is rendered as text/JSON, never HTML.
- Account deletion cascades event history. The privacy policy must describe decoder-message retention before broad promotion.

## Free-account and premium-trial abuse controls

- Guest creation is removed; every user must create an account.
- Free signup is rate-limited and should be protected by Turnstile or equivalent before broad promotion.
- Premium previews are limited to 15 minutes per app per UTC day, tracked server-side in `app_trial_usage` and `app_trial_sessions`.
- Trial start/stop endpoints are account-only and serialize per user/app with Postgres advisory locks.
- Premium access is derived from a paid subscription, invitation exemption, grace access, or admin role; clients cannot grant it.
- Built-in desktop themes use a server-validated theme allowlist; free accounts cannot save advanced themes or customization. App launch requests from SDR resolve through the catalog app-open path; app visibility and Premium entitlement checks still apply in the shell.
- Premium trials are server-side and one-time per account. Eligibility, start, and expiry are enforced in `users`; clients cannot grant or extend a trial. The `FORGE_PREMIUM_TRIAL_DAYS` flag defaults to 0, and `FORGE_PREMIUM_TRIAL_EXCLUDE_PREFIXES` can keep automated/test accounts out; production is currently enabled at 7 days with no exclusions.
- App assets are public by design. The trial guard is a shell/server usage control, not a DRM boundary against direct asset access.
- Coarse device signals and stronger free-signup bot protection remain pending.
- Auth, recovery, signup, and trial endpoint rate limits are shared in Postgres; broader API and asset limits are pending.
- Clear upgrade path from free to premium.
- Capacity and resource-exhaustion limits are not yet load-tested. Bound Argon2 concurrency, throttle session last-seen writes, and add broad API/asset limits before promotion.

## App and content isolation

- App iframes are treated as untrusted by default.
- The shell enforces capability grants; apps cannot request arbitrary shell internals.
- App bundles are validated and content-addressed; publisher signatures and compatibility filtering remain pending.
- Content is sanitized and rendered from trusted Markdown/HTML rules.
- Admin preview and draft content require authorization.
- Media uploads are validated by type, size, and content; never trust the extension.
- User files are served only after authorization.
- Assume app JavaScript is copyable; paid functionality is server-gated.
- App catalog visibility and rollout are enforced server-side; admin-only releases are not returned to member sessions.
- App bundles are public at the app origin. Visibility is a catalog gate, not file secrecy.
- App assets are served with COOP, COEP, CORP, immutable caching, and safe path handling.
- Dynamic apps run in a sandboxed iframe on a separate origin. Session identity is passed via `postMessage`. The shell accepts app control messages only when the message source is the app's own iframe and the origin matches the configured app origin; same-origin app iframes cannot consume each other's `forge:ready` or capability messages. The shell mediates DeviceBroker IQ/TNC streams, HackRF TX, and local file recording; other capability RPC remains pending.
- MeshCore runs its decoder in a Web Worker/WASM and stores radio settings plus private channel keys in account-keyed localStorage on the shared app origin. This is acceptable only while catalog apps remain trusted and admin-gated; move keys to shell-managed per-app storage before untrusted publishing.

## Local app file recording

- A cross-origin app iframe cannot open the File System Access picker. The shell opens it from the top-level page only after the user clicks the shell's `[ choose location ]` prompt.
- The shell owns the `FileSystemFileHandle` and writable stream. Apps receive only success/error and byte acknowledgements; they never receive a handle or path.
- Apps must hold the `files` capability. The shell rejects missing capabilities and concurrent saves.
- IQ bytes move over the app MessagePort and are never uploaded to the API. The shell caps the pending write queue at 64 MiB and the app caps its write-ahead buffer at 32 MiB; a stalled disk stops recording rather than growing memory without bound.
- The save prompt shows the app name and suggested filename. Users can cancel, and cancelling aborts the writable stream.

## Patreon OAuth and supporter access

- Patreon OAuth uses a one-time, hashed state bound to the signed-in account and an exact registered HTTPS redirect URI.
- The server exchanges the OAuth code and fetches identity; user Patreon access/refresh tokens are discarded after linking. The creator access/refresh tokens are encrypted at rest and never sent to the browser.
- Patreon user IDs are unique across accounts; linking a Patreon identity already attached elsewhere is rejected.
- Membership is checked server-side against the configured campaign and selected entitled tiers. Client-provided tier claims are never trusted.
- Patreon webhooks are HMAC-MD5 signed with the stored webhook secret and compared in constant time. Webhook processing is idempotent by member identity.
- Active Patreon membership grants premium only while the selected tier is active; there is no Patreon grace period.
- OAuth starts, disconnects, syncs, and admin changes are audited. Patreon link, tier, and webhook changes are admin-only where appropriate.

## ISM receive decoder

- ISM downloads and processes RTL-SDR IQ locally. It has no transmit capability and sends no IQ or decoded payloads to the API.
- Pulse counts, frame sizes, and message history are bounded in the Worker/UI; malformed pulse trains are discarded rather than accumulated indefinitely.
- EV1527 decoding is purely local. It does not authenticate the remote; address/button values are self-reported over the air.
- The app is admin-only until real-device coverage and false-positive behavior are reviewed. FSK/Manchester/weather protocols are not part of the first release.

## ACARS receive decoder

- ACARS receives RTL-SDR IQ locally and sends no IQ, frames, or message text to the API.
- The channel list is bounded to 1-8 frequencies inside a 2 MHz bandpass; decoded text and raw byte records are bounded in the UI.
- The app is receive-only and has no transmit capability.
- ACARS messages are not authenticated; tail/address/label/text are self-reported over the air.
- The first release supports VHF AM-MSK only; other ACARS transports remain out of scope.

## MeshCoreTRX transmit

- MeshCoreTRX requires the `sdr.pluto.tx` capability and an explicit in-app `arm TX` confirmation before sending.
- The initial implementation is half-duplex: Pluto RX is stopped while a short WASM-generated LoRa packet is sent, then RX resumes.
- TX attenuation, RF port, bandwidth, and FDD mode are configured through the shell Pluto driver. Native Pluto TX power is low; no range or regulatory claim is made.
- The browser Pluto RX path passes hardware validation; the TX IIO `WRITEBUF` path is not yet hardware-validated. Do not promote the app to all users until TX and a MeshCore peer are tested.
- MeshCore packets are unauthenticated over the air; group keys provide channel privacy, not identity trust.

## RF transmit security

- Spectrum TV is the first transmit-capable catalog app. It requires the explicit `sdr.hackrf.tx` capability; a receive-capable app cannot transmit.
- The shell DeviceBroker owns the HackRF TX lease and writes the bulk endpoint. Apps receive only block acknowledgement/error messages, not raw USB access.
- TX does not start automatically. The app requires an explicit arm confirmation and a separate start action, with an always-available stop control.
- NTSC-M defaults to RF amp off. DVB-S defaults to 1250.000 MHz, VGA gain 30 dB, and RF amp enabled to match the validated HackDVBS reference setup; the operator must still arm explicitly. There is no background or scheduled transmission.
- Spectrum TV requests camera access only after an explicit **enable camera** click. The camera can be transmitted in NTSC-M or DVB-S live mode; the DVB-S MPEG-2 test transport does not use the camera. The dynamic-app iframe receives the camera permission-policy delegation only when its manifest declares the `camera` capability; the stream stays local and is never uploaded.
- DVB-S requires a HackRF with an external clock oscillator for stable receiver lock. The DVB-S baseband/encoder path has been compared against HackDVBS and exercised in a browser worker, but RF reception remains unvalidated.
- The app is admin-only until real television reception, audio quality, spectral cleanliness, filtering, and long-run behavior are validated. Do not expose it to untrusted publishers without per-app capability consent.
- Operators are responsible for licensing, legal frequency use, filtering, antenna/dummy-load safety, and power. HackRF is not a certified broadcast transmitter.

## Device security

- WebUSB/WebSerial permission requires a user gesture and secure context.
- The DeviceBroker owns the device; apps receive streams, not raw access.
- Exclusive locks prevent two apps from controlling one device.
- Device identity and errors are shown clearly.
- Denied or disconnected devices fail closed.
- Do not auto-connect to a device without user action.

## Publishing and admin security

- Publisher CLI uses a scoped token and records audit events.
- Publishing is transactional and validated.
- Rollback and kill switch are audited.
- Admin sessions are short-lived and separate from normal user sessions where practical.
- Do not store publisher private keys in the repository.
- Rotate keys and tokens with a documented runbook.

## Payment security

- Stripe Checkout and Billing Portal; card data never touches the server.
- Verify webhook signatures.
- Store only Stripe customer/subscription identifiers and encrypted Stripe/Resend API credentials. The Stripe secret key, Stripe webhook secret, and Resend API key are encrypted at rest and never returned by an API.
- Handle idempotency and replay.
- Never grant entitlements from client-side success redirects. Verify Checkout sessions server-side and reconcile subscription lifecycle from signed webhooks.
- Reconcile subscription state from webhooks.

## Secrets and dependencies

- Never commit `.env`, keys, tokens, customer data, or private certificates.
- Secrets come from the host environment or a secret manager.
- Pin dependencies and review lockfile changes.
- Run vulnerability scans in CI.
- Vendor or record WASM build provenance.
- Add third-party notices for new dependencies.

## Files and uploads

- Enforce size and quota limits before reading the full upload.
- Validate MIME type and content.
- Store uploads outside the web root until validated.
- Use content-addressed or UUID paths; never use user-supplied path segments.
- Serve user files with `Content-Disposition` and a safe content type.
- Scan or reject unexpected executables and archives where practical.

## Logging and privacy

- Log request IDs, auth events, admin actions, publish operations, and errors.
- Do not log passwords, session tokens, Stripe secrets, webhook secrets, or full file contents.
- Define retention for access logs and audit logs.
- Provide account export and deletion paths before public launch.
- Publish privacy and acceptable-use terms.

## Backups and recovery

- Provider backups are the primary safety net.
- Maintain logical Postgres and app-bundle backups with `deploy/backup.sh`; retention defaults to 14 days.
- Restore with `deploy/restore.sh` in a maintenance window, then run the documented drill.
- Test restoring files and database together.
- Protect backups from deletion through account compromise.
- Record RPO/RTO before launch.

## Incident response

Before launch, document:

- how to rotate sessions and secrets
- how to disable an app or release with the kill switch
- how to roll back a shell, API, or content publish
- how to revoke publisher tokens
- how to contact users
- how to preserve logs for investigation

## Security review gates

- Every phase: review new auth, upload, publish, and device paths.
- Before beta: external or independent security review if feasible.
- Before launch: dependency audit, CSP review, penetration test or threat-model review, restore drill, and Stripe webhook tests.
