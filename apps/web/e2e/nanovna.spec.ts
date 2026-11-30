import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

function mockSerial() {
	let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
	const writes: string[] = [];
	const encoder = new TextEncoder();
	const standard = { value: 'raw' };
	const savedFile = { name: '', text: '' };

	const scan = (command: string) => {
		const [, start, stop, points] = command.split(/\s+/);
		const startHz = Number(start);
		const stopHz = Number(stop);
		const count = Number(points);
		const span = stopHz - startHz;
		const lines = [`${command}\r\n`];
		for (let index = 0; index < count; index += 1) {
			const frequency = Math.round(startHz + (span * index) / Math.max(1, count - 1));
			let re = 0.35 + Math.sin(index / 9) * 0.08;
			let im = 0.12;
			if (standard.value === 'open') {
				re = 1;
				im = 0.01;
			} else if (standard.value === 'short') {
				re = -1;
				im = 0.01;
			} else if (standard.value === 'load') {
				re = 0.02;
				im = 0;
			}
			lines.push(`${frequency} ${re.toFixed(9)} ${im.toFixed(9)}\r\n`);
		}
		lines.push('ch> ');
		return lines.join('');
	};

	const port = {
		readable: new ReadableStream<Uint8Array>({
			start(next) {
				controller = next;
			}
		}),
		writable: new WritableStream<Uint8Array>({
			write(chunk) {
				const command = new TextDecoder().decode(chunk).replace(/\r$/, '');
				writes.push(command);
				let response = '';
				if (command === 'info') {
					response = 'info\r\nBoard: NanoVNA-H\r\nVersion: 1.2.50 [p:101, IF:12k]\r\nch> ';
				} else if (command === 'cal off') {
					response = 'cal off\r\nch> ';
				} else if (command.startsWith('scan ')) {
					response = scan(command);
				}
				if (response) {
					setTimeout(() => controller?.enqueue(encoder.encode(response)), 0);
				}
			}
		}),
		getInfo: () => ({ usbVendorId: 0x0483, usbProductId: 0x5740 }),
		open: () => Promise.resolve(),
		close: () => Promise.resolve()
	};

	Object.defineProperty(navigator, 'serial', {
		configurable: true,
		value: { requestPort: () => Promise.resolve(port) }
	});
	(window as unknown as { __vna: unknown }).__vna = {
		writes,
		standard,
		savedFile
	};
	(window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = () =>
		Promise.resolve({
			name: 'test.s1p',
			createWritable: () =>
				Promise.resolve({
					write: (chunk: BufferSource) => {
						const bytes =
							chunk instanceof ArrayBuffer
								? new Uint8Array(chunk)
								: new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
						savedFile.text += new TextDecoder().decode(bytes);
						return Promise.resolve();
					},
					close: () => Promise.resolve()
				})
		});
}

async function openSpectrumVna(page: Page) {
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('Spectrum VNA');
	const tile = page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^Spectrum VNA$/ }) });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();
	return page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum VNA' }) })
		.frameLocator('iframe');
}

test('Spectrum VNA connects, sweeps, calibrates, and exports Touchstone', async ({ page }) => {
	await page.addInitScript(mockSerial);
	await enterAsFree(page, 'VNA Pilot');
	const app = await openSpectrumVna(page);
	await expect(app.getByRole('heading', { name: 'Antenna analyzer' })).toBeVisible({
		timeout: 15000
	});
	await expect(app.locator('#vna-connect')).toBeEnabled();

	await app.locator('#vna-connect').click();
	await expect(page.locator('.serial-prompt')).toBeVisible();
	await page.locator('.serial-prompt button', { hasText: /allow/i }).click();
	await expect(app.locator('#vna-status')).toContainText(/connected|sweeping/, { timeout: 15000 });
	await expect(app.locator('#vna-model')).toContainText('NanoVNA-H');
	await expect(app.locator('#vna-swr')).not.toHaveText('—', { timeout: 15000 });

	await app.locator('#vna-calibrate').click();
	await expect(app.locator('#vna-cal-panel')).toBeVisible();
	for (const standard of ['open', 'short', 'load']) {
		await page.evaluate((value) => {
			(window as unknown as { __vna: { standard: { value: string } } }).__vna.standard.value =
				value;
		}, standard);
		await app.locator(`.cal-step[data-standard="${standard}"] .cal-capture`).click();
		await expect(app.locator(`.cal-step[data-standard="${standard}"] .cal-state`)).toContainText(
			'101 points',
			{ timeout: 15000 }
		);
	}
	await app.locator('#vna-cal-apply').click();
	await expect(app.locator('#vna-cal-status')).toContainText('Calibration loaded');
	await expect(app.locator('#vna-cal-panel')).toBeHidden();

	await app.locator('#vna-export').click();
	await expect(page.locator('.file-prompt')).toBeVisible();
	await page.locator('.file-prompt button', { hasText: /choose location/i }).click();
	await expect
		.poll(
			() =>
				page.evaluate(
					() =>
						(window as unknown as { __vna: { savedFile: { text: string } } }).__vna.savedFile.text
				),
			{ timeout: 15000 }
		)
		.toContain('# HZ S RI R 50');
	const saved = await page.evaluate(
		() => (window as unknown as { __vna: { savedFile: { text: string } } }).__vna.savedFile.text
	);
	expect(saved.split('\n').length).toBeGreaterThan(100);
	const writes = await page.evaluate(
		() => (window as unknown as { __vna: { writes: string[] } }).__vna.writes
	);
	expect(writes).toContain('info');
	expect(writes).toContain('cal off');
});
