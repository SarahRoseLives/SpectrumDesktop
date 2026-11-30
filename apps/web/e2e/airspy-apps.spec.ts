import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

async function allowAirspy(page: Page, context: BrowserContext) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on(
		'DeviceAccess.deviceRequestPrompted',
		(event: { id: string; devices: Array<{ id: string; name: string }> }) => {
			const device =
				event.devices.find((item) => /airspy|mini/i.test(item.name)) ?? event.devices[0];
			if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
		}
	);
	return cdp;
}

async function openCatalogApp(page: Page, name: string) {
	await page.locator('.forge-button').click();
	const tile = page.locator('.app-tile').filter({
		has: page.locator('.app-meta strong', { hasText: new RegExp(`^${name}$`) })
	});
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();
	return page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: new RegExp(`^${name}$`) }) })
		.frameLocator('iframe');
}

test.describe('Airspy catalog receivers', () => {
	test.skip(process.env.FORGE_AIRSPY_HW !== '1', 'set FORGE_AIRSPY_HW=1 with an Airspy attached');
	test.setTimeout(60000);

	test('ACARS starts an Airspy stream', async ({ page, context }) => {
		await enterAsFree(page, 'ACARS Airspy Pilot');
		const cdp = await allowAirspy(page, context);
		const frame = await openCatalogApp(page, 'ACARS');
		await frame.locator('#source').selectOption('airspy');
		await frame.locator('#start').click();
		await expect(page.locator('.device-prompt')).toBeVisible({ timeout: 15000 });
		await page.locator('.device-prompt button', { hasText: /allow/i }).click();
		await expect(frame.locator('#status')).toHaveText(/receiving/i, { timeout: 20000 });
		await expect(frame.locator('#device')).toContainText(/airspy/i);
		await frame.locator('#stop').click();
		await cdp.detach().catch(() => undefined);
	});

	test('SpectrumITC starts an Airspy stream', async ({ page, context }) => {
		await enterAsFree(page, 'ITC Airspy Pilot');
		const cdp = await allowAirspy(page, context);
		const frame = await openCatalogApp(page, 'SpectrumITC');
		await frame.locator('#source').selectOption('airspy');
		await frame.locator('#start').click();
		await expect(page.locator('.device-prompt')).toBeVisible({ timeout: 15000 });
		await page.locator('.device-prompt button', { hasText: /allow/i }).click();
		await expect(frame.locator('#status-line')).toContainText(/live/i, { timeout: 20000 });
		await expect(frame.locator('#rate-chip')).toContainText('3.000 MS/s');
		await frame.locator('#stop').click();
		await cdp.detach().catch(() => undefined);
	});

	test('MeshCore starts an Airspy stream', async ({ page, context }) => {
		await enterAsFree(page, 'MeshCore Airspy Pilot');
		const cdp = await allowAirspy(page, context);
		const frame = await openCatalogApp(page, 'MeshCore');
		await frame.locator('#source').selectOption('airspy');
		await frame.locator('#start').click();
		await expect(page.locator('.device-prompt')).toBeVisible({ timeout: 15000 });
		await page.locator('.device-prompt button', { hasText: /allow/i }).click();
		await expect(frame.locator('#status-line')).toContainText(/receiving/i, { timeout: 20000 });
		await expect(frame.locator('#rate-chip')).toContainText('3000 kS/s');
		await frame.locator('#stop').click();
		await cdp.detach().catch(() => undefined);
	});

	test('Spectrum Trunking starts an Airspy stream', async ({ page, context }) => {
		await enterAsFree(page, 'Trunking Airspy Pilot');
		const cdp = await allowAirspy(page, context);
		const frame = await openCatalogApp(page, 'Spectrum Trunking');
		await frame.locator('#source').selectOption('airspy');
		await frame.locator('#start').click();
		await expect(page.locator('.device-prompt')).toBeVisible({ timeout: 15000 });
		await page.locator('.device-prompt button', { hasText: /allow/i }).click();
		await expect(frame.locator('#log')).toContainText(/Airspy stream started/i, {
			timeout: 20000
		});
		await frame.locator('#stop').click();
		await cdp.detach().catch(() => undefined);
	});
});
