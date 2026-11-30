# SpectrumDesktop Advanced Customization

## Purpose

Existing desktop customization remains available to free accounts. Premium adds advanced appearance and workspace controls:

- One private custom desktop background
- Global app-window transparency
- Saved named full-desktop workspace snapshots

All advanced operations are Premium-gated server-side. The UI lock is not the authorization boundary.

## Free baseline

Free accounts keep the existing customization controls:

- Tiling/windowed mode
- Window gap
- Accent color
- Display scale
- Clock format
- Nine persistent numbered workspaces

Free accounts default to no custom background, 100% window opacity, and no named workspace presets. Settings shows the advanced section locked with an upgrade action.

## Premium background

- One active background per account.
- Input formats: JPEG and PNG only.
- Upload limit: 10 MB.
- Decode dimensions are limited to 4096×4096 on the server.
- The server re-encodes to JPEG, strips metadata, and caps output at 2560×1440 while preserving aspect ratio.
- Stored under `FORGE_MEDIA_DIR/backgrounds/<user-id>/<sha256>.jpg`.
- Served through authenticated `GET /api/v1/account/background`, not a public Caddy path.
- `Cache-Control: private`, hash-based ETag/cache busting.
- Replacement removes the previous file after the database update succeeds.
- Upload rate limit: 5 per account per day.
- The background is private account data. It is included in the media backup set.

Settings shows a preview and upload/remove actions. The shell applies the background through the existing wallpaper layer and hides the default grid, scanline, glow, and wordmark decoration so the custom image is unobstructed.

## Window transparency

- `account_preferences.window_opacity` stores an integer from 70 to 100.
- Free responses always resolve to 100; advanced writes require Premium.
- `Desktop.svelte` loads preferences and sets `--forge-window-opacity`.
- `WindowFrame.svelte` applies opacity to the whole window, including app content.
- The 70% floor limits readability loss from very transparent windows.
- Changes apply immediately after save via a shell appearance event.

## Saved named workspaces

- A saved workspace is a full desktop snapshot: all nine workspace trees, windows, floating geometry, modes, active window, and active workspace.
- Appearance is account-wide and is not stored in a workspace snapshot.
- Applying a snapshot replaces current windows and may stop active device sessions; Settings warns before applying.
- Maximum 20 presets per Premium account.
- Names are 1–40 characters and unique per account, case-insensitive.
- Layout validation uses the existing 256 KB `desktop.ValidateLayout` rules.

API:

- `GET /api/v1/account/workspace-presets`
- `POST /api/v1/account/workspace-presets`
- `GET /api/v1/account/workspace-presets/{id}`
- `DELETE /api/v1/account/workspace-presets/{id}`

Applying is client-side: fetch the snapshot and call `store.restoreLayout`; the existing layout autosave persists it as the live layout.

## Data model

Migration `0027_advanced_customization.sql`:

- Adds `account_preferences.window_opacity`.
- Creates `account_backgrounds` with one row per user, relative path, hash, dimensions, and bytes.
- Creates `desktop_workspace_presets` with name, JSONB layout, and timestamps.
- Unique index on `(user_id, lower(name))`.

Account deletion cascades database rows. Background file cleanup on account deletion remains a maintenance task; replacement/deletion already removes old files.

## API and service

`customization` Go service:

- `SaveBackground`, `GetBackground`, `DeleteBackground`
- `ListPresets`, `GetPreset`, `CreatePreset`, `DeletePreset`

Account background routes require Premium. Workspace preset routes require Premium. Background reads also require Premium.

`desktop.Preferences` now includes:

- `windowOpacity`
- `backgroundUrl` when the account has an active background

The HTTP preferences handler strips advanced values for free accounts.

## Security

- Server-side Premium checks on all advanced endpoints.
- Background format whitelist and re-encode; no SVG or user-controlled HTML/CSS.
- Private authenticated image serving.
- Relative media paths only; no user filenames in filesystem paths.
- Existing layout validation and 256 KB cap for presets.
- Upload rate limiting.
- No user-provided background URLs.

## Testing

- Go: background upload/get/delete, image validation, size/dimension rejection, preset CRUD, duplicate names, invalid layout, limits.
- HTTP: Premium gates, preference opacity validation, background and preset response shapes.
- Playwright: free customization and locked advanced section; Premium upload, wallpaper application, opacity persistence, preset save/apply.
- Full suite at the deploy gate only.
