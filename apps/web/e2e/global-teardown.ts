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
					"DELETE FROM audit_log WHERE action LIKE 'admin.feedback.%' AND subject IN (SELECT r.id::text FROM feedback_reports r JOIN users u ON u.id = r.reporter_id WHERE u.email LIKE 'playwright-%@forge.local' OR u.email LIKE 'e2e-admin-%@forge.local' OR u.email LIKE 'auth-%@forge.local')",
					"DELETE FROM users WHERE email LIKE 'playwright-%@forge.local' OR email LIKE 'e2e-admin-%@forge.local' OR email LIKE 'auth-%@forge.local' OR email LIKE 'trial-flow-%@example.com'",
					"DELETE FROM sessions WHERE mode = 'guest'",
					"DELETE FROM audit_log WHERE subject LIKE 'playwright-%@forge.local' OR subject LIKE 'e2e-admin-%@forge.local' OR subject LIKE 'auth-%@forge.local' OR (action = 'admin.release' AND subject LIKE 'e2e-%')",
					"UPDATE system_settings SET value = 'dev', updated_at = now() WHERE key = 'release_version'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'forge.notes'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'openitc'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'spectrum-sdr'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'predict'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'connect'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'kissconsole'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'spectrum-tv'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'ism'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'acars'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'trunking'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'meshcore-trx'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'digi'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'pocsag'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'sitesim'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'event-log-test'",
					"UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'adsb'",
					"DELETE FROM changelog_entries WHERE source_key LIKE 'app:test.catalog.%' OR source_key LIKE 'app:connect:%' OR source_key LIKE 'app:openitc:%' OR source_key LIKE 'app:kissconsole:%' OR source_key LIKE 'app:predict:%' OR source_key LIKE 'app:spectrum-sdr:%' OR source_key LIKE 'app:forge.notes:%' OR source_key LIKE 'app:spectrum-tv:%' OR source_key LIKE 'app:ism:%' OR source_key LIKE 'app:digi:%' OR source_key LIKE 'app:pocsag:%' OR source_key LIKE 'app:sitesim:%' OR source_key LIKE 'app:event-viewer:%' OR source_key LIKE 'app:event-log-test:%' OR source_key LIKE 'app:adsb:%' OR source_key LIKE 'app:acars:%' OR source_key LIKE 'shell:e2e-%' OR source_key LIKE 'test.changelog.%'",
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
