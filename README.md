# SpectrumDesktop

SpectrumDesktop is a browser-based desktop environment for radio and utility software. It combines a tiled desktop shell, a persistent app catalog, local WebUSB/WebSerial SDR access, and a Go/Postgres account backend.

The public product is **SpectrumDesktop**. Internal repository, module, environment, and app-id names retain the `forge` prefix.

## What is included

- SvelteKit + TypeScript desktop shell and web tier
- Go API with Postgres-backed accounts, sessions, billing, catalog, feedback, activity, and event history
- Tiled windows, workspaces, themes, saved layouts, and Premium customization
- First-party radio apps for SDR, DECT, ACARS, ADSB, trunking, satellite tracking, signal library, and related tools
- A dynamic app catalog with immutable, content-addressed bundles
- Blue/green deployment and rollback tooling

The desktop is client-rendered. Marketing and legal pages are server-rendered. Go owns business logic and authorization.

## Development

Requirements: Node 26, pnpm 10, Go 1.27, Docker, and Postgres.

```sh
pnpm install
pnpm dev:all
```

Local URLs:

- Web: `http://127.0.0.1:5173`
- API: `http://127.0.0.1:8080`
- Capabilities probe: `http://127.0.0.1:5173/capabilities`

Useful checks:

```sh
pnpm check
pnpm lint
pnpm build
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' go test ./services/api/...
pnpm test:e2e
```

## Licensing

Original SpectrumDesktop code is licensed under **GPL-3.0-only**. Third-party components remain under their original licenses. See [LICENSING.md](LICENSING.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the per-component matrix and provenance.

## Contributing

App and catalog contributions are welcome. Shell, backend, deployment, and platform changes are maintained by the project owner and are not accepted as external pull requests at this time. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Report vulnerabilities privately through GitHub security advisories. Do not open a public issue for a suspected vulnerability. See [SECURITY.md](SECURITY.md).

## Status

The project is under active development. Production deployment and hosted-service operations are separate from the source repository.
