/*
 * Browser PlutoSDR / PlutoSDR+ IIO-over-USB driver for ForgeDesktop.
 *
 * Implements the public IIOD command protocol over WebUSB. The design was
 * informed by the public IIO ABI and libiio documentation; no libiio source is
 * bundled or copied. libiio is only used as an external protocol reference.
 */

import type { UsbDeviceLike } from './rtl-sdr';

export interface PlutoInfo {
	name: string;
	vendorId: number;
	productId: number;
	manufacturer: string;
	serialNumber: string;
	usbVersion: string;
	model: string;
	sampleRates: number[];
}

interface UsbTransferResultLike {
	status: 'ok' | 'stall' | 'babble';
	data?: DataView;
}

interface IioChannel {
	id: string;
	name: string;
	type: 'input' | 'output';
	scanIndex: number | null;
	attrs: Set<string>;
}

interface IioDevice {
	id: string;
	name: string;
	channels: IioChannel[];
}

const PLUTO_VID = 0x0456;
const PLUTO_PID = 0xb673;
const PLUTO_FILTERS = [{ vendorId: PLUTO_VID, productId: PLUTO_PID }];
const SAMPLE_RATES = [10_000_000, 5_000_000, 2_500_000];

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

export function requestPlutoDevice(): Promise<UsbDeviceLike> {
	const manager = usbManager();
	if (!manager) throw new Error('WebUSB is not available in this browser.');
	return manager.requestDevice({ filters: PLUTO_FILTERS });
}

export function describePluto(device: UsbDeviceLike): Omit<PlutoInfo, 'model' | 'sampleRates'> {
	const version = [device.usbVersionMajor, device.usbVersionMinor, device.usbVersionSubminor]
		.filter((part): part is number => part !== undefined)
		.join('.');
	return {
		name: device.productName || 'PlutoSDR',
		vendorId: device.vendorId,
		productId: device.productId,
		manufacturer: device.manufacturerName || 'Analog Devices',
		serialNumber: device.serialNumber || 'none',
		usbVersion: version || 'unknown'
	};
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error) => {
				clearTimeout(timer);
				reject(error instanceof Error ? error : new Error(String(error)));
			}
		);
	});
}

interface EndpointPair {
	inEndpoint: number;
	outEndpoint: number;
	rx: Uint8Array;
}

class PlutoConnection {
	private readonly device: UsbDeviceLike;
	private interfaceNumber = 0;
	private ops: EndpointPair | null = null;
	private data: EndpointPair | null = null;
	private claimed = false;
	private opened = false;

	constructor(device: UsbDeviceLike) {
		this.device = device;
	}

	async open() {
		await this.device.open();
		try {
			if (this.device.configuration?.configurationValue !== 1) {
				await this.device.selectConfiguration(1);
			}
			const config = this.device.configuration;
			const interfaces = config?.interfaces ?? [];
			let selected = interfaces.find((iface) =>
				iface.alternates.some((alt) => alt.endpoints.length >= 4)
			);
			if (!selected) selected = interfaces.find((iface) => iface.interfaceNumber === 5);
			if (!selected) {
				throw new Error('PlutoSDR IIO interface was not found');
			}
			this.interfaceNumber = selected.interfaceNumber;
			const bulk = (selected.alternates[0]?.endpoints ?? []).filter(
				(endpoint) => endpoint.type === 'bulk'
			);
			const pairs: EndpointPair[] = [];
			for (let i = 0; i + 1 < bulk.length; i += 2) {
				const first = bulk[i];
				const second = bulk[i + 1];
				const input = first.direction === 'in' ? first : second;
				const output = first.direction === 'out' ? first : second;
				if (input.direction !== 'in' || output.direction !== 'out') continue;
				pairs.push({
					inEndpoint: input.endpointNumber,
					outEndpoint: output.endpointNumber,
					rx: new Uint8Array(0)
				});
			}
			if (pairs.length < 2) throw new Error('PlutoSDR IIO endpoint pairs were not found');
			this.ops = pairs[0];
			this.data = pairs[1];
			await this.device.claimInterface(this.interfaceNumber);
			this.claimed = true;
			for (const pair of [this.ops, this.data]) {
				await this.device.clearHalt?.('in', pair.inEndpoint).catch(() => undefined);
				await this.device.clearHalt?.('out', pair.outEndpoint).catch(() => undefined);
			}
			await this.controlOut(0, 0);
			await this.controlOut(1, 0);
			this.opened = true;
		} catch (error) {
			await this.release().catch(() => undefined);
			throw error;
		}
	}

	private async release() {
		this.opened = false;
		if (this.claimed) {
			this.claimed = false;
			await this.device.releaseInterface(this.interfaceNumber).catch(() => undefined);
		}
		await this.device.close().catch(() => undefined);
	}

	async close() {
		if (this.opened) {
			this.opened = false;
			await this.controlOut(0, 0).catch(() => undefined);
		}
		await this.release();
	}

	private async controlOut(request: number, value: number) {
		const result = await withTimeout(
			this.device.controlTransferOut(
				{
					requestType: 'vendor',
					recipient: 'interface',
					direction: 'out',
					request,
					value,
					index: this.interfaceNumber,
					length: 0
				},
				undefined
			),
			3000,
			`PlutoSDR pipe control ${request} timed out`
		);
		if (result.status !== 'ok') {
			throw new Error(`PlutoSDR pipe control ${request} failed (${result.status})`);
		}
	}

	private endpoints(pair: 'ops' | 'data'): EndpointPair {
		const endpoint = pair === 'ops' ? this.ops : this.data;
		if (!endpoint) throw new Error('PlutoSDR connection is not open');
		return endpoint;
	}

	async write(data: Uint8Array, pair: 'ops' | 'data' = 'ops') {
		const endpoint = this.endpoints(pair);
		const result = await withTimeout(
			this.device.transferOut(endpoint.outEndpoint, data as unknown as BufferSource),
			5000,
			'PlutoSDR write timed out'
		);
		if (result.status !== 'ok') {
			throw new Error(`PlutoSDR write failed (${result.status})`);
		}
	}

	async readExact(length: number, pair: 'ops' | 'data' = 'ops'): Promise<Uint8Array> {
		const endpoint = this.endpoints(pair);
		while (endpoint.rx.length < length) {
			const result: UsbTransferResultLike = await withTimeout(
				this.device.transferIn(endpoint.inEndpoint, Math.max(4096, length - endpoint.rx.length)),
				10000,
				'PlutoSDR data read timed out'
			);
			if (result.status !== 'ok' || !result.data) {
				throw new Error(`PlutoSDR read failed (${result.status})`);
			}
			const chunk = new Uint8Array(
				result.data.buffer,
				result.data.byteOffset,
				result.data.byteLength
			);
			const merged = new Uint8Array(endpoint.rx.length + chunk.length);
			merged.set(endpoint.rx);
			merged.set(chunk, endpoint.rx.length);
			endpoint.rx = merged;
		}
		const out = endpoint.rx.slice(0, length);
		endpoint.rx = endpoint.rx.slice(length);
		return out;
	}

	async readLine(pair: 'ops' | 'data' = 'ops'): Promise<string> {
		const endpoint = this.endpoints(pair);
		for (;;) {
			const newline = endpoint.rx.indexOf(10);
			if (newline >= 0) {
				const line = endpoint.rx.slice(0, newline + 1);
				endpoint.rx = endpoint.rx.slice(newline + 1);
				return new TextDecoder().decode(line).trim();
			}
			const result: UsbTransferResultLike = await this.device.transferIn(endpoint.inEndpoint, 512);
			if (result.status !== 'ok' || !result.data) {
				throw new Error(`PlutoSDR command read failed (${result.status})`);
			}
			const chunk = new Uint8Array(
				result.data.buffer,
				result.data.byteOffset,
				result.data.byteLength
			);
			const merged = new Uint8Array(endpoint.rx.length + chunk.length);
			merged.set(endpoint.rx);
			merged.set(chunk, endpoint.rx.length);
			endpoint.rx = merged;
		}
	}

	async command(text: string, pair: 'ops' | 'data' = 'ops'): Promise<number> {
		await this.write(new TextEncoder().encode(`${text}\r\n`), pair);
		const line = await this.readLine(pair);
		const value = Number(line);
		if (!Number.isFinite(value)) throw new Error(`PlutoSDR unexpected response: ${line}`);
		return value;
	}

	async printContext(): Promise<string> {
		const length = await this.command('PRINT');
		if (length < 0) throw new Error('PlutoSDR context query failed');
		const body = await this.readExact(length + 1);
		return new TextDecoder().decode(body.slice(0, length));
	}

	async writeAttr(
		device: IioDevice,
		channel: IioChannel | null,
		attr: string,
		value: string,
		output = false
	) {
		const bytes = new TextEncoder().encode(value);
		let commandText: string;
		if (channel) {
			commandText = `WRITE ${device.id} ${output ? 'OUTPUT' : 'INPUT'} ${channel.id} ${attr} ${bytes.length}`;
		} else {
			commandText = `WRITE ${device.id} ${attr} ${bytes.length}`;
		}
		await this.write(new TextEncoder().encode(`${commandText}\r\n`));
		await this.write(bytes);
		const response = Number(await this.readLine());
		if (response !== bytes.length) {
			throw new Error(
				`PlutoSDR failed to write ${attr} on ${device.name} ${
					channel ? `${output ? 'OUTPUT' : 'INPUT'} ${channel.id} ` : ''
				}(${response})`
			);
		}
	}

	async openDevice(device: IioDevice, samples: number, mask: string, cyclic = false) {
		try {
			await this.controlOut(1, 1);
			const response = await this.command(
				`OPEN ${device.id} ${samples} ${mask}${cyclic ? ' CYCLIC' : ''}`,
				'data'
			);
			if (response < 0) throw new Error(`PlutoSDR could not open ${device.id} (${response})`);
			await this.command('TIMEOUT 10000', 'data');
		} catch (error) {
			await this.controlOut(2, 1).catch(() => undefined);
			throw error;
		}
	}

	async closeDevice(device: IioDevice) {
		await this.command(`CLOSE ${device.id}`, 'data').catch(() => undefined);
		await this.controlOut(2, 1).catch(() => undefined);
	}

	async readBuffer(device: IioDevice, length: number, words: number): Promise<Uint8Array> {
		let response = await this.command(`READBUF ${device.id} ${length}`, 'data');
		if (response <= 0) return new Uint8Array(0);
		let data = new Uint8Array(0);
		let maskRead = false;
		while (response > 0) {
			if (!maskRead) {
				await this.readExact(words * 8 + 1, 'data');
				maskRead = true;
			}
			const chunk = await this.readExact(response, 'data');
			const merged = new Uint8Array(data.length + chunk.length);
			merged.set(data);
			merged.set(chunk, data.length);
			data = merged;
			if (data.length >= length) break;
			response = await this.command(`READBUF ${device.id} ${length - data.length}`, 'data');
		}
		return data;
	}
}

interface ParsedIio {
	phy: IioDevice;
	rx: IioDevice;
	tx: IioDevice;
	channels: IioChannel[];
	mask: string;
	txChannels: IioChannel[];
	txMask: string;
}

function findRxLo(phy: IioDevice): IioChannel | null {
	const outputs = phy.channels.filter(
		(channel) => channel.type === 'output' && channel.attrs.has('frequency')
	);
	return (
		outputs.find((channel) => channel.name === 'RX_LO') ??
		outputs.find((channel) => channel.id === 'altvoltage0') ??
		(outputs.length === 1 ? outputs[0] : null)
	);
}

function findTxLo(phy: IioDevice): IioChannel | null {
	const outputs = phy.channels.filter(
		(channel) => channel.type === 'output' && channel.attrs.has('frequency')
	);
	return (
		outputs.find((channel) => channel.name === 'TX_LO') ??
		outputs.find((channel) => channel.id === 'altvoltage1') ??
		(outputs.length === 2 ? outputs[1] : null)
	);
}

function scanMask(channels: IioChannel[], words: number): string {
	const values = new Array<number>(words).fill(0);
	for (const channel of channels) {
		const index = channel.scanIndex ?? 0;
		values[words - 1 - Math.floor(index / 32)] |= 1 << (index % 32);
	}
	return values.map((value) => value.toString(16).padStart(8, '0')).join('');
}

function parseIio(xml: string): ParsedIio {
	const doc = new DOMParser().parseFromString(xml, 'application/xml');
	const devices: IioDevice[] = [];
	for (const deviceNode of Array.from(doc.querySelectorAll('device'))) {
		const id = deviceNode.getAttribute('id') ?? '';
		const name = deviceNode.getAttribute('name') ?? '';
		const channels: IioChannel[] = [];
		for (const channelNode of Array.from(deviceNode.children).filter(
			(node) => node.tagName === 'channel'
		)) {
			const scan =
				Array.from(channelNode.children).find((node) => node.tagName === 'scan-element') ?? null;
			const attrs = new Set(
				Array.from(channelNode.children)
					.filter((node) => node.tagName === 'attribute')
					.map((node) => node.getAttribute('name') ?? '')
					.filter(Boolean)
			);
			channels.push({
				id: channelNode.getAttribute('id') ?? '',
				name: channelNode.getAttribute('name') ?? '',
				type: channelNode.getAttribute('type') === 'output' ? 'output' : 'input',
				scanIndex: scan ? Number(scan.getAttribute('index')) : null,
				attrs
			});
		}
		devices.push({ id, name, channels });
	}
	const phy = devices.find((device) => device.name === 'ad9361-phy');
	const rx = devices.find((device) => device.name === 'cf-ad9361-lpc');
	const tx = devices.find((device) => device.name === 'cf-ad9361-dds-core-lpc');
	if (!phy || !rx || !tx) throw new Error('PlutoSDR IIO device layout was not recognized');
	const channels = rx.channels.filter(
		(channel) => channel.type === 'input' && channel.scanIndex !== null
	);
	const words = Math.max(1, Math.ceil(rx.channels.length / 32));
	const mask = scanMask(channels, words);
	const txChannels = tx.channels.filter(
		(channel) => channel.type === 'output' && channel.scanIndex !== null
	);
	const txWords = Math.max(1, Math.ceil(tx.channels.length / 32));
	const txMask = scanMask(txChannels, txWords);
	return { phy, rx, tx, channels, mask, txChannels, txMask };
}

export class PlutoDevice {
	readonly info: PlutoInfo;
	private connection: PlutoConnection;
	private parsed: ParsedIio | null = null;
	private receiving = false;
	private tunePending: number | null = null;
	private txSampleRate = 3_840_000;
	private tuneRunning = false;
	private tuneIdle: Promise<void> | null = null;

	private constructor(connection: PlutoConnection, info: PlutoInfo) {
		this.connection = connection;
		this.info = info;
	}

	static async open(device: UsbDeviceLike): Promise<PlutoDevice> {
		const connection = new PlutoConnection(device);
		try {
			await connection.open();
			const xml = await connection.printContext();
			parseIio(xml);
			const model = xml.match(/hw_model" value="([^"]+)"/)?.[1] ?? device.productName ?? 'PlutoSDR';
			return new PlutoDevice(connection, {
				...describePluto(device),
				model,
				sampleRates: SAMPLE_RATES
			});
		} catch (error) {
			await connection.close().catch(() => undefined);
			throw error;
		}
	}

	async configure(
		device: ParsedIio,
		frequencyHz: number,
		sampleRateHz: number,
		gain: number,
		bandwidthHz = Math.min(sampleRateHz, 20_000_000)
	) {
		const phyInput = device.phy.channels.find(
			(channel) => channel.type === 'input' && channel.attrs.has('sampling_frequency')
		);
		const rxLo = findRxLo(device.phy);
		if (!phyInput || !rxLo) throw new Error('PlutoSDR does not expose the expected phy controls');
		// The AD9361 phy runs at its 30.72 MS/s baseband rate; the IIO DMA
		// channels carry the requested browser sample rate.
		await this.connection.writeAttr(device.phy, phyInput, 'sampling_frequency', '30720000');
		for (const channel of device.channels) {
			await this.connection.writeAttr(
				device.rx,
				channel,
				'sampling_frequency',
				String(sampleRateHz)
			);
		}
		await this.connection.writeAttr(
			device.phy,
			phyInput,
			'rf_bandwidth',
			String(Math.max(200_000, Math.min(20_000_000, bandwidthHz)))
		);
		await this.connection.writeAttr(device.phy, phyInput, 'rf_port_select', 'A_BALANCED');
		await this.connection.writeAttr(device.phy, null, 'ensm_mode', 'fdd');
		await this.connection.writeAttr(
			device.phy,
			rxLo,
			'frequency',
			String(Math.round(frequencyHz)),
			true
		);
		await this.connection.writeAttr(device.phy, phyInput, 'gain_control_mode', 'manual');
		await this.connection.writeAttr(
			device.phy,
			phyInput,
			'hardwaregain',
			String(Math.max(0, Math.min(71, Math.round(gain))))
		);
	}

	async startReceive(
		onBlock: (data: Uint8Array) => void,
		options: {
			frequencyHz: number;
			sampleRateHz: number;
			gain: number;
			bandwidthHz?: number;
			blockBytes?: number;
		}
	) {
		const xml = await this.connection.printContext();
		const parsed = parseIio(xml);
		this.parsed = parsed;
		await this.configure(
			parsed,
			options.frequencyHz,
			options.sampleRateHz,
			options.gain,
			options.bandwidthHz
		);
		const bytesPerComplex = parsed.channels.length * 2;
		const samples = Math.max(1024, Math.floor((options.blockBytes ?? 262144) / bytesPerComplex));
		await this.connection.openDevice(parsed.rx, samples, parsed.mask);
		const bytes = samples * bytesPerComplex;
		this.receiving = true;
		try {
			while (this.receiving) {
				const data = await this.connection.readBuffer(
					parsed.rx,
					bytes,
					Math.ceil(parsed.rx.channels.length / 32)
				);
				if (!data.length) break;
				onBlock(data);
			}
		} finally {
			this.receiving = false;
			await this.connection.closeDevice(parsed.rx).catch(() => undefined);
		}
	}

	async startTransmit(options: {
		frequencyHz: number;
		sampleRateHz: number;
		attenuationDb?: number;
		bandwidthHz?: number;
	}) {
		const xml = await this.connection.printContext();
		const parsed = parseIio(xml);
		this.parsed = parsed;
		this.txSampleRate = options.sampleRateHz;
		const phyTx =
			parsed.phy.channels.find(
				(channel) =>
					channel.type === 'output' &&
					channel.id === 'voltage0' &&
					channel.attrs.has('sampling_frequency')
			) ??
			parsed.phy.channels.find(
				(channel) => channel.type === 'output' && channel.attrs.has('sampling_frequency')
			);
		const txLo = findTxLo(parsed.phy);
		const txI =
			parsed.txChannels.find((channel) => channel.name === 'voltage0') ?? parsed.txChannels[0];
		const txQ =
			parsed.txChannels.find((channel) => channel.name === 'voltage1') ?? parsed.txChannels[1];
		if (!phyTx || !txLo || !txI || !txQ) throw new Error('PlutoSDR TX controls were not found');
		await this.connection.writeAttr(
			parsed.phy,
			txLo,
			'frequency',
			String(Math.round(options.frequencyHz)),
			true
		);
		await this.connection.writeAttr(parsed.phy, phyTx, 'sampling_frequency', '30720000', true);
		await this.connection.writeAttr(
			parsed.phy,
			phyTx,
			'rf_bandwidth',
			String(Math.max(200_000, Math.min(2_000_000, options.bandwidthHz ?? 200_000))),
			true
		);
		await this.connection.writeAttr(
			parsed.phy,
			phyTx,
			'hardwaregain',
			String(-Math.abs(options.attenuationDb ?? 10)),
			true
		);
		await this.connection.writeAttr(parsed.phy, phyTx, 'rf_port_select', 'A', true);
		await this.connection.writeAttr(
			parsed.tx,
			txI,
			'sampling_frequency',
			String(options.sampleRateHz),
			true
		);
		await this.connection.writeAttr(
			parsed.tx,
			txQ,
			'sampling_frequency',
			String(options.sampleRateHz),
			true
		);
		await this.connection.writeAttr(parsed.phy, null, 'ensm_mode', 'fdd');
	}

	async writeTransmit(data: ArrayBuffer) {
		const parsed = this.parsed;
		if (!parsed) throw new Error('PlutoSDR transmitter is not configured');
		if (data.byteLength % 4 !== 0) throw new Error('PlutoSDR TX data must be interleaved int16 IQ');
		const samples = data.byteLength / 4;
		if (samples < 1) throw new Error('PlutoSDR TX buffer is empty');
		await this.connection.openDevice(parsed.tx, samples, parsed.txMask, true);
		try {
			await this.connection.write(
				new TextEncoder().encode(`WRITEBUF ${parsed.tx.id} ${data.byteLength}\r\n`),
				'data'
			);
			await this.connection.readLine('data');
			await this.connection.write(new Uint8Array(data), 'data');
			await this.connection.readLine('data');
			// Keep the cyclic TX buffer open long enough for the DMA engine to
			// actually put the samples on the wire before CLOSE stops it.
			const durationMs = (samples / this.txSampleRate) * 1000 + 300;
			await new Promise((resolve) => setTimeout(resolve, durationMs));
		} finally {
			await this.connection.closeDevice(parsed.tx).catch(() => undefined);
		}
	}

	async tune(frequencyHz: number) {
		this.tunePending = frequencyHz;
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
			while (this.tunePending !== null) {
				const target = this.tunePending;
				this.tunePending = null;
				const parsed = this.parsed ?? parseIio(await this.connection.printContext());
				const rxLo = findRxLo(parsed.phy);
				if (!rxLo) throw new Error('PlutoSDR RX LO channel was not found');
				await this.connection.writeAttr(
					parsed.phy,
					rxLo,
					'frequency',
					String(Math.round(target)),
					true
				);
			}
		} finally {
			this.tuneRunning = false;
			this.tunePending = null;
			this.tuneIdle = null;
			resolveIdle();
		}
	}

	stopReceive(): Promise<void> {
		this.receiving = false;
		return Promise.resolve();
	}

	async close() {
		this.receiving = false;
		await this.connection.close();
	}
}
