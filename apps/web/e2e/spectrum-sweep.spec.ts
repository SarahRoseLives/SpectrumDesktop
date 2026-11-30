import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

async function openSweep(page: Page) {
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('Spectrum Sweep');
	const tile = page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^Spectrum Sweep$/ }) });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();
	return page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum Sweep' }) })
		.frameLocator('iframe');
}

async function selectSdr(page: Page, context: BrowserContext, pattern: RegExp) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on(
		'DeviceAccess.deviceRequestPrompted',
		(event: { id: string; devices: Array<{ id: string; name: string }> }) => {
			const device = event.devices.find((item) => pattern.test(item.name)) ?? event.devices[0];
			if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
		}
	);
	return cdp;
}

test('Spectrum Sweep loads with Airspy selected', async ({ page }) => {
	await enterAsFree(page, 'Sweep Pilot');
	const app = await openSweep(page);
	await expect(app.getByRole('heading', { name: 'Wideband survey' })).toBeVisible({
		timeout: 15000
	});
	await expect(app.locator('#sweep-source')).toHaveValue('airspy');
	await expect(app.locator('#sweep-start')).toBeEnabled();
	await expect(app.locator('#sweep-bias')).toBeVisible();
	await expect(app.locator('#sweep-airspy-gain')).toBeVisible();
	await app.locator('#sweep-source').selectOption('rtl');
	await expect(app.locator('#sweep-rtl-gain')).toBeVisible();
	await expect(app.locator('#sweep-airspy-gain')).toBeHidden();
	await app.locator('#sweep-source').selectOption('hackrf');
	await expect(app.locator('#sweep-hackrf-gain')).toBeVisible();
	await app.locator('#sweep-source').selectOption('airspy');
	expect(
		await app
			.locator('body')
			.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)
	).toBe(true);
});

test('Spectrum Sweep fits a narrow window without horizontal scrolling', async ({ page }) => {
	await page.setViewportSize({ width: 520, height: 820 });
	await enterAsFree(page, 'Sweep Narrow Pilot');
	const app = await openSweep(page);
	await expect(app.getByRole('heading', { name: 'Wideband survey' })).toBeVisible({
		timeout: 15000
	});
	expect(
		await app
			.locator('body')
			.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
	).toBe(true);
});

test.describe('Spectrum Sweep Airspy hardware', () => {
	test.skip(
		process.env.FORGE_SWEEP_AIRSPY_HW !== '1',
		'set FORGE_SWEEP_AIRSPY_HW=1 with Airspy attached'
	);
	test.setTimeout(90000);

	test('stitches a wideband Airspy sweep', async ({ page, context }) => {
		await enterAsFree(page, 'Sweep Airspy Pilot');
		const cdp = await selectSdr(page, context, /airspy/i);
		const app = await openSweep(page);
		await app.locator('#sweep-start-mhz').fill('100');
		await app.locator('#sweep-stop-mhz').fill('110');
		await app.locator('#sweep-dwell').selectOption('80');
		await app.locator('#sweep-fft').selectOption('512');
		await app.locator('#sweep-start').click();
		await expect(page.locator('.device-prompt')).toBeVisible();
		await page.locator('.device-prompt button', { hasText: /allow/i }).click();
		await expect(app.locator('#sweep-status')).toContainText('running', { timeout: 30000 });
		await expect(app.locator('#sweep-device')).toContainText(/Airspy/i);
		await expect(app.locator('#sweep-device')).toContainText(/(6|10)\.000 MS\/s/);
		await expect(app.locator('#sweep-count')).not.toHaveText('0', { timeout: 45000 });
		await expect(app.locator('#sweep-waterfall-label')).toContainText('sweep');
		await app.locator('#sweep-stop').click();
		await expect(app.locator('#sweep-status')).toContainText('idle');
		await cdp.detach().catch(() => undefined);
	});
});

test.describe('Spectrum Sweep RTL-SDR hardware', () => {
	test.skip(
		process.env.FORGE_SWEEP_RTL_HW !== '1',
		'set FORGE_SWEEP_RTL_HW=1 with RTL-SDR attached'
	);
	test.setTimeout(90000);

	test('stitches a wideband RTL-SDR sweep', async ({ page, context }) => {
		await enterAsFree(page, 'Sweep RTL Pilot');
		const cdp = await selectSdr(page, context, /rtl|blog/i);
		const app = await openSweep(page);
		await app.locator('#sweep-source').selectOption('rtl');
		await app.locator('#sweep-start-mhz').fill('100');
		await app.locator('#sweep-stop-mhz').fill('110');
		await app.locator('#sweep-dwell').selectOption('80');
		await app.locator('#sweep-fft').selectOption('512');
		await app.locator('#sweep-start').click();
		await expect(page.locator('.device-prompt')).toBeVisible();
		await page.locator('.device-prompt button', { hasText: /allow/i }).click();
		await expect(app.locator('#sweep-status')).toContainText('running', { timeout: 30000 });
		await expect(app.locator('#sweep-device')).toContainText(/RTL|Realtek/i);
		await expect(app.locator('#sweep-count')).not.toHaveText('0', { timeout: 45000 });
		await app.locator('#sweep-stop').click();
		await expect(app.locator('#sweep-status')).toContainText('idle');
		await cdp.detach().catch(() => undefined);
	});
});

test.describe('Spectrum Sweep HackRF hardware', () => {
	test.skip(
		process.env.FORGE_SWEEP_HACKRF_HW !== '1',
		'set FORGE_SWEEP_HACKRF_HW=1 with HackRF attached'
	);
	test.setTimeout(90000);

	test('stitches a wideband HackRF sweep', async ({ page, context }) => {
		await enterAsFree(page, 'Sweep HackRF Pilot');
		const cdp = await selectSdr(page, context, /hackrf/i);
		const app = await openSweep(page);
		await app.locator('#sweep-source').selectOption('hackrf');
		await app.locator('#sweep-start-mhz').fill('100');
		await app.locator('#sweep-stop-mhz').fill('110');
		await app.locator('#sweep-dwell').selectOption('80');
		await app.locator('#sweep-fft').selectOption('512');
		await app.locator('#sweep-start').click();
		await expect(page.locator('.device-prompt')).toBeVisible();
		await page.locator('.device-prompt button', { hasText: /allow/i }).click();
		await expect(app.locator('#sweep-status')).toContainText('running', { timeout: 30000 });
		await expect(app.locator('#sweep-device')).toContainText(/hackrf/i);
		await expect(app.locator('#sweep-count')).not.toHaveText('0', { timeout: 45000 });
		await app.locator('#sweep-stop').click();
		await expect(app.locator('#sweep-status')).toContainText('idle');
		await cdp.detach().catch(() => undefined);
	});
});
