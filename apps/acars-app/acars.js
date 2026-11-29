// @ts-nocheck
/*
 * Clean-room ACARS VHF AM-MSK decoder and channelizer.
 * SpectrumDesktop original implementation. acarsdec was used only as a
 * behavioral reference; no acarsdec source was copied.
 */

export const ACARS_INPUT_RATE = 2_400_000;
export const ACARS_AUDIO_RATE = 12_500;
const BIT_RATE = 2400;
const FLEN = Math.floor(ACARS_AUDIO_RATE / 1200) + 1;
const MFLTOVER = 12;
const FLENO = FLEN * MFLTOVER + 1;
const PLLG = 38e-4;
const PLLC = 0.52;
const SYN = 0x16;
const SOH = 0x01;
const ETX = 0x03;
const ETB = 0x17;
const DEL = 0x7f;

const FILTER = new Float32Array(FLENO);
for (let index = 0; index < FLENO; index += 1) {
	const value = Math.cos((2 * Math.PI * 600 * (index - (FLENO - 1) / 2)) / ACARS_AUDIO_RATE / MFLTOVER);
	FILTER[index] = value > 0 ? value : 0;
}

function mask(value) {
	return value & 0x7f;
}

function ascii(value) {
	const code = mask(value);
	return code >= 32 && code < 127 ? String.fromCharCode(code) : '.';
}

export class AcarsMessageDecoder {
	constructor({ onMessage = null } = {}) {
		this.onMessage = onMessage;
		this.reset();
	}

	reset() {
		this.state = 'syn';
		this.outbits = 0;
		this.nbits = 8;
		this.text = [];
		this.crc = [];
		this.crcIndex = 0;
		this.channel = 0;
		this.lastMessage = '';
	}

	putBit(positive) {
		this.outbits = (this.outbits >>> 1) | (positive ? 0x80 : 0);
		this.nbits -= 1;
		if (this.nbits <= 0) this.byteReceived(this.outbits & 0xff);
	}

	byteReceived(value) {
		if (this.state === 'syn') {
			if (value === SYN || value === (~SYN & 0xff)) {
				this.state = 'syn2';
				this.nbits = 8;
				return;
			}
			this.nbits = 1;
			return;
		}
		if (this.state === 'syn2') {
			if (value === SYN) {
				this.state = 'soh';
				this.nbits = 8;
				return;
			}
			if (value === (~SYN & 0xff)) {
				this.nbits = 8;
				return;
			}
			this.reset();
			return;
		}
		if (this.state === 'soh') {
			if (value === SOH) {
				this.state = 'text';
				this.text = [];
				this.crc = [];
				this.crcIndex = 0;
				this.nbits = 8;
				return;
			}
			this.reset();
			return;
		}
		if (this.state === 'text') {
			this.text.push(value);
			if (value === ETX || value === ETB) {
				this.state = 'crc1';
				this.nbits = 8;
				return;
			}
			if (this.text.length > 240) {
				this.reset();
				return;
			}
			this.nbits = 8;
			return;
		}
		if (this.state === 'crc1') {
			this.crc[0] = value;
			this.state = 'crc2';
			this.nbits = 8;
			return;
		}
		if (this.state === 'crc2') {
			this.crc[1] = value;
			this.messageReceived();
			this.state = 'done';
			this.nbits = 8;
			return;
		}
		this.reset();
	}

	messageReceived() {
		const body = this.text.map(mask);
		if (!body.length) return;
		const end = body.findIndex((value) => value === ETX || value === ETB);
		const payload = end >= 0 ? body.slice(0, end) : body;
		if (payload.length < 12) return;
		const mode = payload[0] ?? 0;
		const address = payload.slice(1, 8).map(ascii).join('').replace(/^\.+|\.+$/g, '').trim();
		const ackByte = payload[8] ?? 0;
		const ack = ackByte === 0x15 ? 'NAK' : ackByte === 0x06 ? 'ACK' : '';
		const label = payload.slice(9, 11).map(ascii).join('').trim();
		const block = String.fromCharCode(payload[11] ?? 0);
		const text = payload
			.slice(12)
			.filter((value) => value !== 0x02 && value !== 0x7f)
			.map(ascii)
			.join('')
			.trim();
		const key = `${address}|${label}|${block}|${text}`;
		if (key === this.lastMessage) return;
		this.lastMessage = key;
		this.onMessage?.({
			mode: String.fromCharCode(mode),
			address,
			ack,
			label,
			block,
			text,
			raw: payload.map((value) => value.toString(16).padStart(2, '0')).join(' '),
			crc: this.crc.map((value) => value.toString(16).padStart(2, '0')).join(' ')
		});
	}
}

export class AcarsMskDemodulator {
	constructor({ onMessage = null } = {}) {
		this.onMessage = onMessage;
		this.reset();
	}

	reset() {
		this.phi = 0;
		this.df = 0;
		this.clock = 0;
		this.s = 0;
		this.mode = 0;
		this.symbol = 0;
		this.inb = new Float32Array(FLEN);
		this.idx = 0;
		this.decoder = new AcarsMessageDecoder({
			onMessage: (message) => this.onMessage?.(message)
		});
	}

	feed(sample) {
		const s = (1800 / ACARS_AUDIO_RATE) * 2 * Math.PI + this.df;
		this.phi += s;
		if (this.phi >= 2 * Math.PI) this.phi -= 2 * Math.PI;
		this.s = s;
		this.inb[this.idx] = sample * Math.cos(-this.phi);
		// Store complex data in two parallel arrays would be faster; the
		// imaginary component is kept in a second ring below.
		if (!this.inbQ) this.inbQ = new Float32Array(FLEN);
		this.inbQ[this.idx] = sample * Math.sin(-this.phi);
		this.idx = (this.idx + 1) % FLEN;
		this.clock += s;
		if (this.clock >= (3 * Math.PI) / 2 - s / 2) {
			this.clock -= (3 * Math.PI) / 2;
			let o = Math.floor(MFLTOVER * (this.clock / s + 0.5));
			if (o > MFLTOVER) o = MFLTOVER;
			let vi = 0;
			let vq = 0;
			for (let j = 0; j < FLEN; j += 1) {
				const tap = FILTER[o + j * MFLTOVER] ?? 0;
				const pos = (j + this.idx) % FLEN;
				vi += tap * this.inb[pos];
				vq += tap * (this.inbQ[pos] ?? 0);
			}
			const lvl = Math.hypot(vi, vq) + 1e-8;
			vi /= lvl;
			vq /= lvl;
			let dphi;
			let vo;
			if (this.symbol & 1) {
				vo = vq;
				dphi = vo >= 0 ? -vi : vi;
			} else {
				vo = vi;
				dphi = vo >= 0 ? vq : -vq;
			}
			this.decoder.putBit(this.symbol & 2 ? -vo >= 0 : vo >= 0);
			this.symbol += 1;
			this.df = PLLC * this.df + (1 - PLLC) * PLLG * dphi;
		}
	}
}

export class AcarsChannel {
	constructor({ offsetHz = 0, inputRate = ACARS_INPUT_RATE, onMessage = null } = {}) {
		this.offsetHz = offsetHz;
		this.inputRate = inputRate;
		this.phase = 0;
		this.cosTable = new Float32Array(4096);
		this.sinTable = new Float32Array(4096);
		for (let index = 0; index < 4096; index += 1) {
			const angle = (2 * Math.PI * index) / 4096;
			this.cosTable[index] = Math.cos(angle);
			this.sinTable[index] = Math.sin(angle);
		}
		this.phaseStep = Math.round((offsetHz / inputRate) * 4096);
		this.decimation = Math.round(inputRate / ACARS_AUDIO_RATE);
		this.count = 0;
		this.accI = 0;
		this.accQ = 0;
		this.dc = 0;
		this.msk = new AcarsMskDemodulator({ onMessage });
	}

	feedIQ(i, q) {
		const index = this.phase & 4095;
		const c = this.cosTable[index];
		const s = this.sinTable[index];
		this.accI += i * c + q * s;
		this.accQ += q * c - i * s;
		this.phase = (this.phase + this.phaseStep) & 4095;
		this.count += 1;
		if (this.count >= this.decimation) {
			const magnitude = Math.hypot(this.accI, this.accQ);
			this.dc += (magnitude - this.dc) * 0.0005;
			this.msk.feed(magnitude - this.dc);
			this.accI = 0;
			this.accQ = 0;
			this.count = 0;
		}
	}
}

export class AcarsBank {
	constructor({ channelsMHz = [131.525, 131.725, 131.825], inputRate = ACARS_INPUT_RATE, onMessage = null } = {}) {
		this.inputRate = inputRate;
		this.channels = channelsMHz;
		this.centerMHz = (Math.min(...channelsMHz) + Math.max(...channelsMHz)) / 2;
		this.channelDecoders = channelsMHz.map((mhz, index) =>
			new AcarsChannel({
				offsetHz: Math.round((mhz - this.centerMHz) * 1_000_000),
				inputRate,
				onMessage: (message) => onMessage?.({ ...message, channel: mhz, channelIndex: index })
			})
		);
	}

	feedIQ(data) {
		for (let index = 0; index + 1 < data.length; index += 2) {
			const i = data[index] - 128;
			const q = data[index + 1] - 128;
			for (const channel of this.channelDecoders) channel.feedIQ(i, q);
		}
	}
}
