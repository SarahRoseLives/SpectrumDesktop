import { RtlSdr, describeRtlDevice, type RtlSdrInfo, type UsbDeviceLike } from '../sdr/rtl-sdr';
import { HackrfDevice, describeHackrf, type HackrfInfo } from '../sdr/hackrf';
import { AirspyDevice, describeAirspy, type AirspyInfo } from '../sdr/airspy';
import { PlutoDevice, describePluto, type PlutoInfo } from '../sdr/pluto';
import {
	bluetoothSupported,
	requestBluetoothTnc,
	requestSerial,
	requestSerialTnc,
	serialSupported,
	type BluetoothTncOptions,
	type SerialInfo,
	type SerialOptions,
	type SerialTncOptions,
	type TncInfo,
	type TncTransport
} from './tnc';

export type DeviceKind = 'rtl' | 'hackrf' | 'airspy' | 'pluto';

export interface BrokerDeviceInfo {
	key: string;
	kind: DeviceKind;
	name: string;
	manufacturer: string;
	serialNumber: string;
	vendorId: number;
	productId: number;
	usbVersion: string;
}

interface UsbManagerLike {
	requestDevice(options: {
		filters: Array<{ vendorId: number; productId: number }>;
	}): Promise<UsbDeviceLike>;
	getDevices(): Promise<UsbDeviceLike[]>;
	addEventListener(
		type: 'connect' | 'disconnect',
		listener: (event: { device: UsbDeviceLike }) => void
	): void;
	removeEventListener(
		type: 'connect' | 'disconnect',
		listener: (event: { device: UsbDeviceLike }) => void
	): void;
}

export type DeviceErrorCode =
	'unsupported' | 'permission' | 'busy' | 'disconnected' | 'open-failed';

export class DeviceError extends Error {
	readonly code: DeviceErrorCode;

	constructor(code: DeviceErrorCode, message: string) {
		super(message);
		this.name = 'DeviceError';
		this.code = code;
	}
}

export const DEVICE_BROKER_CONTEXT = Symbol('forge-device-broker');

const FILTERS: Record<DeviceKind, Array<{ vendorId: number; productId: number }>> = {
	rtl: [
		{ vendorId: 0x0bda, productId: 0x2832 },
		{ vendorId: 0x0bda, productId: 0x2838 }
	],
	hackrf: [
		{ vendorId: 0x1d50, productId: 0x6089 },
		{ vendorId: 0x1d50, productId: 0x604b },
		{ vendorId: 0x1d50, productId: 0xcc15 }
	],
	airspy: [{ vendorId: 0x1d50, productId: 0x60a1 }],
	pluto: [{ vendorId: 0x0456, productId: 0xb673 }]
};

interface LeaseBase {
	key: string;
	close(): Promise<void>;
}

export interface RtlLease extends LeaseBase {
	kind: 'rtl';
	info: RtlSdrInfo;
	driver: RtlSdr;
}

export interface HackrfLease extends LeaseBase {
	kind: 'hackrf';
	info: HackrfInfo;
	driver: HackrfDevice;
}

export interface AirspyLease extends LeaseBase {
	kind: 'airspy';
	info: AirspyInfo;
	driver: AirspyDevice;
}

export interface PlutoLease extends LeaseBase {
	kind: 'pluto';
	info: PlutoInfo;
	driver: PlutoDevice;
}

export interface TncLease extends LeaseBase {
	kind: 'serial' | 'bluetooth';
	info: TncInfo;
	write(data: Uint8Array): Promise<void>;
	onData(handler: (data: Uint8Array) => void): void;
	onClose(handler: (message: string) => void): void;
	setSignals?(signals: import('./tnc').SerialSignals): Promise<void>;
}

export interface SerialLease extends Omit<TncLease, 'kind' | 'info'> {
	kind: 'serial';
	info: SerialInfo;
}

export type DeviceLease =
	RtlLease | HackrfLease | AirspyLease | PlutoLease | TncLease | SerialLease;

function usbManager(): UsbManagerLike | null {
	return (navigator as Navigator & { usb?: UsbManagerLike }).usb ?? null;
}

function kindFor(vendorId: number, productId: number): DeviceKind | null {
	if (
		FILTERS.rtl.some((filter) => filter.vendorId === vendorId && filter.productId === productId)
	) {
		return 'rtl';
	}
	if (
		FILTERS.hackrf.some((filter) => filter.vendorId === vendorId && filter.productId === productId)
	) {
		return 'hackrf';
	}
	if (
		FILTERS.airspy.some((filter) => filter.vendorId === vendorId && filter.productId === productId)
	) {
		return 'airspy';
	}
	if (
		FILTERS.pluto.some((filter) => filter.vendorId === vendorId && filter.productId === productId)
	) {
		return 'pluto';
	}
	return null;
}

function deviceKey(device: UsbDeviceLike, kind: DeviceKind): string {
	return `${kind}:${device.vendorId}:${device.productId}:${device.serialNumber || 'no-serial'}`;
}

function describe(device: UsbDeviceLike, kind: DeviceKind): BrokerDeviceInfo {
	const base =
		kind === 'rtl'
			? describeRtlDevice(device)
			: kind === 'hackrf'
				? describeHackrf(device)
				: kind === 'airspy'
					? describeAirspy(device)
					: describePluto(device);
	return {
		key: deviceKey(device, kind),
		kind,
		...base
	};
}

export class DeviceBroker {
	private readonly known = new Map<string, UsbDeviceLike>();
	private readonly leases = new Map<string, DeviceLease>();
	private readonly releases = new Map<string, () => void>();
	private readonly pendingLocks = new Set<string>();
	private started = false;

	private onConnect = (event: { device: UsbDeviceLike }) => {
		const kind = kindFor(event.device.vendorId, event.device.productId);
		if (!kind) return;
		this.remember(event.device, kind);
	};

	private onDisconnect = (event: { device: UsbDeviceLike }) => {
		const kind = kindFor(event.device.vendorId, event.device.productId);
		if (!kind) return;
		const key = deviceKey(event.device, kind);
		this.known.delete(key);
		const lease = this.leases.get(key);
		if (lease) void this.forceClose(lease);
	};

	get available(): boolean {
		return usbManager() !== null;
	}

	get serialAvailable(): boolean {
		return serialSupported();
	}

	get bluetoothAvailable(): boolean {
		return bluetoothSupported();
	}

	start() {
		if (this.started) return;
		const manager = usbManager();
		if (!manager) return;
		this.started = true;
		manager.addEventListener('connect', this.onConnect);
		manager.addEventListener('disconnect', this.onDisconnect);
		void this.refresh();
	}

	async refresh(): Promise<BrokerDeviceInfo[]> {
		const manager = usbManager();
		if (!manager) return [];
		const devices = await manager.getDevices();
		for (const device of devices) {
			const kind = kindFor(device.vendorId, device.productId);
			if (kind) this.remember(device, kind);
		}
		return this.list();
	}

	async dispose() {
		const manager = usbManager();
		if (manager) {
			manager.removeEventListener('connect', this.onConnect);
			manager.removeEventListener('disconnect', this.onDisconnect);
		}
		this.started = false;
		for (const lease of [...this.leases.values()]) await this.forceClose(lease);
		this.known.clear();
	}

	list(kind?: DeviceKind): BrokerDeviceInfo[] {
		return [...this.known.values()]
			.map((device) => describe(device, kindFor(device.vendorId, device.productId) as DeviceKind))
			.filter((device) => kind === undefined || device.kind === kind);
	}

	async requestDevice(kind: DeviceKind): Promise<BrokerDeviceInfo> {
		const manager = usbManager();
		if (!manager) throw new DeviceError('unsupported', 'WebUSB is not available in this browser.');
		try {
			const device = await manager.requestDevice({ filters: FILTERS[kind] });
			const actualKind = kindFor(device.vendorId, device.productId);
			if (actualKind !== kind) {
				throw new DeviceError('unsupported', `selected device is not a supported ${kind} device`);
			}
			this.remember(device, kind);
			return describe(device, kind);
		} catch (error) {
			if (error instanceof DeviceError) throw error;
			throw new DeviceError('permission', error instanceof Error ? error.message : String(error));
		}
	}

	async openRtl(
		key: string,
		options: { ppm?: number; gain?: number | null; biasTee?: boolean } = {}
	): Promise<RtlLease> {
		const device = this.requireDevice(key, 'rtl');
		this.assertNotLeased(key);
		const release = await this.acquire(key);
		try {
			const driver = new RtlSdr(device);
			await driver.open({
				ppm: options.ppm ?? 0,
				gain: options.gain ?? null,
				biasTee: options.biasTee
			});
			const lease: RtlLease = {
				kind: 'rtl',
				key,
				info: driver.info,
				driver,
				close: async () => {
					await this.closeRtlLease(lease);
				}
			};
			this.leases.set(key, lease);
			this.releases.set(key, release.release);
			return lease;
		} catch (error) {
			release.release();
			throw new DeviceError('open-failed', error instanceof Error ? error.message : String(error));
		}
	}

	async openAirspy(key: string): Promise<AirspyLease> {
		const device = this.requireDevice(key, 'airspy');
		this.assertNotLeased(key);
		const release = await this.acquire(key);
		try {
			const driver = await AirspyDevice.open(device);
			const lease: AirspyLease = {
				kind: 'airspy',
				key,
				info: driver.info,
				driver,
				close: async () => {
					await this.closeAirspyLease(lease);
				}
			};
			this.leases.set(key, lease);
			this.releases.set(key, release.release);
			return lease;
		} catch (error) {
			release.release();
			throw new DeviceError('open-failed', error instanceof Error ? error.message : String(error));
		}
	}

	async openPluto(key: string): Promise<PlutoLease> {
		const device = this.requireDevice(key, 'pluto');
		this.assertNotLeased(key);
		const release = await this.acquire(key);
		try {
			const driver = await PlutoDevice.open(device);
			const lease: PlutoLease = {
				kind: 'pluto',
				key,
				info: driver.info,
				driver,
				close: async () => {
					await this.closePlutoLease(lease);
				}
			};
			this.leases.set(key, lease);
			this.releases.set(key, release.release);
			return lease;
		} catch (error) {
			release.release();
			throw new DeviceError('open-failed', error instanceof Error ? error.message : String(error));
		}
	}

	async openHackrf(key: string): Promise<HackrfLease> {
		const device = this.requireDevice(key, 'hackrf');
		this.assertNotLeased(key);
		const release = await this.acquire(key);
		try {
			const driver = await HackrfDevice.open(device);
			const lease: HackrfLease = {
				kind: 'hackrf',
				key,
				info: driver.info,
				driver,
				close: async () => {
					await this.closeHackrfLease(lease);
				}
			};
			this.leases.set(key, lease);
			this.releases.set(key, release.release);
			return lease;
		} catch (error) {
			release.release();
			throw new DeviceError('open-failed', error instanceof Error ? error.message : String(error));
		}
	}

	async openSerial(options: SerialOptions): Promise<SerialLease> {
		const transport = await requestSerial(options);
		return (await this.registerTnc(transport)) as SerialLease;
	}

	async openSerialTnc(options: SerialTncOptions): Promise<TncLease> {
		const transport = await requestSerialTnc(options);
		return this.registerTnc(transport);
	}

	async openBluetoothTnc(options: BluetoothTncOptions): Promise<TncLease> {
		const transport = await requestBluetoothTnc(options);
		return this.registerTnc(transport);
	}

	private async registerTnc(transport: TncTransport): Promise<TncLease> {
		let release: { release: () => void };
		try {
			release = await this.acquire(transport.info.key);
		} catch (error) {
			await transport.close().catch(() => undefined);
			throw error;
		}
		try {
			const key = transport.info.key;
			const lease: TncLease = {
				kind: transport.info.kind,
				key,
				...transport,
				close: async () => {
					if (this.leases.get(key) !== lease) return;
					await transport.close().catch(() => undefined);
					this.leases.delete(key);
					this.releaseLock(key);
				}
			};
			this.leases.set(key, lease);
			this.releases.set(key, release.release);
			return lease;
		} catch (error) {
			await transport.close().catch(() => undefined);
			release.release();
			throw new DeviceError('open-failed', error instanceof Error ? error.message : String(error));
		}
	}

	private remember(device: UsbDeviceLike, kind: DeviceKind) {
		this.known.set(deviceKey(device, kind), device);
	}

	private requireDevice(key: string, kind: DeviceKind): UsbDeviceLike {
		const device = this.known.get(key);
		if (!device || kindFor(device.vendorId, device.productId) !== kind) {
			throw new DeviceError('disconnected', `${kind} device is no longer connected`);
		}
		return device;
	}

	private assertNotLeased(key: string) {
		if (this.leases.has(key)) throw new DeviceError('busy', 'device is already in use');
	}

	private async acquire(key: string): Promise<{ release: () => void }> {
		if (this.pendingLocks.has(key)) throw new DeviceError('busy', 'device is being opened');
		this.pendingLocks.add(key);
		let released = false;
		let finish!: () => void;
		const held = new Promise<void>((resolve) => {
			finish = resolve;
		});
		let acquired!: (value: boolean) => void;
		const acquiredPromise = new Promise<boolean>((resolve) => {
			acquired = resolve;
		});
		const locks = (navigator as Navigator & { locks?: LockManager }).locks;
		if (locks) {
			void locks
				.request(`forge-usb:${key}`, { ifAvailable: true }, async (lock) => {
					acquired(Boolean(lock));
					if (lock) await held;
				})
				.catch(() => acquired(false));
		} else {
			acquired(true);
		}
		const got = await acquiredPromise;
		this.pendingLocks.delete(key);
		if (!got) {
			finish();
			throw new DeviceError('busy', 'device is in use by another SpectrumDesktop tab');
		}
		return {
			release: () => {
				if (released) return;
				released = true;
				finish();
			}
		};
	}

	private async closeRtlLease(lease: RtlLease) {
		if (this.leases.get(lease.key) !== lease) return;
		await lease.driver.close().catch(() => undefined);
		this.leases.delete(lease.key);
		this.releaseLock(lease.key);
	}

	private async closeHackrfLease(lease: HackrfLease) {
		if (this.leases.get(lease.key) !== lease) return;
		await lease.driver.close().catch(() => undefined);
		this.leases.delete(lease.key);
		this.releaseLock(lease.key);
	}

	private async closeAirspyLease(lease: AirspyLease) {
		if (this.leases.get(lease.key) !== lease) return;
		await lease.driver.close().catch(() => undefined);
		this.leases.delete(lease.key);
		this.releaseLock(lease.key);
	}

	private async closePlutoLease(lease: PlutoLease) {
		if (this.leases.get(lease.key) !== lease) return;
		await lease.driver.close().catch(() => undefined);
		this.leases.delete(lease.key);
		this.releaseLock(lease.key);
	}

	private async forceClose(lease: DeviceLease) {
		if (lease.kind === 'rtl') await this.closeRtlLease(lease);
		else if (lease.kind === 'hackrf') await this.closeHackrfLease(lease);
		else if (lease.kind === 'airspy') await this.closeAirspyLease(lease);
		else if (lease.kind === 'pluto') await this.closePlutoLease(lease);
		else await lease.close();
	}

	private releaseLock(key: string) {
		this.releases.get(key)?.();
		this.releases.delete(key);
	}
}
