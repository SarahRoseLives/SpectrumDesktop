import { execFileSync } from 'node:child_process';

export default function globalSetup() {
	if (process.env.FORGE_SKIP_DB === '1') return;
	execFileSync('bash', ['scripts/db-dev.sh', 'up'], { stdio: 'inherit' });
	const container = process.env.FORGE_DB_CONTAINER ?? 'forge-postgres';
	execFileSync(
		'docker',
		[
			'exec',
			container,
			'psql',
			'-U',
			'forge',
			'-d',
			'forge',
			'-c',
			"UPDATE system_settings SET value = 'dev', updated_at = now() WHERE key = 'release_version'"
		],
		{ stdio: 'inherit' }
	);
	execFileSync(
		'docker',
		['exec', container, 'psql', '-U', 'forge', '-d', 'forge', '-c', 'DELETE FROM rate_limits'],
		{ stdio: 'inherit' }
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'examples/forge-notes',
			'--visibility',
			'admin',
			'--rollout',
			'0'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/openitc-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/kiss-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/connect-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/predict-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/sdr-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/trunking-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/tv-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/acars-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/ism-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/meshcore-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);

	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/meshcore-trx-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/nanovna-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/signal-library-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/event-viewer-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/adsb-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/web/e2e/fixtures/event-source',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/spectrum-sweep-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/digi-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/pocsag-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
	execFileSync(
		'go',
		[
			'run',
			'./services/api/cmd/forge-app',
			'publish',
			'apps/sitesim-app',
			'--visibility',
			'all',
			'--rollout',
			'100'
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				FORGE_DATABASE_URL:
					process.env.FORGE_DATABASE_URL ??
					'postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable',
				FORGE_APPS_DIR: process.env.FORGE_APPS_DIR ?? './data/apps'
			}
		}
	);
}
