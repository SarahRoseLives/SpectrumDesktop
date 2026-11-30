/*
 * Minimal MPEG-TS muxer for the Spectrum TV DVB-S live path.
 * Emits one H.264 video program with PAT/PMT, PES timestamps, and PCR.
 * SpectrumDesktop original code.
 */

const PACKET_SIZE = 188;
const PAT_PID = 0x0000;
const PMT_PID = 0x1000;
const VIDEO_PID = 0x0100;
const NULL_PID = 0x1fff;
const STREAM_TYPE_H264 = 0x1b;
const START_TICKS = 90_000;

function crc32Mpeg(data) {
	let crc = 0xffffffff;
	for (const byte of data) {
		crc ^= byte << 24;
		for (let bit = 0; bit < 8; bit += 1) {
			crc = (crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1) >>> 0;
		}
	}
	return crc >>> 0;
}

function pushSection(target, value, bytes) {
	for (let index = bytes - 1; index >= 0; index -= 1) {
		target.push((value >> (index * 8)) & 0xff);
	}
}

function makePat() {
	const section = [0x00, 0xb0, 0x0d, 0x00, 0x01, 0xc1, 0x00, 0x00, 0x00, 0x01, 0xe0 | (PMT_PID >> 8), PMT_PID & 0xff];
	const crc = crc32Mpeg(section);
	pushSection(section, crc, 4);
	return Uint8Array.from(section);
}

function makePmt() {
	const section = [
		0x02,
		0xb0,
		0x12,
		0x00,
		0x01,
		0xc1,
		0x00,
		0x00,
		0xe0 | (VIDEO_PID >> 8),
		VIDEO_PID & 0xff,
		0xf0,
		0x00,
		STREAM_TYPE_H264,
		0xe0 | (VIDEO_PID >> 8),
		VIDEO_PID & 0xff,
		0xf0,
		0x00
	];
	const crc = crc32Mpeg(section);
	pushSection(section, crc, 4);
	return Uint8Array.from(section);
}

function writePcr(packet, offset, ticks) {
	const base = Math.max(0, Math.floor(ticks)) & 0x1ffffffff;
	packet[offset] = (base / 0x2000000) & 0xff;
	packet[offset + 1] = (base / 0x20000) & 0xff;
	packet[offset + 2] = (base / 0x200) & 0xff;
	packet[offset + 3] = (base / 2) & 0xff;
	packet[offset + 4] = ((base & 1) << 7) | 0x7e;
	packet[offset + 5] = 0;
}

function writePts(target, offset, ticks, prefix = 0x21) {
	const pts = Math.max(0, Math.floor(ticks)) & 0x1ffffffff;
	target[offset] = prefix | (((pts / 0x40000000) & 0x07) << 1) | 1;
	target[offset + 1] = (pts / 0x400000) & 0xff;
	target[offset + 2] = (((pts / 0x8000) & 0x7f) << 1) | 1;
	target[offset + 3] = (pts / 0x80) & 0xff;
	target[offset + 4] = ((pts & 0x7f) << 1) | 1;
}

export class MPEGTSMuxer {
	constructor() {
		this.queue = [];
		this.counters = new Map();
		this.packetCount = 0;
		this.baseTicks = START_TICKS;
	}

	continuity(pid) {
		const value = this.counters.get(pid) ?? 0;
		this.counters.set(pid, (value + 1) & 0x0f);
		return value;
	}

	header(pid, payloadStart, counter) {
		return [
			0x47,
			(payloadStart ? 0x40 : 0) | ((pid >> 8) & 0x1f),
			pid & 0xff,
			0x10 | counter
		];
	}

	packetizePes(data, ticks, keyframe) {
		const payloadLength = data.length;
		const pesLength = 0;
		const pes = new Uint8Array(14 + payloadLength);
		pes[0] = 0x00;
		pes[1] = 0x00;
		pes[2] = 0x01;
		pes[3] = 0xe0;
		pes[4] = (pesLength >> 8) & 0xff;
		pes[5] = pesLength & 0xff;
		pes[6] = 0x80;
		pes[7] = 0x80;
		pes[8] = 5;
		writePts(pes, 9, ticks);
		pes.set(data, 14);

		let offset = 0;
		let first = true;
		while (offset < pes.length) {
			const packet = new Uint8Array(PACKET_SIZE).fill(0xff);
			const header = this.header(VIDEO_PID, first, this.continuity(VIDEO_PID));
			packet[0] = header[0];
			packet[1] = header[1];
			packet[2] = header[2];
			packet[3] = 0x10 | (first ? 0x20 : 0) | (header[3] & 0x0f);
			let payloadOffset = 4;
			if (first) {
				packet[4] = 7;
				packet[5] = keyframe ? 0x50 : 0x10;
				writePcr(packet, 6, ticks);
				payloadOffset = 12;
			}
			const take = Math.min(PACKET_SIZE - payloadOffset, pes.length - offset);
			packet.set(pes.subarray(offset, offset + take), payloadOffset);
			this.queue.push(packet);
			offset += take;
			first = false;
		}
	}

	nextPacket() {
		if (this.packetCount === 0 || this.packetCount % 60 === 0) {
			this.queue.unshift(
				...this.buildPsi(PAT_PID, makePat()),
				...this.buildPsi(PMT_PID, makePmt())
			);
		}
		this.packetCount += 1;
		if (this.queue.length > 0) return this.queue.shift();
		return this.nullPacket();
	}



	buildPsi(pid, section) {
		const packets = [];
		const payload = new Uint8Array(section.length + 1);
		payload[0] = 0;
		payload.set(section, 1);
		let offset = 0;
		let first = true;
		while (offset < payload.length) {
			const packet = new Uint8Array(PACKET_SIZE).fill(0xff);
			packet.set(this.header(pid, first, this.continuity(pid)), 0);
			const take = Math.min(184, payload.length - offset);
			packet.set(payload.subarray(offset, offset + take), 4);
			packets.push(packet);
			offset += take;
			first = false;
		}
		return packets;
	}

	nullPacket() {
		const packet = new Uint8Array(PACKET_SIZE).fill(0xff);
		packet[0] = 0x47;
		packet[1] = 0x1f;
		packet[2] = 0xff;
		packet[3] = 0x10;
		return packet;
	}

	addH264(data, keyframe = false, ticks = this.baseTicks + this.packetCount * 147) {
		this.packetizePes(data, this.baseTicks + Math.max(0, ticks), keyframe);
	}
}
