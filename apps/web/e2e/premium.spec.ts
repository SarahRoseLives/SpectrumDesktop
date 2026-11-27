import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

const container = process.env.FORGE_DB_CONTAINER ?? 'forge-postgres';

function sql(statement: string) {
	execFileSync(
		'docker',
		['exec', container, 'psql', '-U', 'forge', '-d', 'forge', '-c', statement],
		{ stdio: 'ignore' }
	);
}

function windowByTitle(page: Page, title: string) {
	return page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: title }) });
}

test('free accounts see premium badges, trials, and the paywall', async ({ page }) => {
	sql("UPDATE apps SET premium = true WHERE id = 'dedective'");
	try {
		const email = await enterAsFree(page);

		await page.locator('.forge-button').click();
		const tile = page.locator('.app-tile', { hasText: 'DeDECTive' });
		await expect(tile.locator('.premium-badge')).toHaveText('premium');
		await tile.click();

		const dect = windowByTitle(page, 'DeDECTive');
		await expect(dect.locator('.trial-bar')).toContainText(/free preview/i, { timeout: 15000 });
		await dect.locator('.window-action.close').click();

		sql(`INSERT INTO app_trial_usage (user_id, app_id, usage_date, seconds_used)
			SELECT id, 'dedective', timezone('utc', now())::date, 900
			FROM users WHERE email = '${email}'
			ON CONFLICT (user_id, app_id, usage_date)
			DO UPDATE SET seconds_used = 900`);

		await page.locator('.forge-button').click();
		await page.locator('.app-tile', { hasText: 'DeDECTive' }).click();
		await expect(windowByTitle(page, 'DeDECTive').locator('.premium-paywall')).toContainText(
			/go premium/i,
			{ timeout: 15000 }
		);
	} finally {
		sql("UPDATE apps SET premium = false WHERE id = 'dedective'");
	}
});
