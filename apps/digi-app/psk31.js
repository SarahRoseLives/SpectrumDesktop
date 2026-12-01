import { CHAR_BY_VARICODE, VARICODE_BY_CHAR } from "./varicode.js";

export const PSK31_DEFAULTS = {
	baud: 31.25,
	center: 1500,
	invert: false,
	cutoff: 80,
	windowBits: 0.25,
	squelch: 0.08
};

export function clampPskOptions(options = {}) {
	return {
		...PSK31_DEFAULTS,
		...options,
		baud: Math.min(125, Math.max(10, Number(options.baud) || PSK31_DEFAULTS.baud)),
		center: Math.min(3600, Math.max(200, Number(options.center) || PSK31_DEFAULTS.center)),
		invert: Boolean(options.invert),
		cutoff: Math.min(240, Math.max(20, Number(options.cutoff) || PSK31_DEFAULTS.cutoff)),
		windowBits: Math.min(0.5, Math.max(0.05, Number(options.windowBits) || PSK31_DEFAULTS.windowBits)),
		squelch: Math.min(0.5, Math.max(0.005, Number(options.squelch) || PSK31_DEFAULTS.squelch))
	};
}

export function encodePsk31Bits(text, options = {}) {
	const config = clampPskOptions(options);
	let bits = "0".repeat(64);
	for (const raw of String(text).replace(/\r\n?/g, "\n")) {
		const character = raw === "\t" ? " " : raw;
		const code = VARICODE_BY_CHAR[character] || VARICODE_BY_CHAR["?"];
		bits += `${code}00`;
	}
	bits += "1".repeat(32);
	if (config.invert) bits = bits.replace(/[01]/g, (bit) => (bit === "1" ? "0" : "1"));
	return bits;
}

export function synthesizePsk31(text, sampleRate, options = {}) {
	const config = clampPskOptions(options);
	const bits = encodePsk31Bits(text, config);
	const count = Math.ceil((bits.length * sampleRate) / config.baud);
	const samples = new Float32Array(count);
	const amplitude = Math.min(1, Math.max(0.02, Number(config.amplitude) || 0.3));
	const step = (2 * Math.PI * config.center) / sampleRate;
	let phase = 0;
	let bitIndex = -1;
	for (let index = 0; index < count; index += 1) {
		const nextBit = Math.min(bits.length - 1, Math.floor((index * config.baud) / sampleRate));
		if (nextBit !== bitIndex) {
			if (bits[nextBit] === "0") phase += Math.PI;
			bitIndex = nextBit;
		}
		samples[index] = Math.sin(phase) * amplitude;
		phase += step;
	}
	const fade = Math.min(Math.round(sampleRate * 0.006), Math.floor(samples.length / 2));
	for (let index = 0; index < fade; index += 1) {
		const gain = index / fade;
		samples[index] *= gain;
		samples[samples.length - 1 - index] *= gain;
	}
	return samples;
}

export function estimatePsk31Duration(text, sampleRate, options = {}) {
	const bits = encodePsk31Bits(text, options);
	return bits.length / clampPskOptions(options).baud;
}

export function parsePsk31Bits(bits, options = {}) {
	const config = clampPskOptions(options);
	let text = "";
	let buffer = "";
	let pendingZero = false;
	let valid = 0;
	for (const raw of bits) {
		const bit = config.invert ? (raw === "1" ? "0" : "1") : raw;
		if (bit === "1") {
			if (pendingZero) {
				if (buffer) buffer += "0";
				pendingZero = false;
			}
			buffer += "1";
		} else if (pendingZero) {
			if (buffer) {
				const char = CHAR_BY_VARICODE[buffer];
				if (char) {
					text += char;
					valid += 1;
				}
				buffer = "";
			}
			pendingZero = false;
		} else {
			pendingZero = true;
		}
	}
	return { text, valid };
}

class VaricodeParser {
	constructor(onText, options = {}) {
		this.onText = onText;
		this.config = clampPskOptions(options);
		this.buffer = "";
		this.pendingZero = false;
	}

	push(bit) {
		const value = this.config.invert ? (bit === "1" ? "0" : "1") : bit;
		if (value === "1") {
			if (this.pendingZero) {
				if (this.buffer) this.buffer += "0";
				this.pendingZero = false;
			}
			this.buffer += "1";
			return;
		}
		if (this.pendingZero) {
			if (this.buffer) {
				const char = CHAR_BY_VARICODE[this.buffer];
				if (char) this.onText(char);
				this.buffer = "";
			}
			this.pendingZero = false;
			return;
		}
		this.pendingZero = true;
	}
}

function candidateBits(pSamples, phase, bitSamples, window) {
	const bits = [];
	let lastIndex = phase;
	for (let index = phase; index + window < pSamples.length; index += bitSamples) {
		let total = 0;
		for (let offset = -window; offset < window; offset += 1) {
			total += pSamples[index + offset] || 0;
		}
		const bit = total >= 0 ? "1" : "0";
		bits.push(bit);
		lastIndex = index;
	}
	return { bits, lastIndex };
}

export class Psk31Decoder {
	constructor(options = {}) {
		this.opts = clampPskOptions(options);
		this.sampleRate = Number(options.sampleRate) || 8000;
		this.bitSamples = Math.max(1, Math.round(this.sampleRate / this.opts.baud));
		this.window = Math.max(2, Math.round(this.bitSamples * this.opts.windowBits));
		this.alpha = 1 - Math.exp((-2 * Math.PI * this.opts.cutoff) / this.sampleRate);
		this.phaseStep = (2 * Math.PI * this.opts.center) / this.sampleRate;
		this.onText = options.onText || (() => {});
		this.onStatus = options.onStatus || (() => {});
		this.historyI = new Float32Array(this.bitSamples);
		this.historyQ = new Float32Array(this.bitSamples);
		this.mixI = 0;
		this.mixQ = 0;
		this.mixPhase = 0;
		this.sampleIndex = 0;
		this.p = [];
		this.locked = false;
		this.phase = 0;
		this.nextIndex = 0;
		this.parser = null;
		this.lastLockAttempt = 0;
		this.lastStatusAt = 0;
		this.validChars = 0;
		this.level = 0;
	}

	reconfigure(options = {}) {
		const sampleRate = this.sampleRate;
		const onText = this.onText;
		const onStatus = this.onStatus;
		this.opts = clampPskOptions({ ...this.opts, ...options });
		this.sampleRate = sampleRate;
		this.bitSamples = Math.max(1, Math.round(sampleRate / this.opts.baud));
		this.window = Math.max(2, Math.round(this.bitSamples * this.opts.windowBits));
		this.alpha = 1 - Math.exp((-2 * Math.PI * this.opts.cutoff) / sampleRate);
		this.phaseStep = (2 * Math.PI * this.opts.center) / sampleRate;
		this.onText = onText;
		this.onStatus = onStatus;
		this.reset();
	}

	reset() {
		this.historyI = new Float32Array(this.bitSamples);
		this.historyQ = new Float32Array(this.bitSamples);
		this.mixI = 0;
		this.mixQ = 0;
		this.mixPhase = 0;
		this.sampleIndex = 0;
		this.p = [];
		this.locked = false;
		this.phase = 0;
		this.nextIndex = 0;
		this.parser = null;
		this.lastLockAttempt = 0;
		this.lastStatusAt = 0;
		this.validChars = 0;
		this.level = 0;
	}

	feed(samples) {
		for (let index = 0; index < samples.length; index += 1) this.process(samples[index]);
		if (!this.locked && this.p.length >= this.sampleRate * 5 && this.p.length - this.lastLockAttempt > this.sampleRate * 0.4) {
			this.lastLockAttempt = this.p.length;
			this.tryLock();
		}
		if (this.locked) this.decodeLocked();
	}

	process(sample) {
		const cosine = Math.cos(this.mixPhase);
		const sine = Math.sin(this.mixPhase);
		this.mixI += this.alpha * (sample * cosine - this.mixI);
		this.mixQ += this.alpha * (-sample * sine - this.mixQ);
		this.mixPhase += this.phaseStep;
		if (this.mixPhase > Math.PI * 2) this.mixPhase -= Math.PI * 2;
		const slot = this.sampleIndex % this.bitSamples;
		if (this.sampleIndex >= this.bitSamples) {
			const previousI = this.historyI[slot];
			const previousQ = this.historyQ[slot];
			this.p.push(this.mixI * previousI + this.mixQ * previousQ);
		}
		this.historyI[slot] = this.mixI;
		this.historyQ[slot] = this.mixQ;
		this.level = Math.sqrt(this.mixI * this.mixI + this.mixQ * this.mixQ);
		this.sampleIndex += 1;
		if (this.sampleIndex - this.lastStatusAt >= 16) {
			this.lastStatusAt = this.sampleIndex;
			this.onStatus({
				locked: this.locked,
				level: this.level,
				quality: this.locked ? 1 : 0,
				bits: this.validChars
			});
		}
	}

	tryLock() {
		let best = null;
		for (let phase = 0; phase < this.bitSamples; phase += 4) {
			const result = candidateBits(this.p, phase, this.bitSamples, this.window);
			const parsed = parsePsk31Bits(result.bits, this.opts);
			const alphanumeric = (parsed.text.match(/[A-Za-z0-9]/g) || []).length;
			const spaces = (parsed.text.match(/ /g) || []).length;
			const score = alphanumeric * 10 - spaces * 2 + parsed.valid * 2;
			if (!best || score > best.score) {
				best = {
					score,
					phase,
					text: parsed.text,
					valid: parsed.valid,
					bits: result.bits,
					lastIndex: result.lastIndex
				};
			}
		}
		if (!best || best.valid < 5) return;
		this.locked = true;
		this.phase = best.phase;
		this.nextIndex = best.lastIndex + this.bitSamples;
		this.parser = new VaricodeParser((char) => {
			this.onText(char);
			this.validChars += 1;
		}, this.opts);
		for (const bit of best.bits) this.parser.push(bit);
		this.onStatus({
			locked: true,
			level: this.level,
			quality: 1,
			phase: this.phase,
			bits: this.validChars
		});
	}

	decodeLocked() {
		while (this.nextIndex + this.window < this.p.length) {
			let total = 0;
			for (let offset = -this.window; offset < this.window; offset += 1) {
				total += this.p[this.nextIndex + offset] || 0;
			}
			let bit = total >= 0 ? "1" : "0";
			if (this.opts.invert) bit = bit === "1" ? "0" : "1";
			this.parser.push(bit);
			this.nextIndex += this.bitSamples;
		}
		if (this.p.length > this.sampleRate * 240) {
			const trim = this.p.length - this.sampleRate * 120;
			this.p = this.p.slice(trim);
			this.nextIndex = Math.max(0, this.nextIndex - trim);
		}
	}
}

export function decodePsk31Samples(samples, sampleRate, options = {}) {
	let text = "";
	const decoder = new Psk31Decoder({
		...options,
		sampleRate,
		onText: (char) => {
			text += char;
		}
	});
	decoder.feed(samples);
	return { text, decoder };
}

export function normalizePsk31Text(text) {
	return String(text).replace(/\r\n?/g, "\n").replace(/\s+/g, " ").trim();
}
