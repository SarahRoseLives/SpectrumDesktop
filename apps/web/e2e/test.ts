import { execFileSync } from 'node:child_process';
import { test as base, expect } from '@playwright/test';

const container = process.env.FORGE_DB_CONTAINER ?? 'forge-postgres';

export const test = base.extend({
	page: async ({ page }, use) => {
		if (process.env.FORGE_SKIP_DB !== '1') {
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
						'DELETE FROM rate_limits'
					],
					{ stdio: 'ignore' }
				);
			} catch {
				// The API's Postgres helper may not be ready for the first fixture call.
			}
		}
		await use(page);
	}
});

export { expect };
