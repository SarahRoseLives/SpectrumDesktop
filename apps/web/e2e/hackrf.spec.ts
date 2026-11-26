import { expect, test, type Page } from '@playwright/test';

async function enterAsGuest(page: Page) {
	await page.goto('/?boot=skip');
	await page.getByRole('button', { name: /continue as guest/i }).click();
	await expect(page.locator('.topbar')).toBeVisible();
}

test('HackRF Test reads samples from the connected device', async ({ page, context }) => {
	test.skip(process.env.FORGE_HACKRF_HW !== '1', 'set FORGE_HACKRF_HW=1 with a HackRF attached');
	await enterAsGuest(page);
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'HackRF Test' }).click();
	const app = page.locator('.hackrf-test');
	await expect(app).toBeVisible();

	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on('DeviceAccess.deviceRequestPrompted', (event) => {
		const device = event.devices.find((item) => /hackrf/i.test(item.name)) ?? event.devices[0];
		if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
	});

	await app.getByRole('button', { name: /select hackrf/i }).click();
	await expect(app.locator('.device')).toBeVisible({ timeout: 15000 });
	await expect(app.getByText(/HackRF One/i).first()).toBeVisible();
	await app.getByRole('button', { name: /run test/i }).click();
	await expect(app.locator('.state')).toHaveText('[passed]', { timeout: 45000 });
	await app.locator('.result').scrollIntoViewIfNeeded();
	await expect(app.locator('.result')).toContainText(/iq samples/i);
});
