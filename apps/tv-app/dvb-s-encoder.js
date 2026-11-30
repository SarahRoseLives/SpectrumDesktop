/*
 * DVB-S baseband encoder.
 * Adapted from Sarah Rose's HackDVBS transmitter. The scramble, RS, interleave,
 * convolutional encoding, QPSK mapping, and RRC filter intentionally match the
 * reference transmitter used to validate the receive path.
 * SpectrumDesktop original browser integration.
 */

import { GF_EXP, GF_LOG, PRBS } from './dvbs-tables.js';

export const DVB_S_SYMBOL_RATE = 1_000_000;
export const DVB_S_SAMPLE_RATE = 2_000_000;
export const DVB_S_ROLLOFF = 0.35;
export const DVB_S_RRC_TAPS = 41;

const TS_PACKET_SIZE = 188;
const RS_PACKET_SIZE = 204;
const RS_PARITY = 16;
const INTERLEAVE_DEPTH = 12;
const INTERLEAVE_STEP = RS_PACKET_SIZE / INTERLEAVE_DEPTH;
const QPSK_SCALE = Math.SQRT1_2;
const DIGITAL_GAIN = 100;
const RS_GENERATOR = [
	59, 13, 104, 189, 68, 209, 30, 8, 163, 65, 41, 229, 98, 50, 36, 59
];
const QPSK_I = [QPSK_SCALE, QPSK_SCALE, -QPSK_SCALE, -QPSK_SCALE];
const QPSK_Q = [QPSK_SCALE, -QPSK_SCALE, QPSK_SCALE, -QPSK_SCALE];

function parity(value) {
	value ^= value >> 8;
	value ^= value >> 4;
	value ^= value >> 2;
	value ^= value >> 1;
	return value & 1;
}

function gfMul(left, right) {
	if (left === 0 || right === 0) return 0;
	return GF_EXP[GF_LOG[left] + GF_LOG[right]];
}

class RootRaisedCosine {
	constructor(symbolRate, sampleRate, rollOff, tapCount) {
		this.up = Math.round(sampleRate / symbolRate);
		this.taps = new Float32Array(tapCount);
		this.stateI = new Float32Array((tapCount - 1) / this.up + 1);
		this.stateQ = new Float32Array(this.stateI.length);
		const symbolPeriod = 1 / symbolRate;
		let gain = 0;
		for (let index = 0; index < tapCount; index += 1) {
			let t = (index - (tapCount - 1) / 2) / sampleRate;
			let value;
			if (t === 0) {
				value = (1 / symbolPeriod) * (1 - rollOff + (4 * rollOff) / Math.PI);
			} else if (Math.abs(Math.abs((4 * rollOff * t) / symbolPeriod) - 1) < 1e-9) {
				value =
					(rollOff / (symbolPeriod * Math.SQRT2)) *
					((1 + 2 / Math.PI) * Math.sin(Math.PI / (4 * rollOff)) +
						(1 - 2 / Math.PI) * Math.cos(Math.PI / (4 * rollOff)));
			} else {
				const numerator =
					(1 / symbolPeriod) *
					(Math.sin((Math.PI * t * (1 - rollOff)) / symbolPeriod) +
						((4 * rollOff * t) / symbolPeriod) *
							Math.cos((Math.PI * t * (1 + rollOff)) / symbolPeriod));
				const denominator =
					((Math.PI * t) / symbolPeriod) *
					(1 - Math.pow((4 * rollOff * t) / symbolPeriod, 2));
				value = numerator / denominator;
			}
			this.taps[index] = value;
			if (index % this.up === 0) gain += value;
		}
		for (let index = 0; index < tapCount; index += 1) this.taps[index] /= gain;
	}
}

export class DVBSEncoder {
	constructor() {
		this.filter = new RootRaisedCosine(
			DVB_S_SYMBOL_RATE,
			DVB_S_SAMPLE_RATE,
			DVB_S_ROLLOFF,
			DVB_S_RRC_TAPS
		);
		this.symbolI = new Float32Array(2048);
		this.symbolQ = new Float32Array(2048);
		this.bits = new Uint8Array(RS_PACKET_SIZE * 16);
		this.reset();
	}

	reset() {
		this.prbsIndex = 0;
		this.packetCounter = 0;
		this.fifos = Array.from({ length: INTERLEAVE_DEPTH }, (_, index) =>
			index === 0 ? null : new Uint8Array(index * INTERLEAVE_STEP)
		);
		this.indices = new Uint16Array(INTERLEAVE_DEPTH);
		this.filter.stateI.fill(0);
		this.filter.stateQ.fill(0);
	}

	scramble(packet) {
		const output = packet.slice();
		if (this.packetCounter === 0) {
			this.prbsIndex = 0;
			output[0] ^= 0xff;
		} else {
			this.prbsIndex += 1;
		}
		let index = this.prbsIndex;
		for (let offset = 1; offset < TS_PACKET_SIZE; offset += 1) {
			if (index >= PRBS.length) index = 0;
			output[offset] ^= PRBS[index];
			index += 1;
		}
		this.prbsIndex = index;
		this.packetCounter = (this.packetCounter + 1) % 8;
		return output;
	}

	reedSolomon(packet) {
		const work = new Uint8Array(RS_PACKET_SIZE);
		work.set(packet);
		for (let index = 0; index < TS_PACKET_SIZE; index += 1) {
			const coefficient = work[index];
			if (coefficient === 0) continue;
			for (let tap = 0; tap < RS_PARITY; tap += 1) {
				work[index + tap + 1] ^= gfMul(RS_GENERATOR[tap], coefficient);
			}
		}
		const output = new Uint8Array(RS_PACKET_SIZE);
		output.set(packet);
		output.set(work.subarray(TS_PACKET_SIZE), TS_PACKET_SIZE);
		return output;
	}

	interleave(packet) {
		const output = packet.slice();
		let position = 0;
		for (let group = 0; group < RS_PACKET_SIZE; group += INTERLEAVE_DEPTH) {
			position += 1;
			for (let branch = 1; branch < INTERLEAVE_DEPTH; branch += 1) {
				if (position >= RS_PACKET_SIZE) break;
				const fifo = this.fifos[branch];
				const index = this.indices[branch];
				output[position] = fifo[index];
				fifo[index] = packet[position];
				this.indices[branch] = (index + 1) % fifo.length;
				position += 1;
			}
		}
		return output;
	}

	convolutional(packet) {
		let outputIndex = 0;
		let delay = 0;
		for (let index = 0; index < RS_PACKET_SIZE; index += 1) {
			const byte = packet[index];
			for (let bit = 7; bit >= 0; bit -= 1) {
				delay = ((delay << 1) | ((byte >> bit) & 1)) & 0x7f;
				this.bits[outputIndex] = parity(delay & 0x4f);
				this.bits[outputIndex + 1] = parity(delay & 0x6d);
				outputIndex += 2;
			}
		}
		return this.bits;
	}

	encode(packet) {
		const scrambled = this.scramble(packet);
		const protectedPacket = this.reedSolomon(scrambled);
		const interleaved = this.interleave(protectedPacket);
		const bits = this.convolutional(interleaved);
		const symbolCount = bits.length / 2;
		for (let index = 0; index < symbolCount; index += 1) {
			const symbol = (bits[index * 2] << 1) | bits[index * 2 + 1];
			this.symbolI[index] = QPSK_I[symbol];
			this.symbolQ[index] = QPSK_Q[symbol];
		}
		return this.modulate(symbolCount);
	}

	modulate(symbolCount) {
		const { up, taps, stateI, stateQ } = this.filter;
		const tapCount = taps.length;
		const stateLength = stateI.length;
		const output = new Int8Array(symbolCount * up * 2);
		let outputIndex = 0;
		for (let symbolIndex = 0; symbolIndex < symbolCount; symbolIndex += 1) {
			for (let stateIndex = stateLength - 1; stateIndex > 0; stateIndex -= 1) {
				stateI[stateIndex] = stateI[stateIndex - 1];
				stateQ[stateIndex] = stateQ[stateIndex - 1];
			}
			stateI[0] = this.symbolI[symbolIndex];
			stateQ[0] = this.symbolQ[symbolIndex];
			for (let phase = 0; phase < up; phase += 1) {
				let iValue = 0;
				let qValue = 0;
				for (let stateIndex = 0; stateIndex < stateLength; stateIndex += 1) {
					const tapIndex = stateIndex * up + phase;
					if (tapIndex >= tapCount) break;
					const tap = taps[tapIndex];
					iValue += stateI[stateIndex] * tap;
					qValue += stateQ[stateIndex] * tap;
				}
				output[outputIndex] = Math.max(-128, Math.min(127, Math.trunc(iValue * DIGITAL_GAIN)));
				output[outputIndex + 1] = Math.max(
					-128,
					Math.min(127, Math.trunc(qValue * DIGITAL_GAIN))
				);
				outputIndex += 2;
			}
		}
		return output;
	}
}
