/*
 * Browser Airspy R2 / Mini driver adapted for ForgeDesktop.
 *
 * Protocol and gain tables are derived from the BSD-3-Clause airspyone_host
 * libairspy sources and public Airspy documentation. Copyright (c) 2012-2016
 * Jared Boone, Michael Ossmann, Benjamin Vernoux, Youssef Touil, and
 * contributors. All rights reserved. See THIRD_PARTY_NOTICES.md.
 */

import type { UsbDeviceLike } from './rtl-sdr';

export type AirspyModel = 'R2' | 'Mini';

export interface AirspyInfo {
	name: string;
	vendorId: number;
	productId: number;
	manufacturer: string;
	serialNumber: string;
	usbVersion: string;
	model: AirspyModel;
	sampleRates: number[];
}

interface UsbTransferResultLike {
	status: 'ok' | 'stall' | 'babble';
	data?: DataView;
}

const AIRSPY_VID = 0x1d50;
const AIRSPY_PID = 0x60a1;
const AIRSPY_FILTERS = [{ vendorId: AIRSPY_VID, productId: AIRSPY_PID }];
const CMD = {
	RECEIVER_MODE: 1,
	SET_SAMPLERATE: 12,
	SET_FREQ: 13,
	SET_LNA_GAIN: 14,
	SET_MIXER_GAIN: 15,
	SET_VGA_GAIN: 16,
	SET_LNA_AGC: 17,
	SET_MIXER_AGC: 18,
	SET_RF_BIAS: 20,
	GPIO_WRITE: 21,
	GET_SAMPLERATES: 25,
	SET_PACKING: 26
} as const;

const GAIN_COUNT = 22;
const LINEARITY_VGA = [
	13, 12, 11, 11, 11, 11, 11, 10, 10, 10, 10, 10, 10, 10, 10, 10, 9, 8, 7, 6, 5, 4
];
const LINEARITY_MIXER = [12, 12, 11, 9, 8, 7, 6, 6, 5, 0, 0, 1, 0, 0, 2, 2, 1, 1, 1, 1, 0, 0];
const LINEARITY_LNA = [14, 14, 14, 13, 12, 10, 9, 9, 8, 9, 8, 6, 5, 3, 1, 0, 0, 0, 0, 0, 0, 0];
const SENSITIVITY_VGA = [13, 12, 11, 10, 9, 8, 7, 6, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4, 4, 4, 4];
const SENSITIVITY_MIXER = [12, 12, 12, 12, 11, 10, 10, 9, 9, 8, 7, 4, 4, 4, 3, 2, 2, 1, 0, 0, 0, 0];
const SENSITIVITY_LNA = [
	14, 14, 14, 14, 14, 14, 14, 14, 14, 13, 12, 12, 9, 9, 8, 7, 6, 5, 3, 2, 1, 0
];

function usbManager(): {
	requestDevice(options: {
		filters: Array<{ vendorId: number; productId: number }>;
	}): Promise<UsbDeviceLike>;
} | null {
	return (
		(
			navigator as Navigator & {
				usb?: {
					requestDevice(options: {
						filters: Array<{ vendorId: number; productId: number }>;
					}): Promise<UsbDeviceLike>;
				};
			}
		).usb ?? null
	);
}

export function requestAirspyDevice(): Promise<UsbDeviceLike> {
	const manager = usbManager();
	if (!manager) throw new Error('WebUSB is not available in this browser.');
	return manager.requestDevice({ filters: AIRSPY_FILTERS });
}

export function describeAirspy(device: UsbDeviceLike): Omit<AirspyInfo, 'model' | 'sampleRates'> {
	const usbVersion = [device.usbVersionMajor, device.usbVersionMinor, device.usbVersionSubminor]
		.filter((part): part is number => part !== undefined)
		.join('.');
	return {
		name: device.productName || 'Airspy',
		vendorId: device.vendorId,
		productId: device.productId,
		manufacturer: device.manufacturerName || 'Airspy',
		serialNumber: device.serialNumber || 'none',
		usbVersion: usbVersion || 'unknown'
	};
}

class AirspyConnection {
	private readonly device: UsbDeviceLike;

	constructor(device: UsbDeviceLike) {
		this.device = device;
	}

	async open() {
		await this.device.open();
		await this.device.selectConfiguration(1);
		await this.device.claimInterface(0);
		await this.device.clearHalt?.('in', 1).catch(() => undefined);
	}

	async close() {
		await this.device.releaseInterface(0).catch(() => undefined);
		await this.device.close().catch(() => undefined);
	}

	private async controlIn(request: number, value: number, index: number, length: number) {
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
			throw new Error(`Airspy control read failed (request ${request}, status ${result.status})`);
		}
		return result.data;
	}

	private async controlOut(request: number, value: number, index: number, data?: BufferSource) {
		const result = await this.device.controlTransferOut(
			{
				requestType: 'vendor',
				recipient: 'device',
				direction: 'out',
				request,
				value,
				index,
				length: data ? data.byteLength : 0
			},
			data
		);
		if (result.status !== 'ok') {
			throw new Error(`Airspy control write failed (request ${request}, status ${result.status})`);
		}
	}

	async sampleRates(): Promise<number[]> {
		const countView = await this.controlIn(CMD.GET_SAMPLERATES, 0, 0, 4);
		const count = countView.getUint32(0, true);
		if (count < 1 || count > 16) return [10_000_000, 2_500_000];
		const view = await this.controlIn(CMD.GET_SAMPLERATES, 0, count, count * 4);
		const rates: number[] = [];
		for (let i = 0; i < count; i += 1) {
			const rate = view.getUint32(i * 4, true);
			if (rate >= 1_000_000 && rate <= 20_000_000) rates.push(rate);
		}
		return rates.length ? rates : [10_000_000, 2_500_000];
	}

	async setSampleRate(rate: number, rates: number[]) {
		const index = rates.indexOf(rate);
		if (index < 0) throw new Error(`Airspy does not advertise ${rate / 1e6} MS/s`);
		await this.controlIn(CMD.SET_SAMPLERATE, 0, index, 1);
	}

	async setFrequency(hz: number) {
		const data = new Uint8Array(4);
		new DataView(data.buffer).setUint32(0, Math.round(hz), true);
		await this.controlOut(CMD.SET_FREQ, 0, 0, data);
	}

	async setGain(
		mode: 'sensitive' | 'linear' | 'free',
		value: number,
		free: { lna: number; mixer: number; vga: number } = { lna: 14, mixer: 12, vga: 13 }
	) {
		await this.controlIn(CMD.SET_MIXER_AGC, 0, 0, 1);
		await this.controlIn(CMD.SET_LNA_AGC, 0, 0, 1);
		if (mode === 'free') {
			await this.controlIn(CMD.SET_VGA_GAIN, 0, Math.max(0, Math.min(15, Math.round(free.vga))), 1);
			await this.controlIn(
				CMD.SET_MIXER_GAIN,
				0,
				Math.max(0, Math.min(15, Math.round(free.mixer))),
				1
			);
			await this.controlIn(CMD.SET_LNA_GAIN, 0, Math.max(0, Math.min(14, Math.round(free.lna))), 1);
			return;
		}
		const index = Math.max(0, Math.min(GAIN_COUNT - 1, Math.round(value)));
		const reverse = GAIN_COUNT - 1 - index;
		const tables =
			mode === 'sensitive'
				? { vga: SENSITIVITY_VGA, mixer: SENSITIVITY_MIXER, lna: SENSITIVITY_LNA }
				: { vga: LINEARITY_VGA, mixer: LINEARITY_MIXER, lna: LINEARITY_LNA };
		await this.controlIn(CMD.SET_VGA_GAIN, 0, tables.vga[reverse], 1);
		await this.controlIn(CMD.SET_MIXER_GAIN, 0, tables.mixer[reverse], 1);
		await this.controlIn(CMD.SET_LNA_GAIN, 0, tables.lna[reverse], 1);
	}

	async setBiasTee(on: boolean) {
		// libairspy's RF bias uses GPIO port 1, pin 13.
		await this.controlOut(CMD.GPIO_WRITE, on ? 1 : 0, (1 << 5) | 13);
	}

	async setReceiverMode(rx: boolean) {
		await this.controlOut(CMD.RECEIVER_MODE, rx ? 1 : 0, 0);
	}

	async disablePacking() {
		await this.controlIn(CMD.SET_PACKING, 0, 0, 1);
	}

	async deviceClearHalt() {
		await this.device.clearHalt?.('in', 1).catch(() => undefined);
	}

	async readSamples(length: number): Promise<ArrayBuffer> {
		const result: UsbTransferResultLike = await this.device.transferIn(1, length);
		if (result.status !== 'ok' || !result.data) {
			throw new Error(`Airspy bulk read failed (status ${result.status})`);
		}
		return new Uint8Array(
			result.data.buffer,
			result.data.byteOffset,
			result.data.byteLength
		).slice().buffer;
	}

	async version(): Promise<string> {
		try {
			const data = await this.controlIn(10, 0, 0, 127);
			let value = '';
			const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
			for (const byte of bytes) {
				if (byte === 0) break;
				value += String.fromCharCode(byte);
			}
			return value.trim();
		} catch {
			return '';
		}
	}
}

export class AirspyDevice {
	readonly info: AirspyInfo;
	private connection: AirspyConnection;
	private receiving = false;
	private biasTee = false;
	private pendingTune: number | null = null;
	private tuneRunning = false;
	private tuneIdle: Promise<void> | null = null;

	private constructor(connection: AirspyConnection, info: AirspyInfo) {
		this.connection = connection;
		this.info = info;
	}

	static async open(device: UsbDeviceLike): Promise<AirspyDevice> {
		const connection = new AirspyConnection(device);
		await connection.open();
		try {
			await connection.disablePacking();
			const sampleRates = await connection.sampleRates();
			const version = await connection.version();
			const model: AirspyModel =
				/ mini/i.test(version) || sampleRates.includes(6_000_000) || sampleRates.includes(3_000_000)
					? 'Mini'
					: 'R2';
			const info: AirspyInfo = {
				...describeAirspy(device),
				model,
				sampleRates
			};
			return new AirspyDevice(connection, info);
		} catch (error) {
			await connection.close();
			throw error;
		}
	}

	async startReceive(
		onBlock: (data: Uint8Array) => void,
		options: {
			frequencyHz: number;
			sampleRateHz: number;
			gain: number;
			gainMode?: 'sensitive' | 'linear' | 'free';
			lnaGain?: number;
			mixerGain?: number;
			vgaGain?: number;
			biasTee?: boolean;
			blockBytes?: number;
		}
	) {
		await this.connection.setSampleRate(options.sampleRateHz, this.info.sampleRates);
		await this.connection.setGain(options.gainMode ?? 'linear', options.gain, {
			lna: options.lnaGain ?? 14,
			mixer: options.mixerGain ?? 12,
			vga: options.vgaGain ?? 13
		});
		await this.connection.setBiasTee(options.biasTee === true);
		this.biasTee = options.biasTee === true;
		// Put the device in a known stopped state before tuning. If it is still
		// in RX mode from a previous session, some Airspy firmware ignores the
		// frequency write and keeps the old LO.
		await this.connection.setReceiverMode(false);
		await this.connection.deviceClearHalt();
		await this.connection.setFrequency(options.frequencyHz);
		await this.connection.setReceiverMode(true);
		this.receiving = true;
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
				onBlock(new Uint8Array(buffer));
				submit();
			}
		} finally {
			this.receiving = false;
			await this.connection.setReceiverMode(false).catch(() => undefined);
			await Promise.allSettled([...pending.values()]);
		}
	}

	async setBiasTee(on: boolean) {
		await this.connection.setBiasTee(on);
		this.biasTee = on;
	}

	async tune(frequencyHz: number) {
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

	async stopReceive() {
		this.receiving = false;
		await this.connection.setReceiverMode(false).catch(() => undefined);
	}

	async close() {
		this.receiving = false;
		if (this.biasTee) {
			await this.connection.setBiasTee(false).catch(() => undefined);
			this.biasTee = false;
		}
		await this.connection.setReceiverMode(false).catch(() => undefined);
		await this.connection.close();
	}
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
