// @ts-nocheck
/*
 * Clean-room OOK/ASK pulse and EV1527 decoder.
 * SpectrumDesktop original code. No rtl_433 source is included.
 */

export const ISM_SAMPLE_RATE = 1_024_000;

/**
 * EV1527 frame:
 *   sync high + long sync low, then 24 bits, each 1T high + 3T low (0)
 *   or 3T high + 1T low (1).
 * The address is the first 20 bits; the remaining 4 bits are the button.
 */
export function decodeEv1527(pulses) {
	if (!Array.isArray(pulses) || pulses.length < 50) return null;
	for (let sync = 1; sync < pulses.length - 48; sync += 1) {
		if (pulses[sync].level !== 0 || pulses[sync].us < 3500) continue;
		const start = sync + 1;
		let bits = '';
		let valid = true;
		let total = 0;
		for (let bit = 0; bit < 24; bit += 1) {
			const high = pulses[start + bit * 2];
			const low = pulses[start + bit * 2 + 1];
			if (!high || !low || high.level !== 1 || low.level !== 0) {
				valid = false;
				break;
			}
			if (low.us < 120 || high.us < 120) {
				valid = false;
				break;
			}
			total += high.us + low.us;
			if (high.us > low.us * 1.45) bits += '1';
			else if (low.us > high.us * 1.45) bits += '0';
			else {
				valid = false;
				break;
			}
		}
		if (!valid || total / 24 < 500 || total / 24 > 5000) continue;
		const address = Number.parseInt(bits.slice(0, 20), 2);
		const button = Number.parseInt(bits.slice(20), 2);
		return {
			protocol: 'EV1527',
			bits,
			address: address.toString(16).toUpperCase().padStart(5, '0'),
			button: button.toString(16).toUpperCase(),
			buttonValue: button,
			syncUs: pulses[sync].us,
			unitUs: total / 24 / 4
		};
	}
	return null;
}


/**
 * AlectoV1 weather sensor OOK frame:
 * sync low ~9 ms, then 36 bits. Each bit is a short high pulse followed
 * by a 2 ms low (0) or 4 ms low (1). The inferred fields are:
 *   8-bit id, signed 12-bit temperature (0.1 C), 10-bit humidity, 6-bit flags.
 * This layout was inferred from the supplied Alecto_wx sample and public
 * device behavior; no rtl_433 source was used.
 */
export function decodeAlectoV1(pulses) {
	if (!Array.isArray(pulses) || pulses.length < 73) return null;
	for (let sync = 1; sync < pulses.length - 72; sync += 1) {
		if (pulses[sync].level !== 0 || pulses[sync].us < 6000 || pulses[sync].us > 15000) continue;
		const start = sync + 1;
		let bits = '';
		let valid = true;
		for (let bit = 0; bit < 36; bit += 1) {
			const high = pulses[start + bit * 2];
			const low = pulses[start + bit * 2 + 1];
			if (!high || !low || high.level !== 1 || low.level !== 0) {
				valid = false;
				break;
			}
			if (high.us < 120 || high.us > 1400 || low.us < 1200 || low.us > 6000) {
				valid = false;
				break;
			}
			bits += low.us > 3000 ? '1' : '0';
		}
		if (!valid || bits.length !== 36) continue;
		const rawId = Number.parseInt(bits.slice(0, 8), 2);
		const rawTemp = Number.parseInt(bits.slice(8, 20), 2);
		const temperature = (rawTemp & 0x800 ? rawTemp - 4096 : rawTemp) / 10;
		const humidity = Number.parseInt(bits.slice(20, 30), 2);
		const flags = Number.parseInt(bits.slice(30, 36), 2);
		return {
			protocol: 'AlectoV1',
			bits,
			id: rawId.toString(16).toUpperCase().padStart(2, '0'),
			temperature,
			humidity,
			flags: flags.toString(16).toUpperCase().padStart(2, '0'),
			syncUs: pulses[sync].us,
			unitUs: 2500
		};
	}
	return null;
}

export class IsmDecoder {
	constructor({ sampleRate = ISM_SAMPLE_RATE, onPulse = null, onMessage = null } = {}) {
		this.sampleRate = sampleRate;
		this.onPulse = onPulse;
		this.onMessage = onMessage;
		this.reset();
		this.messages = new Map();
	}

	reset() {
		this.noise = 8;
		this.peak = 32;
		this.high = false;
		this.levelSamples = 0;
		this.pulses = [];
		this.messages = new Map();
		this.frames = 0;
		this.edges = 0;
	}

	feedIQ(data) {
		const noiseDecay = 0.00045;
		const peakDecay = 0.9995;
		for (let index = 0; index + 1 < data.length; index += 2) {
			const i = data[index] - 128;
			const q = data[index + 1] - 128;
			const magnitude = Math.abs(i) + Math.abs(q);
			this.noise += (magnitude - this.noise) * noiseDecay;
			const decayedPeak = this.peak * peakDecay;
			this.peak = magnitude > decayedPeak ? magnitude : decayedPeak;
			const span = Math.max(1, this.peak - this.noise);
			const highThreshold = this.noise + span * 0.42;
			const lowThreshold = this.noise + span * 0.16;
			const nextHigh = this.high ? magnitude > lowThreshold : magnitude > highThreshold;
			if (nextHigh !== this.high) {
				if (this.levelSamples > 0) this.recordPulse(this.high ? 1 : 0, this.levelSamples);
				this.high = nextHigh;
				this.levelSamples = 0;
			}
			this.levelSamples += 1;
		}
	}

	recordPulse(level, samples) {
		const us = (samples * 1e6) / this.sampleRate;
		if (us < 25) return;
		this.edges += 1;
		this.pulses.push({ level, us });
		if (this.pulses.length > 320) this.pulses.shift();
		this.onPulse?.({ level, us });
		if (level === 0 && us > 3500) {
			const decoded = decodeAlectoV1(this.pulses) ?? decodeEv1527(this.pulses);
			if (decoded) this.emit(decoded);
		}
		if (level === 0 && us > 25000) this.pulses = [];
	}

	emit(decoded) {
		this.frames += 1;
		const previous = this.messages.get(decoded.bits);
		const now = Date.now();
		const repeats = previous && now - previous.at < 2000 ? previous.repeats + 1 : 1;
		const message = { ...decoded, repeats, at: now };
		this.messages.set(decoded.bits, message);
		if (this.messages.size > 40) {
			const oldest = [...this.messages.entries()].sort((a, b) => a[1].at - b[1].at)[0];
			if (oldest) this.messages.delete(oldest[0]);
		}
		this.onMessage?.(message);
	}

	stats() {
		return {
			noise: this.noise,
			peak: this.peak,
			high: this.high,
			edges: this.edges,
			frames: this.frames,
			pulses: this.pulses.slice(-80)
		};
	}
}
