import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

function mockSerial() {
	const signals: Array<Record<string, boolean>> = [];
	let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
	const port = {
		readable: new ReadableStream<Uint8Array>({
			start(next) {
				controller = next;
			}
		}),
		writable: new WritableStream<Uint8Array>({
			write() {
				return Promise.resolve();
			}
		}),
		getInfo: () => ({ usbVendorId: 0x0403, usbProductId: 0x6001 }),
		open: () => Promise.resolve(),
		close: () => {
			controller?.close();
			controller = undefined;
			return Promise.resolve();
		},
		setSignals(next: Record<string, boolean>) {
			signals.push({ ...next });
			return Promise.resolve();
		}
	};
	Object.defineProperty(navigator, 'serial', {
		configurable: true,
		value: { requestPort: () => Promise.resolve(port) }
	});
	(window as unknown as { __digi: { signals: Array<Record<string, boolean>> } }).__digi = {
		signals
	};
}

async function openSpectrumDigi(page: Page) {
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('Spectrum Digi');
	const tile = page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^Spectrum Digi$/ }) });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();
	return page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum Digi' }) })
		.frameLocator('iframe');
}

test('Spectrum Digi loads and passes the TX-to-RX audio loopback test', async ({ page }) => {
	await enterAsFree(page, 'Digi Pilot');
	const app = await openSpectrumDigi(page);
	await expect(app.getByRole('heading', { name: 'Digital audio modem' })).toBeVisible({
		timeout: 15000
	});
	await expect(app.locator('#source')).toHaveValue('loopback');
	await app.locator('#loopback-text').fill('RTTY LOOPBACK 12345');
	await app.locator('#loopback-run-panel').click();
	await expect(app.locator('#loopback-result')).toContainText('PASS', { timeout: 25000 });
	await expect(app.locator('#loopback-state')).toHaveText('pass');
});

test('Spectrum Digi toggles serial RTS PTT through the shell bridge', async ({ page }) => {
	await page.addInitScript(mockSerial);
	await enterAsFree(page, 'Digi PTT Pilot');
	const app = await openSpectrumDigi(page);
	await expect(app.getByRole('heading', { name: 'Digital audio modem' })).toBeVisible({
		timeout: 15000
	});

	await app.locator('#ptt-mode').selectOption('rts');
	await app.locator('#ptt-connect').click();
	await expect(page.locator('.serial-prompt')).toBeVisible();
	await page.locator('.serial-prompt button', { hasText: /allow/i }).click();
	await expect(app.locator('#ptt-status')).not.toHaveText('not connected', { timeout: 15000 });
	await expect(app.locator('#ptt-test')).toBeEnabled();

	await app.locator('#ptt-test').click();
	await expect
		.poll(
			() =>
				page.evaluate(
					() =>
						(window as unknown as { __digi: { signals: Array<Record<string, boolean>> } }).__digi
							.signals
				),
			{ timeout: 10000 }
		)
		.toEqual(
			expect.arrayContaining([
				expect.objectContaining({ requestToSend: true }),
				expect.objectContaining({ requestToSend: false })
			])
		);
});

test('Spectrum Digi opens microphone/line RX input', async ({ page }) => {
	test.skip(process.env.FORGE_FAKE_CAMERA !== '1', 'set FORGE_FAKE_CAMERA=1 for fake audio input');
	await enterAsFree(page, 'Digi Audio Pilot');
	const app = await openSpectrumDigi(page);
	await expect(app.getByRole('heading', { name: 'Digital audio modem' })).toBeVisible({
		timeout: 15000
	});
	await app.locator('#source').selectOption('mic');
	await app.locator('#start').click();
	await expect(app.locator('#status')).toContainText('receiving', { timeout: 15000 });
	await expect(app.locator('#audio-state')).toContainText('Hz');
	await app.locator('#stop').click();
	await expect(app.locator('#status')).toContainText('idle');
});

test('Spectrum Digi switches to PSK31 and passes loopback', async ({ page }) => {
	await enterAsFree(page, 'Digi PSK Pilot');
	const app = await openSpectrumDigi(page);
	await expect(app.getByRole('heading', { name: 'Digital audio modem' })).toBeVisible({
		timeout: 15000
	});
	await app.locator('#mode').selectOption('psk31');
	await expect(app.locator('#mode-note')).toContainText('BPSK');
	await expect(app.locator('#send')).toContainText('PSK31');
	await app.locator('#loopback-text').fill('The quick brown fox 12345');
	await app.locator('#loopback-run-panel').click();
	await expect(app.locator('#loopback-result')).toContainText('PASS', { timeout: 30000 });
	await expect(app.locator('#loopback-state')).toHaveText('pass');
});
