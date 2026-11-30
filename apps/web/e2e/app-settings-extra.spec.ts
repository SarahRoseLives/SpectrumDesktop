import { execFileSync } from 'node:child_process';
import type { Browser, Page } from '@playwright/test';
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
async function login(page: Page, email: string) {
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill('forge-demo-password');
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
}
async function signOutAndLogin(page: Page, email: string) {
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await login(page, email);
}
async function openApp(page: Page, name: string) {
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill(name);
	await page.locator('.app-tile', { hasText: name }).click();
	return page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: name }) })
		.frameLocator('iframe');
}
async function premiumAccount(page: Page, name: string) {
	const email = await enterAsFree(page, name);
	sql(`UPDATE users SET subscription_status = 'active' WHERE lower(email) = lower('${email}')`);
	await signOutAndLogin(page, email);
	return email;
}
async function secondSession(browser: Browser, email: string) {
	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto('/?boot=skip');
	await login(page, email);
	return { context, page };
}

test('ACARS syncs selected SDR and bias', async ({ browser, page }) => {
	const email = await premiumAccount(page, 'ACARS Sync Pilot');
	const first = await openApp(page, 'ACARS');
	await page.waitForTimeout(1000);
	await first.locator('#source').selectOption('airspy');
	await first.locator('#bias').uncheck();
	await page.waitForTimeout(2200);
	const { context, page: secondPage } = await secondSession(browser, email);
	const second = await openApp(secondPage, 'ACARS');
	await secondPage.waitForTimeout(1200);
	await expect(second.locator('#source')).toHaveValue('airspy', { timeout: 10000 });
	await expect(second.locator('#bias')).not.toBeChecked();
	await context.close();
});

test('SpectrumITC syncs selected SDR and bias', async ({ browser, page }) => {
	const email = await premiumAccount(page, 'ITC Sync Pilot');
	const first = await openApp(page, 'SpectrumITC');
	await page.waitForTimeout(1000);
	await first.locator('#source').selectOption('airspy');
	await first.locator('#bias').check();
	await page.waitForTimeout(2200);
	const { context, page: secondPage } = await secondSession(browser, email);
	const second = await openApp(secondPage, 'SpectrumITC');
	await secondPage.waitForTimeout(1200);
	await expect(second.locator('#source')).toHaveValue('airspy', { timeout: 10000 });
	await expect(second.locator('#bias')).toBeChecked();
	await context.close();
});

test('Spectrum SDR syncs selected SDR and bias', async ({ browser, page }) => {
	const email = await premiumAccount(page, 'SDR Sync Pilot');
	const first = await openApp(page, 'Spectrum SDR');
	await page.waitForTimeout(1000);
	await first.locator('#sdr-kind').selectOption('airspy-mini');
	await first.locator('#bias-tee').check();
	await page.waitForTimeout(2200);
	const { context, page: secondPage } = await secondSession(browser, email);
	const second = await openApp(secondPage, 'Spectrum SDR');
	await secondPage.waitForTimeout(1200);
	await expect(second.locator('#sdr-kind')).toHaveValue('airspy-mini', { timeout: 10000 });
	await expect(second.locator('#bias-tee')).toBeChecked();
	await context.close();
});
