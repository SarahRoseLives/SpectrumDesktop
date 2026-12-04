import { expect, test } from './test';
import { enterAsFree } from './free-account';

const POCSAG_SYNC = 0x7cd215d8;
const POCSAG_IDLE = 0x7a89c197;
const POCSAG_POLY = 0x769;

function parity32(value: number) {
	let parity = 0;
	let v = value >>> 0;
	while (v) {
		parity ^= v & 1;
		v >>>= 1;
	}
	return parity;
}

function encodeCodeword(data21: number) {
	const body = (data21 << 10) >>> 0;
	let remainder = body;
	for (let bit = 30; bit >= 10; bit -= 1) {
		if ((remainder >>> bit) & 1) remainder ^= POCSAG_POLY << (bit - 10);
	}
	let codeword = ((data21 << 11) | ((remainder & 0x3ff) << 1)) >>> 0;
	if (parity32(codeword)) codeword |= 1;
	return codeword >>> 0;
}

function pocsagBits(address: number, numeric: string) {
	const bits: number[] = [];
	const pushWord = (word: number) => {
		for (let bit = 31; bit >= 0; bit -= 1) bits.push((word >>> bit) & 1);
	};
	for (let bit = 0; bit < 576; bit += 1) bits.push(bit % 2);
	pushWord(POCSAG_SYNC);
	const addressBits = Math.floor(address / 8);
	pushWord(encodeCodeword((addressBits << 2) | 0));
	let data = 0;
	for (const character of numeric) {
		data = (data << 4) | '0123456789*U -)('.indexOf(character);
	}
	pushWord(encodeCodeword((1 << 20) | (data & 0xfffff)));
	pushWord(POCSAG_IDLE);
	for (let bit = 0; bit < 160; bit += 1) bits.push(bit % 2);
	const repeated: number[] = [];
	for (let run = 0; run < 5; run += 1) repeated.push(...bits);
	return repeated;
}

function pocsagIqWav(address = 123456, numeric = '12345') {
	const sampleRate = 1024000;
	const baud = 1200;
	const deviation = 4500;
	const bits = pocsagBits(address, numeric);
	const samples = Math.ceil((bits.length * sampleRate) / baud) + 2400;
	const dataBytes = samples * 4;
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
	let phase = 0;
	let bit = 0;
	for (let i = 0; i < samples; i += 1) {
		while (bit < bits.length - 1 && i >= Math.floor(((bit + 1) * sampleRate) / baud)) bit += 1;
		const frequency = bits[bit] ? deviation : -deviation;
		phase += (2 * Math.PI * frequency) / sampleRate;
		buffer.writeInt16LE(Math.round(Math.cos(phase) * 16000), 44 + i * 4);
		buffer.writeInt16LE(Math.round(Math.sin(phase) * 16000), 46 + i * 4);
	}
	return buffer;
}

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

test('IQBus publishes a VFO and POCSAG decodes synthetic IQ', async ({ page }) => {
	await enterAsFree(page, 'IQ Bus Pilot');
	const sdr = await openCatalogApp(page, 'Spectrum SDR');
	await expect(sdr.locator('#sdr-kind')).toBeVisible({ timeout: 15000 });
	await sdr.locator('#sdr-kind').selectOption('iq');
	const chooserPromise = page.waitForEvent('filechooser');
	await sdr.locator('#iq-open').click();
	const chooser = await chooserPromise;
	await chooser.setFiles({
		name: 'pocsag-12345.wav',
		mimeType: 'audio/wav',
		buffer: pocsagIqWav()
	});
	await expect(sdr.locator('#iq-file-name')).toHaveText('pocsag-12345.wav');

	await expect(sdr.locator('#iqbus-section')).toBeVisible();
	await sdr.locator('#iqbus-toggle').click();
	await expect(sdr.locator('#iqbus-state')).toContainText(/live|publishing/, { timeout: 15000 });
	await expect(sdr.locator('#iqbus-state')).toHaveText('live', { timeout: 15000 });

	const pocsag = await openCatalogApp(page, 'POCSAG');
	await expect(pocsag.locator('#channel')).toBeVisible({ timeout: 15000 });
	await expect(pocsag.locator('#channel option')).toContainText('100.000000', { timeout: 15000 });
	await pocsag.locator('#toggle').click();
	await expect(pocsag.locator('#decoder-state')).toContainText('decoding', { timeout: 15000 });
	await sdr.locator('#iq-play').click();
	await expect(pocsag.locator('.message').first()).toContainText('12345', { timeout: 20000 });
	await expect(pocsag.locator('.message').first()).toContainText('123456');
	await expect(pocsag.locator('#empty')).toBeHidden();

	const viewer = await openCatalogApp(page, 'Event Viewer');
	await expect(viewer.locator('#viewer-status')).toContainText('ready', { timeout: 15000 });
	await expect(viewer.locator('#event-list')).toContainText('123456', { timeout: 15000 });
	await expect(viewer.locator('#source-list')).toContainText('POCSAG');
});
