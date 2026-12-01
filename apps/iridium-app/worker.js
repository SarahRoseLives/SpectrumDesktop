/*
 * Spectrum Iridium IQ file worker.
 * Reads a local WAV/raw IQ file in slices and feeds the WASM analyzer.
 */

import createIridiumModule from './iridium_core.mjs';

const BLOCK_SAMPLES = 262_144;

let core = null;
let heapPtr = 0;
let heapSamples = 0;
let cancelled = false;
let running = false;

function post(type, payload = {}, transfer = []) {
	self.postMessage({ type, ...payload }, transfer);
}

async function ensureCore() {
	if (core) return;
	core = await createIridiumModule();
	heapSamples = 1_048_576;
	heapPtr = core._malloc(heapSamples * 2);
}

function readString(bytes, offset, length) {
	let out = '';
	for (let i = 0; i < length; i += 1) out += String.fromCharCode(bytes[offset + i]);
	return out;
}

function parseCenter(path) {
	const matches = [...path.matchAll(/(\d{6,12}(?:\.\d+)?)\s*Hz/gi)];
	return matches.length ? Number(matches[matches.length - 1][1]) : 0;
}

async function readWavHeader(file) {
	const header = new Uint8Array(await file.slice(0, Math.min(file.size, 65536)).arrayBuffer());
	if (readString(header, 0, 4) !== 'RIFF' || readString(header, 8, 4) !== 'WAVE') {
		throw new Error('not a WAV file');
	}
	let offset = 12;
	let format = null;
	while (offset + 8 <= header.length) {
		const id = readString(header, offset, 4);
		const size = new DataView(header.buffer, header.byteOffset + offset + 4, 4).getUint32(0, true);
		if (id === 'fmt ' && offset + 8 + 16 <= header.length) {
			const dv = new DataView(header.buffer, header.byteOffset + offset + 8, 16);
			format = {
				audioFormat: dv.getUint16(0, true),
				channels: dv.getUint16(2, true),
				sampleRate: dv.getUint32(4, true),
				bitsPerSample: dv.getUint16(14, true)
			};
		}
		if (id === 'data') {
			if (!format) throw new Error('WAV has no fmt chunk');
			const bytesPerSample = format.bitsPerSample / 8;
			if (format.audioFormat !== 1 || format.channels !== 2 || bytesPerSample !== 1) {
				throw new Error('this build expects 8-bit stereo PCM IQ WAV');
			}
			return {
				...format,
				dataOffset: offset + 8,
				dataBytes: Math.min(size, file.size - offset - 8),
				bytesPerFrame: 2,
				centerHz: parseCenter(file.name)
			};
		}
		offset += 8 + size + (size & 1);
	}
	throw new Error('WAV has no data chunk');
}

async function processFile(file, startSec, durationSec) {
	await ensureCore();
	cancelled = false;
	running = true;
	const info = await readWavHeader(file);
	const totalFrames = Math.floor(info.dataBytes / info.bytesPerFrame);
	const totalSeconds = totalFrames / info.sampleRate;
	const startFrame = Math.max(0, Math.min(totalFrames, Math.floor(startSec * info.sampleRate)));
	const endFrame =
		durationSec > 0
			? Math.min(totalFrames, startFrame + Math.floor(durationSec * info.sampleRate))
			: totalFrames;
	const centerHz = info.centerHz || 1_621_000_000;
	core._ir_init(info.sampleRate, centerHz);
	post('file', {
		sampleRate: info.sampleRate,
		centerHz,
		durationSec: totalSeconds,
		totalSamples: totalFrames,
		startSec: startFrame / info.sampleRate,
		endSec: endFrame / info.sampleRate
	});
	let frame = startFrame;
	let lastSeq = 0;
	let lastSpectrumAt = 0;
	let lastMessageCount = 0;
	let lastMessagesAt = 0;
	while (frame < endFrame && !cancelled) {
		const count = Math.min(BLOCK_SAMPLES, endFrame - frame);
		const byteStart = info.dataOffset + frame * info.bytesPerFrame;
		const bytes = new Uint8Array(await file.slice(byteStart, byteStart + count * 2).arrayBuffer());
		if (bytes.length < count * 2) break;
		const heap = core.HEAPU8;
		heap.set(bytes, heapPtr);
		core._ir_process_u8(heapPtr, count);
		const seq = core._ir_spectrum_seq();
		const now = performance.now();
		if (seq !== lastSeq && now - lastSpectrumAt >= 50) {
			lastSeq = seq;
			lastSpectrumAt = now;
			const size = core._ir_spectrum_size();
			const data = new Float32Array(core.HEAPF32.buffer, core._ir_spectrum_ptr(), size).slice();
			post(
				'spectrum',
				{
					data,
					centerHz,
					sampleRate: info.sampleRate,
					bursts: Number(core._ir_bursts()),
					frames: Number(core._ir_frames()),
					messages: Number(core._ir_messages())
				},
				[data.buffer]
			);
		}
		frame += count;
		post('progress', {
			processed: frame - startFrame,
			total: endFrame - startFrame,
			seconds: frame / info.sampleRate
		});
		const messageCount = Number(core._ir_messages());
		if (messageCount !== lastMessageCount && performance.now() - lastMessagesAt >= 250) {
			lastMessageCount = messageCount;
			lastMessagesAt = performance.now();
			const size = core._ir_messages_json_size();
			const ptr = core._ir_messages_json_ptr();
			const text = size > 0 ? new TextDecoder().decode(core.HEAPU8.subarray(ptr, ptr + size)) : '';
			try {
				post('messages', { items: text ? JSON.parse(`[${text}]`) : [] });
			} catch {
				post('messages', { items: [] });
			}
		}
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
	running = false;
	const size = core._ir_messages_json_size();
	const ptr = core._ir_messages_json_ptr();
	const text = size > 0 ? new TextDecoder().decode(core.HEAPU8.subarray(ptr, ptr + size)) : '';
	try {
		post('messages', { items: text ? JSON.parse(`[${text}]`) : [] });
	} catch {
		post('messages', { items: [] });
	}
	post('done', { cancelled });
}

self.onmessage = (event) => {
	const message = event.data || {};
	if (message.type === 'init') {
		ensureCore()
			.then(() => post('ready'))
			.catch((error) => post('error', { message: error instanceof Error ? error.message : String(error) }));
		return;
	}
	if (message.type === 'start') {
		if (running) return;
		processFile(message.file, Number(message.startSec) || 0, Number(message.durationSec) || 0).catch(
			(error) => {
				running = false;
				post('error', {
					message: error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error)
				});
			}
		);
		return;
	}
	if (message.type === 'cancel') {
		cancelled = true;
	}
};
