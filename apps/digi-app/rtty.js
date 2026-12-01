import { LTRS, FIGS, encodeBaudot, decodeBaudotCodes } from "./baudot.js";

export const RTTY_DEFAULTS = {
	baud: 45.45,
	center: 1000,
	shift: 170,
	reverse: false,
	tauBits: 0.3,
	squelch: 0.18
};

export function clampRttyOptions(options = {}) {
	const baud = Math.min(300, Math.max(20, Number(options.baud) || RTTY_DEFAULTS.baud));
	const center = Math.min(3600, Math.max(200, Number(options.center) || RTTY_DEFAULTS.center));
	const shift = Math.min(1500, Math.max(20, Number(options.shift) || RTTY_DEFAULTS.shift));
	return {
		...RTTY_DEFAULTS,
		...options,
		baud,
		center: Math.max(100 + shift / 2, center),
		shift,
		reverse: Boolean(options.reverse),
		tauBits: Math.min(1, Math.max(0.1, Number(options.tauBits) || RTTY_DEFAULTS.tauBits)),
		squelch: Math.min(0.8, Math.max(0.02, Number(options.squelch) || RTTY_DEFAULTS.squelch))
	};
}

export function rttyFrequencies(options = {}) {
	const config = clampRttyOptions(options);
	const mark = config.center - config.shift / 2;
	const space = config.center + config.shift / 2;
	return { ...config, mark, space };
}

export function textToSegments(text, options = {}) {
	const config = clampRttyOptions(options);
	const stopBits = Number(config.stopBits) > 0 ? Number(config.stopBits) : 1.5;
	const segments = [{ bit: 1, bits: 8 }];
	for (const code of encodeBaudot(text)) {
		segments.push({ bit: 0, bits: 1 });
		for (let bit = 0; bit < 5; bit += 1) {
			segments.push({ bit: (code >> bit) & 1, bits: 1 });
		}
		segments.push({ bit: 1, bits: stopBits });
	}
	segments.push({ bit: 1, bits: 8 });
	return { config, segments };
}

export function synthesizeRtty(text, sampleRate, options = {}) {
	const { config, segments } = textToSegments(text, options);
	const frequencies = rttyFrequencies(config);
	const bitSamples = sampleRate / config.baud;
	let total = 0;
	for (const segment of segments) total += Math.max(0, Math.round(segment.bits * bitSamples));
	const samples = new Float32Array(total);
	const amplitude = Math.min(1, Math.max(0.02, Number(config.amplitude) || 0.32));
	let phase = 0;
	let offset = 0;
	for (const segment of segments) {
		const frequency = segment.bit
			? config.reverse
				? frequencies.space
				: frequencies.mark
			: config.reverse
				? frequencies.mark
				: frequencies.space;
		const count = Math.max(0, Math.round(segment.bits * bitSamples));
		const step = (2 * Math.PI * frequency) / sampleRate;
		for (let index = 0; index < count; index += 1) {
			samples[offset++] = Math.sin(phase) * amplitude;
			phase += step;
		}
	}
	const fade = Math.min(Math.round(sampleRate * 0.004), Math.floor(samples.length / 2));
	for (let index = 0; index < fade; index += 1) {
		const gain = index / fade;
		samples[index] *= gain;
		samples[samples.length - 1 - index] *= gain;
	}
	return samples;
}

export function estimateRttyDuration(text, sampleRate, options = {}) {
	const { segments, config } = textToSegments(text, options);
	const bits = segments.reduce((total, segment) => total + segment.bits, 0);
	return bits / config.baud;
}

export class RttyDecoder {
	constructor(options) {
		this.opts = clampRttyOptions(options);
		this.sampleRate = Number(options.sampleRate) || 8000;
		this.bitSamples = this.sampleRate / this.opts.baud;
		this.delaySamples = this.opts.tauBits * this.bitSamples;
		const tau = this.opts.tauBits * this.bitSamples;
		this.alpha = 1 - Math.exp(-1 / Math.max(1, tau));
		this.onCode = options.onCode || (() => {});
		this.onStatus = options.onStatus || (() => {});
		const frequencies = rttyFrequencies(this.opts);
		this.markStep = (2 * Math.PI * frequencies.mark) / this.sampleRate;
		this.spaceStep = (2 * Math.PI * frequencies.space) / this.sampleRate;
		this.index = 0;
		this.markI = 0;
		this.markQ = 0;
		this.spaceI = 0;
		this.spaceQ = 0;
		this.markPhase = 0;
		this.spacePhase = 0;
		this.frame = null;
		this.holdoffUntil = 0;
		this.discriminator = 0;
		this.markPower = 0;
		this.spacePower = 0;
		this.lastStatusAt = -1;
		this.codes = [];
	}

	reconfigure(options = {}) {
		const next = clampRttyOptions({ ...this.opts, ...options });
		const sampleRate = this.sampleRate;
		const onCode = this.onCode;
		const onStatus = this.onStatus;
		this.opts = next;
		this.bitSamples = sampleRate / next.baud;
		this.delaySamples = next.tauBits * this.bitSamples;
		const tau = next.tauBits * this.bitSamples;
		this.alpha = 1 - Math.exp(-1 / Math.max(1, tau));
		const frequencies = rttyFrequencies(next);
		this.markStep = (2 * Math.PI * frequencies.mark) / sampleRate;
		this.spaceStep = (2 * Math.PI * frequencies.space) / sampleRate;
		this.onCode = onCode;
		this.onStatus = onStatus;
		this.frame = null;
	}

	reset() {
		this.index = 0;
		this.markI = 0;
		this.markQ = 0;
		this.spaceI = 0;
		this.spaceQ = 0;
		this.markPhase = 0;
		this.spacePhase = 0;
		this.frame = null;
		this.holdoffUntil = 0;
		this.codes = [];
	}

	feed(samples) {
		for (let index = 0; index < samples.length; index += 1) this.process(samples[index]);
	}

	process(sample) {
		const markCos = Math.cos(this.markPhase);
		const markSin = Math.sin(this.markPhase);
		const spaceCos = Math.cos(this.spacePhase);
		const spaceSin = Math.sin(this.spacePhase);
		this.markI += this.alpha * (sample * markCos - this.markI);
		this.markQ += this.alpha * (sample * markSin - this.markQ);
		this.spaceI += this.alpha * (sample * spaceCos - this.spaceI);
		this.spaceQ += this.alpha * (sample * spaceSin - this.spaceQ);
		this.markPhase += this.markStep;
		this.spacePhase += this.spaceStep;
		if (this.markPhase > Math.PI * 2) this.markPhase -= Math.PI * 2;
		if (this.spacePhase > Math.PI * 2) this.spacePhase -= Math.PI * 2;
		this.markPower = this.markI * this.markI + this.markQ * this.markQ;
		this.spacePower = this.spaceI * this.spaceI + this.spaceQ * this.spaceQ;
		const raw = (this.markPower - this.spacePower) / (this.markPower + this.spacePower + 1e-12);
		this.discriminator = this.opts.reverse ? -raw : raw;
		this.index += 1;

		if (!this.frame) {
			if (this.index >= this.holdoffUntil && this.discriminator < -this.opts.squelch) {
				this.frame = {
					start: this.index - this.delaySamples,
					next: 0,
					startChecked: false,
					bits: []
				};
			}
		} else {
			this.advanceFrame();
		}

		if (this.index - this.lastStatusAt >= 12) {
			this.lastStatusAt = this.index;
			this.onStatus({
				discriminator: this.discriminator,
				markPower: this.markPower,
				spacePower: this.spacePower,
				inFrame: Boolean(this.frame)
			});
		}
	}

	advanceFrame() {
		const frame = this.frame;
		if (!frame) return;
		if (!frame.startChecked && this.index >= frame.start + this.bitSamples * 0.5) {
			if (this.discriminator >= 0) {
				this.frame = null;
				this.holdoffUntil = this.index + this.bitSamples;
				return;
			}
			frame.startChecked = true;
		}
		if (frame.startChecked && frame.next < 5 && this.index >= frame.start + this.bitSamples * (1.5 + frame.next)) {
			frame.bits[frame.next] = this.discriminator < 0 ? 0 : 1;
			frame.next += 1;
		}
		if (frame.next >= 5 && this.index >= frame.start + this.bitSamples * 6.5) {
			if (this.discriminator > 0) {
				let code = 0;
				for (let bit = 0; bit < 5; bit += 1) code |= (frame.bits[bit] || 0) << bit;
				this.codes.push(code);
				this.onCode(code);
			} else {
				this.holdoffUntil = this.index + this.bitSamples;
			}
			this.frame = null;
		}
	}
}

export function decodeRttySamples(samples, sampleRate, options = {}) {
	const codes = [];
	const decoder = new RttyDecoder({
		...options,
		sampleRate,
		onCode: (code) => codes.push(code)
	});
	decoder.feed(samples);
	const decoded = decodeBaudotCodes(codes);
	return { text: decoded.text.replace(/\r\n/g, "\n"), shift: decoded.shift, codes, decoder };
}

export function normalizeRttyText(text) {
	return String(text)
		.toUpperCase()
		.replace(/\r\n?/g, "\n")
		.replace(/\n/g, " ")
		.replace(/[^A-Z0-9 .,!?$&'()+\-/:;"]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

export function rttyBitsForCodes(codes) {
	const bits = [];
	for (const code of codes) {
		bits.push(0);
		for (let bit = 0; bit < 5; bit += 1) bits.push((code >> bit) & 1);
		bits.push(1, 1, 1);
	}
	return bits;
}

export { LTRS, FIGS };
