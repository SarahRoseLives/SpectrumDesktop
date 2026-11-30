import { expect, test } from './test';
import { enterAsFree } from './free-account';
import {
	KissDecoder,
	addressControlType,
	encodeAx25Frame,
	encodeIFrameControl,
	encodeKissFrame,
	encodeSFrameControl,
	encodeUFrameControl,
	parseAx25,
	type KissFrame
} from '../src/lib/tnc/kiss';

function decodeKiss(bytes: number[]) {
	const frames: KissFrame[] = [];
	new KissDecoder((frame) => frames.push(frame)).push(Uint8Array.from(bytes));
	return frames[0];
}

test('KissConsole sends and receives AX.25 UI frames over a serial KISS TNC', async ({ page }) => {
	await page.addInitScript(() => {
		let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
		const writes: number[][] = [];
		const port = {
			readable: new ReadableStream<Uint8Array>({
				start(next) {
					controller = next;
					(window as unknown as { __kissPush: (bytes: number[]) => void }).__kissPush = (
						bytes: number[]
					) => controller?.enqueue(Uint8Array.from(bytes));
				}
			}),
			writable: new WritableStream<Uint8Array>({
				write(chunk) {
					writes.push([...chunk]);
				}
			}),
			getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 0x5678 }),
			open: () => Promise.resolve(),
			close: () => Promise.resolve()
		};
		Object.defineProperty(navigator, 'serial', {
			configurable: true,
			value: { requestPort: () => Promise.resolve(port) }
		});
		(window as unknown as { __kissWrites: number[][] }).__kissWrites = writes;
	});

	await enterAsFree(page);
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('kiss');
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^KissConsole$/ }) })
		.click();

	const app = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'KissConsole' }) })
		.frameLocator('iframe');
	await expect(app.locator('h2')).toContainText('AX.25 over KISS');
	await expect(app.locator('#kiss-connect')).toBeEnabled();
	await expect(app.locator('#kiss-session-compose')).toBeHidden();
	await app.locator('#kiss-connect').click();
	await expect(page.locator('.tnc-prompt')).toBeVisible();
	await page.locator('.tnc-prompt button', { hasText: /allow/i }).click();
	await expect(app.locator('#kiss-status')).toContainText('connected', { timeout: 15000 });

	await app.locator('#kiss-destination').fill('N0CALL-2');
	await app.locator('#kiss-payload').fill('hello over kiss');
	await app.locator('#kiss-send').click();
	await expect(app.locator('.entry.tx')).toContainText('hello over kiss');
	const writes = await page.evaluate(
		() => (window as unknown as { __kissWrites: number[][] }).__kissWrites
	);
	expect(writes).toHaveLength(1);
	expect(writes[0][0]).toBe(0xc0);
	expect(writes[0][writes[0].length - 1]).toBe(0xc0);

	await page.evaluate(
		(bytes) => (window as unknown as { __kissPush: (bytes: number[]) => void }).__kissPush(bytes),
		writes[0]
	);
	await expect(app.locator('.entry.rx')).toContainText('N0CALL-1 → N0CALL-2: hello over kiss', {
		timeout: 15000
	});
	await app.locator('#kiss-disconnect').click();
	await expect(app.locator('#kiss-status')).toContainText('idle');
});

test('KissConsole sends and receives AX.25 UI frames over a Bluetooth LE KISS TNC', async ({
	page
}) => {
	await page.addInitScript(() => {
		const writes: number[][] = [];
		let notify: ((event: Event) => void) | null = null;
		const rx = {
			value: null as DataView | null,
			startNotifications: () => Promise.resolve(rx),
			stopNotifications: () => Promise.resolve(rx),
			addEventListener: (type: string, listener: (event: Event) => void) => {
				if (type === 'characteristicvaluechanged') notify = listener;
			},
			removeEventListener: () => undefined
		};
		const tx = {
			writeValueWithoutResponse: (data: BufferSource) => {
				const bytes =
					data instanceof ArrayBuffer
						? new Uint8Array(data)
						: new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
				writes.push([...bytes]);
				return Promise.resolve();
			}
		};
		const service = {
			getCharacteristic: (uuid: string) =>
				Promise.resolve(uuid === '6e400003-b5a3-f393-e0a9-e50e24dcca9e' ? rx : tx)
		};
		const server = {
			connected: false,
			connect: () => {
				server.connected = true;
				return Promise.resolve(server);
			},
			disconnect: () => {
				server.connected = false;
			},
			getPrimaryService: () => Promise.resolve(service)
		};
		const device = { id: 'ble-test', name: 'BLE TNC', gatt: server };
		Object.defineProperty(navigator, 'bluetooth', {
			configurable: true,
			value: { requestDevice: () => Promise.resolve(device) }
		});
		(window as unknown as { __bleWrites: number[][] }).__bleWrites = writes;
		(window as unknown as { __blePush: (bytes: number[]) => void }).__blePush = (bytes) => {
			rx.value = new DataView(Uint8Array.from(bytes).buffer);
			notify?.({ target: rx } as unknown as Event);
		};
	});

	await enterAsFree(page);
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('kiss');
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^KissConsole$/ }) })
		.click();

	const app = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'KissConsole' }) })
		.frameLocator('iframe');
	await app.locator('.transport-toggle button', { hasText: 'bluetooth LE' }).click();
	await app.locator('#kiss-connect').click();
	await expect(page.locator('.tnc-prompt')).toBeVisible();
	await page.locator('.tnc-prompt button', { hasText: /allow/i }).click();
	await expect(app.locator('#kiss-status')).toContainText('connected', { timeout: 15000 });

	await app.locator('#kiss-destination').fill('N0CALL-2');
	await app.locator('#kiss-payload').fill('hello over ble');
	await app.locator('#kiss-send').click();
	await expect(app.locator('.entry.tx')).toContainText('hello over ble');
	const writes = await page.evaluate(
		() => (window as unknown as { __bleWrites: number[][] }).__bleWrites
	);
	expect(writes).toHaveLength(1);
	await page.evaluate(
		(bytes) => (window as unknown as { __blePush: (bytes: number[]) => void }).__blePush(bytes),
		writes[0]
	);
	await expect(app.locator('.entry.rx')).toContainText('N0CALL-1 → N0CALL-2: hello over ble', {
		timeout: 15000
	});
});

test('KissConsole establishes a connected AX.25 session and exchanges I frames', async ({
	page
}) => {
	await page.addInitScript(() => {
		let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
		const writes: number[][] = [];
		const port = {
			readable: new ReadableStream<Uint8Array>({
				start(next) {
					controller = next;
					(window as unknown as { __kissPush: (bytes: number[]) => void }).__kissPush = (
						bytes: number[]
					) => controller?.enqueue(Uint8Array.from(bytes));
				}
			}),
			writable: new WritableStream<Uint8Array>({
				write(chunk) {
					writes.push([...chunk]);
				}
			}),
			getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 0x5678 }),
			open: () => Promise.resolve(),
			close: () => Promise.resolve()
		};
		Object.defineProperty(navigator, 'serial', {
			configurable: true,
			value: { requestPort: () => Promise.resolve(port) }
		});
		(window as unknown as { __kissWrites: number[][] }).__kissWrites = writes;
	});

	await enterAsFree(page);
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('kiss');
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^KissConsole$/ }) })
		.click();

	const app = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'KissConsole' }) })
		.frameLocator('iframe');
	await app.locator('#kiss-connect').click();
	await expect(page.locator('.tnc-prompt')).toBeVisible();
	await page.locator('.tnc-prompt button', { hasText: /allow/i }).click();
	await expect(app.locator('#kiss-status')).toContainText('connected', { timeout: 15000 });

	await app.locator('#kiss-mode-session').click();
	await expect(app.locator('#kiss-ui-compose')).toBeHidden();
	await expect(app.locator('#kiss-session-compose')).toBeVisible();
	await app.locator('#kiss-session-destination').fill('N0CALL-2');
	await app.locator('#kiss-session-connect').click();
	await expect(app.locator('#kiss-session-state')).toContainText('connecting');

	let writes = await page.evaluate(
		() => (window as unknown as { __kissWrites: number[][] }).__kissWrites
	);
	const sabm = parseAx25(decodeKiss(writes[0]).data);
	expect(sabm && addressControlType(sabm.control)).toBe('SABM');

	await page.evaluate(
		(bytes) => (window as unknown as { __kissPush: (bytes: number[]) => void }).__kissPush(bytes),
		[
			...encodeKissFrame(
				0,
				encodeAx25Frame({
					source: 'N0CALL-2',
					destination: 'N0CALL-1',
					control: encodeUFrameControl('UA', true)
				})
			)
		]
	);
	await expect(app.locator('#kiss-session-state')).toContainText('connected');

	await app.locator('#kiss-session-input').fill('session hello');
	await app.locator('#kiss-session-send').click();
	await expect
		.poll(() =>
			page.evaluate(() => (window as unknown as { __kissWrites: number[][] }).__kissWrites.length)
		)
		.toBe(2);
	writes = await page.evaluate(
		() => (window as unknown as { __kissWrites: number[][] }).__kissWrites
	);
	expect(writes).toHaveLength(2);
	const iFrame = parseAx25(decodeKiss(writes[1]).data);
	expect(iFrame && addressControlType(iFrame.control)).toBe('I');
	expect(new TextDecoder().decode(iFrame?.info)).toBe('session hello');

	await page.evaluate(
		(bytes) => (window as unknown as { __kissPush: (bytes: number[]) => void }).__kissPush(bytes),
		[
			...encodeKissFrame(
				0,
				encodeAx25Frame({
					source: 'N0CALL-2',
					destination: 'N0CALL-1',
					control: encodeSFrameControl('RR', 1)
				})
			)
		]
	);
	await page.evaluate(
		(bytes) => (window as unknown as { __kissPush: (bytes: number[]) => void }).__kissPush(bytes),
		[
			...encodeKissFrame(
				0,
				encodeAx25Frame({
					source: 'N0CALL-2',
					destination: 'N0CALL-1',
					control: encodeIFrameControl(0, 1),
					info: 'remote hello'
				})
			)
		]
	);
	await expect(app.locator('.entry.rx').filter({ hasText: 'remote hello' })).toBeVisible();

	await app.locator('#kiss-session-disconnect').click();
	await expect(app.locator('#kiss-session-state')).toContainText('disconnecting');
	writes = await page.evaluate(
		() => (window as unknown as { __kissWrites: number[][] }).__kissWrites
	);
	const disc = parseAx25(decodeKiss(writes[writes.length - 1]).data);
	expect(disc && addressControlType(disc.control)).toBe('DISC');
	await page.evaluate(
		(bytes) => (window as unknown as { __kissPush: (bytes: number[]) => void }).__kissPush(bytes),
		[
			...encodeKissFrame(
				0,
				encodeAx25Frame({
					source: 'N0CALL-2',
					destination: 'N0CALL-1',
					control: encodeUFrameControl('UA', true)
				})
			)
		]
	);
	await expect(app.locator('#kiss-session-state')).toContainText('idle');
});
