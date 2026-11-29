import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';
import { decodeAlectoV1, decodeEv1527 } from '../../ism-app/decoder.js';

function ev1527Pulses(bits: string) {
	const pulses: Array<{ level: 1 | 0; us: number }> = [
		{ level: 1, us: 300 },
		{ level: 0, us: 9000 }
	];
	for (const bit of bits) {
		pulses.push(
			{ level: 1, us: bit === '1' ? 900 : 300 },
			{ level: 0, us: bit === '1' ? 300 : 900 }
		);
	}
	return pulses;
}

test('ISM decodes a synthetic EV1527 frame', () => {
	const bits = '10101010101010101010' + '0011';
	const decoded = decodeEv1527(ev1527Pulses(bits));
	expect(decoded).not.toBeNull();
	expect(decoded?.protocol).toBe('EV1527');
	expect(decoded?.bits).toBe(bits);
	expect(decoded?.address).toBe('AAAAA');
	expect(decoded?.button).toBe('3');
});

test('ISM loads with the 433.92 MHz receive controls', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	const panel = page.locator('.launcher-panel');
	await expect(panel).toBeVisible();
	await panel.getByRole('searchbox', { name: 'Search application catalog' }).fill('ISM');
	const tile = panel.locator('.app-tile').filter({ hasText: 'ISM' });
	await expect(tile).toBeVisible();
	await tile.click();

	const frame = page.frameLocator('iframe');
	await expect(frame.locator('h1')).toHaveText('ISM');
	await expect(frame.locator('#frequency')).toHaveValue('433.920');
	await expect(frame.locator('#sample-rate')).toHaveValue('1024000');
	await expect(frame.locator('#status')).toHaveText('idle');
	await expect(frame.locator('#bias')).toBeChecked();
	await expect(frame.locator('#start')).toBeEnabled();
	await expect(frame.locator('#messages')).toContainText('EV1527');
});

async function selectRtl(page: Page, context: BrowserContext) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on('DeviceAccess.deviceRequestPrompted', (event) => {
		const device = event.devices.find((item) => /rtl|blog/i.test(item.name)) ?? event.devices[0];
		if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
	});
}

test('ISM receives a real EV1527 OOK transmission', async ({ page, context }) => {
	test.skip(
		process.env.FORGE_ISM_HW !== '1',
		'set FORGE_ISM_HW=1 with RTL-SDR and HackRF attached'
	);
	await selectRtl(page, context);
	await enterAsFree(page, 'ISM Hardware Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'ISM' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'ISM' }) })
		.frameLocator('iframe');
	await expect(frame.locator('#start')).toBeEnabled({ timeout: 15000 });
	await frame.locator('#start').click();
	const prompt = page.locator('.device-prompt');
	if (await prompt.isVisible({ timeout: 3000 }).catch(() => false)) {
		await prompt.getByRole('button', { name: '[ allow device ]' }).click();
	}
	await expect(frame.locator('#status')).toHaveText('receiving', { timeout: 15000 });
	await expect(frame.locator('#messages')).toContainText('EV1527', { timeout: 20000 });
	await frame.locator('#stop').click();
});

function alectoPulses(bits: string) {
	const pulses: Array<{ level: 1 | 0; us: number }> = [
		{ level: 1, us: 500 },
		{ level: 0, us: 9000 }
	];
	for (const bit of bits) {
		pulses.push({ level: 1, us: 500 }, { level: 0, us: bit === '1' ? 4000 : 2000 });
	}
	pulses.push({ level: 1, us: 500 }, { level: 0, us: 9000 });
	return pulses;
}

test('ISM decodes the AlectoV1 sample layout', () => {
	const bits = '10001100' + '000011101101' + '0000100110' + '011110';
	const decoded = decodeAlectoV1(alectoPulses(bits));
	expect(decoded).not.toBeNull();
	expect(decoded?.protocol).toBe('AlectoV1');
	expect(decoded?.id).toBe('8C');
	expect(decoded?.temperature).toBe(23.7);
	expect(decoded?.humidity).toBe(38);
	expect(decoded?.flags).toBe('1E');
});
