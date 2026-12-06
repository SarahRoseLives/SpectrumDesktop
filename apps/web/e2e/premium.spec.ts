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

test('Patreon admin configuration is hidden from members and visible to admins', async ({
	page
}) => {
	const email = await enterAsFree(page, 'Patreon UI Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Patreon' }).click();
	const patreon = windowByTitle(page, 'Patreon');
	await expect(patreon.locator('.patreon-app')).toBeVisible();
	await expect(patreon.locator('.admin-panel')).toHaveCount(0);
	await expect(patreon).not.toContainText('client secret');

	sql(`UPDATE users SET role = 'admin' WHERE lower(email) = lower('${email}')`);
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill('forge-demo-password');
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();

	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Patreon' }).click();
	await expect(patreon.locator('.admin-panel')).toBeVisible();
	await expect(patreon.locator('input[placeholder="Patreon client id"]')).toBeVisible();
	await expect(patreon.locator('input[placeholder="Patreon campaign id"]')).toBeVisible();
	await expect(patreon.getByRole('button', { name: /load tiers/i })).toBeVisible();
});

test('free accounts see premium badges, trials, and the paywall', async ({ page }) => {
	sql("UPDATE apps SET premium = true WHERE id = 'dedective'");
	try {
		const email = await enterAsFree(page);

		await page.locator('.forge-button').click();
		const tile = page.locator('.app-tile', { hasText: 'DECT' });
		await expect(tile.locator('.premium-badge')).toHaveText('premium');
		await tile.click();

		const dect = windowByTitle(page, 'DECT');
		await expect(dect.locator('.trial-bar')).toContainText(/free preview/i, { timeout: 15000 });
		await dect.locator('.trial-bar button', { hasText: /go premium/i }).click();
		const premium = windowByTitle(page, 'Spectrum Premium');
		await expect(premium).toBeVisible();
		await expect(premium.locator('.price-card')).toContainText('$4.99');
		await expect(premium).toContainText(/no 15-minute daily preview limits/i);
		await expect(premium).toContainText(/sync app settings across devices/i);
		await expect(premium).toContainText(/custom desktop backgrounds/i);
		await expect(premium).toContainText(/window transparency controls/i);
		await expect(premium).toContainText(/90-day event viewer history/i);
		await expect(premium).toContainText(/saved named workspaces/i);
		await expect(premium.getByRole('button', { name: /upgrade to premium/i })).toBeVisible();
		await premium.locator('.window-action.close').click();
		await dect.locator('.window-action.close').click();

		sql(`INSERT INTO app_trial_usage (user_id, app_id, usage_date, seconds_used)
			SELECT id, 'dedective', timezone('utc', now())::date, 900
			FROM users WHERE email = '${email}'
			ON CONFLICT (user_id, app_id, usage_date)
			DO UPDATE SET seconds_used = 900`);

		await page.locator('.forge-button').click();
		await page.locator('.app-tile', { hasText: 'DECT' }).click();
		const paywall = windowByTitle(page, 'DECT').locator('.premium-paywall');
		await expect(paywall).toContainText(/go premium/i, { timeout: 15000 });
		await paywall.getByRole('button', { name: /go premium/i }).click();
		const exhaustedPremium = windowByTitle(page, 'Spectrum Premium');
		await expect(exhaustedPremium).toBeVisible();
		await expect(exhaustedPremium.locator('.price-card')).toContainText('$4.99');
		await expect(
			exhaustedPremium.getByRole('button', { name: /upgrade to premium/i })
		).toBeVisible();
	} finally {
		sql("UPDATE apps SET premium = false WHERE id = 'dedective'");
	}
});
