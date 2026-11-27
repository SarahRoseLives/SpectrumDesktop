import { expect, test } from '@playwright/test';
import { enterAsFree } from './free-account';

test('RTL Test reads samples from the connected dongle', async ({ page, context }) => {
	test.skip(process.env.FORGE_RTL_HW !== '1', 'set FORGE_RTL_HW=1 with an RTL-SDR attached');
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'RTL Test' }).click();
	const app = page.locator('.rtl-test');
	await expect(app).toBeVisible();

	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on('DeviceAccess.deviceRequestPrompted', (event) => {
		const [device] = event.devices;
		if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
	});

	await app.getByRole('button', { name: /select rtl-sdr/i }).click();
	await expect(app.locator('.device')).toBeVisible({ timeout: 15000 });
	await app.getByRole('button', { name: /run test/i }).click();
	await expect(app.locator('.state')).toHaveText('[passed]', { timeout: 30000 });
	await app.locator('.result').scrollIntoViewIfNeeded();
	await expect(app.locator('.result')).toContainText(/iq samples/i);
});
