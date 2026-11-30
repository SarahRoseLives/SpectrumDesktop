import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

const container = process.env.FORGE_DB_CONTAINER ?? 'forge-postgres';
const onePixelPng = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
	'base64'
);

function sql(statement: string) {
	execFileSync(
		'docker',
		['exec', container, 'psql', '-U', 'forge', '-d', 'forge', '-c', statement],
		{ stdio: 'ignore' }
	);
}

function settingsWindow(page: Page) {
	return page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Settings' }) });
}

async function openCustomize(page: Page) {
	const settings = settingsWindow(page);
	if (!(await settings.isVisible())) {
		await page.locator('.forge-button').click();
		await page
			.locator('.app-tile')
			.filter({ has: page.locator('.app-meta strong', { hasText: /^Settings$/ }) })
			.click();
	}
	await settingsWindow(page).locator('.nav-item', { hasText: 'customize' }).click();
	return settingsWindow(page);
}

async function promoteAndRelogin(page: Page, email: string) {
	sql(`UPDATE users SET subscription_status = 'active' WHERE lower(email) = lower('${email}')`);
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await expect(page.getByRole('heading', { name: /enter the spectrum/i })).toBeVisible();
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill('forge-demo-password');
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
}

test('free accounts keep customization and see the advanced premium lock', async ({ page }) => {
	await enterAsFree(page, 'Free Customization');
	const settings = await openCustomize(page);
	await expect(settings.locator('.segment', { hasText: 'TILED' })).toBeVisible();
	await expect(settings.locator('.accent-swatch').first()).toBeVisible();
	await expect(settings).toContainText('Your existing desktop customization remains free');
	await expect(settings.locator('.advanced-customization input[type="file"]')).toHaveCount(0);
	await settings.getByRole('button', { name: /unlock advanced customization/i }).click();
	await expect(
		page
			.locator('.window:visible')
			.filter({ has: page.locator('.title', { hasText: 'Spectrum Premium' }) })
	).toBeVisible();
});

test('premium accounts can upload a background, set opacity, and save workspaces', async ({
	page
}) => {
	const email = await enterAsFree(page, 'Advanced Customization');
	await promoteAndRelogin(page, email);
	const settings = await openCustomize(page);

	await settings.locator('.advanced-customization input[type="file"]').setInputFiles({
		name: 'background.png',
		mimeType: 'image/png',
		buffer: onePixelPng
	});
	await expect(settings.locator('.background-preview')).toHaveCSS(
		'background-image',
		/\/api\/v1\/account\/background/
	);
	await expect(page.locator('.wallpaper-image')).toHaveCSS(
		'background-image',
		/\/api\/v1\/account\/background/
	);
	await expect(page.locator('.wallpaper')).toHaveClass(/custom/);
	await expect(page.locator('.wallpaper-grid')).toBeHidden();

	const opacity = settings.locator('.advanced-customization input[type="range"]');
	await opacity.evaluate((element) => {
		const input = element as HTMLInputElement;
		input.value = '80';
		input.dispatchEvent(new Event('input', { bubbles: true }));
	});
	await settings.getByRole('button', { name: /save customization/i }).click();
	await expect(settings).toContainText('customization saved');
	await expect
		.poll(() =>
			page.evaluate(() =>
				getComputedStyle(document.documentElement).getPropertyValue('--forge-window-opacity').trim()
			)
		)
		.toBe('0.8');

	await settings.locator('.preset-create input').fill('Bench layout');
	await settings.getByRole('button', { name: /save current desktop/i }).click();
	await expect(settings.locator('.preset-row')).toContainText('Bench layout');

	page.once('dialog', (dialog) => void dialog.accept());
	await settings
		.locator('.preset-row', { hasText: 'Bench layout' })
		.getByRole('button', { name: /apply/i })
		.click();
	await expect(settings).toContainText('applied Bench layout');
});
