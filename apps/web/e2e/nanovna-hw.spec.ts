import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

async function selectSerial(page: Page, context: BrowserContext) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on(
		'DeviceAccess.deviceRequestPrompted',
		(event: { id: string; devices: Array<{ id: string; name: string }> }) => {
			const device =
				event.devices.find((item) => /nanovna|serial/i.test(item.name)) ?? event.devices[0];
			if (device) {
				void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
			}
		}
	);
	return cdp;
}

test.describe('Spectrum VNA hardware', () => {
	test.skip(process.env.FORGE_NANOVNA_HW !== '1', 'set FORGE_NANOVNA_HW=1 with a NanoVNA attached');
	test.setTimeout(60000);

	test('sweeps a real NanoVNA', async ({ page, context }) => {
		await enterAsFree(page, 'VNA Hardware Pilot');
		const cdp = await selectSerial(page, context);
		await page.locator('.forge-button').click();
		await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('Spectrum VNA');
		await page
			.locator('.app-tile')
			.filter({ has: page.locator('.app-meta strong', { hasText: /^Spectrum VNA$/ }) })
			.click();
		const app = page
			.locator('.window:visible')
			.filter({ has: page.locator('.title', { hasText: 'Spectrum VNA' }) })
			.frameLocator('iframe');
		await expect(app.locator('#vna-connect')).toBeEnabled({ timeout: 15000 });
		await app.locator('#vna-connect').click();
		await expect(page.locator('.serial-prompt')).toBeVisible();
		await page.locator('.serial-prompt button', { hasText: /allow/i }).click();
		await expect(app.locator('#vna-status')).toContainText(/connected|sweeping/, {
			timeout: 30000
		});
		await expect(app.locator('#vna-model')).toContainText(/NanoVNA/i);
		await expect(app.locator('#vna-error')).toHaveText('');
		await expect(app.locator('#vna-swr')).not.toHaveText('—', { timeout: 30000 });
		await expect(app.locator('#vna-chart')).toBeVisible();
		await app.locator('#vna-disconnect').click();
		await expect(app.locator('#vna-status')).toHaveText('[idle]');
		await cdp.detach().catch(() => undefined);
	});
});
