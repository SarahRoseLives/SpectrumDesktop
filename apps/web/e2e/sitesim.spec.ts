import { expect, test } from './test';
import { enterAsFree } from './free-account';

async function openCatalogApp(page: Parameters<typeof enterAsFree>[0], name: string) {
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill(name);
	const tile = page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: new RegExp(`^${name}$`) }) });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();
	return page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: name }) })
		.frameLocator('iframe');
}

test('SiteSim exposes a guarded Pluto control-channel transmitter', async ({ page }) => {
	await enterAsFree(page, 'SiteSim Pilot');
	const app = await openCatalogApp(page, 'SiteSim');
	await expect(app.locator('#status')).toHaveText('idle', { timeout: 15000 });
	await expect(app.locator('#start')).toBeDisabled();
	await expect(app.locator('.warning')).toContainText(/licensed|amateur/i);
	await expect(app.locator('#arm-state')).toHaveText('disarmed');
	await app.locator('#arm').check();
	await expect(app.locator('#arm-state')).toHaveText('armed');
	await expect(app.locator('#start')).toBeEnabled({ timeout: 15000 });
	await expect(app.locator('#stop')).toBeDisabled();
	await expect(app.locator('.foot')).toContainText('TX-only');
});

test('SiteSim WASM core renders control-channel IQ without hardware', async ({ page }) => {
	await enterAsFree(page, 'SiteSim Core Pilot');
	const app = await openCatalogApp(page, 'SiteSim');
	const result = await app.locator('body').evaluate(async () => {
		const worker = new Worker('./worker.js', { type: 'module' });
		let frames = 0;
		let bytes = 0;
		let error = '';
		let resolve: (value: { frames: number; bytes: number; error: string }) => void = () =>
			undefined;
		const done = new Promise<{ frames: number; bytes: number; error: string }>((r) => {
			resolve = r;
		});
		worker.onerror = (event) => {
			error = event.message || 'worker failed';
			resolve({ frames, bytes, error });
		};
		worker.onmessage = (event) => {
			const message = (event.data ?? {}) as {
				type?: string;
				data?: ArrayBuffer;
				frames?: number;
				message?: string;
			};
			if (message.type === 'configured') {
				worker.postMessage({ type: 'start' });
			} else if (message.type === 'iq') {
				bytes += message.data?.byteLength ?? 0;
			} else if (message.type === 'state') {
				frames = Number(message.frames) || frames;
			} else if (message.type === 'error') {
				error = message.message || 'core error';
				resolve({ frames, bytes, error });
			}
			if (frames >= 2 && bytes > 0) resolve({ frames, bytes, error });
		};
		worker.postMessage({
			type: 'configure',
			config: {
				nac: 0x293,
				wacn: 0xbeef0,
				sysid: 0x123,
				rfssid: 1,
				siteid: 1,
				ccHz: 438800000,
				vcHz: 438300000,
				offsetMHz: -5,
				deviationHz: 1800,
				minimal: false,
				sampleRateHz: 3840000
			}
		});
		const value = await Promise.race([
			done,
			new Promise<{ frames: number; bytes: number; error: string }>((r) =>
				setTimeout(() => r({ frames, bytes, error: error || 'timeout' }), 8000)
			)
		]);
		worker.postMessage({ type: 'stop' });
		worker.terminate();
		return value;
	});
	expect(result.error).toBe('');
	expect(result.frames).toBeGreaterThanOrEqual(2);
	expect(result.bytes).toBeGreaterThan(0);
});
