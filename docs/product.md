# SpectrumDesktop Product

## Vision

SpectrumDesktop is a web desktop environment for radio and technical software, with free and premium account tiers. A user logs in from a browser, receives a persistent desktop, and runs real tools that would normally require a local install: SDR receivers, satellite decoders, radio programmers, tracking tools, and utilities.

The product is not a Windows or macOS clone. It extends the `sarahsforge.dev` desktop language with a radio-spectrum identity: tiled panes, a polybar-style workspace bar, monospace labels, dark RF-console surfaces, spectrum-wave accents, and a radio-tower mark. The public brand is SpectrumDesktop; the repository and internal service names may retain `ForgeDesktop`/`forge`.

## Audience

- Existing Sarah's Forge customers and Patreon supporters.
- SDR, satellite, and radio hobbyists who want access without installing and maintaining desktop software.
- Technical users who value a keyboard-and-mouse tiling workflow.
- Users who want a persistent, account-scoped workspace for radio projects.

## Value proposition

- Real software in the browser, not mockups or thin demos.
- Hardware access through WebUSB and WebSerial.
- A desktop that persists across sessions and devices.
- New software delivered continuously without forcing a full desktop update.
- A distinctive, premium interface rather than a generic SaaS dashboard.
- Account-scoped display scaling so the desktop can be enlarged without changing the browser.
- A grouped, searchable catalog with hardware-aware filters for RTL-SDR, HackRF, and future radios.
- A desktop that surfaces the account's ten most-used apps without an inner scrollbar.
- Premium continuity: app settings and desktop appearance can follow the account across browsers and devices.

## Product pillars

1. **Desktop feel.** Boot, login, workspaces, tiled windows, floating mode, notifications, settings, and persistent layout.
2. **Real software.** SDR, SDR decoders, radio programming, satellite tracking, and utility apps.
3. **Hardware access.** Local USB and serial devices through a permissioned device broker.
4. **Persistence.** Files, layouts, settings, and installed apps belong to the account.
5. **Continuous catalog.** Apps and marketing content are published without downtime.
6. **Spectrum identity.** A coherent radio-spectrum visual language derived from the existing site.
7. **No mock features.** A feature is either backed by real state and APIs or it is not in the desktop.

## Account and access model

- **Free accounts** are created without payment. They get a persistent desktop, regular apps, layout, settings, and account recovery.
- **Premium accounts** cost `$4.99/month` through Stripe and unlock every premium app without limits.
- Admin accounts and billing-free invitation accounts are premium.
- Cancelled or lapsed paid accounts fall back to free accounts; they keep regular apps and premium-app previews.
- Free accounts get a **15-minute preview per premium app per UTC day**. Preview time is server-tracked and counts while the app window is open, including when it is on an inactive workspace.
- Active Patreon supporters at an administrator-selected Patreon tier receive premium for free while the membership remains active. Patreon linking is available from the Patreon app and the welcome wizard; the admin selects qualifying tiers, excluding any free Patreon tier.
- Premium adds six built-in desktop themes, custom desktop backgrounds, adjustable window transparency, saved named workspaces, per-app settings sync across browsers and devices, and extended Event Viewer history: 90 days and 300,000 events instead of 30 days and 100,000. Free accounts keep local-only app settings and see an upgrade prompt when they open a synced app elsewhere.
- Premium apps are visible to everyone, marked with a premium badge, and grouped behind a launcher premium filter. During trial, the trial dialog offers direct DECT, SpectrumITC, and ACARS launch links. When the daily preview is exhausted, the app paywall opens a floating Spectrum Premium explanation window with the $4.99/month price and benefits; its upgrade button starts the Stripe Checkout flow. The same window opens from the active-preview `go premium` control.
- The API can grant a one-time 7-day Premium trial to eligible free members through `FORGE_PREMIUM_TRIAL_DAYS`; production is currently enabled. The trial starts on the next login/session restore, grants full Premium access without a card, and shows a one-time account-scoped welcome dialog. The dialog offers three built-in themes, premium app launches, a Customize action, and is also reachable from the account menu, notifications, and standalone app bar. See `docs/operations.md` and `docs/decisions.md` D-105/D-106.
- Admins choose which catalog apps are premium from the Admin app.
- New accounts get a first-login customization wizard for layout, a 10px gap around and between tiled windows, and accent color.
- Admins can issue one-time, billing-free invitation accounts with premium access.

## Software ecosystem

Planned and candidate software:

- Browser SDR receiver with spectrum, waterfall, demodulation, recording, and hardware support.
- Spectrum Sweep, a wideband hopped/stitched spectrum and waterfall view for Airspy, RTL-SDR, and HackRF.
- Signal Library, saved signal discoveries with notes, tags, frequency search, and source-app links.
- Spectrum VNA, a NanoVNA-H/H4 antenna analyzer with guided OSL calibration and local Touchstone export.
- SpectrumITC, a 220 MHz PTC/ITC monitor with beacon map, wayside status, frame log, and RTL bias tee support.
- IridiumScope, the browser evolution of the Iridium decoder.
- InmarScope, with its DSP and decoder cores brought into the browser. The catalog app is `Inmarsat`, starting with local WAV IQ intake, Aero 8400 voice decoding, and live SDR sources next.
- A clean-room CHIRP-like radio programmer using WebSerial.
- A clean-room gpredict-like satellite tracker with TLE updates, passes, Doppler correction, and rotator support.
- Internal desktop utilities: terminal, file manager, text editor, system monitor, settings.
- MeshCoreTRX, a PlutoSDR+ MeshCore transceiver built from Sarah's MIT MeshCoreTRX work.

Phase 7 ordering is deferred until Phase 5 and Phase 6 are complete and measured.

## Business model

- Free accounts are the entry tier.
- Premium access is `$4.99/month`; additional tiers remain open.
- Premium trials are a conversion path, not a separate free tier.
- Stripe is the intended payment provider.
- Entitlements are enforced server-side; app code is not treated as a secret.
- Premium-app previews are time-limited trials inside free accounts.

## Non-goals for the current plan

- Windows or macOS visual cloning.
- Mobile-first or touch-first design.
- Remote SDR streaming.
- A third-party app marketplace.
- Shipping GPL-incompatible code into the project without a recorded decision.
- Committing to the full Phase 7 software catalog before the platform gates.

## Open product questions

- Domain and public brand name.
- Pricing and tier structure.
- Which apps define the first paid release.
- Whether blog comments, community features, or support tooling are in scope.
- Whether existing `sarahsforge.dev` accounts and purchases merge into SpectrumDesktop accounts.
