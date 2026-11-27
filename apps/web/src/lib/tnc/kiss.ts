export const FEND = 0xc0;
export const FESC = 0xdb;
export const TFEND = 0xdc;
export const TFESC = 0xdd;

export interface KissFrame {
	port: number;
	command: number;
	data: Uint8Array;
}

export interface Ax25Address {
	call: string;
	ssid: number;
	repeated?: boolean;
}

export interface Ax25Frame {
	destination: Ax25Address;
	source: Ax25Address;
	path: Ax25Address[];
	control: number;
	pid?: number;
	info: Uint8Array;
}

export interface Ax25UiInput {
	source: string;
	destination: string;
	path?: string[];
	info: string | Uint8Array;
}

const KISS_TYPES = [
	'data',
	'txdelay',
	'p',
	'slottime',
	'txtail',
	'fullduplex',
	'sethardware',
	'unknown'
];

export function kissTypeName(command: number): string {
	return KISS_TYPES[command & 0x0f] ?? `type-${command & 0x0f}`;
}

export function encodeKissFrame(command: number, data: Uint8Array): Uint8Array {
	const escaped: number[] = [];
	const push = (byte: number) => {
		if (byte === FEND) escaped.push(FESC, TFEND);
		else if (byte === FESC) escaped.push(FESC, TFESC);
		else escaped.push(byte);
	};
	push(command & 0xff);
	for (const byte of data) push(byte);
	return Uint8Array.from([FEND, ...escaped, FEND]);
}

export class KissDecoder {
	private buffer: number[] = [];
	private escaping = false;
	private readonly onFrame: (frame: KissFrame) => void;

	constructor(onFrame: (frame: KissFrame) => void) {
		this.onFrame = onFrame;
	}

	push(bytes: Uint8Array) {
		for (const byte of bytes) {
			if (byte === FEND) {
				if (this.buffer.length > 0) {
					const command = this.buffer[0];
					this.onFrame({
						port: (command >> 4) & 0x0f,
						command: command & 0x0f,
						data: Uint8Array.from(this.buffer.slice(1))
					});
				}
				this.buffer = [];
				this.escaping = false;
				continue;
			}
			if (this.escaping) {
				if (byte === TFEND) this.buffer.push(FEND);
				else if (byte === TFESC) this.buffer.push(FESC);
				else this.buffer.push(byte);
				this.escaping = false;
				continue;
			}
			if (byte === FESC) {
				this.escaping = true;
				continue;
			}
			this.buffer.push(byte);
		}
	}
}

export function parseAddress(value: string): Ax25Address {
	const match = value
		.trim()
		.toUpperCase()
		.match(/^([A-Z0-9]{1,6})(?:-(\d{1,2}))?$/);
	if (!match) throw new Error(`invalid AX.25 callsign: ${value}`);
	const ssid = match[2] === undefined ? 0 : Number(match[2]);
	if (ssid < 0 || ssid > 15) throw new Error(`invalid AX.25 SSID: ${value}`);
	return { call: match[1], ssid };
}

function addressBytes(address: Ax25Address, last: boolean): Uint8Array {
	const call = address.call.toUpperCase().padEnd(6, ' ').slice(0, 6);
	const bytes = new Uint8Array(7);
	for (let index = 0; index < 6; index += 1) bytes[index] = call.charCodeAt(index) << 1;
	bytes[6] = 0x60 | ((address.ssid & 0x0f) << 1) | (address.repeated ? 0x80 : 0) | (last ? 1 : 0);
	return bytes;
}

function readAddress(data: Uint8Array, offset: number): { address: Ax25Address; last: boolean } {
	if (offset + 7 > data.length) throw new Error('truncated AX.25 address');
	let call = '';
	for (let index = 0; index < 6; index += 1) call += String.fromCharCode(data[offset + index] >> 1);
	const ssidByte = data[offset + 6];
	return {
		address: {
			call: call.trim(),
			ssid: (ssidByte >> 1) & 0x0f,
			repeated: (ssidByte & 0x80) !== 0
		},
		last: (ssidByte & 1) !== 0
	};
}

export function formatAddress(address: Ax25Address): string {
	return address.ssid > 0 ? `${address.call}-${address.ssid}` : address.call;
}

export function encodeAx25UiFrame(input: Ax25UiInput): Uint8Array {
	const destination = parseAddress(input.destination);
	const source = parseAddress(input.source);
	const path = (input.path ?? []).filter(Boolean).map(parseAddress);
	const addresses: Uint8Array[] = [];
	addresses.push(addressBytes(destination, false));
	addresses.push(addressBytes(source, path.length === 0));
	path.forEach((address, index) =>
		addresses.push(addressBytes(address, index === path.length - 1))
	);
	const info = typeof input.info === 'string' ? new TextEncoder().encode(input.info) : input.info;
	const frame = new Uint8Array(addresses.length * 7 + 2 + info.length);
	let offset = 0;
	for (const address of addresses) {
		frame.set(address, offset);
		offset += address.length;
	}
	frame[offset++] = 0x03; // UI
	frame[offset++] = 0xf0; // no layer 3
	frame.set(info, offset);
	return frame;
}

export function parseAx25(data: Uint8Array): Ax25Frame | null {
	if (data.length < 16) return null;
	const addresses: Ax25Address[] = [];
	let offset = 0;
	let last = false;
	while (!last && offset + 7 <= data.length && addresses.length < 10) {
		const parsed = readAddress(data, offset);
		addresses.push(parsed.address);
		last = parsed.last;
		offset += 7;
	}
	if (addresses.length < 2 || offset >= data.length) return null;
	const control = data[offset];
	offset += 1;
	let pid: number | undefined;
	if (control === 0x03 && offset < data.length) {
		pid = data[offset];
		offset += 1;
	}
	return {
		destination: addresses[0],
		source: addresses[1],
		path: addresses.slice(2),
		control,
		pid,
		info: data.slice(offset)
	};
}

export function formatAx25Path(frame: Ax25Frame): string {
	return frame.path
		.map((address) => `${formatAddress(address)}${address.repeated ? '*' : ''}`)
		.join(',');
}

export function decodeAx25Info(frame: Ax25Frame): string {
	const text = new TextDecoder().decode(frame.info);
	return [...text]
		.map((character) => {
			const code = character.charCodeAt(0);
			return code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d ? '·' : character;
		})
		.join('');
}

export function toHex(data: Uint8Array, max = 64): string {
	const view = data.subarray(0, max);
	return [...view].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
