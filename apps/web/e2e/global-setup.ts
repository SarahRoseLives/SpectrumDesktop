import { execFileSync } from 'node:child_process';

export default function globalSetup() {
	if (process.env.FORGE_SKIP_DB === '1') return;
	execFileSync('bash', ['scripts/db-dev.sh', 'up'], { stdio: 'inherit' });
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
}
