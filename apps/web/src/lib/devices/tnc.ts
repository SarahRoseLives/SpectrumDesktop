export interface SerialTncOptions {
	baudRate: number;
	dataBits?: 7 | 8;
	stopBits?: 1 | 2;
	parity?: 'none' | 'even' | 'odd';
	flowControl?: 'none' | 'hardware';
}

export interface SerialSignals {
	dataCarrierDetect?: boolean;
	clearToSend?: boolean;
	ringIndicator?: boolean;
	dataSetReady?: boolean;
	dataTerminalReady?: boolean;
	requestToSend?: boolean;
}

export type SerialOptions = SerialTncOptions;
export type SerialInfo = TncInfo;
export type SerialTransport = TncTransport;

export interface BluetoothTncOptions {
	serviceUuid: string;
	txUuid: string;
	rxUuid: string;
}

export interface TncInfo {
	key: string;
	kind: 'serial' | 'bluetooth';
	name: string;
	detail: string;
}

export interface TncTransport {
	info: TncInfo;
	write(data: Uint8Array): Promise<void>;
	onData(handler: (data: Uint8Array) => void): void;
	onClose(handler: (message: string) => void): void;
	setSignals?(signals: SerialSignals): Promise<void>;
	close(): Promise<void>;
}

interface SerialPortInfoLike {
	usbVendorId?: number;
	usbProductId?: number;
}

interface SerialPortLike {
	readable: ReadableStream<Uint8Array> | null;
	writable: WritableStream<Uint8Array> | null;
	open(options: SerialTncOptions): Promise<void>;
	close(): Promise<void>;
	getInfo?(): SerialPortInfoLike;
	setSignals?(signals: SerialSignals): Promise<void>;
}

interface SerialManagerLike {
	requestPort(): Promise<SerialPortLike>;
}

interface BluetoothCharacteristicLike {
	value?: DataView | null;
	startNotifications(): Promise<BluetoothCharacteristicLike>;
	stopNotifications(): Promise<BluetoothCharacteristicLike>;
	writeValueWithoutResponse?(value: BufferSource): Promise<void>;
	writeValue?(value: BufferSource): Promise<void>;
	addEventListener(type: 'characteristicvaluechanged', listener: (event: Event) => void): void;
	removeEventListener(type: 'characteristicvaluechanged', listener: (event: Event) => void): void;
}

interface BluetoothServiceLike {
	getCharacteristic(uuid: string): Promise<BluetoothCharacteristicLike>;
}

interface BluetoothServerLike {
	connected: boolean;
	connect(): Promise<BluetoothServerLike>;
	disconnect(): void;
	getPrimaryService(uuid: string): Promise<BluetoothServiceLike>;
}

interface BluetoothDeviceLike {
	id: string;
	name?: string;
	gatt?: BluetoothServerLike;
	addEventListener?(type: 'gattserverdisconnected', listener: () => void): void;
	removeEventListener?(type: 'gattserverdisconnected', listener: () => void): void;
}

interface BluetoothManagerLike {
	requestDevice(options: {
		acceptAllDevices: boolean;
		optionalServices: string[];
	}): Promise<BluetoothDeviceLike>;
}

function serialManager(): SerialManagerLike | null {
	return (navigator as Navigator & { serial?: SerialManagerLike }).serial ?? null;
}

function bluetoothManager(): BluetoothManagerLike | null {
	return (navigator as Navigator & { bluetooth?: BluetoothManagerLike }).bluetooth ?? null;
}

export function serialSupported(): boolean {
	return serialManager() !== null;
}

export function bluetoothSupported(): boolean {
	return bluetoothManager() !== null;
}

export async function requestSerial(options: SerialOptions): Promise<SerialTransport> {
	return requestSerialTnc(options);
}

export async function requestSerialTnc(options: SerialTncOptions): Promise<TncTransport> {
	const manager = serialManager();
	if (!manager) throw new Error('Web Serial is not available in this browser.');
	const port = await manager.requestPort();
	await port.open({
		baudRate: options.baudRate,
		dataBits: options.dataBits ?? 8,
		stopBits: options.stopBits ?? 1,
		parity: options.parity ?? 'none',
		flowControl: options.flowControl ?? 'none'
	});
	if (!port.readable || !port.writable)
		throw new Error('serial port does not expose read/write streams');
	const reader = port.readable.getReader();
	const info = port.getInfo?.() ?? {};
	const queue: Uint8Array[] = [];
	let handler: ((data: Uint8Array) => void) | null = null;
	let closeHandler: ((message: string) => void) | null = null;
	let closed = false;
	let closeNotified = false;
	let writes = Promise.resolve();
	const notifyClose = (message: string) => {
		if (closed || closeNotified) return;
		closeNotified = true;
		closeHandler?.(message);
	};

	const emit = (data: Uint8Array) => {
		if (handler) handler(data);
		else queue.push(data);
	};

	const readLoop = (async () => {
		try {
			while (!closed) {
				const result = await reader.read();
				if (result.done) break;
				if (result.value) emit(result.value);
			}
		} catch (error) {
			notifyClose(error instanceof Error ? error.message : 'serial port closed');
		}
		notifyClose('serial port closed');
	})();

	const detail = `${options.baudRate} baud / ${options.dataBits ?? 8}${(options.parity ?? 'none')[0].toUpperCase()}${options.stopBits ?? 1}`;
	return {
		info: {
			key: `serial:${info.usbVendorId ?? 0}:${info.usbProductId ?? 0}`,
			kind: 'serial',
			name: 'Serial TNC',
			detail
		},
		write(data) {
			writes = writes.then(async () => {
				const writer = port.writable?.getWriter();
				if (!writer) throw new Error('serial port is not writable');
				try {
					await writer.write(data);
				} finally {
					writer.releaseLock();
				}
			});
			return writes;
		},
		onData(next) {
			handler = next;
			for (const pending of queue.splice(0)) next(pending);
		},
		onClose(next) {
			closeHandler = next;
		},
		async setSignals(signals) {
			if (!port.setSignals) throw new Error('serial port does not support control signals');
			await port.setSignals(signals);
		},
		async close() {
			if (closed) return;
			closed = true;
			await reader.cancel().catch(() => undefined);
			await readLoop;
			await port.close().catch(() => undefined);
		}
	};
}

export async function requestBluetoothTnc(options: BluetoothTncOptions): Promise<TncTransport> {
	const manager = bluetoothManager();
	if (!manager) throw new Error('Web Bluetooth is not available in this browser.');
	const device = await manager.requestDevice({
		acceptAllDevices: true,
		optionalServices: [options.serviceUuid]
	});
	const server = device.gatt;
	if (!server) throw new Error('selected Bluetooth device does not expose GATT');
	await server.connect();
	let service: BluetoothServiceLike;
	let tx: BluetoothCharacteristicLike;
	let rx: BluetoothCharacteristicLike;
	try {
		service = await server.getPrimaryService(options.serviceUuid);
		tx = await service.getCharacteristic(options.txUuid);
		rx = await service.getCharacteristic(options.rxUuid);
	} catch (error) {
		server.disconnect();
		throw error;
	}
	const queue: Uint8Array[] = [];
	let handler: ((data: Uint8Array) => void) | null = null;
	let closeHandler: ((message: string) => void) | null = null;
	let closed = false;
	let closeNotified = false;
	let writes = Promise.resolve();
	const notifyClose = (message: string) => {
		if (closed || closeNotified) return;
		closeNotified = true;
		closeHandler?.(message);
	};

	const onDisconnect = () => notifyClose('Bluetooth TNC disconnected');
	device.addEventListener?.('gattserverdisconnected', onDisconnect);

	const onNotify = (event: Event) => {
		const target = event.target as BluetoothCharacteristicLike | null;
		const value = target?.value;
		if (!value) return;
		const data = new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice();
		if (handler) handler(data);
		else queue.push(data);
	};
	rx.addEventListener('characteristicvaluechanged', onNotify);
	await rx.startNotifications();

	return {
		info: {
			key: `bluetooth:${device.id}`,
			kind: 'bluetooth',
			name: device.name || 'Bluetooth TNC',
			detail: 'BLE UART / KISS'
		},
		write(data) {
			writes = writes.then(async () => {
				if (tx.writeValueWithoutResponse) await tx.writeValueWithoutResponse(data as BufferSource);
				else if (tx.writeValue) await tx.writeValue(data as BufferSource);
				else throw new Error('Bluetooth TNC write characteristic is unavailable');
			});
			return writes;
		},
		onData(next) {
			handler = next;
			for (const pending of queue.splice(0)) next(pending);
		},
		onClose(next) {
			closeHandler = next;
		},
		async close() {
			closed = true;
			device.removeEventListener?.('gattserverdisconnected', onDisconnect);
			rx.removeEventListener('characteristicvaluechanged', onNotify);
			await rx.stopNotifications().catch(() => undefined);
			server.disconnect();
		}
	};
}
