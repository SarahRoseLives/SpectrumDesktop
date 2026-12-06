# SpectrumDesktop Operations

## Local load testing

`pnpm loadtest:dev` runs only against loopback API/Postgres targets. It seeds test users directly in the local database, resets the local login/signup rate-limit buckets, runs concurrent logins, then sends authenticated catalog requests. Use `-keep` to retain seeded users, and `-allow-remote` is intentionally not supported.

```sh
pnpm loadtest:dev -users 24 -concurrency 16 -polls 1000
```

Do not run this command against production. The full 100/250/500/1,000-desktop envelope still requires a dedicated staging/load environment.

## Local development

The local stack uses Postgres-backed auth, a Go API, and the SvelteKit dev server. Docker Compose is provided for the production-shaped stack; this local environment cannot create Docker bridge networks, so the dev script runs Postgres with host networking instead.

Requirements:

- Go `1.27.4`
- Node `26.13.1`
- pnpm `10.24.0`
- Docker for the local Postgres container
- Chromium and Firefox for browser checks

The local Node toolchain is installed outside the repository at:

```text
/home/rose/.local/share/forge-toolchain/node/bin
```

`scripts/dev.sh` prepends that directory to `PATH` and starts the local Postgres helper. If the toolchain lives elsewhere, set `FORGE_NODE_BIN` to its `bin` directory.

Commands:

```text
pnpm install
pnpm db:up
pnpm db:down
pnpm db:logs
pnpm dev:all
pnpm dev
pnpm dev:api
pnpm check
pnpm lint
pnpm format
pnpm build
pnpm test:e2e
pnpm loadtest:dev -users 24 -concurrency 16 -polls 1000

pnpm stack:up
pnpm stack:down
pnpm stack:logs

go test ./services/api/...
TEST_DATABASE_URL='postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable' go test ./services/api/...
go vet ./services/api/...
go build ./services/api/...
```

Local topology:

- `127.0.0.1:5173` - SvelteKit dev server
- `127.0.0.1:8080` - Go API

Use `127.0.0.1:5173` consistently in local development. The web tier redirects `localhost:5173` to `127.0.0.1:5173` outside production because the default app origin is `http://127.0.0.1:8080` and session cookies are host-scoped. Mixing `localhost` and `127.0.0.1` makes cross-origin catalog apps such as Connect appear signed out.


### Development Premium trial

Set `FORGE_PREMIUM_TRIAL_DAYS=7` in the ignored local `.env` and restart `pnpm dev:all`. Eligible free accounts receive a one-time 7-day trial on their next login or session restore; new free signups receive it at signup. The shell shows the account-scoped trial dialog once after onboarding.

Set `FORGE_PREMIUM_TRIAL_EXCLUDE_PREFIXES=playwright-,onboarding-,e2e-,auth-,sdr-e2e-` in local development to keep Playwright/test accounts free. Manual accounts can use any other local part. Production currently runs with `FORGE_PREMIUM_TRIAL_DAYS=7` and no exclusions. Set it to 0 and recreate the active API container to disable production trials.

To retest a trial locally, clear the account's trial timestamps:

```sql
UPDATE users
SET premium_trial_started_at = NULL,
    premium_trial_ends_at = NULL,
    premium_trial_notice_seen_at = NULL,
    premium_trial_eligible = true
WHERE lower(email) = lower('...');
```
- `127.0.0.1:5432` - Postgres
- `127.0.0.1:5173/capabilities` - browser and device capability probe
- Vite proxies `/api` and `/app-assets` to the Go API
- App frames load through the configured app origin (production: `https://www.spectrumdesktop.com`)

`pnpm dev:all` starts the database, the Go API, and the web tier. The database helper uses Docker host networking because this environment does not support bridge networks; the production-shaped Compose file uses normal service networking.

The SvelteKit server hook sets `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` so SharedArrayBuffer is available during development. Caddy mirrors these headers in production.

Playwright uses the system Chromium at `/usr/bin/chromium` by default. Override it with `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. The current suite runs Chromium only; use the capability page for Firefox and Edge checks.

No domain is required. All origins come from environment variables. Never hardcode a production hostname.

Auth endpoints:

- `GET /api/v1/health` - includes a database ping
- `POST /api/v1/auth/signup` with `{ "email", "name", "password" }` - creates a free account
- `POST /api/v1/auth/login` with `{ "email", "password" }`
- `POST /api/v1/auth/password/forgot` and `/password/reset`
- `POST /api/v1/account/apps/{id}/trial/start` and `/trial/stop`
- `GET /api/v1/session`
- `POST /api/v1/logout`

Guest session creation and renewal have been removed. Those legacy endpoints return `410 Gone`.

Accounts and sessions live in Postgres. Passwords use Argon2id; `FORGE_ARGON2_CONCURRENCY` caps simultaneous hashes (default 2). Cookies contain opaque session tokens; only token hashes are stored. Set `FORGE_SESSION_SECRET` in production for stable IP-hash keying and to encrypt Stripe and Resend credentials at rest; rotating it requires re-entering those credentials. Do not rotate it during routine deploys or maintenance. Email verification, self-serve password reset, and signed-in device management are implemented. Account actions use one-time hashed tokens in `account_action_tokens`; password changes and resets revoke sessions.

### Stripe billing and premium upgrades

Registration is free. Premium access is an optional `$4.99/month` Stripe subscription, started from Settings → Plan or a premium-app paywall. The admin-only Stripe app stores the secret key, publishable key, and webhook secret; secrets are encrypted in Postgres and never returned by the API. The webhook endpoint is:

```text
https://spectrumdesktop.com/api/v1/billing/webhook
```

Configure Stripe to send `checkout.session.completed` and `customer.subscription.*` events to that endpoint. Use test keys until launch. Free signup does not depend on Stripe configuration. A lapsed subscription falls back to free access; premium apps remain available through the daily trial.

Webhook and recovery runbook:

- Keep the Stripe endpoint enabled for `checkout.session.completed` and `customer.subscription.*`. The API rejects bad signatures with `400`.
- If webhook deliveries fail, recreate the Stripe webhook endpoint and paste its new signing secret into Admin → Stripe → webhook secret; rotating only the secret in Postgres leaves Stripe signing with the old value.
- The API reconciles completed Checkout sessions from the last 30 days every 15 minutes. Reactivation sessions carry the account UUID in `client_reference_id`; missed webhooks are linked automatically. Admin customer **sync** also falls back to a Stripe customer lookup by account email when no subscription ID is linked.
- On a signing-secret mismatch, alert on the API warning `stripe webhook signature mismatch` and check the Stripe endpoint delivery log; do not treat a `400` as an ignorable client error.
- Stripe's newer API exposes the period end on `subscription.items.data[].current_period_end`; the API accepts either the legacy top-level or item value.

### Patreon supporter access

The shared **Patreon** app lets account holders link their Patreon identity and lets admins configure supporter access. The admin section is rendered only for admins and all admin endpoints require the admin role.

Admin setup:

1. Create a Patreon API v2 client and register the exact OAuth redirect URI shown in the app: `https://<public-origin>/api/v1/patreon/callback`.
2. Paste the client ID, client secret, creator access token, and creator refresh token into the admin section. Patreon does not display the campaign ID in its UI; use **find campaign** to load it from the creator access token. Secrets are encrypted with a key derived from `FORGE_SESSION_SECRET` and are never returned by the API.
3. Save the credentials, load the campaign tiers, select the tiers that grant premium, and save the selection. Do not select a free Patreon tier.
4. Configure the webhook. The admin app creates/updates a Patreon webhook for member create/update/delete and pledge events at `/api/v1/patreon/webhook`; the returned secret is encrypted.
5. Run **sync members** after changing tiers. The link-time check and member sync use the creator token; no user OAuth tokens are retained after linking.

Patreon membership is active-only: there is no grace period for a lapsed Patreon membership. Losing the qualifying tier returns the account to free access and normal premium previews. Users can disconnect from the Patreon app; one Patreon account can link to only one SpectrumDesktop account.

Local OAuth testing requires an HTTPS tunnel and that tunnel URL as both `FORGE_PUBLIC_ORIGIN` and the registered Patreon redirect URI. Patreon webhooks also require an HTTPS public origin.

### Resend email

The admin-only Resend app stores the Resend API key encrypted in Postgres, plus the from email, from name, and reply-to. Secrets are never returned by the API. The app can send a real test email to the signed-in admin; the from address must be on a domain verified in Resend. Verification and password-reset emails use the same Resend configuration. Production uses the configured `no-reply@spectrumdesktop.com` sender and operations reply-to address.

### Admin, passwords, and releases

Bootstrap the first admin with `FORGE_BOOTSTRAP_ADMIN_EMAIL`. The API promotes that account on startup if it exists. Admin accounts can use the Admin app or the CLI:

```text
go run ./services/api/cmd/forge-admin list
FORGE_NEW_PASSWORD='...' go run ./services/api/cmd/forge-admin passwd <email>
go run ./services/api/cmd/forge-admin promote <email>
go run ./services/api/cmd/forge-admin demote <email>
go run ./services/api/cmd/forge-admin release [version]
```

`passwd` revokes existing sessions for that account. Users can change their own password from Settings > Account, revoke other signed-in devices, and recover a password from the login screen. Admin customer details can suspend/restore an account, grant or remove complimentary access, grant 7-day grace access, revoke sessions, and create a one-time password-reset link for support.

Release workflow:

1. `pnpm run deploy [release]` builds the images locally, transfers them to the server, switches Caddy, drains the old color, and publishes the release notice automatically. The server runs with `FORGE_SKIP_BUILD=1`.
2. For a manually deployed or content-only update, open the Admin app and publish a version, or run `forge-admin release <version>` after the assets are live.
3. Connected clients poll `/api/v1/system/version` every 30 seconds, on visibility change, and immediately when an admin publishes. The catalog polls every 15 seconds in the working tree; deployed release 09 still uses 60 seconds.
4. The client shows the update bell, notification panel, and restart toast. App-only catalog changes also raise an app-update notification with a restart action. Restart reloads the shell and shows the boot sequence.
5. Customer plans are visible in Settings. Free accounts show a premium upgrade action. Stripe Billing Portal handles payment methods/invoices; in-app cancel/resume calls the Stripe subscription API. Lapsed paid accounts fall back to free access.
6. Admins can search customers by name/email, inspect free/premium plan state and renewal date, mark apps premium, sync from Stripe, cancel/resume at period end, and revoke sessions from the Admin app.

Do not publish a release notice before the new assets are live. The version is stored in `system_settings` and starts at `dev`. Publishing the release notice automatically adds a public shell entry to the changelog. Promoting an app to `all` at 100% automatically adds a new-app or app-update entry. Admin-only candidates and partial rollouts never appear. Admin → Changelog can hide/delete generated entries for corrections; there is no manual authoring and no historical backfill.

### App publishing

Apps are separate from shell deploys.

Local development:

```text
go run ./services/api/cmd/forge-app publish examples/forge-notes --visibility admin --rollout 0
```

The API serves immutable bundles from `FORGE_APPS_DIR` at `/app-assets/...`. Local development uses `FORGE_APP_ORIGIN=http://127.0.0.1:8080`. In the production-shaped stack, `FORGE_PUBLIC_APP_ORIGIN` must be a separate HTTPS origin; use a dedicated app hostname when DNS is available. The current initial deployment uses `https://www.spectrumdesktop.com` as the app origin while the main site is `https://spectrumdesktop.com`. The API accepts this exact app origin for CSRF checks and for credentialed Connect CORS even when it is not repeated in `FORGE_ALLOWED_ORIGINS`.

Deployed stack:

```text
pnpm app:publish examples/forge-notes --visibility admin --rollout 0
```

This copies the bundle into the active API container and publishes it as an admin-only candidate by default. The current LIVE release remains public. In Admin → App Catalog, use `[ open candidate ]` to test the new version in the admin shell, then `[ publish live ]` to promote it. `[ withdraw ]` is the emergency path for removing a live release; it is not part of the normal update workflow. Dynamic apps appear in the launcher after the client catalog poll.

App bundles are public at the app origin; do not put secrets in them. Visibility and rollout gate the catalog entry, not file secrecy.

Connect uses SSE through Caddy; the `/api/*` reverse proxy sets `flush_interval -1` so events are not buffered. Connect avatar/media files live under `FORGE_MEDIA_DIR` (production `/srv/forge/media`); the app origin must send exactly one `Cross-Origin-Resource-Policy: cross-origin` header. Caddy must not duplicate the API header; duplicate CORP headers cause Chrome to block app iframes under COEP. The fallback app origin is `https://spectrumdesktop.com:8443`, exposed through Caddy and the host firewall.

The API serves app frames under `/app-assets/_v2/...`; `_v2` is the cache-breaking revision. Change `catalog.AssetRevision` when app embedding headers change without changing bundle contents. HTML assets use `Cache-Control: no-cache`; content-addressed JS/WASM/CSS remain immutable.

### Legal and support pages

Public policies are served at `/terms`, `/privacy`, `/acceptable-use`, and `/refunds`. They use `support@spectrumdesktop.com`; create and monitor that inbound alias before deploying the public legal pages. Review the copy with counsel and confirm the business entity and jurisdiction before relying on it.

### Customer invitations and onboarding

- Admin → Invites generates a seven-day, single-use link for a complimentary customer account.
- The invite creates a `member` account with `billing_exempt=true`; no Stripe customer or subscription is required.
- Invited accounts receive the first-login customization wizard and can use the desktop without a plan.
- The raw invitation token is displayed once and is not stored in plaintext.
- New accounts receive the onboarding wizard; existing accounts are marked complete by the migration so they are not interrupted.

### Production-shaped blue/green stack

```text
pnpm run deploy [release]
pnpm deploy:status:remote
pnpm deploy:rollback:remote
```

`pnpm deploy` builds immutable release-tagged API and web images locally, transfers them to the server, starts the inactive color, waits for both health checks, rewrites the Caddy upstreams, reloads Caddy gracefully, drains the old color, and publishes the release notice. A release tag defaults to a UTC timestamp.

On a VPS, provide `FORGE_DOMAIN`, `FORGE_APP_DOMAIN`, `FORGE_TLS_EMAIL`, `FORGE_PUBLIC_ORIGIN`, `FORGE_ALLOWED_ORIGINS`, `FORGE_PUBLIC_APP_ORIGIN`, `FORGE_SECURE_COOKIES=1`, `FORGE_TRUST_PROXY=1`, a real `FORGE_SESSION_SECRET`, `FORGE_BOOTSTRAP_ADMIN_EMAIL`, `FORGE_MEDIA_HOST_DIR`, and `POSTGRES_PASSWORD`. Caddy obtains and renews Let's Encrypt certificates automatically for both hosts and redirects HTTP to HTTPS. Open TCP 80/443 and UDP 443 in the host firewall.

Deployment state lives in `deploy/runtime/`:

- `active-color`
- `previous-color`
- `last-release`
- `previous-release`
- `last-deploy`
- `Caddyfile`

The runtime directory is local state, not committed. `deploy/rollback.sh` starts the previous color, waits for health, switches Caddy back, drains the current color, and publishes a rollback notice when possible.

Set `DRAIN_SECONDS` to control the delay before the old color is stopped (default 30). Set `DOCKER_BUILD_NETWORK=host` if the host cannot use Docker's default build network.

This environment can build both Docker images but cannot launch bridge networks. Validate the full deploy and rollback on the VPS or another bridge-capable host. The product UI intentionally contains no mock SDR, files, terminal, or placeholder settings.

## Current production deployment

- Public URL: `https://spectrumdesktop.com`
- App origin: `https://www.spectrumdesktop.com` until a dedicated app hostname has DNS
- Provider/VPS: production VPS, Debian 13 (network details kept in the private operations record)
- Source: kept locally only; the server has deployment assets in `/srv/forge/deploy` and no application source checkout
- Runtime: Docker Compose in `/srv/forge/deploy/compose.yml`, current release `spectrum-20261127-37`
- TLS: Caddy automatic Let's Encrypt certificates using the configured operations mailbox
- Host firewall: UFW allows 22/tcp, 80/tcp, 443/tcp, 443/udp, and 8443/tcp
- App data: `/srv/forge/apps`, owned by the API container UID `10001`
- Initial admin: the configured production admin account

Useful operator commands from the local checkout:

```text
pnpm run deploy <release>             # build locally, transfer images, deploy blue/green remotely
pnpm deploy:status:remote
pnpm deploy:rollback:remote
pnpm deploy:sync                      # sync deploy scripts/templates to the server
pnpm app:publish <app-dir> --visibility admin --rollout 0
```

The remote deploy script builds images locally, streams them to the server with `sshm`, and runs the server-side blue/green script with `FORGE_SKIP_BUILD=1`. The server does not keep an application source checkout. Keep `.env` and Postgres/app data on the server only.

## Capacity and scaling

Measured on production on 2026-11-27:

| Resource    | Current                                                                 |
| ----------- | ----------------------------------------------------------------------- |
| vCPU        | 1 (Intel Broadwell, 1 thread)                                           |
| Memory      | 961 MiB total, 418 MiB available, 2.3 GiB swap with 224 MiB in use       |
| Disk        | 23 GB total, 14 GB free                                                 |
| Postgres    | `max_connections=100`, `shared_buffers=128MB`, Go pool max 4 connections |
| Runtime     | Caddy, Node web, Go API, and Postgres share the same CPU and RAM        |

Load profile:

- SDR IQ capture and DSP run in the browser. The server does not stream radio data.
- Each open desktop polls the catalog every 15 seconds and the version every 30 seconds, roughly 0.1 requests/sec per open desktop.
- Session lookup writes `last_seen_at` on every authenticated API request.
- Password hashing is Argon2id at 64 MiB, 3 iterations, and parallelism 2 on the single vCPU.

Planning estimates, not a guarantee. No load test has been run against this deployment:

| Workload                          | Estimate                                                              |
| --------------------------------- | --------------------------------------------------------------------- |
| Concurrent desktops, mostly idle  | 150-250 comfortable; 300-500 optimistic ceiling                        |
| Actively interacting desktops     | 50-100                                                                |
| Concurrent SDR users              | Similar to open desktops; DSP is client-side                           |
| Simultaneous signup/login hashes  | 2-5 safe                                                              |
| Registered accounts               | Not the current limit; tens of thousands storage-wise                  |
| Daily active users                | 5,000-10,000 only if peak concurrency stays below about 300            |

These estimates assume one desktop tab per user, normal polling, and no large file or media traffic.

Scale triggers:

- Sustained CPU above 60-70%.
- API or catalog p95 latency above 300 ms.
- Memory above 70-80%, OOM kills, or sustained swap use.
- Postgres connection waits or catalog write latency.

Before broad promotion:

1. Bound concurrent Argon2 hashes to 2-3 and queue excess signup/login work.
2. Throttle `last_seen_at` writes to once per minute per session.
3. Add jitter to catalog and version polling.
4. Run load tests at 100, 250, 500, and 1,000 simulated desktops plus login/signup bursts.
5. Add CPU, memory, Postgres, latency, and OOM monitoring.

For 500+ concurrent desktops, plan on at least 2 vCPU / 4 GB. For 1,000+, plan on 4 vCPU / 8 GB and consider a separate Postgres instance and static-asset caching outside the API.

## Environments

| Environment | Purpose                    | Data                                        |
| ----------- | -------------------------- | ------------------------------------------- |
| Local       | Development and spikes     | Local Postgres, disposable demo data        |
| Staging     | Production-like validation | Separate database and disk, test Stripe     |
| Production  | Paid service               | VPS, Postgres, local disk, provider backups |

Staging should mirror production topology closely enough to test Caddy routing, cookies, app origin, publish, and restore.

## Deployment topology

Single VPS:

- Caddy
- SvelteKit SSR web tier
- Go API (blue/green)
- Postgres
- Local disk under `/srv/forge`

Docker Compose manages the services. Caddy terminates TLS and routes requests.

## Local disk layout

```
/srv/forge/
  shell/releases/<version>/
  shell/current -> releases/<version>
  apps/<app-id>/<version>/<sha256>/
  media/
    connect/avatars/<sha256>.jpg
  users/<user-id>/
  backups/
```

Requirements:

- The publish target and temp path are on the same filesystem for atomic rename.
- Public asset directories are readable by Caddy.
- User file directories are not directly web-served.
- Disk usage is monitored and alerted.
- Permissions follow least privilege.

## Zero-downtime releases

### Blue/green web and API

1. Build new release-tagged API and web images.
2. Start the inactive Compose profile (`blue` or `green`).
3. Wait for API and web health checks to report healthy.
4. Rewrite the runtime Caddyfile to point at the new color.
5. Reload Caddy gracefully; in-flight requests finish on the old color.
6. Drain for `DRAIN_SECONDS`, then stop the old containers. Keep them for rollback.
7. Publish the release notice. Clients poll the version and show the restart prompt.

Sessions are DB-backed and survive the upstream switch. The Caddy reload is graceful; it does not restart the Caddy container.

### Database migrations

Use expand/contract:

1. Add columns/tables and deploy compatible code.
2. Backfill.
3. Switch reads.
4. Remove old code and columns in a later release.

A blue/green deploy may have old and new API code running briefly. Never run a destructive migration in the same release that removes the code depending on it.

### Shell state

The web tier is served by blue/green Node containers. Static assets are content-hashed by the build. The active color switch is handled by Caddy; there is no separate symlink step yet.

### Rollback

`pnpm deploy:rollback` restarts the previous color using its retained image tags, waits for health, switches Caddy back, drains the current color, and publishes a rollback notice if the previous image has the release CLI. Images must be retained; prune policies should keep at least the previous release.

### Limits

- Postgres is a single instance; this design provides zero-downtime application deploys, not database high availability.
- The Caddyfile is generated for the active color. Keep the runtime directory writable by the deploy user.
- The local development environment cannot validate the bridge-network stack; test deploy/rollback on the VPS.
- Caddy TLS is live for `spectrumdesktop.com`, `www.spectrumdesktop.com`, and the `:8443` app fallback.

### App and content publishing

App and content publishing must not restart the API or deploy the shell.

- Atomic local-disk rename plus Postgres transaction.
- Cache invalidation and SSE notification.
- Immutable app versions retained for rollback.
- Kill switch available without a deploy.

## Backup and restore

Primary model: VPS-provider backups.

In addition, maintain:

- A logical Postgres backup before risky changes and on a schedule.
- A documented restore drill.
- A way to restore files and database to a consistent point.
- Retention and RPO/RTO documented before launch.

Implemented logical backups:

```text
sshm exec SpectrumDesktop 'cd /srv/forge && ./deploy/backup.sh'
```

The script writes `forge-<timestamp>.dump`, `apps-<timestamp>.tar.gz`, and `media-<timestamp>.tar.gz` under `/srv/forge/backups`, mode `0600`, and prunes files older than `FORGE_BACKUP_RETENTION_DAYS` (default 14). Run it before releases and after major account changes.

Restore in a maintenance window:

```text
sshm exec SpectrumDesktop 'cd /srv/forge && ./deploy/restore.sh /srv/forge/backups/forge-<timestamp>.dump /srv/forge/backups/apps-<timestamp>.tar.gz /srv/forge/backups/media-<timestamp>.tar.gz'
```

The restore script stops the active API/web containers, runs `pg_restore --clean --if-exists`, restores app bundles and media, and starts the containers again. It is destructive; do not run it without a current backup and a verified file path.

Restore drill outline:

1. Provision a clean staging environment.
2. Restore the database backup.
3. Restore the local disk snapshot or file backup.
4. Verify account login, file metadata, file content, catalog, and content pages.
5. Record the elapsed time and any gaps.
6. Update this document with the result.

Provider snapshots alone are not proof of recoverability.

## Monitoring and alerts

- Caddy access and error logs.
- Go API structured logs with `request_id`; the same ID is returned as `X-Request-ID`.
- Shared Postgres-backed rate limits for login, signup, premium trials, and password recovery.
- Task Manager presence is swept after two minutes. Raw activity app sessions are retained for 90 days and daily aggregates for one year; the API cleanup loop runs every six hours. The limiter survives blue/green switches and restarts.
- Webhook event IDs are stored in `stripe_webhook_events`; duplicate deliveries are ignored and failed processing releases the event for retry.
- Metrics: request latency, error rate, auth failures, free signup, premium trials, publish operations, disk usage, backup status.
- Alerts: API down, elevated 5xx, disk above threshold, backup failure, webhook failure.
- Frontend error reporting with source maps.
- Uptime check for the public site, API health, and app origin.

Still pending: a metrics endpoint, external uptime monitor, alert delivery, and a frontend error tracker.

## CI/CD

Phase 1 will define the pipeline. Planned gates:

- Go format, vet, tests, race tests where practical.
- Frontend typecheck, lint, unit tests, build.
- Migration validation.
- Docker image builds.
- Staging deploy on main.
- Manual production approval.
- Dependency and container vulnerability scans.

## Runbooks to write

- Publish an app.
- Roll back an app.
- Kill-switch an app or release.
- Publish or roll back content.
- Deploy or roll back the shell.
- Deploy or roll back the API.
- Rotate sessions and secrets.
- Restore from backup.
- Disable a compromised admin or publisher token.
- Investigate a security incident.

## Open operations questions

- Production hostname and DNS.
- Backup retention and restore cadence.
- Whether a CDN is added in front of Caddy.
- Whether Postgres runs on the same VPS or a managed service.
- Disk quota strategy for user files.
- Job worker process when background work outgrows the API process.

## SEO and answer-engine metadata

- `apps/web/src/app.html` contains the static title, description, canonical URL, Open Graph/Twitter tags, and JSON-LD organization/website/software/FAQ graph. Social scrapers do not need client hydration.
- `apps/web/static/og-image.png` is the 1200x630 share card.
- `robots.txt` points to `sitemap.xml`; the sitemap contains the public root and capability probe.
- The app remains client-rendered; keep static metadata in `app.html` for crawler and link-preview reliability.
