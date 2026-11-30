import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

test('Spectrum TV exposes DVB-S defaults and the NTSC-M mode', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	const panel = page.locator('.launcher-panel');
	await expect(panel).toBeVisible();
	await panel.getByRole('searchbox', { name: 'Search application catalog' }).fill('Spectrum TV');
	const tile = panel.locator('.app-tile').filter({ hasText: 'Spectrum TV' });
	await expect(tile).toBeVisible();
	await expect(tile.locator('.hardware-badge')).toHaveText(['HACKRF TX']);
	await tile.click();

	const app = page.frameLocator('iframe');
	await expect(app.locator('h1')).toHaveText('Spectrum TV');
	await expect(app.locator('.safety')).toContainText('RF TRANSMITTER');
	await expect(app.locator('#mode')).toHaveValue('dvbs');
	await expect(app.locator('#transport')).toHaveValue('live');
	await expect(app.locator('#channel')).toHaveValue('custom');
	await expect(app.locator('#frequency')).toHaveValue('1250.000');
	await expect(app.locator('#video-freq')).toHaveText('1250.000 MHz');
	await expect(app.locator('#audio-freq')).toHaveText('1.000 Msps');
	await expect(app.locator('#sample-rate')).toHaveText('2.000 MS/s');
	await expect(app.locator('#gain-label')).toHaveText('30 dB');
	await expect(app.locator('#amp')).toBeChecked();
	await expect(app.locator('#source')).toBeEnabled();
	await expect(app.locator('#camera')).toBeEnabled();
	await expect(app.locator('#monitor-source')).toContainText('H.264 live');
	await expect(app.locator('#stat-fps-label')).toHaveText('video rate');
	await expect(app.locator('#status')).toHaveText('idle');
	await expect(app.locator('#start')).toBeDisabled();

	await app.locator('#transport').selectOption('test');
	await expect(app.locator('#source')).toBeDisabled();
	await expect(app.locator('#camera')).toBeDisabled();
	await expect(app.locator('#monitor-source')).toContainText('MPEG-2 test');
	await expect(app.locator('#stat-fps-label')).toHaveText('modulation');
	await expect(app.locator('#stat-fps')).toHaveText('QPSK 1/2');
	await app.locator('#transport').selectOption('live');
	await expect(app.locator('#source')).toBeEnabled();

	await app.locator('#mode').selectOption('ntsc');
	await expect(app.locator('#transport-field')).toBeHidden();
	await expect(app.locator('#channel')).toHaveValue('catv58');
	await expect(app.locator('#frequency')).toHaveValue('427.250');
	await expect(app.locator('#video-freq')).toHaveText('427.250 MHz');
	await expect(app.locator('#audio-freq')).toHaveText('431.750 MHz');
	await expect(app.locator('#sample-rate')).toHaveText('16.000 MS/s');
	await expect(app.locator('#gain-label')).toHaveText('10 dB');
	await expect(app.locator('#amp')).not.toBeChecked();
	await expect(app.locator('#source')).toBeEnabled();
	await expect(app.locator('#arm')).not.toBeChecked();
	await expect(app.locator('#start')).toBeDisabled();
	await app.locator('#arm').check();
	await expect(app.locator('#start')).toBeEnabled();
	await expect(app.locator('#start')).toHaveText('start transmitter');
});

async function selectHackrf(page: Page, context: BrowserContext) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on('DeviceAccess.deviceRequestPrompted', (event) => {
		const device = event.devices.find((item) => /hackrf/i.test(item.name)) ?? event.devices[0];
		if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
	});
	return cdp;
}

test('Spectrum TV starts and stops a real HackRF DVB-S transmission', async ({ page, context }) => {
	test.skip(process.env.FORGE_TV_HW !== '1', 'set FORGE_TV_HW=1 with a HackRF attached');
	await selectHackrf(page, context);
	await enterAsFree(page, 'TV Transmitter Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum TV' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum TV' }) })
		.frameLocator('iframe');
	await expect(frame.locator('#mode')).toHaveValue('dvbs');
	await expect(frame.locator('#transport')).toHaveValue('live');
	await expect(frame.locator('#frequency')).toHaveValue('1250.000');
	await expect(frame.locator('#gain')).toHaveValue('30');
	await expect(frame.locator('#amp')).toBeChecked();
	await frame.locator('#gain').fill('47');
	await expect(frame.locator('#gain-label')).toHaveText('47 dB');
	await frame.locator('#arm').check();
	await expect(frame.locator('#start')).toBeEnabled({ timeout: 15000 });
	await frame.locator('#start').click();
	const prompt = page.locator('.device-prompt');
	await expect
		.poll(
			async () =>
				(await prompt.isVisible()) ? 'prompt' : await frame.locator('#status').textContent(),
			{ timeout: 10000 }
		)
		.toMatch(/prompt|transmitting|arming/);
	if (await prompt.isVisible()) {
		await prompt.getByRole('button', { name: '[ allow device ]' }).click();
	}
	await expect(frame.locator('#status')).toHaveText('transmitting', { timeout: 15000 });
	await expect
		.poll(() => frame.locator('#stat-blocks').textContent(), { timeout: 10000 })
		.toMatch(/[1-9][0-9]*/);
	await page.waitForTimeout(2500);
	await frame.locator('#stop').click();
	await expect(frame.locator('#status')).toHaveText('idle', { timeout: 10000 });
	await expect(frame.locator('#stop')).toBeDisabled();
});

test('Spectrum TV can acquire the camera inside the app iframe', async ({ page }) => {
	test.skip(
		process.env.FORGE_FAKE_CAMERA !== '1',
		'set FORGE_FAKE_CAMERA=1 with Chromium fake media'
	);
	await enterAsFree(page, 'TV Camera Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum TV' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum TV' }) })
		.frameLocator('iframe');
	await expect(frame.locator('#camera')).toBeEnabled({ timeout: 15000 });
	await frame.locator('#camera').click();
	await expect(frame.locator('#camera')).toHaveText('[ camera ready ]');
	await expect(frame.locator('#source')).toHaveValue('camera');
	await expect(frame.locator('#monitor-source')).toContainText('H.264 live');
	await frame.locator('#mode').selectOption('ntsc');
	await expect(frame.locator('#source')).toHaveValue('camera');
	await expect(frame.locator('#monitor-source')).toContainText('camera input / 525i');
});
