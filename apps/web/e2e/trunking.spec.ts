import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

async function allowRtl(page: Page, context: BrowserContext) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on(
		'DeviceAccess.deviceRequestPrompted',
		(event: { id: string; devices: Array<{ id: string; name: string }> }) => {
			const device =
				event.devices.find((item) => /rtl|2838|2832/i.test(item.name)) ?? event.devices[0];
			if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
		}
	);
	return cdp;
}

async function openTrunking(page: Page) {
	await page.locator('.forge-button').click();
	const tile = page.locator('.app-tile', { hasText: 'Spectrum Trunking' });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();
	const app = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum Trunking' }) });
	const frame = app.frameLocator('iframe');
	await expect(frame.getByRole('heading', { name: 'Spectrum Trunking' })).toBeVisible({
		timeout: 15000
	});
	await expect(frame.locator('#start')).toBeEnabled({ timeout: 15000 });
	return frame;
}

test('Spectrum Trunking decodes a live P25 control channel', async ({ page, context }) => {
	test.skip(
		process.env.FORGE_TRUNKING_HW !== '1',
		'set FORGE_TRUNKING_HW=1 with an RTL-SDR and P25 control channel'
	);
	test.setTimeout(210000);
	await enterAsFree(page);
	const cdp = await allowRtl(page, context);
	const frame = await openTrunking(page);
	await frame.locator('#start').click();
	await expect(frame.locator('#status')).toContainText(/running/i, { timeout: 15000 });
	await expect(frame.locator('#blocks')).not.toHaveText('0', { timeout: 90000 });
	await expect(frame.locator('#nac')).not.toHaveText('—', { timeout: 15000 });
	if (process.env.FORGE_TRUNKING_VOICE === '1') {
		await expect(frame.locator('#frames')).not.toHaveText('0', { timeout: 120000 });
		await expect(frame.locator('#mode')).toContainText(/control/i, { timeout: 120000 });
	}
	await frame.locator('#stop').click();
	await cdp.detach().catch(() => undefined);
});

test('Spectrum Trunking monitors a conventional P25 channel', async ({ page, context }) => {
	test.skip(
		process.env.FORGE_TRUNKING_CONV_HW !== '1' || !process.env.FORGE_TRUNKING_CONV_HZ,
		'set FORGE_TRUNKING_CONV_HW=1 and FORGE_TRUNKING_CONV_HZ with an RTL-SDR and conventional P25 voice channel'
	);
	test.setTimeout(180000);
	await enterAsFree(page);
	const cdp = await allowRtl(page, context);
	const frame = await openTrunking(page);
	await frame.locator('#rx-mode').selectOption('conventional');
	await frame.locator('#control').fill(process.env.FORGE_TRUNKING_CONV_HZ ?? '');
	await frame.locator('#start').click();
	await expect(frame.locator('#status')).toContainText(/monitoring/i, { timeout: 15000 });
	await expect(frame.locator('#frames')).not.toHaveText('0', { timeout: 120000 });
	await expect(frame.locator('#mode')).toContainText(/monitor/i, { timeout: 15000 });
	await frame.locator('#stop').click();
	await cdp.detach().catch(() => undefined);
});
