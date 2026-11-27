import { execFileSync } from 'node:child_process';

export default function globalTeardown() {
	if (process.env.FORGE_SKIP_DB === '1') return;
	const container = process.env.FORGE_DB_CONTAINER ?? 'forge-postgres';
	try {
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
				[
					"DELETE FROM users WHERE email LIKE 'playwright-%@forge.local' OR email LIKE 'e2e-admin-%@forge.local' OR email LIKE 'auth-%@forge.local'",
					"DELETE FROM sessions WHERE mode = 'guest'",
					"DELETE FROM audit_log WHERE subject LIKE 'playwright-%@forge.local' OR subject LIKE 'e2e-admin-%@forge.local' OR subject LIKE 'auth-%@forge.local' OR (action = 'admin.release' AND subject LIKE 'e2e-%')",
					"UPDATE system_settings SET value = 'dev', updated_at = now() WHERE key = 'release_version'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'forge.notes'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'openitc'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'spectrum-sdr'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'predict'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'connect'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'kissconsole'",
					"DELETE FROM apps WHERE id LIKE 'test.catalog.%'",
					"DELETE FROM audit_log WHERE subject LIKE 'test.catalog.%'"
				].join('; ')
			],
			{ stdio: 'ignore' }
		);
	} catch {
		void 0;
	}
}
