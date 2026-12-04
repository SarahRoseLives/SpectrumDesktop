/*
 * Clean-room Mode S / ADS-B decoder.
 * SpectrumDesktop original implementation. Published Mode S formats and
 * constants only; no dump1090 or other GPL decoder source is copied.
 */

export const TARGET_RATE = 4_000_000;
export const SAMPLES_PER_BIT = 4;
export const PREAMBLE_SAMPLES = 32;
export const MESSAGE_SAMPLES = 480;
const MODE_S_POLY = 0xfff409;

const CALLSIGN_CHARS = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ#####_###############0123456789######';

export function hexBytes(hex) {
	const text = String(hex).replace(/\s+/g, '').toUpperCase();
	if (text.length % 2 !== 0 || !/^[0-9A-F]+$/.test(text)) return new Uint8Array();
	const out = new Uint8Array(text.length / 2);
	for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(text.slice(i * 2, i * 2 + 2), 16);
	return out;
}

export function bytesHex(bytes) {
	return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function bytesBits(bytes) {
	const bits = new Uint8Array(bytes.length * 8);
	for (let i = 0; i < bytes.length; i += 1) {
		for (let bit = 0; bit < 8; bit += 1) bits[i * 8 + bit] = (bytes[i] >> (7 - bit)) & 1;
	}
	return bits;
}

export function readBits(bits, start, length) {
	let value = 0;
	for (let i = 0; i < length; i += 1) value = (value << 1) | (bits[start + i] ?? 0);
	return value;
}

export function modeSCrcValid(bytes) {
	if (bytes.length !== 14) return false;
	let remainder = 0;
	for (const byte of bytes) {
		for (let bit = 7; bit >= 0; bit -= 1) {
			const top = (remainder >> 23) & 1;
			remainder = ((remainder << 1) & 0xffffff) | ((byte >> bit) & 1);
			if (top) remainder ^= MODE_S_POLY;
		}
	}
	return remainder === 0;
}

function decodeAltitude(code) {
	if (!code) return null;
	if ((code & 0x10) === 0) return null;
	const n = ((code & 0x0fe0) >> 1) | (code & 0x000f);
	return n * 25 - 1000;
}

function decodeCallsign(bits, start) {
	let text = '';
	for (let i = 0; i < 8; i += 1) {
		const code = readBits(bits, start + i * 6, 6);
		text += CALLSIGN_CHARS[code] ?? '#';
	}
	return text.replace(/[#_]/g, ' ').replace(/\s+/g, ' ').trim();
}

function mod(value, divisor) {
	const result = value % divisor;
	return result < 0 ? result + divisor : result;
}

export function cprNL(lat) {
	const abs = Math.abs(lat);
	if (abs === 0) return 59;
	if (abs === 87) return 2;
	if (abs > 87) return 1;
	const nz = 15;
	const a = 1 - Math.cos(Math.PI / (2 * nz));
	const b = Math.cos((Math.PI / 180) * lat) ** 2;
	return Math.floor((2 * Math.PI) / Math.acos(1 - a / b));
}

export function decodeCPR(even, odd, useOdd) {
	if (!even || !odd) return null;
	if (Math.abs(even.receivedAt - odd.receivedAt) > 10_000) return null;
	const latEven = (even.cprLat ?? even.lat) / 131072;
	const latOdd = (odd.cprLat ?? odd.lat) / 131072;
	const j = Math.floor(59 * latEven - 60 * latOdd + 0.5);
	let decodedLatEven = 6 * (mod(j, 60) + latEven);
	let decodedLatOdd = (360 / 59) * (mod(j, 59) + latOdd);
	if (decodedLatEven >= 270) decodedLatEven -= 360;
	if (decodedLatOdd >= 270) decodedLatOdd -= 360;
	const nl = cprNL(decodedLatEven);
	if (nl !== cprNL(decodedLatOdd)) return null;
	const lat = useOdd ? decodedLatOdd : decodedLatEven;
	const ni = Math.max(nl - (useOdd ? 1 : 0), 1);
	const lonEven = (even.cprLon ?? even.lon) / 131072;
	const lonOdd = (odd.cprLon ?? odd.lon) / 131072;
	const m = Math.floor(lonEven * (nl - 1) - lonOdd * nl + 0.5);
	const lonFraction = useOdd ? lonOdd : lonEven;
	let lon = (360 / ni) * (mod(m, ni) + lonFraction);
	if (lon >= 180) lon -= 360;
	if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
		return null;
	}
	return { lat, lon };
}

function parsePosition(bits, frame) {
	const altitudeCode = readBits(bits, 8, 12);
	frame.altitudeFt = decodeAltitude(altitudeCode);
	frame.odd = readBits(bits, 21, 1) === 1;
	frame.cprLat = readBits(bits, 22, 17);
	frame.cprLon = readBits(bits, 39, 17);
}

function parseVelocity(bits, frame) {
	const subtype = readBits(bits, 5, 3);
	if (subtype !== 1 && subtype !== 2) return;
	const ewRaw = readBits(bits, 14, 10);
	const nsRaw = readBits(bits, 25, 10);
	const ew = (ewRaw - 1) * (readBits(bits, 13, 1) ? -1 : 1);
	const ns = (nsRaw - 1) * (readBits(bits, 24, 1) ? -1 : 1);
	if (ewRaw === 0 || nsRaw === 0) return;
	frame.groundSpeedKt = Math.trunc(Math.hypot(ew, ns));
	frame.trackDeg = (Math.atan2(ew, ns) * 180) / Math.PI;
	if (frame.trackDeg < 0) frame.trackDeg += 360;
	const vrSign = readBits(bits, 36, 1);
	const vrMag = readBits(bits, 37, 9);
	frame.verticalRateFpm = vrMag === 0 ? 0 : (vrMag - 1) * 64 * (vrSign ? -1 : 1);
	frame.velocitySubtype = subtype;
}

export function parseHexFrame(hex, receivedAt = Date.now()) {
	const bytes = hexBytes(hex);
	return parseFrame(bytes, receivedAt);
}

export function parseFrame(bytes, receivedAt = Date.now()) {
	if (bytes.length !== 14 || !modeSCrcValid(bytes)) return null;
	const df = bytes[0] >> 3;
	if (df !== 17 && df !== 18) return null;
	const icao = bytesHex(bytes.subarray(1, 4));
	const me = bytes.subarray(4, 11);
	const bits = bytesBits(me);
	const typeCode = readBits(bits, 0, 5);
	const frame = {
		icao,
		df,
		typeCode,
		receivedAt,
		hex: bytesHex(bytes)
	};
	if (typeCode >= 1 && typeCode <= 4) {
		frame.callsign = decodeCallsign(bits, 8);
		frame.category = readBits(bits, 5, 3);
	} else if (typeCode >= 9 && typeCode <= 18) {
		parsePosition(bits, frame);
	} else if (typeCode === 19) {
		parseVelocity(bits, frame);
	}
	return frame;
}

function magnitude(i, q) {
	return Math.abs(i - 128) + Math.abs(q - 128);
}

function preambleScore(samples, offset) {
	const high =
		samples[offset] + samples[offset + 1] +
		samples[offset + 4] + samples[offset + 5] +
		samples[offset + 14] + samples[offset + 15] +
		samples[offset + 18] + samples[offset + 19];
	const low =
		samples[offset + 2] + samples[offset + 3] +
		samples[offset + 6] + samples[offset + 7] +
		samples[offset + 8] + samples[offset + 9] +
		samples[offset + 10] + samples[offset + 11] +
		samples[offset + 12] + samples[offset + 13] +
		samples[offset + 16] + samples[offset + 17];
	return { high, low };
}

export class AdsbDemodulator {
	constructor({ onFrame = null, sourceRate = 2_400_000, format = 'u8' } = {}) {
		this.onFrame = onFrame;
		this.sourceRate = Number(sourceRate) || 2_400_000;
		this.format = format === 'u16le12' ? 'u16le12' : 'u8';
		this.phase = 0;
		this.previousI = 0;
		this.previousQ = 0;
		this.hasPrevious = false;
		this.samples = [];
		this.processed = 0;
	}

	feed(buffer) {
		const bytes = new Uint8Array(buffer);
		const input = this.format === 'u16le12' ? convertU16(bytes) : bytes;
		if (input.length < 2) return;
		const step = this.sourceRate / TARGET_RATE;
		for (let pair = 0; pair + 1 < input.length; pair += 2) {
			const i = input[pair];
			const q = input[pair + 1];
			if (!this.hasPrevious) {
				this.previousI = i;
				this.previousQ = q;
				this.hasPrevious = true;
				continue;
			}
			while (this.phase <= 1) {
				const fi = this.previousI + (i - this.previousI) * this.phase;
				const fq = this.previousQ + (q - this.previousQ) * this.phase;
				this.samples.push(magnitude(fi, fq));
				this.phase += step;
			}
			this.phase -= 1;
			this.previousI = i;
			this.previousQ = q;
		}
		this.scan();
	}

	reset() {
		this.phase = 0;
		this.hasPrevious = false;
		this.samples = [];
		this.processed = 0;
	}

	scan() {
		while (this.samples.length - this.processed >= MESSAGE_SAMPLES) {
			const offset = this.processed;
			const { high, low } = preambleScore(this.samples, offset);
			if (high > 24 && high > low * 1.35) {
				const bits = [];
				let valid = true;
				for (let bit = 0; bit < 112; bit += 1) {
					const start = offset + PREAMBLE_SAMPLES + bit * SAMPLES_PER_BIT;
					const first = this.samples[start] + this.samples[start + 1];
					const second = this.samples[start + 2] + this.samples[start + 3];
					if (first + second < 16) {
						valid = false;
						break;
					}
					bits.push(first > second ? 1 : 0);
				}
				if (valid) {
					const bytes = new Uint8Array(14);
					for (let i = 0; i < 112; i += 1) {
						if (bits[i]) bytes[i >> 3] |= 0x80 >> (i & 7);
					}
					if (modeSCrcValid(bytes)) {
						const frame = parseFrame(bytes);
						if (frame) this.onFrame?.(frame);
						this.processed += MESSAGE_SAMPLES;
						continue;
					}
				}
			}
			this.processed += 1;
		}
		if (this.processed > 4096) {
			this.samples.splice(0, this.processed);
			this.processed = 0;
		}
	}
}

function convertU16(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const out = new Uint8Array(Math.floor(bytes.byteLength / 2));
	for (let i = 0; i < out.length; i += 1) out[i] = view.getUint16(i * 2, true) >> 4;
	return out;
}

export class AdsbTracker {
	constructor({ maxAgeMs = 300_000 } = {}) {
		this.aircraft = new Map();
		this.maxAgeMs = maxAgeMs;
	}

	update(frame) {
		if (!frame?.icao) return null;
		const now = frame.receivedAt ?? Date.now();
		let aircraft = this.aircraft.get(frame.icao);
		if (!aircraft) {
			aircraft = {
				icao: frame.icao,
				firstSeen: now,
				lastSeen: now,
				messages: 0,
				callsign: '',
				lat: null,
				lon: null,
				altitudeFt: null,
				groundSpeedKt: null,
				trackDeg: null,
				verticalRateFpm: null,
				lastPositionAt: 0
			};
			this.aircraft.set(frame.icao, aircraft);
		}
		aircraft.lastSeen = now;
		aircraft.messages += 1;
		if (frame.callsign) aircraft.callsign = frame.callsign;
		if (frame.altitudeFt !== null && frame.altitudeFt !== undefined) {
			aircraft.altitudeFt = frame.altitudeFt;
		}
		if (frame.groundSpeedKt !== undefined) {
			aircraft.groundSpeedKt = frame.groundSpeedKt;
			aircraft.trackDeg = frame.trackDeg;
			aircraft.verticalRateFpm = frame.verticalRateFpm;
		}
		if (frame.cprLat !== undefined && frame.cprLon !== undefined) {
			const cpr = {
				lat: frame.cprLat,
				lon: frame.cprLon,
				receivedAt: now
			};
			if (frame.odd) aircraft.cprOdd = cpr;
			else aircraft.cprEven = cpr;
			if (aircraft.cprEven && aircraft.cprOdd) {
				const position = decodeCPR(aircraft.cprEven, aircraft.cprOdd, Boolean(frame.odd));
				if (position) {
					aircraft.lat = position.lat;
					aircraft.lon = position.lon;
					aircraft.lastPositionAt = now;
				}
			}
		}
		this.prune(now);
		return aircraft;
	}

	prune(now = Date.now()) {
		for (const [icao, aircraft] of this.aircraft) {
			if (now - aircraft.lastSeen > this.maxAgeMs) this.aircraft.delete(icao);
		}
	}

	list() {
		return [...this.aircraft.values()].sort((a, b) => b.lastSeen - a.lastSeen);
	}

	withPosition() {
		return this.list().filter((aircraft) => aircraft.lat !== null && aircraft.lon !== null);
	}
}
