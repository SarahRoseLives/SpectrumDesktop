import { execFileSync } from 'node:child_process';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './test';
import { completeOnboarding } from './onboarding';

const container = process.env.FORGE_DB_CONTAINER ?? 'forge-postgres';

function promote(email: string) {
	execFileSync(
		'docker',
		[
			'exec',
			container,
			'psql',
			'-U',
			'forge',
			'-d',
			'forge',
			'-c',
			`UPDATE users SET role = 'admin' WHERE lower(email) = lower('${email}')`
		],
		{ stdio: 'ignore' }
	);
}

async function signup(page: Page, email: string, password: string) {
	await page.goto('/?boot=skip');
	await page.getByRole('button', { name: /new here/i }).click();
	await page.locator('input[name="name"]').fill('SDR Pilot');
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill(password);
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
}

async function login(page: Page, email: string, password: string) {
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill(password);
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
}

async function selectRtl(page: Page, context: BrowserContext) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on('DeviceAccess.deviceRequestPrompted', (event) => {
		const device = event.devices.find((item) => /rtl|blog/i.test(item.name)) ?? event.devices[0];
		if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
	});
	return cdp;
}

test('Spectrum SDR VFO, waterfall pan, adjustable FFT, and rendering work on hardware', async ({
	page,
	context
}) => {
	test.skip(process.env.FORGE_RTL_HW !== '1', 'set FORGE_RTL_HW=1 with an RTL-SDR attached');
	const email = `sdr-e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@forge.local`;
	const password = 'forge-demo-password';

	await signup(page, email, password);
	await completeOnboarding(page);
	promote(email);
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await login(page, email, password);

	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum SDR' }).click();
	const win = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) });
	await win.getByTitle('Maximize window').click();
	const frame = page.frameLocator('.window iframe');
	await expect(frame.getByRole('heading', { name: /live receiver/i })).toBeVisible({
		timeout: 15000
	});

	const cdp = await selectRtl(page, context);
	await frame.locator('#grant').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /allow/i }).click();
	await expect(frame.locator('#device')).not.toHaveText(/no device/i, { timeout: 15000 });

	await frame.locator('#start').click();
	await expect(frame.locator('#status')).toHaveText('receiving', { timeout: 15000 });
	await expect(frame.locator('#read-audio')).not.toHaveText('off');

	// Switching workspaces must hide, not unmount, the running app.
	await page.locator('nav.workspaces button').nth(1).click();
	await expect(win).not.toBeVisible();
	await page.waitForTimeout(1200);
	await page.locator('nav.workspaces button').nth(0).click();
	await expect(frame.locator('#status')).toHaveText('receiving');

	const beforeCenter = await frame.locator('#read-center').innerText();
	const beforeVfo = await frame.locator('#read-vfo').innerText();
	const spectrum = frame.locator('#spectrum');
	const box = await spectrum.boundingBox();
	expect(box).not.toBeNull();
	if (!box) return;

	await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width * 0.67, box.y + box.height * 0.5, { steps: 12 });
	await page.mouse.up();
	await expect(frame.locator('#read-vfo')).not.toHaveText(beforeVfo);
	await expect(frame.locator('#read-center')).toHaveText(beforeCenter);

	const waterfall = frame.locator('#waterfall');
	const waterfallBox = await waterfall.boundingBox();
	expect(waterfallBox).not.toBeNull();
	if (!waterfallBox) return;
	const beforePanCenter = await frame.locator('#read-center').innerText();
	const beforePanVfo = await frame.locator('#read-vfo').innerText();
	await page.mouse.move(
		waterfallBox.x + waterfallBox.width * 0.4,
		waterfallBox.y + waterfallBox.height * 0.5
	);
	await page.mouse.down();
	await page.mouse.move(
		waterfallBox.x + waterfallBox.width * 0.55,
		waterfallBox.y + waterfallBox.height * 0.5,
		{ steps: 12 }
	);
	await page.mouse.up();
	await expect(frame.locator('#read-center')).not.toHaveText(beforePanCenter);
	await expect(frame.locator('#read-vfo')).not.toHaveText(beforePanVfo);
	await expect(frame.locator('#status')).toHaveText('receiving');

	const fftBefore = (await spectrum.boundingBox())?.height ?? 0;
	const split = await frame.locator('#display-split').boundingBox();
	expect(split).not.toBeNull();
	if (!split) return;
	await page.mouse.move(split.x + split.width / 2, split.y + split.height / 2);
	await page.mouse.down();
	await page.mouse.move(split.x + split.width / 2, split.y + split.height / 2 - 50, { steps: 10 });
	await page.mouse.up();
	await expect
		.poll(async () => (await spectrum.boundingBox())?.height ?? fftBefore)
		.toBeLessThan(fftBefore);

	await expect(waterfall).toBeVisible();
	const painted = await waterfall.evaluate((element) => {
		const canvas = element as HTMLCanvasElement;
		const context = canvas.getContext('2d');
		if (!context) return false;
		const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
		for (let i = 0; i < data.length; i += 4) {
			if (data[i] > 10 || data[i + 1] > 10 || data[i + 2] > 10) return true;
		}
		return false;
	});
	expect(painted).toBe(true);
	await cdp.detach().catch(() => undefined);
});
