# Contributing

## Scope

**Accepted as external contributions:**

- Catalog app bug fixes and features under `apps/*-app/`
- App-local decoder, UI, and test improvements
- Documentation corrections for public app behavior
- Accessibility fixes confined to an app
- New catalog apps that follow the existing manifest and capability model

**Not accepted as external pull requests:**

- The shell (`apps/web` except app-local code), Go API (`services/api`), deployment scripts, infrastructure, authentication, billing, or permission model
- Changes to the dynamic app loader, DeviceBroker, capability grants, or cross-origin bridge
- Changes that add remote SDR streaming or server-side device access

Open an issue to discuss shell or backend behavior. The project owner retains control of those areas.

## App contribution requirements

- Include a valid `forge.app.json` manifest.
- Keep the app self-contained and compatible with the iframe origin model.
- Use shell-brokered capabilities; never request direct access to device objects or API credentials.
- Do not copy GPL-incompatible code, and do not copy code from a GPL project unless the destination app is GPL-compatible and the source is properly attributed.
- Record third-party provenance and license notices in the app and update `THIRD_PARTY_NOTICES.md`.
- Do not add mock UI for features that are not backed by real state or APIs.
- Decoder apps that emit events must declare `eventlog.write`, use the shared event-log helper, and document their event types.
- Add or update targeted tests. Browser hardware paths should be testable behind a fixture or hardware gate.
- Do not include secrets, customer data, production identifiers, or generated build output.

## Licensing of contributions

Unless a directory has a different license file, contributions are accepted under **GPL-3.0-only**. By submitting a contribution you confirm that you have the right to license it on those terms.

Do not relicense third-party components. Preserve their notices.

## Pull requests

- Keep changes focused and explain the user-visible behavior.
- List commands and tests run.
- Identify hardware validation that was not possible.
- Do not include unrelated formatting or generated files.
- Maintainers may decline a contribution that does not fit the shell or product boundaries.

## Development checks

There is no hosted CI. Run the relevant checks locally before submitting:

```sh
pnpm check
pnpm lint
pnpm build
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' go test ./services/api/...
pnpm test:e2e
```

For app-only changes, at minimum run the focused Playwright spec and any app-specific check script.
