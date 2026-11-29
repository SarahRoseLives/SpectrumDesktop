/*
 * Browser HackRF driver adapted for ForgeDesktop from hackrf.js.
 * Original: Copyright 2020 Alba Mendez.
 * Licensed under the MIT License.
 * https://github.com/mildsunrise/hackrf.js
 *
 * Modified for ForgeDesktop: ESM/TypeScript, WebUSB transport, typed buffers,
 * diagnostic metadata, and explicit RX/test cleanup. Retain this notice.
 */

import type { UsbDeviceLike } from './rtl-sdr';

export interface HackrfInfo {
	name: string;
	vendorId: number;
	productId: number;
	manufacturer: string;
	serialNumber: string;
	usbVersion: string;
	boardId: number;
	boardName: string;
	firmware: string;
	apiVersion: string;
	partId: string;
}

export interface HackrfTestResult {
	bytes: number;
	samples: number;
	durationMs: number;
	minI: number;
	maxI: number;
	minQ: number;
	maxQ: number;
	meanI: number;
	meanQ: number;
	nonZero: number;
	actualFrequency: number;
	actualSampleRate: number;
}

interface UsbTransferResultLike {
	status: 'ok' | 'stall' | 'babble';
	data?: DataView;
}

const HACKRF_VID = 0x1d50;
const HACKRF_ONE_PID = 0x6089;
const HACKRF_FILTERS = [
	{ vendorId: HACKRF_VID, productId: HACKRF_ONE_PID },
	{ vendorId: HACKRF_VID, productId: 0x604b },
	{ vendorId: HACKRF_VID, productId: 0xcc15 }
];

const BOARD_NAMES: Record<number, string> = {
	0: 'Jellybean',
	1: 'Jawbreaker',
	2: 'HackRF One',
	3: 'rad1o'
};

const VENDOR = {
	SET_TRANSCEIVER_MODE: 1,
	SAMPLE_RATE_SET: 6,
	BASEBAND_FILTER_BANDWIDTH_SET: 7,
	BOARD_ID_READ: 14,
	VERSION_STRING_READ: 15,
	SET_FREQ: 16,
	AMP_ENABLE: 17,
	BOARD_PARTID_SERIALNO_READ: 18,
	SET_LNA_GAIN: 19,
	SET_VGA_GAIN: 20,
	ANTENNA_ENABLE: 23
} as const;

const TRANSCEIVER = { OFF: 0, RECEIVE: 1, TRANSMIT: 2 } as const;
const FILTER_BW = [
	1750000, 2500000, 3500000, 5000000, 5500000, 6000000, 7000000, 8000000, 9000000, 10000000,
	12000000, 14000000, 15000000, 20000000, 24000000, 28000000
];

interface HackrfUsbDevice extends UsbDeviceLike {
	deviceVersionMajor?: number;
	deviceVersionMinor?: number;
	deviceVersionSubminor?: number;
}

function usbManager(): {
	requestDevice(options: {
		filters: Array<{ vendorId: number; productId: number }>;
	}): Promise<UsbDeviceLike>;
} | null {
	const manager = (
		navigator as Navigator & {
			usb?: {
				requestDevice(options: {
					filters: Array<{ vendorId: number; productId: number }>;
				}): Promise<UsbDeviceLike>;
			};
		}
	).usb;
	return manager ?? null;
}

export function webUsbSupported(): boolean {
	return usbManager() !== null;
}

export async function requestHackrfDevice(): Promise<UsbDeviceLike> {
	const manager = usbManager();
	if (!manager) throw new Error('WebUSB is not available in this browser.');
	return manager.requestDevice({ filters: HACKRF_FILTERS });
}

export function describeHackrf(
	device: UsbDeviceLike
): Omit<HackrfInfo, 'boardId' | 'boardName' | 'firmware' | 'apiVersion' | 'partId'> {
	const usb = device as HackrfUsbDevice;
	const usbVersion = [usb.deviceVersionMajor, usb.deviceVersionMinor, usb.deviceVersionSubminor]
		.filter((part): part is number => part !== undefined)
		.join('.');
	return {
		name: device.productName || 'HackRF',
		vendorId: device.vendorId,
		productId: device.productId,
		manufacturer: device.manufacturerName || 'unknown',
		serialNumber: device.serialNumber || 'none',
		usbVersion: usbVersion || 'unknown'
	};
}

class HackrfConnection {
	private readonly device: HackrfUsbDevice;

	constructor(device: UsbDeviceLike) {
		this.device = device;
	}

	async controlIn(
		request: number,
		value: number,
		index: number,
		length: number
	): Promise<DataView> {
		const result = await this.device.controlTransferIn(
			{
				requestType: 'vendor',
				recipient: 'device',
				direction: 'in',
				request,
				value,
				index,
				length
			},
			length
		);
		if (result.status !== 'ok' || !result.data) {
			throw new Error(`HackRF control read failed (request ${request}, status ${result.status})`);
		}
		return result.data;
	}

	async controlOut(
		request: number,
		value: number,
		index: number,
		data?: ArrayBuffer
	): Promise<void> {
		const result = await this.device.controlTransferOut(
			{
				requestType: 'vendor',
				recipient: 'device',
				direction: 'out',
				request,
				value,
				index,
				length: data?.byteLength ?? 0
			},
			data
		);
		if (result.status !== 'ok') {
			throw new Error(`HackRF control write failed (request ${request}, status ${result.status})`);
		}
	}

	async bulkIn(length: number): Promise<DataView> {
		const result: UsbTransferResultLike = await this.device.transferIn(1, length);
		if (result.status !== 'ok' || !result.data) {
			throw new Error(`HackRF bulk read failed (status ${result.status})`);
		}
		return result.data;
	}

	async bulkOut(data: ArrayBuffer): Promise<void> {
		const result = await this.device.transferOut(2, data);
		if (result.status !== 'ok') {
			throw new Error(`HackRF bulk write failed (status ${result.status})`);
		}
	}

	async open() {
		await this.device.open();
		await this.device.selectConfiguration(1);
		await this.device.claimInterface(0);
	}

	async close() {
		await this.device.releaseInterface(0).catch(() => undefined);
		await this.device.close().catch(() => undefined);
	}

	async setTransceiverMode(mode: number) {
		await this.controlOut(VENDOR.SET_TRANSCEIVER_MODE, mode, 0);
	}

	async setSampleRate(hz: number): Promise<number> {
		const divider = chooseDivider(hz);
		const actual = Math.round(hz * divider);
		const data = new ArrayBuffer(8);
		const view = new DataView(data);
		view.setUint32(0, actual, true);
		view.setUint32(4, divider, true);
		await this.controlOut(VENDOR.SAMPLE_RATE_SET, 0, 0, data);
		return actual / divider;
	}

	async setBasebandFilter(hz: number) {
		const bandwidth = nextFilter(hz);
		await this.controlOut(
			VENDOR.BASEBAND_FILTER_BANDWIDTH_SET,
			bandwidth & 0xffff,
			bandwidth >>> 16
		);
	}

	async setFrequency(hz: number) {
		const oneMHz = 1000 * 1000;
		const data = new ArrayBuffer(8);
		const view = new DataView(data);
		view.setUint32(0, Math.floor(hz / oneMHz), true);
		view.setUint32(4, Math.floor(hz % oneMHz), true);
		await this.controlOut(VENDOR.SET_FREQ, 0, 0, data);
	}

	async setLnaGain(db: number) {
		const result = await this.controlIn(VENDOR.SET_LNA_GAIN, 0, db, 1);
		if (result.byteLength < 1 || !result.getUint8(0))
			throw new Error(`HackRF rejected LNA gain ${db}dB`);
	}

	async setVgaGain(db: number) {
		const result = await this.controlIn(VENDOR.SET_VGA_GAIN, 0, db, 1);
		if (result.byteLength < 1 || !result.getUint8(0))
			throw new Error(`HackRF rejected VGA gain ${db}dB`);
	}

	async setAmpEnabled(enabled: boolean) {
		await this.controlOut(VENDOR.AMP_ENABLE, enabled ? 1 : 0, 0);
	}

	async setAntennaEnabled(enabled: boolean) {
		await this.controlOut(VENDOR.ANTENNA_ENABLE, enabled ? 1 : 0, 0);
	}

	async getVersionString(): Promise<string> {
		const data = await this.controlIn(VENDOR.VERSION_STRING_READ, 0, 0, 255);
		const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
		const end = bytes.indexOf(0);
		return new TextDecoder().decode(bytes.subarray(0, end < 0 ? bytes.length : end)).trim();
	}

	async getBoardId(): Promise<number> {
		const data = await this.controlIn(VENDOR.BOARD_ID_READ, 0, 0, 1);
		return data.byteLength ? data.getUint8(0) : 0;
	}

	async getPartId(): Promise<string> {
		const data = await this.controlIn(VENDOR.BOARD_PARTID_SERIALNO_READ, 0, 0, 24);
		if (data.byteLength < 8) return 'unknown';
		const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
		return `0x${view.getUint32(0, true).toString(16).padStart(8, '0')} 0x${view.getUint32(4, true).toString(16).padStart(8, '0')}`;
	}

	get apiVersion(): string {
		const major = this.device.deviceVersionMajor ?? 0;
		const minor = this.device.deviceVersionMinor ?? 0;
		return `0x${((major << 8) | minor).toString(16).padStart(4, '0')}`;
	}

	async readSamples(length: number): Promise<ArrayBuffer> {
		const data = await this.bulkIn(length);
		return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice().buffer;
	}
}

export class HackrfDevice {
	readonly device: UsbDeviceLike;
	readonly info: HackrfInfo;
	private connection: HackrfConnection;
	private opened = false;
	private receiving = false;
	private transmitting = false;
	private pendingTune: number | null = null;
	private tuneRunning = false;
	private tuneIdle: Promise<void> | null = null;

	private constructor(device: UsbDeviceLike, info: HackrfInfo) {
		this.device = device;
		this.info = info;
		this.connection = new HackrfConnection(device);
	}

	static async open(device: UsbDeviceLike): Promise<HackrfDevice> {
		const connection = new HackrfConnection(device);
		await connection.open();
		try {
			const base = describeHackrf(device);
			const boardId = await connection.getBoardId();
			const info: HackrfInfo = {
				...base,
				boardId,
				boardName: BOARD_NAMES[boardId] ?? `Board ${boardId}`,
				firmware: await connection.getVersionString(),
				apiVersion: connection.apiVersion,
				partId: await connection.getPartId()
			};
			const instance = new HackrfDevice(device, info);
			instance.connection = connection;
			instance.opened = true;
			return instance;
		} catch (error) {
			await connection.close();
			throw error;
		}
	}

	async runTest(options: {
		frequencyHz: number;
		sampleRateHz: number;
		durationMs: number;
		lnaGain: number;
		vgaGain: number;
		amp: boolean;
		antenna: boolean;
		onProgress?: (progress: string) => void;
	}): Promise<HackrfTestResult> {
		if (!this.opened) throw new Error('HackRF is not open');
		await this.connection.setSampleRate(options.sampleRateHz);
		await this.connection.setBasebandFilter(options.sampleRateHz);
		await this.connection.setFrequency(options.frequencyHz);
		await this.connection.setLnaGain(options.lnaGain);
		await this.connection.setVgaGain(options.vgaGain);
		await this.connection.setAmpEnabled(options.amp);
		await this.connection.setAntennaEnabled(options.antenna);
		await this.connection.setTransceiverMode(TRANSCEIVER.RECEIVE);
		const started = performance.now();
		let bytes = 0;
		let minI = 127;
		let maxI = -128;
		let minQ = 127;
		let maxQ = -128;
		let sumI = 0;
		let sumQ = 0;
		let nonZero = 0;
		const blockSize = 262144;
		let blocks = 0;
		try {
			while (performance.now() - started < options.durationMs) {
				options.onProgress?.(`reading block ${blocks + 1}`);
				const buffer = await withTimeout(this.connection.readSamples(blockSize), 5000);
				const data = new Int8Array(buffer);
				bytes += data.byteLength;
				blocks += 1;
				for (let offset = 0; offset + 1 < data.length; offset += 2) {
					const i = data[offset];
					const q = data[offset + 1];
					if (i < minI) minI = i;
					if (i > maxI) maxI = i;
					if (q < minQ) minQ = q;
					if (q > maxQ) maxQ = q;
					sumI += i;
					sumQ += q;
					if (i !== 0 || q !== 0) nonZero += 1;
				}
			}
		} finally {
			await this.connection.setTransceiverMode(TRANSCEIVER.OFF).catch(() => undefined);
		}
		const durationMs = performance.now() - started;
		const samples = bytes / 2;
		return {
			bytes,
			samples,
			durationMs,
			minI,
			maxI,
			minQ,
			maxQ,
			meanI: samples > 0 ? sumI / samples : 0,
			meanQ: samples > 0 ? sumQ / samples : 0,
			nonZero,
			actualFrequency: options.frequencyHz,
			actualSampleRate: options.sampleRateHz
		};
	}

	async configure(options: {
		frequencyHz: number;
		sampleRateHz: number;
		lnaGain: number;
		vgaGain: number;
		amp: boolean;
		antenna: boolean;
	}) {
		if (!this.opened) throw new Error('HackRF is not open');
		await this.connection.setSampleRate(options.sampleRateHz);
		await this.connection.setBasebandFilter(options.sampleRateHz);
		await this.connection.setFrequency(options.frequencyHz);
		await this.connection.setLnaGain(options.lnaGain);
		await this.connection.setVgaGain(options.vgaGain);
		await this.connection.setAmpEnabled(options.amp);
		await this.connection.setAntennaEnabled(options.antenna);
	}

	async tune(frequencyHz: number) {
		if (!this.opened) throw new Error('HackRF is not open');
		this.pendingTune = frequencyHz;
		if (this.tuneRunning) {
			await this.tuneIdle;
			return;
		}
		this.tuneRunning = true;
		let resolveIdle: () => void = () => undefined;
		this.tuneIdle = new Promise<void>((resolve) => {
			resolveIdle = resolve;
		});
		try {
			while (this.pendingTune !== null) {
				const target = this.pendingTune;
				this.pendingTune = null;
				await this.connection.setFrequency(target);
			}
		} finally {
			this.tuneRunning = false;
			this.pendingTune = null;
			this.tuneIdle = null;
			resolveIdle();
		}
	}

	async startReceive(
		onBlock: (data: Int8Array) => void,
		options: {
			frequencyHz: number;
			sampleRateHz: number;
			lnaGain: number;
			vgaGain: number;
			amp: boolean;
			antenna: boolean;
			blockBytes?: number;
		}
	) {
		await this.configure(options);
		this.receiving = true;
		await this.connection.setTransceiverMode(TRANSCEIVER.RECEIVE);
		const blockBytes = options.blockBytes ?? 262144;
		const transferCount = 16;
		const pending = new Map<number, Promise<ArrayBuffer>>();
		let nextTransferId = 1;
		let nextDeliverId = 1;
		const submit = () => {
			const id = nextTransferId++;
			pending.set(id, this.connection.readSamples(blockBytes));
		};
		for (let index = 0; index < transferCount; index += 1) submit();
		try {
			while (this.receiving) {
				const promise = pending.get(nextDeliverId);
				if (!promise) break;
				const buffer = await withTimeout(promise, 5000);
				pending.delete(nextDeliverId);
				nextDeliverId += 1;
				if (!this.receiving) break;
				onBlock(new Int8Array(buffer));
				submit();
			}
		} catch (error) {
			if (this.receiving) throw error;
		} finally {
			this.receiving = false;
			await this.connection.setTransceiverMode(TRANSCEIVER.OFF).catch(() => undefined);
			await Promise.allSettled([...pending.values()]);
		}
	}

	async stopReceive() {
		this.receiving = false;
		await this.connection.setTransceiverMode(TRANSCEIVER.OFF).catch(() => undefined);
	}

	async startTransmit(options: {
		frequencyHz: number;
		sampleRateHz: number;
		vgaGain?: number;
		amp?: boolean;
		antenna?: boolean;
		basebandFilterHz?: number;
	}): Promise<number> {
		if (!this.opened) throw new Error('HackRF is not open');
		if (this.receiving) throw new Error('HackRF is already receiving');
		if (this.transmitting) throw new Error('HackRF is already transmitting');
		const actualRate = await this.connection.setSampleRate(options.sampleRateHz);
		await this.connection.setBasebandFilter(options.basebandFilterHz ?? options.sampleRateHz);
		await this.connection.setFrequency(options.frequencyHz);
		await this.connection.setVgaGain(Math.max(0, Math.min(47, Math.round(options.vgaGain ?? 20))));
		await this.connection.setAmpEnabled(options.amp === true);
		await this.connection.setAntennaEnabled(options.antenna === true);
		await this.connection.setTransceiverMode(TRANSCEIVER.TRANSMIT);
		this.transmitting = true;
		return actualRate;
	}

	async writeTransmit(data: ArrayBuffer): Promise<void> {
		if (!this.transmitting) throw new Error('HackRF is not transmitting');
		await this.connection.bulkOut(data);
	}

	async stopTransmit() {
		if (!this.transmitting) return;
		this.transmitting = false;
		await this.connection.setTransceiverMode(TRANSCEIVER.OFF).catch(() => undefined);
	}

	async close() {
		if (!this.opened) return;
		this.receiving = false;
		this.transmitting = false;
		await this.connection.setTransceiverMode(TRANSCEIVER.OFF).catch(() => undefined);
		await this.connection.close();
		this.opened = false;
	}
}

function nextFilter(hz: number): number {
	for (const bw of FILTER_BW) if (bw >= hz) return bw;
	return FILTER_BW[FILTER_BW.length - 1];
}

function chooseDivider(hz: number): number {
	const bits = new BigUint64Array(Float64Array.of(hz).buffer)[0];
	const exponent = Number(bits >> 52n) - 1023;
	const fraction = 1 + hz - Math.floor(hz);
	const fractionBits = new BigUint64Array(Float64Array.of(fraction).buffer)[0] & ((1n << 52n) - 1n);
	for (let divider = 1; divider <= 31; divider += 1) {
		const product = BigInt(divider) * fractionBits;
		const rounded = (product + (1n << 51n)) & ~((1n << 52n) - 1n);
		const error = product > rounded ? product - rounded : rounded - product;
		if (Number(error) < 2 ** (exponent + 4)) return divider;
	}
	return 1;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<T>((_, reject) => {
				timer = setTimeout(() => reject(new Error(`USB read timed out after ${ms}ms`)), ms);
			})
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}
