# SpectrumDesktop Desktop Shell

## Visual identity

SpectrumDesktop extends the `sarahsforge.dev` language with a radio-spectrum identity rather than imitating Windows or macOS. The repository and internal identifiers may remain `ForgeDesktop`/`forge`.

Design tokens from the current site:

| Token          | Value     |
| -------------- | --------- |
| Background     | `#070b10` |
| Pane           | `#0c131b` |
| Header         | `#05090d` |
| Border         | `#22333f` |
| Text           | `#93a6b0` |
| White          | `#edf7f9` |
| Signal magenta | `#f472b6` |
| Cyan           | `#22d3ee` |
| Green          | `#34d399` |
| Amber          | `#fbbf24` |
| Violet         | `#818cf8` |

Visual motifs:

- Polybar-like top bar with numbered workspaces.
- i3-like tiled panes and titlebars.
- Monospace labels, bracketed states, and `user@host` prompts.
- Dark RF-console surfaces with cyan, green, amber, and magenta signal accents.
- A radio-tower mark with spectrum waves; not a glassy macOS dock or a Windows taskbar clone.
- Subtle grain, scanlines, spectrum grids, and waterfall motifs only where they do not hurt readability.
- Motion is short and functional, typically 120-200 ms.

A single `packages/design-tokens` source feeds both the marketing site and the desktop.

## Boot and login

The shell does not gate normal startup on a boot screen. It renders login/desktop immediately and uses a real startup report overlay only when startup takes longer than about 300 ms or a check fails. The overlay auto-hides; normal fast starts are invisible.

- Small monochrome SpectrumDesktop wordmark; no large emblem, scanlines, grain, or luminous art.
- A startup table reports actual work only:
  - shell mount
  - local preferences/UI scale
  - service-worker registration
  - API health, HTTP status, and measured duration
  - deployed release metadata
  - session restoration result
  - browser version
  - cross-origin isolation
  - WebUSB, WebSerial, WebAssembly, and SharedArrayBuffer availability
  - viewport and device pixel ratio
  - online/network type where available
- Pending, success, warning, and failure states are text labels, not color alone.
- API or session failures are shown as warnings/errors but do not trap the user; the page proceeds to login.
- The overlay is not a gate: login/desktop state updates behind it, and it auto-hides after checks complete. `[ escape · skip ]` dismisses it immediately.
- A user-requested restart shows a 2-second branded `RESTARTING` overlay on a black background with a progress bar and `Applying system updates...` before the page reloads. Update notifications and the desktop update toast use the same restart path.
- `?boot=skip` remains for development and standalone app tabs.
- Service-worker registration is part of the measured startup path.
- No fake progress percentage, fixed animation timer, kernel/compositor copy, invented hardware status, or minimum boot delay.

Login:

- Login screen supports free and premium account sign-in and free account creation.
- The account menu shows plan state and a premium upgrade path.
- Reduced-motion preferences shorten or disable motion.

## SPECTRUM catalog

The SPECTRUM menu is a compact application catalog:

- Search is pinned at the top and focused when the menu opens. It matches app name, category, and hardware labels.
- Hardware filter chips are generated from the capabilities present in the catalog: all, RTL-SDR, HackRF, no radio, and future SDR/serial capabilities.
- Apps are grouped by function: receive, decode, control, track, utilities, diagnostics, and system.
- Each app row shows compact hardware badges; an app supporting multiple devices shows all of them.
- Premium apps show a `premium` badge over the icon. Admin-only candidate releases show a `dev` badge; both fit side by side when present.
- The panel is capped at about 560px, or seven rows, and scrolls internally. Search and filters remain fixed above the scroll area.
- `Escape` clears the search first, then closes the catalog.
- The empty desktop keeps a flat icon grid, shows the top 10 used apps, and does not introduce an inner scrollbar.
- Opening an app from the launcher, Welcome, or desktop records account usage; automatic starting apps do not.
- Right-clicking a launcher or empty-desktop app, or a window titlebar, opens an app menu under the pointer with `open` and `open in new window`. Menu positioning accounts for the account UI scale. The new-window action opens an authenticated standalone app tab at `/?app=<id>&standalone=1`; it does not create a second desktop tile.

## Standalone app tab

`/?app=<id>&standalone=1` loads the authenticated shell in single-app mode:

- The requested app fills the tab below a slim bar with its name and `[ open desktop ]`; the boot screen is skipped.
- Layout restore, layout autosave, onboarding, the desktop top bar, the boot screen, and window chrome are skipped.
- The existing session, catalog visibility, premium guard, app-origin sandbox, and DeviceBroker still apply. Dynamic apps resolve their catalog entry before rendering and show an unavailable state if the app is no longer visible.
- Opening another app from inside a standalone app replaces the current tab's app. Closing the tab leaves the desktop layout untouched.

## Top bar

Contents, left to right:

- Spectrum mark and system menu.
- Workspace switcher: `1` through `9`.
- Layout mode: `[ TILING ]` or `[ WINDOWED ]`.
- Active window title or status.
- Notifications, clock, UTC time, and account controls. Do not show fake network/audio/device icons.
- The local clock defaults to 12-hour time with AM/PM. Click it to toggle 12/24-hour; the choice is stored per account. A separate 24-hour UTC clock sits beside it in cyan.
- Settings → Desktop also exposes the 12H/24H clock choice.
- Account menu: settings, plan, lock, logout.

The top bar is the primary mouse control surface for workspaces and the tiling/floating mode.

### Feedback

The account menu includes `feedback / report a bug` for signed-in accounts. It opens a shell dialog with a bug/suggestion form and the account's report history. The form can attach the active app, workspace, release, browser, and viewport; the user can opt out. Internal notes stay admin-only. Admins see new reports in the notification bell and open the Admin feedback section from there.

### Public changelog

A history icon sits next to the notification bell. It opens a floating, scrollable changelog panel with public shell releases, new apps, and app updates. Entries show date, type, title, version, and bullet highlights. A cyan dot appears when the newest entry has not been seen in this browser; opening the panel marks the latest entry seen in localStorage. The panel is account-only and never exposes admin-only candidates, partial rollouts, or unpublished changes.

## Window model

Each window has:

- app id and instance id
- title and icon
- window state: tiled, floating, maximized
- geometry and z-order for floating windows
- minimum/default size from the app manifest
- single-instance or multi-instance behavior
- capability grants and device ownership

Titlebar controls:

- float/tile toggle
- maximize/restore
- close

## Tiling mode

Default layout engine:

- Dynamic binary split tree with a master-stack preset.
- Each workspace has its own tree.
- A split has an orientation, ratio, and two children.
- A leaf references one window.
- Minimum sizes are enforced during resize and insertion.

Mouse behavior:

- Drag a tiled titlebar onto another tile's center to swap.
- Drag onto a tile edge to create a split.
- Drag outside the tiling area to float the window.
- Drag onto a workspace number to move the window; the target workspace highlights during the drag.
- Drag a divider to resize adjacent tiles. The configured gap is the single source for layout, outer stage inset, divider geometry, drop targets, and divider dragging.
- Show a ghost preview of the target split or swap.
- Use a transparent overlay over app iframes during drag/resize so iframes do not steal pointer events.

Closing a tiled window collapses its split and promotes its sibling.

## Stacking

Windows render in a dedicated window layer below shell overlays. The window layer normalizes its internal z-order before the counter grows too large, so windows cannot cover dividers, drag shields, menus, or the top bar.

## Lock screen

Account sessions can lock the desktop from the account menu. The lock overlay covers the shell and verifies the password through `POST /api/v1/account/unlock`. The lock is a privacy/UX barrier, not a substitute for signing out on a shared machine. A successful unlock resumes the existing session.

## PWA installability

The shell serves a web app manifest, 192/512 icons, Apple touch icon, and a service worker. The service worker has no fetch cache, so app updates are not held back by stale shell assets. Offline shell caching remains future work.

## Windowed mode

- The top-bar toggle floats all windows.
- Floating windows keep their last floating geometry.
- Toggling back re-tiles using the preserved split tree.
- New windows open floating while the mode is active.
- Floating windows support move, eight resize handles, edge/quarter snapping, z-order on focus, and maximize. Apps cannot be minimized; they are closed or switched with workspaces.
- Windows from inactive workspaces remain mounted but hidden, so app workers, iframes, and audio continue running when switching workspaces.
- Per-window float overrides remain available in tiling mode.
- Dragging a floating window onto a tiled edge re-tiles it.

## Workspaces

- Nine workspaces, numbered 1-9, matching the site's top bar.
- Independent layout trees and mode state per workspace.
- Switch by click, or drag a titlebar onto a workspace number.
- Empty workspace shows a flat, non-scrolling grid of the account's top 10 most-used visible apps, filled from catalog order when needed.
- KissConsole is a dynamic app under the `control` category with Serial and Bluetooth LE hardware badges.
- All account layouts persist; free accounts are persistent accounts, not guests.

The login screen no longer shows a local `sarah@spectrum` host prompt. It reports the browser capabilities that matter before entry: WebUSB, WebSerial, WebAssembly, and SharedArrayBuffer, with a ready/limited summary.

## Welcome app

The built-in `Patreon` app links an account to Patreon and contains an admin-only configuration section for client credentials, creator tokens, campaign tiers, webhook setup, and member sync. The welcome wizard includes an optional Patreon connection step; onboarding progress is preserved across the OAuth redirect. The built-in `Spectrum Premium` window is an internal floating info window opened from premium app paywalls. It explains the $15/month subscription and benefits; its upgrade button hands off to Stripe Checkout. It is hidden from non-admin catalog lists. The Welcome window is customer-facing. It explains the live radio workflow and provides quick launches for Spectrum SDR, DECT, SpectrumITC, and Settings. Catalog apps appear only when the account can see them; admins reach the Admin app through the SPECTRUM launcher, not from Welcome.

The right rail shows the active workspace, layout, and whether the layout is saved to the account. It also reports WebUSB readiness, maps RTL-SDR to Spectrum SDR and SpectrumITC and HackRF to DECT, and keeps the tiling/floating gesture tips. Welcome does not expose database, catalog-publishing, session-role, or internal subsystem details.

## Admin app

The Admin app is an operator console with sections for overview, customers, apps, connect, feedback, changelog, and operations. Customer plan badges distinguish premium sources: complimentary, Patreon, grace access, and Stripe-linked monthly premium. Feedback provides status/kind filters, reporter context, priority, internal notes, and one public reply. Overview shows compact account/access/session/app metrics plus recent audit activity and system state. Customers use two-line rows with plan badges and a details panel for billing and account actions. Apps use aligned release tables with candidate/LIVE/PREVIOUS channels and collapsed previous releases. Changelog lists automatically generated public entries and allows hide/delete corrections. Operations holds release notices, invitations, and the audit log. The layout increases body/button text, preserves visible focus and keyboard form behavior, and collapses to stacked rows on narrow windows.

## Premium trial and desktop themes

- The trial dialog opens after onboarding, or in a standalone app tab when the trial notice is unseen. It lists Premium benefits, three one-click themes, and quick links to DECT, SpectrumITC, and ACARS.
- The account menu always exposes an active trial and its end date; the notification panel shows an unseen-trial item.
- Settings → Customize includes a six-theme built-in gallery: Spectrum, Amber Bench, Ion Violet, Field Green, Cold Mono, and Signal Red. Themes are stored in `account_preferences.desktop_theme`; uploaded backgrounds override the wallpaper layer.
- Apps with `eventlog.write` get a history button in their titlebar that opens Event Viewer. The account menu also exposes Event history.
- Unverified accounts get a Verify email account-menu action; trial users also get a notification prompt.

## First-login onboarding

New account sessions without a completed preference record get a three-step setup overlay before using the desktop:

- tiled or windowed layout, with tiled selected by default
- window gap, defaulting to 10px around and between tiled windows
- accent color, defaulting to cyan

The choices are saved to `account_preferences`, the layout mode is applied across workspaces, and the gap/accent are applied to the shell. Settings → Customize exposes the same controls later. Existing accounts are backfilled as completed so they are not interrupted; new accounts and invitation signups get the wizard once.

Premium accounts get an Advanced Customization block in Settings → Customize. It supports one private background image, a 70-100% global window opacity, and up to 20 saved named full-desktop workspaces. Free accounts keep the existing controls and see the advanced block locked. See `docs/customization.md`.

## Persistence

Implemented per account:

- workspace layout trees
- floating window geometry
- active workspace and active window
- tiling/windowed mode per workspace
- window state, z-order, and app instance identity
- debounced autosave with a keepalive flush on tab hide/unload
- display scale through Settings -> Accessibility

Stored in Postgres `desktop_layouts` through account-only `GET`/`PUT /api/v1/account/desktop`. The client validates restored windows and trees, clamps geometry to the current viewport, and preserves unknown catalog windows as unavailable until the catalog returns. All account layouts persist.

Reset-layout command restores the default master-stack layout. App storage is namespaced by app id, not by app version, so updates preserve state. Gap, accent, layout mode, and display scale persist in `account_preferences`.

## Accessibility

Settings -> Accessibility provides an account-scoped display scale of 90%, 100%, 110%, 125%, or 150%. It scales text, controls, spacing, and app content through CSS `zoom`; tiled layouts reflow and floating windows are clamped to the new viewport. The last scale is cached in local storage so the login screen also respects it before the session is restored.

Pointer deltas, drop coordinates, divider math, and floating-window resizing normalize by the rendered/CSS stage ratio, so controls remain under the cursor at every scale. The server stores `ui_scale` in `account_preferences` and includes it in the session response. Browser page zoom remains available for larger magnification.

## Keyboard and accessibility

- Pointer is primary. Window-management keyboard shortcuts are not implemented and are not advertised in the shell.
- Login, onboarding, lock, and text-entry forms support normal browser keyboard behavior.
- ARIA roles for windows, dialogs, menus, and notifications.
- Focus rings are visible and themed.
- Reduced motion and high-contrast support.
- Per-app error boundaries show a reload action instead of blanking the shell.
- Keyboard-first window management remains future work.

## Responsive behavior

- Desktop is the primary target.
- Below the desktop breakpoint, tiling collapses to a single-column stack.
- Floating mode remains available but is not optimized for touch.
- Mobile is not a first-release target.

## Testing

- Property tests for layout invariants: no orphan windows, no overlap in tiling, valid ratios, exactly one owner per window.
- Unit tests for every tree command.
- Playwright pointer-drag tests for swap, split, resize, float, workspace move, and mode toggle.
- Visual regression snapshots for tiling and floating modes.
- Performance test with 15-20 windows and iframe content.

## App integration

App manifests provide:

- default and minimum window size
- resizable flag
- preferred initial mode: tile or float
- single-instance flag
- titlebar and capability requirements

The shell owns window chrome. App content runs in a sandboxed iframe on the app origin and communicates through the SDK.
