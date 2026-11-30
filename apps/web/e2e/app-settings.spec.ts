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

async function signOutAndLogin(page: Page, email: string) {
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await expect(page.getByRole('heading', { name: /enter the spectrum/i })).toBeVisible();
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill('forge-demo-password');
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
}

async function openPredict(page: Page) {
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('predict');
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^Predict$/ }) })
		.click();
	const app = page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Predict' }) })
		.frameLocator('iframe');
	await expect(app.locator('#obs-lat')).toBeVisible();
	return app;
}

test('premium app settings follow an account to another browser', async ({ browser, page }) => {
	const email = await enterAsFree(page, 'Settings Sync Pilot');
	sql(`UPDATE users SET subscription_status = 'active' WHERE lower(email) = lower('${email}')`);
	await signOutAndLogin(page, email);

	const first = await openPredict(page);
	await page.waitForTimeout(800);
	await expect(first.locator('#settings-sync-note')).toBeHidden();
	await first.locator('#obs-lat').fill('12.3456');
	await first.locator('#obs-lon').fill('45.6789');
	await first.locator('#obs-lon').press('Tab');
	await expect(first.locator('#obs-lat')).toHaveValue('12.3456');
	await expect(first.locator('#obs-lon')).toHaveValue('45.6789');

	await page.waitForTimeout(1800);

	const secondContext = await browser.newContext();
	const secondPage = await secondContext.newPage();
	await secondPage.goto('/?boot=skip');
	await secondPage.locator('input[name="email"]').fill(email);
	await secondPage.locator('input[name="password"]').fill('forge-demo-password');
	await secondPage.locator('button.primary-button').click();
	await expect(secondPage.locator('.topbar')).toBeVisible();

	const second = await openPredict(secondPage);
	await secondPage.waitForTimeout(800);
	await expect(second.locator('#obs-lat')).toHaveValue('12.3456', { timeout: 10000 });
	await expect(second.locator('#obs-lon')).toHaveValue('45.6789');
	await secondContext.close();
});

test('free apps explain that settings stay on this device', async ({ page }) => {
	await enterAsFree(page, 'Local Settings Pilot');
	const app = await openPredict(page);
	const note = app.locator('#settings-sync-note');
	await expect(note).toBeVisible({ timeout: 10000 });
	await expect(note).toContainText('Your app settings are stored on this device.');
	await note.locator('#settings-sync-upgrade').click();
	await expect(
		page
			.locator('.window:visible')
			.filter({ has: page.locator('.title', { hasText: 'Spectrum Premium' }) })
	).toBeVisible();
});
