# SpectrumDesktop Product

## Vision

SpectrumDesktop is a premium, subscription-based web desktop environment for radio and technical software. A user logs in from a browser, receives a persistent desktop, and runs real tools that would normally require a local install: SDR receivers, satellite decoders, radio programmers, tracking tools, and utilities.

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

## Product pillars

1. **Desktop feel.** Boot, login, workspaces, tiled windows, floating mode, notifications, settings, and persistent layout.
2. **Real software.** SDR, SDR decoders, radio programming, satellite tracking, and utility apps.
3. **Hardware access.** Local USB and serial devices through a permissioned device broker.
4. **Persistence.** Files, layouts, settings, and installed apps belong to the account.
5. **Continuous catalog.** Apps and marketing content are published without downtime.
6. **Spectrum identity.** A coherent radio-spectrum visual language derived from the existing site.
7. **No mock features.** A feature is either backed by real state and APIs or it is not in the desktop.

## Trial model

- Account registration is a `$15/month` Stripe subscription. Guests get one 15-minute grant per IP per UTC day, enforced server-side, with no renewal.
- Guests get a demo desktop, demo apps, and bundled IQ recordings so SDR can be demonstrated without hardware.
- Guest data and layout are ephemeral and purged on expiry.
- Guest abuse is controlled by the daily IP grant, rate limits, and a future Turnstile gate.
- Paid accounts get persistence, entitlements, and the full catalog.
- New accounts get a first-login customization wizard for layout, gaps, and accent color.
- Admins can issue one-time, billing-free invitation accounts for demos and guests of the platform.

## Software ecosystem

Planned and candidate software:

- Browser SDR receiver with spectrum, waterfall, demodulation, recording, and hardware support.
- IridiumScope, the browser evolution of the Iridium decoder.
- InmarScope, with its DSP and decoder cores brought into the browser.
- A clean-room CHIRP-like radio programmer using WebSerial.
- A clean-room gpredict-like satellite tracker with TLE updates, passes, Doppler correction, and rotator support.
- Internal desktop utilities: terminal, file manager, text editor, system monitor, settings.

Phase 7 ordering is deferred until Phase 5 and Phase 6 are complete and measured.

## Business model

- Subscription access is the intended model.
- Initial pricing is `$15/month`; additional tiers and entitlements are not locked.
- Stripe is the intended payment provider.
- Entitlements are enforced server-side; app code is not treated as a secret.
- Guest mode is a trial, not a free tier.

## Non-goals for the current plan

- Windows or macOS visual cloning.
- Mobile-first or touch-first design.
- Remote SDR streaming.
- A third-party app marketplace.
- Shipping GPL code in the proprietary platform without a recorded decision.
- Committing to the full Phase 7 software catalog before the platform gates.

## Open product questions

- Domain and public brand name.
- Pricing and tier structure.
- Which apps define the first paid release.
- Whether blog comments, community features, or support tooling are in scope.
- Whether existing `sarahsforge.dev` accounts and purchases merge into SpectrumDesktop accounts.
