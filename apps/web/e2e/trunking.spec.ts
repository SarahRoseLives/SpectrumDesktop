import { expect, test } from './test';
import { enterAsFree } from './free-account';

test('Spectrum Trunking decodes a live P25 control channel', async ({ page, context }) => {
	test.skip(
		process.env.FORGE_TRUNKING_HW !== '1',
		'set FORGE_TRUNKING_HW=1 with an RTL-SDR and P25 control channel'
	);
	await enterAsFree(page);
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

	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'RTL Test' }).click();
	const rtl = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'RTL Test' }) });
	await expect(rtl).toBeVisible();
	await rtl.getByRole('button', { name: /select rtl-sdr/i }).click();
	await expect(rtl.locator('.device')).toBeVisible({ timeout: 15000 });
	await rtl.locator('.window-action.close').click();

	await page.locator('.forge-button').click();
	const tile = page.locator('.app-tile', { hasText: 'Spectrum Trunking' });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();
	const trunking = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum Trunking' }) });
	const frame = trunking.frameLocator('iframe');
	await expect(frame.getByRole('heading', { name: 'Spectrum Trunking' })).toBeVisible({
		timeout: 15000
	});
	await expect(frame.locator('#start')).toBeEnabled({ timeout: 15000 });
	await frame.locator('#start').click();
	await expect(frame.locator('#status')).toContainText(/running/i, { timeout: 15000 });
	await expect(frame.locator('#blocks')).not.toHaveText('0', { timeout: 45000 });
	await expect(frame.locator('#nac')).not.toHaveText('—', { timeout: 15000 });
	await frame.locator('#stop').click();
	await cdp.detach().catch(() => undefined);
});
