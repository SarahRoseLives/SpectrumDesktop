/*
 * Browser RTL-SDR driver adapted for ForgeDesktop from rtlsdr.js.
 * Original: Copyright 2013 Google Inc., Copyright 2018 Sandeep Mistry.
 * Licensed under the Apache License, Version 2.0.
 * https://github.com/sandeepmistry/rtlsdrjs
 *
 * Modified for ForgeDesktop: ESM, typed USB wrapper, explicit cleanup, and
 * diagnostic metadata. The original license and attribution must be retained.
 */

export interface RtlSdrInfo {
	name: string;
	vendorId: number;
	productId: number;
	manufacturer: string;
	serialNumber: string;
	usbVersion: string;
}

export interface UsbEndpointLike {
	endpointNumber: number;
	direction: 'in' | 'out';
	type: 'bulk' | 'interrupt' | 'isochronous';
}

export interface UsbAlternateInterfaceLike {
	alternateSetting: number;
	interfaceClass: number;
	endpoints: UsbEndpointLike[];
}

export interface UsbInterfaceLike {
	interfaceNumber: number;
	alternates: UsbAlternateInterfaceLike[];
	claimed: boolean;
}

export interface UsbConfigurationLike {
	configurationValue: number;
	interfaces: UsbInterfaceLike[];
}

interface UsbControlSetup {
	requestType: 'standard' | 'class' | 'vendor';
	recipient: 'device' | 'interface' | 'endpoint' | 'other';
	direction: 'in' | 'out';
	request: number;
	value: number;
	index: number;
	length: number;
}

interface UsbTransferResultLike {
	status: 'ok' | 'stall' | 'babble';
	data?: DataView;
}

export interface UsbDeviceLike {
	vendorId: number;
	productId: number;
	productName?: string;
	manufacturerName?: string;
	serialNumber?: string;
	usbVersionMajor?: number;
	usbVersionMinor?: number;
	usbVersionSubminor?: number;
	configuration: UsbConfigurationLike | null;
	open(): Promise<void>;
	close(): Promise<void>;
	selectConfiguration(value: number): Promise<void>;
	selectAlternateInterface?(interfaceNumber: number, alternateSetting: number): Promise<void>;
	claimInterface(interfaceNumber: number): Promise<void>;
	clearHalt?(direction: 'in' | 'out', endpointNumber: number): Promise<void>;
	releaseInterface(interfaceNumber: number): Promise<void>;
	controlTransferIn(setup: UsbControlSetup, length: number): Promise<UsbTransferResultLike>;
	controlTransferOut(setup: UsbControlSetup, data?: BufferSource): Promise<UsbTransferResultLike>;
	transferIn(endpointNumber: number, length: number): Promise<UsbTransferResultLike>;
	transferOut(endpointNumber: number, data: BufferSource): Promise<{ status: string }>;
}

interface UsbManagerLike {
	requestDevice(options: {
		filters: Array<{ vendorId: number; productId: number }>;
	}): Promise<UsbDeviceLike>;
	getDevices(): Promise<UsbDeviceLike[]>;
}

const RTL_FILTERS = [
	{ vendorId: 0x0bda, productId: 0x2832 },
	{ vendorId: 0x0bda, productId: 0x2838 }
];

function usbManager(): UsbManagerLike | null {
	const manager = (navigator as Navigator & { usb?: UsbManagerLike }).usb;
	return manager ?? null;
}

export function webUsbSupported(): boolean {
	return usbManager() !== null;
}

export async function requestRtlDevice(): Promise<UsbDeviceLike> {
	const manager = usbManager();
	if (!manager) throw new Error('WebUSB is not available in this browser.');
	return manager.requestDevice({ filters: RTL_FILTERS });
}

export function describeRtlDevice(device: UsbDeviceLike): RtlSdrInfo {
	const usbVersion = [device.usbVersionMajor, device.usbVersionMinor, device.usbVersionSubminor]
		.filter((part): part is number => part !== undefined)
		.join('.');
	return {
		name: device.productName || 'RTL-SDR',
		vendorId: device.vendorId,
		productId: device.productId,
		manufacturer: device.manufacturerName || 'unknown',
		serialNumber: device.serialNumber || 'none',
		usbVersion: usbVersion || 'unknown'
	};
}

class RtlCom {
	private readonly conn: UsbConnection;
	private static readonly WRITE_FLAG = 0x10;

	constructor(conn: UsbConnection) {
		this.conn = conn;
	}

	async writeRegister(block: number, reg: number, value: number, length: number) {
		await this.writeCtrlMsg(reg, block | RtlCom.WRITE_FLAG, numberToBuffer(value, length));
	}

	async readRegister(block: number, reg: number, length: number): Promise<number | null> {
		return bufferToNumber(await this.readCtrlMsg(reg, block, length));
	}

	async writeRegMask(block: number, reg: number, value: number, mask: number) {
		if (mask === 0xff) {
			await this.writeRegister(block, reg, value, 1);
			return;
		}
		const old = await this.readRegister(block, reg, 1);
		if (old === null) throw new Error('device register read returned no data');
		let next = value & mask;
		next |= old & ~mask;
		await this.writeRegister(block, reg, next, 1);
	}

	async readDemodRegister(page: number, addr: number): Promise<number | null> {
		return this.readRegister(page, (addr << 8) | 0x20, 1);
	}

	async writeDemodRegister(page: number, addr: number, value: number, len: number) {
		await this.writeRegBuffer(page, (addr << 8) | 0x20, numberToBuffer(value, len, true));
		await this.readDemodRegister(0x0a, 0x01);
	}

	async openI2C() {
		await this.writeDemodRegister(1, 1, 0x18, 1);
	}

	async closeI2C() {
		await this.writeDemodRegister(1, 1, 0x10, 1);
	}

	async readI2CRegister(addr: number, reg: number): Promise<number | null> {
		await this.writeRegBuffer(BLOCK.I2C, addr, new Uint8Array([reg]).buffer);
		return this.readRegister(BLOCK.I2C, addr, 1);
	}

	async writeI2CRegister(addr: number, reg: number, value: number) {
		await this.writeRegBuffer(BLOCK.I2C, addr, new Uint8Array([reg, value]).buffer);
	}

	async readI2CRegBuffer(addr: number, reg: number, len: number): Promise<ArrayBuffer> {
		await this.writeRegBuffer(BLOCK.I2C, addr, new Uint8Array([reg]).buffer);
		return this.readRegBuffer(BLOCK.I2C, addr, len);
	}

	async writeEach(commands: Array<[number, number, number, number, number?]>) {
		for (const command of commands) {
			const [kind, a, b, c] = command;
			if (kind === CMD.REG) await this.writeRegister(a, b, c, command[4] ?? 1);
			else if (kind === CMD.REGMASK) await this.writeRegMask(a, b, c, command[4] ?? 0xff);
			else if (kind === CMD.DEMODREG) await this.writeDemodRegister(a, b, c, command[4] ?? 1);
			else if (kind === CMD.I2CREG) await this.writeI2CRegister(a, b, c);
			else throw new Error(`unsupported RTL command ${kind}`);
		}
	}

	async readBulk(length: number): Promise<ArrayBuffer> {
		return this.conn.bulkTransfer(1, length);
	}

	async claimInterface() {
		await this.conn.claimInterface(0);
	}

	async releaseInterface() {
		await this.conn.releaseInterface(0);
	}

	private async readRegBuffer(block: number, reg: number, length: number): Promise<ArrayBuffer> {
		return this.readCtrlMsg(reg, block, length);
	}

	private async writeRegBuffer(block: number, reg: number, buffer: ArrayBuffer) {
		await this.writeCtrlMsg(reg, block | RtlCom.WRITE_FLAG, buffer);
	}

	private async readCtrlMsg(value: number, index: number, length: number): Promise<ArrayBuffer> {
		return this.conn.controlTransfer({
			requestType: 'vendor',
			recipient: 'device',
			direction: 'in',
			request: 0,
			value,
			index,
			length
		});
	}

	private async writeCtrlMsg(value: number, index: number, buffer: ArrayBuffer) {
		await this.conn.controlTransfer(
			{
				requestType: 'vendor',
				recipient: 'device',
				direction: 'out',
				request: 0,
				value,
				index,
				length: buffer.byteLength
			},
			buffer
		);
	}
}

class UsbConnection {
	private readonly device: UsbDeviceLike;

	constructor(device: UsbDeviceLike) {
		this.device = device;
	}

	async controlTransfer(setup: UsbControlSetup, data?: BufferSource): Promise<ArrayBuffer> {
		if (setup.direction === 'in') {
			const result = await this.device.controlTransferIn(setup, setup.length);
			if (result.status !== 'ok' || !result.data) {
				throw new Error(
					`USB control read failed (request ${setup.request}, value 0x${setup.value.toString(16)}, index 0x${setup.index.toString(16)}, status ${result.status})`
				);
			}
			return copyDataView(result.data);
		}
		const result = await this.device.controlTransferOut(setup, data);
		if (result.status !== 'ok') {
			throw new Error(
				`USB control write failed (request ${setup.request}, value 0x${setup.value.toString(16)}, index 0x${setup.index.toString(16)}, status ${result.status})`
			);
		}
		return new ArrayBuffer(0);
	}

	async bulkTransfer(endpoint: number, length: number): Promise<ArrayBuffer> {
		const result = await this.device.transferIn(endpoint, length);
		if (result.status !== 'ok' || !result.data) throw new Error('USB bulk read failed');
		return copyDataView(result.data);
	}

	async claimInterface(interfaceNumber: number) {
		await this.device.claimInterface(interfaceNumber);
	}

	async releaseInterface(interfaceNumber: number) {
		await this.device.releaseInterface(interfaceNumber);
	}
}

const CMD = { REG: 1, REGMASK: 2, DEMODREG: 3, I2CREG: 4 } as const;
const BLOCK = { DEMOD: 0x000, USB: 0x100, SYS: 0x200, I2C: 0x600 } as const;
const REG = {
	SYSCTL: 0x2000,
	EPA_CTL: 0x2148,
	EPA_MAXPKT: 0x2158,
	DEMOD_CTL: 0x3000,
	DEMOD_CTL_1: 0x300b
} as const;

class R820T {
	private readonly com: RtlCom;
	private readonly xtalFreq: number;
	private readonly address: number;
	private readonly shadowRegs = new Uint8Array(27);
	private hasPllLock = false;
	private readonly isR828D: boolean;
	private readonly isBlogV4: boolean;
	private readonly ifFreq: number;
	private readonly gpioCallback: ((gpio: number, on: boolean) => Promise<void>) | null;

	private static readonly REGISTERS = [
		0x83, 0x32, 0x75, 0xc0, 0x40, 0xd6, 0x6c, 0xf5, 0x63, 0x75, 0x68, 0x6c, 0x83, 0x80, 0x00, 0x0f,
		0x00, 0xc0, 0x30, 0x48, 0xcc, 0x60, 0x00, 0x54, 0xae, 0x4a, 0xc0
	];
	private static readonly MUX_CFGS = [
		[0, 0x08, 0x02, 0xdf],
		[50, 0x08, 0x02, 0xbe],
		[55, 0x08, 0x02, 0x8b],
		[60, 0x08, 0x02, 0x7b],
		[65, 0x08, 0x02, 0x69],
		[70, 0x08, 0x02, 0x58],
		[75, 0x00, 0x02, 0x44],
		[90, 0x00, 0x02, 0x34],
		[110, 0x00, 0x02, 0x24],
		[140, 0x00, 0x02, 0x14],
		[180, 0x00, 0x02, 0x13],
		[250, 0x00, 0x02, 0x11],
		[280, 0x00, 0x02, 0x00],
		[310, 0x00, 0x41, 0x00],
		[588, 0x00, 0x40, 0x00]
	];
	private static readonly BIT_REVS = [
		0x0, 0x8, 0x4, 0xc, 0x2, 0xa, 0x6, 0xe, 0x1, 0x9, 0x5, 0xd, 0x3, 0xb, 0x7, 0xf
	];

	constructor(
		com: RtlCom,
		xtalFreq: number,
		address: number,
		isR828D = false,
		isBlogV4 = false,
		ifFreq = 3570000,
		gpioCallback: ((gpio: number, on: boolean) => Promise<void>) | null = null
	) {
		this.com = com;
		this.xtalFreq = xtalFreq;
		this.address = address;
		this.isR828D = isR828D;
		this.isBlogV4 = isBlogV4;
		this.ifFreq = ifFreq;
		this.gpioCallback = gpioCallback;
	}

	static async probe(com: RtlCom): Promise<number | null> {
		for (const address of [0x34, 0x74, 0x76]) {
			try {
				if ((await com.readI2CRegister(address, 0)) === 0x69) return address;
			} catch {
				// try the next known R820T/R828D I2C address
			}
		}
		return null;
	}

	async init() {
		for (let index = 0; index < R820T.REGISTERS.length; index += 1) {
			this.shadowRegs[index] = R820T.REGISTERS[index];
			await this.com.writeI2CRegister(this.address, index + 5, R820T.REGISTERS[index]);
		}
		await this.writeEach([
			[0x0c, 0x00, 0x0f],
			[0x13, 49, 0x3f],
			[0x1d, 0x00, 0x38]
		]);
		const filterCap = await this.calibrateFilter(true);
		await this.writeEach([
			[0x0a, 0x10 | filterCap, 0x1f],
			[0x0b, 0x6b, 0xef],
			[0x07, 0x00, 0x80],
			[0x06, 0x10, 0x30],
			[0x1e, 0x40, 0x60],
			[0x05, 0x00, 0x80],
			[0x1f, 0x00, 0x80],
			[0x0f, 0x00, 0x80],
			[0x19, 0x60, 0x60],
			[0x1d, 0xe5, 0xc7],
			[0x1c, 0x24, 0xf8],
			[0x0d, 0x53, 0xff],
			[0x0e, 0x75, 0xff],
			[0x05, 0x00, 0x60],
			[0x06, 0x00, 0x08],
			[0x11, 0x38, 0x08],
			[0x17, 0x30, 0x30],
			[0x0a, 0x40, 0x60],
			[0x1d, 0x00, 0x38],
			[0x1c, 0x00, 0x04],
			[0x06, 0x00, 0x40],
			[0x1a, 0x30, 0x30],
			[0x1d, 0x18, 0x38],
			[0x1c, 0x24, 0x04],
			[0x1e, 0x0d, 0x1f],
			[0x1a, 0x20, 0x30]
		]);
	}

	async setFrequency(freq: number): Promise<number> {
		if (this.isBlogV4) {
			const upconvertFreq = freq <= 28800000 ? freq + 28800000 : freq;
			await this.setMux(upconvertFreq);
			const notchOff =
				freq <= 2200000 ||
				(freq >= 85000000 && freq <= 112000000) ||
				(freq >= 172000000 && freq <= 242000000);
			await this.writeRegMask(0x17, notchOff ? 0x00 : 0x08, 0x08);
			const band = freq <= 28800000 ? 0 : freq < 250000000 ? 1 : 2;
			await this.writeRegMask(0x06, band === 0 ? 0x08 : 0x00, 0x08);
			if (this.gpioCallback) await this.gpioCallback(5, band !== 0);
			await this.writeRegMask(0x05, band === 1 ? 0x40 : 0x00, 0x40);
			await this.writeRegMask(0x05, band === 2 ? 0x00 : 0x20, 0x20);
			return this.setPll(upconvertFreq + this.ifFreq);
		}
		const loFreq = freq + this.ifFreq;
		await this.setMux(freq);
		return this.setPll(loFreq);
	}

	async setAutoGain() {
		await this.writeEach([
			[0x05, 0x00, 0x10],
			[0x07, 0x10, 0x10],
			this.isBlogV4 ? [0x0c, 0x08, 0x9f] : [0x0c, 0x0b, 0x9f]
		]);
	}

	async setManualGain(gain: number) {
		let step =
			gain <= 15
				? Math.round(1.36 + gain * (1.1118 + gain * (-0.0786 + gain * 0.0027)))
				: Math.round(1.2068 + gain * (0.6875 + gain * (-0.01011 + gain * 0.0001587)));
		step = Math.max(0, Math.min(30, step));
		const lnaValue = Math.floor(step / 2);
		const mixerValue = Math.floor((step - 1) / 2);
		await this.writeEach([
			[0x05, 0x10, 0x10],
			[0x07, 0x00, 0x10],
			[0x0c, 0x08, 0x9f],
			[0x05, lnaValue, 0x0f],
			[0x07, mixerValue, 0x0f]
		]);
	}

	async setGpioOutput(gpio: number) {
		const direction = (await this.com.readRegister(BLOCK.SYS, 0x3004, 1)) ?? 0;
		await this.com.writeRegister(BLOCK.SYS, 0x3004, direction & ~(1 << gpio), 1);
		const enabled = (await this.com.readRegister(BLOCK.SYS, 0x3003, 1)) ?? 0;
		await this.com.writeRegister(BLOCK.SYS, 0x3003, enabled | (1 << gpio), 1);
	}

	async setGpioBit(gpio: number, on: boolean) {
		const output = (await this.com.readRegister(BLOCK.SYS, 0x3001, 1)) ?? 0;
		await this.com.writeRegister(
			BLOCK.SYS,
			0x3001,
			on ? output | (1 << gpio) : output & ~(1 << gpio),
			1
		);
	}

	async close() {
		await this.writeEach([
			[0x06, 0xb1, 0xff],
			[0x05, 0xb3, 0xff],
			[0x07, 0x3a, 0xff],
			[0x08, 0x40, 0xff],
			[0x09, 0xc0, 0xff],
			[0x0a, 0x36, 0xff],
			[0x0c, 0x35, 0xff],
			[0x0f, 0x68, 0xff],
			[0x11, 0x03, 0xff],
			[0x17, 0xf4, 0xff],
			[0x19, 0x0c, 0xff]
		]);
	}

	private async calibrateFilter(firstTry: boolean): Promise<number> {
		await this.writeEach([
			[0x0b, 0x6b, 0x60],
			[0x0f, 0x04, 0x04],
			[0x10, 0x00, 0x03]
		]);
		await this.setPll(56000000);
		if (!this.hasPllLock) throw new Error('PLL did not lock during tuner calibration');
		await this.writeEach([
			[0x0b, 0x10, 0x10],
			[0x0b, 0x00, 0x10],
			[0x0f, 0x00, 0x04]
		]);
		const data = new Uint8Array(await this.readRegBuffer(0x00, 5));
		let filterCap = data[4] & 0x0f;
		if (filterCap === 0x0f) filterCap = 0;
		if (filterCap !== 0 && firstTry) return this.calibrateFilter(false);
		return filterCap;
	}

	private async setMux(freq: number): Promise<void> {
		const freqMhz = freq / 1000000;
		let index = R820T.MUX_CFGS.length - 1;
		for (let i = 0; i < R820T.MUX_CFGS.length - 1; i += 1) {
			if (freqMhz < R820T.MUX_CFGS[i + 1][0]) {
				index = i;
				break;
			}
		}
		const cfg = R820T.MUX_CFGS[index];
		await this.writeEach([
			[0x17, cfg[1], 0x08],
			[0x1a, cfg[2], 0xc3],
			[0x1b, cfg[3], 0xff],
			[0x10, 0x00, 0x0b],
			[0x08, 0x00, 0x3f],
			[0x09, 0x00, 0x3f]
		]);
	}

	private async setPll(freq: number): Promise<number> {
		const pllRef = Math.floor(this.xtalFreq);
		await this.writeEach([
			[0x10, 0x00, 0x10],
			[0x1a, 0x00, 0x0c],
			[0x12, 0x80, 0xe0]
		]);
		let divNum = Math.min(6, Math.floor(Math.log(1770000000 / freq) / Math.LN2));
		const mixDiv = 1 << (divNum + 1);
		const data = new Uint8Array(await this.readRegBuffer(0x00, 5));
		const vcoFineTune = (data[4] & 0x30) >> 4;
		const vcoPowerRef = this.isR828D ? 1 : 2;
		if (vcoFineTune > vcoPowerRef) divNum -= 1;
		else if (vcoFineTune < vcoPowerRef) divNum += 1;
		await this.writeRegMask(0x10, divNum << 5, 0xe0);
		const vcoFreq = freq * mixDiv;
		const nint = Math.floor(vcoFreq / (2 * pllRef));
		const vcoFra = vcoFreq % (2 * pllRef);
		if (nint > 63) {
			this.hasPllLock = false;
			return freq;
		}
		const ni = Math.floor((nint - 13) / 4);
		const si = (nint - 13) % 4;
		await this.writeEach([
			[0x14, ni + (si << 6), 0xff],
			[0x12, vcoFra === 0 ? 0x08 : 0x00, 0x08]
		]);
		const sdm = Math.min(65535, Math.floor((32768 * vcoFra) / pllRef));
		await this.writeEach([
			[0x16, sdm >> 8, 0xff],
			[0x15, sdm & 0xff, 0xff]
		]);
		await this.getPllLock(true);
		await this.writeRegMask(0x1a, 0x08, 0x08);
		return (2 * pllRef * (nint + sdm / 65536)) / mixDiv;
	}

	private async getPllLock(firstTry: boolean): Promise<void> {
		const data = new Uint8Array(await this.readRegBuffer(0x00, 3));
		if (data[2] & 0x40) {
			this.hasPllLock = true;
			return;
		}
		if (firstTry) {
			await this.writeRegMask(0x12, 0x60, 0xe0);
			return this.getPllLock(false);
		}
		this.hasPllLock = false;
	}

	private async readRegBuffer(addr: number, length: number): Promise<ArrayBuffer> {
		const data = new Uint8Array(await this.com.readI2CRegBuffer(this.address, addr, length));
		for (let index = 0; index < data.length; index += 1) {
			const byte = data[index];
			data[index] = (R820T.BIT_REVS[byte & 0xf] << 4) | R820T.BIT_REVS[byte >> 4];
		}
		return data.buffer;
	}

	private async writeRegMask(addr: number, value: number, mask: number) {
		const index = addr - 5;
		const current = this.shadowRegs[index];
		const next = (current & ~mask) | (value & mask);
		this.shadowRegs[index] = next;
		await this.com.writeI2CRegister(this.address, addr, next);
	}

	private async writeEach(commands: Array<[number, number, number]>) {
		for (const command of commands) await this.writeRegMask(...command);
	}
}

class RTL2832U {
	private readonly com: RtlCom;
	private readonly device: UsbDeviceLike;
	private readonly ppm: number;
	private readonly gain: number | null;
	private tuner: R820T | null = null;
	tunerAddress: number | null = null;

	constructor(device: UsbDeviceLike, ppm: number, gain: number | null) {
		this.com = new RtlCom(new UsbConnection(device));
		this.device = device;
		this.ppm = ppm;
		this.gain = gain;
	}

	async open() {
		// Match the known-good RTL2832U sequence: program the USB block before
		// claiming the streaming interface.
		await this.com.writeEach([
			[CMD.REG, BLOCK.USB, REG.SYSCTL, 0x09, 1],
			[CMD.REG, BLOCK.USB, REG.EPA_MAXPKT, 0x0200, 2],
			[CMD.REG, BLOCK.USB, REG.EPA_CTL, 0x0210, 2]
		]);
		await this.com.claimInterface();
		await this.device.clearHalt?.('in', 1).catch(() => undefined);
		await this.com.writeEach([
			[CMD.REG, BLOCK.USB, REG.SYSCTL, 0x09, 1],
			[CMD.REG, BLOCK.USB, REG.EPA_MAXPKT, 0x0200, 2],
			[CMD.REG, BLOCK.USB, REG.EPA_CTL, 0x0210, 2],
			[CMD.REG, BLOCK.SYS, REG.DEMOD_CTL_1, 0x22, 1],
			[CMD.REG, BLOCK.SYS, REG.DEMOD_CTL, 0xe8, 1],
			[CMD.DEMODREG, 1, 0x01, 0x14, 1],
			[CMD.DEMODREG, 1, 0x01, 0x10, 1],
			[CMD.DEMODREG, 1, 0x15, 0x00, 1],
			[CMD.DEMODREG, 1, 0x16, 0x0000, 2],
			[CMD.DEMODREG, 1, 0x16, 0x00, 1],
			[CMD.DEMODREG, 1, 0x17, 0x00, 1],
			[CMD.DEMODREG, 1, 0x18, 0x00, 1],
			[CMD.DEMODREG, 1, 0x19, 0x00, 1],
			[CMD.DEMODREG, 1, 0x1a, 0x00, 1],
			[CMD.DEMODREG, 1, 0x1b, 0x00, 1],
			[CMD.DEMODREG, 1, 0x1c, 0xca, 1],
			[CMD.DEMODREG, 1, 0x1d, 0xdc, 1],
			[CMD.DEMODREG, 1, 0x1e, 0xd7, 1],
			[CMD.DEMODREG, 1, 0x1f, 0xd8, 1],
			[CMD.DEMODREG, 1, 0x20, 0xe0, 1],
			[CMD.DEMODREG, 1, 0x21, 0xf2, 1],
			[CMD.DEMODREG, 1, 0x22, 0x0e, 1],
			[CMD.DEMODREG, 1, 0x23, 0x35, 1],
			[CMD.DEMODREG, 1, 0x24, 0x06, 1],
			[CMD.DEMODREG, 1, 0x25, 0x50, 1],
			[CMD.DEMODREG, 1, 0x26, 0x9c, 1],
			[CMD.DEMODREG, 1, 0x27, 0x0d, 1],
			[CMD.DEMODREG, 1, 0x28, 0x71, 1],
			[CMD.DEMODREG, 1, 0x29, 0x11, 1],
			[CMD.DEMODREG, 1, 0x2a, 0x14, 1],
			[CMD.DEMODREG, 1, 0x2b, 0x71, 1],
			[CMD.DEMODREG, 1, 0x2c, 0x74, 1],
			[CMD.DEMODREG, 1, 0x2d, 0x19, 1],
			[CMD.DEMODREG, 1, 0x2e, 0x41, 1],
			[CMD.DEMODREG, 1, 0x2f, 0xa5, 1],
			[CMD.DEMODREG, 0, 0x19, 0x05, 1],
			[CMD.DEMODREG, 1, 0x93, 0xf0, 1],
			[CMD.DEMODREG, 1, 0x94, 0x0f, 1],
			[CMD.DEMODREG, 1, 0x11, 0x00, 1],
			[CMD.DEMODREG, 1, 0x04, 0x00, 1],
			[CMD.DEMODREG, 0, 0x61, 0x60, 1],
			[CMD.DEMODREG, 0, 0x06, 0x80, 1],
			[CMD.DEMODREG, 1, 0xb1, 0x1b, 1],
			[CMD.DEMODREG, 0, 0x0d, 0x83, 1]
		]);
		const xtalFreq = Math.floor(28800000 * (1 + this.ppm / 1000000));
		await this.com.openI2C();
		this.tunerAddress = await R820T.probe(this.com);
		if (this.tunerAddress !== null) {
			const isR828D = this.tunerAddress === 0x74;
			const isBlogV4 = isR828D && /V4/i.test(this.device.productName ?? '');
			const gpioCallback = async (gpio: number, on: boolean) => {
				if (!this.tuner) return;
				await this.tuner.setGpioOutput(gpio);
				await this.tuner.setGpioBit(gpio, on);
			};
			this.tuner = new R820T(
				this.com,
				xtalFreq,
				this.tunerAddress,
				isR828D,
				isBlogV4,
				3570000,
				gpioCallback
			);
		}
		if (!this.tuner) throw new Error('unsupported tuner; R820T/R828D was not detected');
		const multiplier = -1 * Math.floor((3570000 * (1 << 22)) / xtalFreq);
		await this.com.writeEach([
			[CMD.DEMODREG, 1, 0xb1, 0x1a, 1],
			[CMD.DEMODREG, 0, 0x08, 0x4d, 1],
			[CMD.DEMODREG, 1, 0x19, (multiplier >> 16) & 0x3f, 1],
			[CMD.DEMODREG, 1, 0x1a, (multiplier >> 8) & 0xff, 1],
			[CMD.DEMODREG, 1, 0x1b, multiplier & 0xff, 1],
			[CMD.DEMODREG, 1, 0x15, 0x01, 1]
		]);
		await this.tuner.init();
		if (this.gain === null) await this.tuner.setAutoGain();
		else await this.tuner.setManualGain(this.gain);
		await this.com.closeI2C();
	}

	async setSampleRate(rate: number): Promise<number> {
		let ratio = Math.floor((28800000 * (1 << 22)) / rate);
		ratio &= 0x0ffffffc;
		const realRate = Math.floor((28800000 * (1 << 22)) / ratio);
		const ppmOffset = -1 * Math.floor((this.ppm * (1 << 24)) / 1000000);
		await this.com.writeEach([
			[CMD.DEMODREG, 1, 0x9f, (ratio >> 24) & 0xff, 1],
			[CMD.DEMODREG, 1, 0xa0, (ratio >> 16) & 0xff, 1],
			[CMD.DEMODREG, 1, 0xa1, (ratio >> 8) & 0xff, 1],
			[CMD.DEMODREG, 1, 0xa2, ratio & 0xff, 1],
			[CMD.DEMODREG, 1, 0x3e, (ppmOffset >> 8) & 0x3f, 1],
			[CMD.DEMODREG, 1, 0x3f, ppmOffset & 0xff, 1],
			[CMD.DEMODREG, 1, 0x01, 0x14, 1],
			[CMD.DEMODREG, 1, 0x01, 0x10, 1]
		]);
		return realRate;
	}

	async setCenterFrequency(freq: number): Promise<number> {
		if (!this.tuner) throw new Error('tuner is not initialized');
		await this.com.openI2C();
		const actual = await this.tuner.setFrequency(freq);
		await this.com.closeI2C();
		return actual - 3570000;
	}

	async resetBuffer() {
		await this.com.writeEach([
			[CMD.REG, BLOCK.USB, REG.EPA_CTL, 0x0210, 2],
			[CMD.REG, BLOCK.USB, REG.EPA_CTL, 0x0000, 2]
		]);
	}

	async setBiasTee(on: boolean) {
		const direction = (await this.com.readRegister(BLOCK.SYS, 0x3004, 1)) ?? 0;
		await this.com.writeRegister(BLOCK.SYS, 0x3004, direction & ~1, 1);
		const enabled = (await this.com.readRegister(BLOCK.SYS, 0x3003, 1)) ?? 0;
		await this.com.writeRegister(BLOCK.SYS, 0x3003, enabled | 1, 1);
		const output = (await this.com.readRegister(BLOCK.SYS, 0x3001, 1)) ?? 0;
		await this.com.writeRegister(BLOCK.SYS, 0x3001, on ? output | 1 : output & ~1, 1);
	}

	async readSamples(length: number): Promise<ArrayBuffer> {
		return this.com.readBulk(length * 2);
	}

	async close() {
		if (this.tuner) {
			await this.com.openI2C();
			await this.tuner.close();
			await this.com.closeI2C();
		}
		await this.com.releaseInterface();
	}
}

export class RtlSdr {
	readonly device: UsbDeviceLike;
	readonly info: RtlSdrInfo;
	tunerAddress: number | null = null;
	private rtl: RTL2832U | null = null;
	private receiving = false;
	private receivePaused = false;
	private pauseWaiters: Array<() => void> = [];
	private resumeWaiters: Array<() => void> = [];
	private pendingFrequency: number | null = null;
	private retuneRunning = false;
	private retuneIdle: Promise<void> | null = null;
	private lastActualFrequency: number | null = null;
	private biasTee = false;

	constructor(device: UsbDeviceLike) {
		this.device = device;
		this.info = describeRtlDevice(device);
	}

	async open(options: { ppm?: number; gain?: number | null; biasTee?: boolean } = {}) {
		await this.device.open();
		try {
			await this.device.selectConfiguration(1);
			this.rtl = new RTL2832U(this.device, options.ppm ?? 0, options.gain ?? null);
			await this.rtl.open();
			if (typeof options.biasTee === 'boolean') {
				await this.rtl.setBiasTee(options.biasTee);
				this.biasTee = options.biasTee;
			}
			this.tunerAddress = this.rtl.tunerAddress;
		} catch (error) {
			await this.device.close().catch(() => undefined);
			throw error;
		}
	}

	async setSampleRate(rate: number): Promise<number> {
		if (!this.rtl) throw new Error('device is not open');
		return this.rtl.setSampleRate(rate);
	}

	async setBiasTee(on: boolean): Promise<void> {
		if (!this.rtl) throw new Error('device is not open');
		await this.rtl.setBiasTee(on);
		this.biasTee = on;
	}

	async setCenterFrequency(freq: number): Promise<number> {
		// Drag tuning can enqueue retunes faster than the PLL can move. Keep only
		// the newest requested frequency so the display catches up instead of
		// replaying a backlog after the pointer is released.
		this.pendingFrequency = freq;
		if (this.retuneRunning) {
			await this.retuneIdle;
			return this.lastActualFrequency ?? freq;
		}
		this.retuneRunning = true;
		let resolveIdle: () => void = () => undefined;
		this.retuneIdle = new Promise<void>((resolve) => {
			resolveIdle = resolve;
		});
		try {
			while (this.pendingFrequency !== null) {
				const target = this.pendingFrequency;
				this.pendingFrequency = null;
				this.lastActualFrequency = await this.applyCenterFrequency(target);
			}
		} finally {
			this.retuneRunning = false;
			this.pendingFrequency = null;
			this.retuneIdle = null;
			resolveIdle();
		}
		return this.lastActualFrequency ?? freq;
	}

	private async applyCenterFrequency(freq: number): Promise<number> {
		if (!this.rtl) throw new Error('device is not open');
		if (!this.receiving) return this.rtl.setCenterFrequency(freq);
		await this.pauseReceive();
		try {
			const actual = await this.rtl.setCenterFrequency(freq);
			await this.resetBuffer();
			return actual;
		} finally {
			this.resumeReceive();
		}
	}

	private pauseReceive(): Promise<void> {
		if (!this.receiving) return Promise.resolve();
		this.receivePaused = true;
		return new Promise((resolve) => this.pauseWaiters.push(resolve));
	}

	private resumeReceive() {
		this.receivePaused = false;
		for (const resolve of this.resumeWaiters.splice(0)) resolve();
	}

	async resetBuffer() {
		if (!this.rtl) throw new Error('device is not open');
		await this.rtl.resetBuffer();
	}

	async readSamples(length: number): Promise<ArrayBuffer> {
		if (!this.rtl) throw new Error('device is not open');
		return this.rtl.readSamples(length);
	}

	async startReceive(
		onBlock: (data: Uint8Array) => void,
		options: {
			frequencyHz: number;
			sampleRateHz: number;
			blockBytes?: number;
		}
	) {
		if (!this.rtl) throw new Error('device is not open');
		await this.resetBuffer();
		await this.setSampleRate(options.sampleRateHz);
		await this.setCenterFrequency(options.frequencyHz);
		await this.resetBuffer();
		this.receiving = true;
		this.receivePaused = false;
		const blockBytes = options.blockBytes ?? 8192;
		const transferCount = 8;
		const pending = new Map<number, Promise<ArrayBuffer>>();
		let nextTransferId = 1;
		let nextDeliverId = 1;
		const submit = () => {
			const id = nextTransferId++;
			pending.set(id, this.readSamples(blockBytes / 2));
		};
		const fill = () => {
			for (let index = 0; index < transferCount; index += 1) submit();
		};
		fill();
		try {
			while (this.receiving) {
				if (this.receivePaused) {
					await Promise.allSettled([...pending.values()]);
					pending.clear();
					for (const resolve of this.pauseWaiters.splice(0)) resolve();
					await new Promise<void>((resolve) => this.resumeWaiters.push(resolve));
					nextTransferId = 1;
					nextDeliverId = 1;
					fill();
					continue;
				}
				const promise = pending.get(nextDeliverId);
				if (!promise) break;
				const buffer = await promise;
				pending.delete(nextDeliverId);
				nextDeliverId += 1;
				if (!this.receiving) break;
				onBlock(new Uint8Array(buffer));
				submit();
			}
		} finally {
			this.receiving = false;
			this.receivePaused = false;
			for (const resolve of this.pauseWaiters.splice(0)) resolve();
			for (const resolve of this.resumeWaiters.splice(0)) resolve();
			await Promise.allSettled([...pending.values()]);
		}
	}

	stopReceive(): Promise<void> {
		this.receiving = false;
		return Promise.resolve();
	}

	async close() {
		this.receiving = false;
		if (this.rtl) {
			if (this.biasTee) await this.rtl.setBiasTee(false).catch(() => undefined);
			await this.rtl.close().catch(() => undefined);
			this.rtl = null;
			this.biasTee = false;
		}
		await this.device.close().catch(() => undefined);
	}
}

function bufferToNumber(buffer: ArrayBuffer): number | null {
	const length = buffer.byteLength;
	const view = new DataView(buffer);
	if (length === 0) return null;
	if (length === 1) return view.getUint8(0);
	if (length === 2) return view.getUint16(0, true);
	if (length === 4) return view.getUint32(0, true);
	throw new Error(`cannot parse ${length}-byte number`);
}

function numberToBuffer(value: number, length: number, bigEndian = false): ArrayBuffer {
	const buffer = new ArrayBuffer(length);
	const view = new DataView(buffer);
	if (length === 1) view.setUint8(0, value);
	else if (length === 2) view.setUint16(0, value, !bigEndian);
	else if (length === 4) view.setUint32(0, value, !bigEndian);
	else throw new Error(`cannot write ${length}-byte number`);
	return buffer;
}

function copyDataView(view: DataView): ArrayBuffer {
	return new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice().buffer;
}
