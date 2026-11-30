import { expect, test } from './test';
import { enterAsFree } from './free-account';

test('MeshCoreTRX loads the Pluto transceiver controls', async ({ page }) => {
	await enterAsFree(page, 'MeshCoreTRX Pilot');
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('meshcoretrx');
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^MeshCoreTRX$/ }) })
		.click();

	const app = page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'MeshCoreTRX' }) })
		.frameLocator('iframe');
	await expect(app.locator('h1')).toHaveText('MeshCoreTRX');
	await expect(app.locator('#frequency')).toHaveValue('910.525');
	await expect(app.locator('#sf')).toHaveValue('7');
	await expect(app.locator('#cr')).toHaveValue('8');
	await expect(app.locator('#arm')).not.toBeChecked();
	await expect(app.locator('#start')).toBeEnabled();
	await expect(app.locator('.notice')).toContainText('Arm TX explicitly');
	await app.locator('#start').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /cancel/i }).click();
	await expect(app.locator('#error')).toContainText(/cancelled/i);
	await app.locator('#arm').check();
	await expect(app.locator('#arm')).toBeChecked();
});

test('MeshCoreTRX receives PlutoSDR IQ', async ({ page, context }) => {
	test.skip(
		process.env.FORGE_MESHCORETRX_HW !== '1',
		'set FORGE_MESHCORETRX_HW=1 with a PlutoSDR attached'
	);
	await enterAsFree(page, 'MeshCoreTRX Hardware Pilot');
	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on(
		'DeviceAccess.deviceRequestPrompted',
		(event: { id: string; devices: Array<{ id: string; name: string }> }) => {
			const device =
				event.devices.find((item) => /pluto|analog/i.test(item.name)) ?? event.devices[0];
			if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
		}
	);

	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('meshcoretrx');
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^MeshCoreTRX$/ }) })
		.click();
	const app = page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'MeshCoreTRX' }) })
		.frameLocator('iframe');
	await app.locator('#start').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /allow/i }).click();
	await expect(app.locator('#status')).toHaveText(/receiving/i, { timeout: 20000 });
	await expect(app.locator('#pubkey')).not.toHaveText(/identity --/);
	await app.locator('#stop').click();
	await cdp.detach().catch(() => undefined);
});
