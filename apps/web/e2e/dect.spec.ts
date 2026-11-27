import { expect, test, type BrowserContext, type Page } from '@playwright/test';

async function enterAsGuest(page: Page) {
	await page.goto('/?boot=skip');
	await page.getByRole('button', { name: /continue as guest/i }).click();
	await expect(page.locator('.topbar')).toBeVisible();
}

async function selectHackrf(page: Page, context: BrowserContext) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on(
		'DeviceAccess.deviceRequestPrompted',
		(event: { id: string; devices: Array<{ id: string; name: string }> }) => {
			const device = event.devices.find((item) => /hackrf/i.test(item.name)) ?? event.devices[0];
			if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
		}
	);
	return cdp;
}

test('DeDECTive dynamic app decodes packets from a live HackRF channel', async ({
	page,
	context
}) => {
	test.skip(process.env.FORGE_DECT_HW !== '1', 'set FORGE_DECT_HW=1 with a HackRF and DECT signal');
	await enterAsGuest(page);
	const cdp = await selectHackrf(page, context);

	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'HackRF Test' }).click();
	const hackrf = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'HackRF Test' }) });
	await expect(hackrf).toBeVisible();
	await hackrf.getByRole('button', { name: /select hackrf/i }).click();
	await expect(hackrf.locator('.device')).toBeVisible({ timeout: 15000 });
	await hackrf.locator('.window-action.close').click();

	await page.locator('.forge-button').click();
	const dectTile = page.locator('.app-tile', { hasText: 'DeDECTive' });
	await expect(dectTile).toBeVisible({ timeout: 15000 });
	await dectTile.click();
	const dect = page.frameLocator('.window iframe');
	const auto = dect.locator('#auto');
	if (await auto.isChecked()) await auto.uncheck();
	await expect(dect.locator('#start')).toBeEnabled({ timeout: 15000 });
	await dect.locator('#start').click();
	await expect(dect.locator('#packets')).not.toHaveText('0', { timeout: 30000 });
	await expect(dect.locator('#parts')).not.toHaveText('0');
	await dect.locator('#stop').click();
	await cdp.detach().catch(() => undefined);
});

test('DeDECTive requests device permission before capture starts', async ({ page }) => {
	await enterAsGuest(page);
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'DeDECTive' }).click();
	const dect = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'DeDECTive' }) });
	const frame = dect.frameLocator('iframe');
	await expect(frame.locator('#start')).toBeEnabled({ timeout: 15000 });
	await frame.locator('#start').click();

	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /cancel/i }).click();
	await expect(frame.locator('#error')).toContainText(/cancelled/i);
});

test('DeDECTive asks for HackRF permission when no device is granted', async ({
	page,
	context
}) => {
	test.skip(process.env.FORGE_DECT_HW !== '1', 'set FORGE_DECT_HW=1 with a HackRF attached');
	await enterAsGuest(page);
	await selectHackrf(page, context);

	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'DeDECTive' }).click();
	const dect = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'DeDECTive' }) });
	const frame = dect.frameLocator('iframe');
	await expect(frame.locator('#start')).toBeEnabled({ timeout: 15000 });
	await frame.locator('#start').click();

	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /allow/i }).click();
	await expect(frame.locator('#log')).toContainText('device stream started', { timeout: 15000 });
	await frame.locator('#stop').click();
});

test('DeDECTive dynamic app loads from the catalog', async ({ page }) => {
	await enterAsGuest(page);
	await page.locator('.forge-button').click();
	const dectTile = page.locator('.app-tile', { hasText: 'DeDECTive' });
	await expect(dectTile).toBeVisible({ timeout: 15000 });
	await dectTile.click();
	const dect = page.frameLocator('.window iframe');
	await expect(dect.getByRole('heading', { name: /narrowband dect probe/i })).toBeVisible({
		timeout: 15000
	});
	await expect(dect.locator('#start')).toBeVisible();
	await dect.locator('#start').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /cancel/i }).click();
	await expect(dect.locator('#error')).toContainText(/cancelled/i);
});
