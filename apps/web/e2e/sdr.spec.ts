import { execFileSync } from 'node:child_process';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './test';
import { completeOnboarding } from './onboarding';
import { enterAsFree } from './free-account';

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

function iqWavBuffer({
	sampleRate = 2400000,
	duration = 2,
	offsetHz = 100000
}: {
	sampleRate?: number;
	duration?: number;
	offsetHz?: number;
} = {}) {
	const frames = Math.floor(sampleRate * duration);
	const dataBytes = frames * 4;
	const buffer = Buffer.alloc(44 + dataBytes);
	buffer.write('RIFF', 0);
	buffer.writeUInt32LE(36 + dataBytes, 4);
	buffer.write('WAVE', 8);
	buffer.write('fmt ', 12);
	buffer.writeUInt32LE(16, 16);
	buffer.writeUInt16LE(1, 20);
	buffer.writeUInt16LE(2, 22);
	buffer.writeUInt32LE(sampleRate, 24);
	buffer.writeUInt32LE(sampleRate * 4, 28);
	buffer.writeUInt16LE(4, 32);
	buffer.writeUInt16LE(16, 34);
	buffer.write('data', 36);
	buffer.writeUInt32LE(dataBytes, 40);
	for (let i = 0; i < frames; i += 1) {
		const phase = (2 * Math.PI * offsetHz * i) / sampleRate;
		buffer.writeInt16LE(Math.round(Math.cos(phase) * 12000), 44 + i * 4);
		buffer.writeInt16LE(Math.round(Math.sin(phase) * 12000), 46 + i * 4);
	}
	return buffer;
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

test('Spectrum SDR opens in a standalone browser tab', async ({ page, context }) => {
	await enterAsFree(page, 'Standalone SDR Pilot');
	await page.evaluate(() => {
		document.documentElement.style.zoom = '1.5';
	});
	await page.locator('.forge-button').click();
	const tile = page.locator('.app-tile', { hasText: 'Spectrum SDR' });
	const tileBox = await tile.boundingBox();
	expect(tileBox).not.toBeNull();
	if (!tileBox) return;
	const clickX = tileBox.x + 20;
	const clickY = tileBox.y + 20;
	await page.mouse.click(clickX, clickY, { button: 'right' });
	await expect(page.locator('.app-context-menu')).toBeVisible();
	const menuBox = await page.locator('.app-context-menu').boundingBox();
	expect(menuBox).not.toBeNull();
	if (!menuBox) return;
	expect(Math.abs(menuBox.x - clickX)).toBeLessThanOrEqual(2);
	expect(Math.abs(menuBox.y - clickY)).toBeLessThanOrEqual(2);
	const popupPromise = context.waitForEvent('page');
	await page.locator('.app-context-menu button', { hasText: 'open in new window' }).click();
	const popup = await popupPromise;
	await popup.waitForLoadState('domcontentloaded');
	await expect(popup).toHaveURL(/app=spectrum-sdr/);
	await expect(popup).toHaveURL(/standalone=1/);
	await expect(popup.locator('main.boot')).toHaveCount(0);
	await expect(popup.locator('.standalone-shell')).toBeVisible({ timeout: 20000 });
	await expect(popup.locator('.standalone-bar')).toContainText('Spectrum SDR');
	const frame = popup.frameLocator('iframe');
	await expect(frame.locator('#grant')).toBeVisible({ timeout: 20000 });
	await expect(popup.locator('.topbar')).toHaveCount(0);
	await popup.close();
});

test('Spectrum SDR opens and streams a local IQ WAV file', async ({ page }) => {
	await enterAsFree(page, 'IQ File Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum SDR' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) })
		.frameLocator('iframe');
	await expect(frame.locator('#sdr-kind')).toBeVisible({ timeout: 15000 });
	await expect(frame.locator('#hardware-source-controls')).toBeVisible();
	await expect(frame.locator('#iq-playback-source')).toBeHidden();
	await frame.locator('#sdr-kind').selectOption('iq');
	await expect(frame.locator('#hardware-source-controls')).toBeHidden();
	await expect(frame.locator('#iq-playback-source')).toBeVisible();
	await expect(frame.locator('#iq-open')).toBeVisible();
	await expect(frame.locator('#iq-play')).toBeDisabled();
	await expect(frame.locator('#record')).toBeDisabled();

	const chooserPromise = page.waitForEvent('filechooser');
	await frame.locator('#iq-open').click();
	const chooser = await chooserPromise;
	await chooser.setFiles({
		name: 'tone-iq.wav',
		mimeType: 'audio/wav',
		buffer: iqWavBuffer()
	});
	await expect(frame.locator('#iq-file-name')).toHaveText('tone-iq.wav');
	await expect(frame.locator('#iq-file-detail')).toContainText('s16le');
	await expect(frame.locator('#iq-file-detail')).toContainText('2.400 MS/s');
	await expect(frame.locator('#iq-play')).toBeEnabled();
	await expect(frame.locator('#iq-format')).toHaveValue('i16le');
	await expect(frame.locator('#status')).toHaveText('file ready');

	await frame.locator('#iq-play').click();
	await expect(frame.locator('#status')).toHaveText('playing file');
	await expect
		.poll(async () => Number(await frame.locator('#iq-progress').inputValue()))
		.toBeGreaterThan(0);
	await expect
		.poll(() =>
			frame.locator('#spectrum').evaluate((element) => {
				const canvas = element as HTMLCanvasElement;
				const context = canvas.getContext('2d');
				if (!context) return false;
				const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
				for (let i = 0; i < data.length; i += 4) {
					if (data[i] > 10 || data[i + 1] > 10 || data[i + 2] > 10) return true;
				}
				return false;
			})
		)
		.toBe(true);

	await frame.locator('#iq-play').click();
	await expect(frame.locator('#status')).toHaveText('file paused');
	await frame.locator('#iq-stop').click();
	await expect(frame.locator('#status')).toHaveText('file ready');
	await expect(frame.locator('#iq-progress')).toHaveValue('0');
	await frame.locator('#iq-close').click();
	await expect(frame.locator('#status')).toHaveText('IQ source');
	await frame.locator('#sdr-kind').selectOption('rtl');
	await expect(frame.locator('#status')).toHaveText('idle');
	await expect(frame.locator('#iq-playback-source')).toBeHidden();
});

test('Spectrum SDR WAV IQ containers write and parse metadata', async ({ page }) => {
	await enterAsFree(page, 'WAV Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum SDR' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) })
		.frameLocator('iframe');
	await expect(frame.locator('#sdr-kind')).toBeVisible({ timeout: 15000 });
	const result = await frame.locator('body').evaluate(async () => {
		const modulePath = './wav.js';
		const wav = (await import(modulePath)) as {
			buildWavHeader(meta: {
				app: string;
				format: string;
				sampleRateHz: number;
				centerHz: number;
				source: string;
			}): Uint8Array;
			buildWavSizePatch(meta: { headerBytes: number; dataBytes: number; blockAlign: number }): {
				position: number;
				data: Uint8Array;
			};
			parseWavHeader(
				buffer: ArrayBuffer,
				fileSize: number
			): {
				container: string;
				format: string;
				sampleRateHz: number;
				centerHz: number | null;
				dataOffset: number;
				dataBytes: number;
			};
			parseRawIq(
				name: string,
				fileSize: number,
				fallback: { sampleRateHz: number; centerHz: number }
			): { format: string; dataBytes: number };
		};
		const header = wav.buildWavHeader({
			app: 'spectrum-sdr',
			format: 'i16le',
			sampleRateHz: 2400000,
			centerHz: 100000000,
			source: 'test'
		});
		const headerBytes = header.byteLength;
		const patch = wav.buildWavSizePatch({ headerBytes, dataBytes: 4000, blockAlign: 4 });
		const combined = new Uint8Array(headerBytes + 4000);
		combined.set(header);
		combined.fill(0x7f, headerBytes);
		combined.set(patch.data, patch.position);
		const parsed = wav.parseWavHeader(combined.buffer, combined.byteLength);
		const raw = wav.parseRawIq('capture.cu8', 8000, {
			sampleRateHz: 2400000,
			centerHz: 100000000
		});
		return {
			headerBytes,
			container: parsed.container,
			format: parsed.format,
			sampleRateHz: parsed.sampleRateHz,
			centerHz: parsed.centerHz,
			dataOffset: parsed.dataOffset,
			dataBytes: parsed.dataBytes,
			rawFormat: raw.format,
			rawBytes: raw.dataBytes
		};
	});
	expect(result.container).toBe('wav');
	expect(result.format).toBe('i16le');
	expect(result.sampleRateHz).toBe(2400000);
	expect(result.centerHz).toBe(100000000);
	expect(result.dataOffset).toBe(result.headerBytes);
	expect(result.dataBytes).toBe(4000);
	expect(result.rawFormat).toBe('u8');
	expect(result.rawBytes).toBe(8000);
});

test('Spectrum SDR decode presets open the matching decoder app', async ({ page }) => {
	await enterAsFree(page, 'Decode Preset Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum SDR' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) })
		.frameLocator('iframe');
	await expect(frame.locator('[data-decode-app="adsb"]')).toBeVisible({ timeout: 15000 });
	await frame.locator('[data-decode-app="adsb"]').click();
	await expect(
		page
			.locator('.window:visible')
			.filter({ has: page.locator('.title', { hasText: 'Spectrum ADSB' }) })
	).toBeVisible({ timeout: 15000 });
});

test('Spectrum SDR wheel zooms the spectrum span', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum SDR' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) })
		.frameLocator('iframe');
	const span = frame.locator('#span-label');
	await expect(span).toHaveText('2.400 MHz span', { timeout: 15000 });
	await frame.locator('#spectrum').dispatchEvent('wheel', { deltaY: -100 });
	await expect(span).toContainText('1.920 MHz span');
	await frame.locator('#spectrum').dispatchEvent('wheel', { deltaY: 100 });
	await expect(span).toHaveText('2.400 MHz span');
});

test('Spectrum SDR exposes an off-by-default bias tee control', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum SDR' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) })
		.frameLocator('iframe');
	await expect(frame.locator('#grant')).toBeVisible({ timeout: 15000 });
	await expect(frame.locator('details.drawer', { hasText: 'Source' })).toHaveAttribute('open', '');
	await expect(frame.locator('#frequency-digits')).toHaveText('000.100.000.000');
	const hundredKilohertz = frame.locator('.freq-digit[data-place="5"]');
	await hundredKilohertz.click();
	await expect(frame.locator('#read-vfo')).toHaveText('100.100000 MHz');
	await hundredKilohertz.dispatchEvent('wheel', { deltaY: -100 });
	await expect(frame.locator('#read-vfo')).toHaveText('100.200000 MHz');
	await hundredKilohertz.dispatchEvent('contextmenu', { bubbles: true, cancelable: true });
	await expect(frame.locator('#read-vfo')).toHaveText('100.100000 MHz');
	await expect(frame.locator('#sdr-kind option')).toHaveText([
		'RTL-SDR',
		'HackRF',
		'Airspy R2',
		'Airspy Mini',
		'PlutoSDR+',
		'IQ file'
	]);
	await frame.locator('#sdr-kind').selectOption('hackrf');
	await expect(frame.locator('#hackrf-controls')).toBeVisible();
	await expect(frame.locator('#rtl-bias-field')).toBeHidden();
	await expect(frame.locator('#rtl-ppm-field')).toBeHidden();
	await expect(frame.locator('#frequency')).toHaveAttribute('max', '6000');
	await expect(frame.locator('#sample-rate option')).toHaveText([
		'20 MS/s',
		'16 MS/s',
		'10 MS/s',
		'8 MS/s',
		'5 MS/s',
		'2.400 MS/s',
		'2.048 MS/s'
	]);
	await frame.locator('#sample-rate').selectOption('20000000');
	await expect(frame.locator('#source-meta')).toContainText('20.000 MS/s');
	await frame.locator('#sdr-kind').selectOption('rtl');
	await expect(frame.locator('#hackrf-controls')).toBeHidden();
	await expect(frame.locator('#sample-rate option')).toHaveText([
		'2.400 MS/s',
		'2.048 MS/s',
		'1.024 MS/s'
	]);
	await expect(frame.locator('#sample-rate')).toHaveValue('2400000');
	await expect(frame.locator('#rtl-bias-field')).toBeVisible();

	await frame.locator('#sdr-kind').selectOption('airspy-mini');
	await expect(frame.locator('#airspy-controls')).toBeVisible();
	await expect(frame.locator('#hackrf-controls')).toBeHidden();
	await expect(frame.locator('#rtl-bias-field')).toBeVisible();
	await expect(frame.locator('#rtl-ppm-field')).toBeHidden();
	await expect(frame.locator('#frequency')).toHaveAttribute('min', '24');
	await expect(frame.locator('#frequency')).toHaveAttribute('max', '1750');
	await expect(frame.locator('#sample-rate option')).toHaveText(['6 MS/s', '3 MS/s']);
	await expect(frame.getByRole('radio', { name: 'sensitive' })).toBeChecked();
	await expect(frame.locator('#airspy-gain')).toHaveValue('17');
	await frame.getByRole('radio', { name: 'free' }).check();
	await expect(frame.locator('#airspy-free-controls')).toBeVisible();
	await expect(frame.locator('#airspy-gain-field')).toBeHidden();
	await frame.getByRole('radio', { name: 'linear' }).check();
	await expect(frame.locator('#airspy-free-controls')).toBeHidden();
	await expect(frame.locator('#airspy-gain-field')).toBeVisible();
	await frame.getByRole('radio', { name: 'sensitive' }).check();
	await frame.locator('#sdr-kind').selectOption('airspy-r2');
	await expect(frame.locator('#sample-rate option')).toHaveText(['10 MS/s', '2.500 MS/s']);

	await frame.locator('#sdr-kind').selectOption('pluto');
	await expect(frame.locator('#pluto-controls')).toBeVisible();
	await expect(frame.locator('#airspy-controls')).toBeHidden();
	await expect(frame.locator('#hackrf-controls')).toBeHidden();
	await expect(frame.locator('#rtl-bias-field')).toBeHidden();
	await expect(frame.locator('#frequency')).toHaveAttribute('min', '325');
	await expect(frame.locator('#frequency')).toHaveAttribute('max', '3800');
	await expect(frame.locator('#sample-rate option')).toHaveText([
		'3.840 MS/s',
		'1.920 MS/s',
		'0.960 MS/s'
	]);

	await frame.locator('#sdr-kind').selectOption('rtl');
	await expect(frame.locator('#airspy-controls')).toBeHidden();
	await expect(frame.locator('#rtl-bias-field')).toBeVisible();
	await expect(frame.getByRole('radio', { name: 'AM' })).toBeChecked();
	await frame.getByRole('radio', { name: 'NFM' }).check();
	await expect(frame.locator('#read-mode')).toHaveText('NFM');
	await expect(frame.locator('#radio-meta')).toContainText('NFM');
	await frame.getByRole('radio', { name: 'USB' }).check();
	await expect(frame.locator('#read-mode')).toHaveText('USB');
	await expect(frame.locator('#radio-meta')).toContainText('USB');
	await expect(frame.locator('#bandwidth')).toHaveValue('2400');
	await frame.getByRole('radio', { name: 'LSB' }).check();
	await expect(frame.locator('#read-mode')).toHaveText('LSB');
	await expect(frame.locator('#radio-meta')).toContainText('LSB');
	await expect(frame.locator('#bandwidth')).toHaveValue('2400');
	await expect(frame.locator('#bias-tee')).not.toBeChecked();
	await expect(frame.locator('#read-bias')).toHaveText('off');
	await frame.locator('#bias-tee').check();
	await expect(frame.locator('#bias-label')).toHaveText('armed');
	await expect(frame.locator('#read-bias')).toHaveText('off');
	await frame.locator('#bias-tee').uncheck();
	await expect(frame.locator('#bias-label')).toHaveText('off');
});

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
	await expect(frame.locator('#grant')).toBeVisible({ timeout: 15000 });

	await expect(frame.locator('#bias-tee')).not.toBeChecked();
	await expect(frame.locator('#read-bias')).toHaveText('off');

	const cdp = await selectRtl(page, context);
	await frame.locator('#grant').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /allow/i }).click();
	await expect(frame.locator('#device')).not.toHaveText(/no device/i, { timeout: 15000 });

	await frame.locator('#start').click();
	await expect(frame.locator('#status')).toHaveText('receiving', { timeout: 15000 });
	await expect(frame.locator('#read-audio')).not.toHaveText('off');
	await expect(frame.locator('#read-bias')).toHaveText('off');

	await frame.getByRole('radio', { name: 'USB' }).check();
	await expect(frame.locator('#read-mode')).toHaveText('USB');
	await expect(frame.locator('#read-audio')).not.toHaveText('off');
	await frame.getByRole('radio', { name: 'LSB' }).check();
	await expect(frame.locator('#read-mode')).toHaveText('LSB');
	await expect(frame.locator('#read-audio')).not.toHaveText('off');
	await frame.getByRole('radio', { name: 'NFM' }).check();
	await expect(frame.locator('#read-mode')).toHaveText('NFM');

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

test('Spectrum SDR records IQ to a local disk WAV', async ({ page, context }) => {
	test.skip(process.env.FORGE_RTL_HW !== '1', 'set FORGE_RTL_HW=1 with an RTL-SDR attached');
	await enterAsFree(page, 'Record Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum SDR' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) })
		.frameLocator('iframe');
	await expect(frame.locator('#grant')).toBeVisible({ timeout: 15000 });

	const cdp = await selectRtl(page, context);
	await frame.locator('#grant').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /allow/i }).click();
	await expect(frame.locator('#device')).not.toHaveText(/no device/i, { timeout: 15000 });
	await frame.locator('#start').click();
	await expect(frame.locator('#status')).toHaveText('receiving', { timeout: 15000 });
	await expect(frame.locator('#record')).toBeEnabled({ timeout: 15000 });

	await page.evaluate(() => {
		const parts: Array<{ position: number; bytes: Uint8Array }> = [];
		let position = 0;
		let length = 0;
		const writable = {
			write(input: ArrayBuffer | ArrayBufferView) {
				const bytes =
					input instanceof ArrayBuffer
						? new Uint8Array(input)
						: new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
				parts.push({ position, bytes });
				position += bytes.byteLength;
				if (position > length) length = position;
			},
			seek(offset: number) {
				position = offset;
			},
			close() {
				const output = new Uint8Array(length);
				for (const part of parts) output.set(part.bytes, part.position);
				(window as unknown as { __recordedIq?: Uint8Array }).__recordedIq = output;
			},
			abort() {
				parts.length = 0;
				length = 0;
				position = 0;
			}
		};
		(
			window as unknown as {
				showSaveFilePicker?: () => Promise<{
					name: string;
					createWritable: () => Promise<typeof writable>;
				}>;
			}
		).showSaveFilePicker = () =>
			Promise.resolve({
				name: 'recorded-e2e.wav',
				createWritable: () => Promise.resolve(writable)
			});
	});

	await frame.locator('#record').click();
	await expect(page.locator('.file-prompt')).toBeVisible();
	await page.locator('.file-prompt button', { hasText: /choose/i }).click();
	await expect(frame.locator('#record-state')).toHaveText('recording', { timeout: 15000 });
	await page.waitForTimeout(1200);
	await frame.locator('#record').click();
	await expect(frame.locator('#record-state')).toHaveText('saved', { timeout: 15000 });
	await expect
		.poll(() =>
			page.evaluate(() =>
				Boolean((window as unknown as { __recordedIq?: Uint8Array }).__recordedIq)
			)
		)
		.toBe(true);
	const info = await page.evaluate(() => {
		const bytes = (window as unknown as { __recordedIq: Uint8Array }).__recordedIq;
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const ascii = (offset: number, length: number) =>
			String.fromCharCode(...bytes.subarray(offset, offset + length));
		let offset = 12;
		let ds64DataSize = 0;
		let dataOffset = 0;
		let metadata: Record<string, unknown> | null = null;
		while (offset + 8 <= bytes.byteLength) {
			const id = ascii(offset, 4);
			const size = view.getUint32(offset + 4, true);
			if (id === 'ds64') ds64DataSize = Number(view.getBigUint64(offset + 16, true));
			if (id === 'sdr ') {
				metadata = JSON.parse(
					new TextDecoder().decode(bytes.subarray(offset + 8, offset + 8 + size))
				) as Record<string, unknown>;
			}
			if (id === 'data') {
				dataOffset = offset + 8;
				break;
			}
			offset += 8 + size + (size % 2);
		}
		return {
			magic: ascii(0, 4),
			wave: ascii(8, 4),
			bytes: bytes.byteLength,
			ds64DataSize,
			dataOffset,
			metadata
		};
	});
	expect(info.magic).toBe('RF64');
	expect(info.wave).toBe('WAVE');
	expect(info.bytes).toBeGreaterThan(info.dataOffset);
	expect(info.ds64DataSize).toBe(info.bytes - info.dataOffset);
	expect(info.metadata?.format).toBe('u8');
	expect(info.metadata?.sampleRateHz).toBe(2400000);
	expect(info.metadata?.centerHz).toBe(100000000);
	expect(info.metadata?.source).toBe('RTL-SDR');
	await frame.locator('#stop').click();
	await cdp.detach().catch(() => undefined);
});

test('Spectrum SDR receives IQ from a HackRF', async ({ page, context }) => {
	test.skip(process.env.FORGE_HACKRF_HW !== '1', 'set FORGE_HACKRF_HW=1 with a HackRF attached');
	await enterAsFree(page, 'HackRF Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum SDR' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) })
		.frameLocator('iframe');
	await expect(frame.locator('#grant')).toBeVisible({ timeout: 15000 });
	await frame.locator('#sdr-kind').selectOption('hackrf');
	await expect(frame.locator('#hackrf-controls')).toBeVisible();
	await frame.locator('#sample-rate').selectOption('20000000');

	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on('DeviceAccess.deviceRequestPrompted', (event) => {
		const device =
			event.devices.find((item) => /hackrf|jellybean|jawbreaker/i.test(item.name)) ??
			event.devices[0];
		if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
	});
	await frame.locator('#grant').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /allow/i }).click();
	await expect(frame.locator('#device')).not.toHaveText(/no device/i, { timeout: 15000 });
	await frame.locator('#start').click();
	await expect(frame.locator('#status')).toHaveText('receiving', { timeout: 15000 });
	await expect(frame.locator('#read-audio')).not.toHaveText('off');
	await expect(frame.locator('#read-bias')).toHaveText('off');
	await cdp.detach().catch(() => undefined);
});

test('Spectrum SDR receives IQ from an Airspy', async ({ page, context }) => {
	test.skip(process.env.FORGE_AIRSPY_HW !== '1', 'set FORGE_AIRSPY_HW=1 with an Airspy attached');
	await enterAsFree(page, 'Airspy Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum SDR' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) })
		.frameLocator('iframe');
	await expect(frame.locator('#grant')).toBeVisible({ timeout: 15000 });
	await frame.locator('#sdr-kind').selectOption('airspy-mini');
	await expect(frame.locator('#airspy-controls')).toBeVisible();

	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on('DeviceAccess.deviceRequestPrompted', (event) => {
		const device = event.devices.find((item) => /airspy/i.test(item.name)) ?? event.devices[0];
		if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
	});
	await frame.locator('#grant').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /allow/i }).click();
	await expect(frame.locator('#device')).not.toHaveText(/no device/i, { timeout: 15000 });
	await frame.locator('#start').click();
	await expect(frame.locator('#status')).toHaveText('receiving', { timeout: 15000 });
	await expect(frame.locator('#read-audio')).not.toHaveText('off');
	await cdp.detach().catch(() => undefined);
});

test('Spectrum SDR receives IQ from a PlutoSDR', async ({ page, context }) => {
	test.skip(process.env.FORGE_PLUTO_HW !== '1', 'set FORGE_PLUTO_HW=1 with a PlutoSDR attached');
	await enterAsFree(page, 'Pluto Pilot');
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'Spectrum SDR' }).click();
	const frame = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) })
		.frameLocator('iframe');
	await expect(frame.locator('#grant')).toBeVisible({ timeout: 15000 });
	await frame.locator('#sdr-kind').selectOption('pluto');
	await expect(frame.locator('#pluto-controls')).toBeVisible();
	await frame.locator('#frequency').fill('771.181250');
	await frame.locator('#frequency').press('Enter');
	await expect(frame.locator('#read-center')).toHaveText('771.181250 MHz');

	const cdp = await context.newCDPSession(page);
	await cdp.send('DeviceAccess.enable');
	cdp.on('DeviceAccess.deviceRequestPrompted', (event) => {
		const device =
			event.devices.find((item) => /pluto|analog/i.test(item.name)) ?? event.devices[0];
		if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
	});
	await frame.locator('#grant').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /allow/i }).click();
	await expect(frame.locator('#device')).not.toHaveText(/no device/i, { timeout: 15000 });
	await frame.locator('#start').click();
	await expect(frame.locator('#status')).toHaveText('receiving', { timeout: 15000 });
	await expect(frame.locator('#read-audio')).not.toHaveText('off');
	await cdp.detach().catch(() => undefined);
});
