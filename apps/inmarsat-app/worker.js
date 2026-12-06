/*
 * Inmarsat local IQ source worker.
 * Reads WAV PCM IQ in slices, computes FFT rows, and optionally runs the
 * Aero 8400/AMBE decoder core when the app asks for voice decoding.
 */

import createInmarsatCore from './inmarsat_core.mjs';

const BLOCK_SAMPLES = 81_920;
const FFT_SIZE = 4096;

let currentFile = null;
let currentInfo = null;
let cancelled = false;
let running = false;
let core = null;
let corePtr = 0;
let pcmPtr = 0;
let pcmBatch = [];
let pendingChannelHz = 0;

const windowValues = new Float64Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i += 1) {
	windowValues[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
}

const fftRe = new Float64Array(FFT_SIZE);
const fftIm = new Float64Array(FFT_SIZE);

function post(type, payload = {}, transfer = []) {
	self.postMessage({ type, ...payload }, transfer);
}

async function ensureCore() {
	if (core) return core;
	core = await createInmarsatCore();
	corePtr = core._malloc(1 << 20);
	pcmPtr = core._malloc(4096 * 2);
	return core;
}

function flushPcm(force = false) {
	if (!pcmBatch.length) return;
	if (!force && pcmBatch.length < 4000) return;
	const samples = Int16Array.from(pcmBatch.splice(0, pcmBatch.length));
	post('audio', { samples }, [samples.buffer]);
}

function readAscii(bytes, offset, length) {
	let out = '';
	for (let i = 0; i < length; i += 1) out += String.fromCharCode(bytes[offset + i]);
	return out;
}

function parseCenter(name) {
	const matches = [...name.matchAll(/(\d{6,12}(?:\.\d+)?)\s*Hz/gi)];
	return matches.length ? Number(matches[matches.length - 1][1]) : 0;
}

async function inspect(file) {
	const header = new Uint8Array(await file.slice(0, Math.min(file.size, 65536)).arrayBuffer());
	if (readAscii(header, 0, 4) !== 'RIFF' || readAscii(header, 8, 4) !== 'WAVE') {
		throw new Error('not a WAV file');
	}
	let offset = 12;
	let format = null;
	while (offset + 8 <= header.length) {
		const id = readAscii(header, offset, 4);
		const size = new DataView(header.buffer, header.byteOffset + offset + 4, 4).getUint32(0, true);
		if (id === 'fmt ' && offset + 24 <= header.length) {
			const dv = new DataView(header.buffer, header.byteOffset + offset + 8, Math.min(size, 40));
			const audioFormat = dv.getUint16(0, true);
			const subFormat = size >= 40 && dv.byteLength >= 26 ? dv.getUint16(24, true) : 0;
			format = {
				audioFormat,
				pcm: audioFormat === 1 || (audioFormat === 65534 && subFormat === 1),
				channels: dv.getUint16(2, true),
				sampleRate: dv.getUint32(4, true),
				bitsPerSample: dv.getUint16(14, true)
			};
		}
		if (id === 'data') {
			if (!format) throw new Error('WAV has no fmt chunk');
			if (!format.pcm || format.channels !== 2) {
				throw new Error('expected stereo PCM IQ (8-bit or 16-bit)');
			}
			const bytesPerSample = format.bitsPerSample / 8;
			if (bytesPerSample !== 1 && bytesPerSample !== 2) {
				throw new Error('expected 8-bit or 16-bit PCM IQ');
			}
			const dataBytes = Math.min(size || file.size - offset - 8, file.size - offset - 8);
			const bytesPerFrame = bytesPerSample * 2;
			const totalFrames = Math.floor(dataBytes / bytesPerFrame);
			return {
				...format,
				dataOffset: offset + 8,
				dataBytes,
				bytesPerFrame,
				bytesPerSample,
				totalFrames,
				durationSec: totalFrames / format.sampleRate,
				centerHz: parseCenter(file.name)
			};
		}
		offset += 8 + size + (size & 1);
	}
	throw new Error('WAV has no data chunk');
}

function fftInPlace(re, im) {
	for (let i = 1, j = 0; i < FFT_SIZE; i += 1) {
		let bit = FFT_SIZE >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) {
			let t = re[i];
			re[i] = re[j];
			re[j] = t;
			t = im[i];
			im[i] = im[j];
			im[j] = t;
		}
	}
	for (let len = 2; len <= FFT_SIZE; len <<= 1) {
		const angle = (-2 * Math.PI) / len;
		const wRe = Math.cos(angle);
		const wIm = Math.sin(angle);
		const half = len >> 1;
		for (let start = 0; start < FFT_SIZE; start += len) {
			let curRe = 1;
			let curIm = 0;
			for (let k = 0; k < half; k += 1) {
				const a = start + k;
				const b = a + half;
				const vRe = re[b] * curRe - im[b] * curIm;
				const vIm = re[b] * curIm + im[b] * curRe;
				re[b] = re[a] - vRe;
				im[b] = im[a] - vIm;
				re[a] += vRe;
				im[a] += vIm;
				const nextRe = curRe * wRe - curIm * wIm;
				curIm = curRe * wIm + curIm * wRe;
				curRe = nextRe;
			}
		}
	}
}

function averageSpectrum(raw, info, firstFrame, frameCount) {
	const power = new Float64Array(FFT_SIZE);
	let spectrumFrames = 0;
	for (let f = 0; f + FFT_SIZE <= frameCount; f += FFT_SIZE) {
		const baseFrame = firstFrame + f;
		for (let i = 0; i < FFT_SIZE; i += 1) {
			const frame = baseFrame + i;
			let iValue;
			let qValue;
			if (info.bytesPerSample === 1) {
				const p = frame * 2;
				iValue = (raw[p] - 128) / 128;
				qValue = (raw[p + 1] - 128) / 128;
			} else {
				const p = frame * 4;
				iValue = (raw[p] | (raw[p + 1] << 8)) << 16 >> 16;
				qValue = (raw[p + 2] | (raw[p + 3] << 8)) << 16 >> 16;
				iValue /= 32768;
				qValue /= 32768;
			}
			fftRe[i] = iValue * windowValues[i];
			fftIm[i] = qValue * windowValues[i];
		}
		fftInPlace(fftRe, fftIm);
		for (let i = 0; i < FFT_SIZE; i += 1) {
			const src = (i + FFT_SIZE / 2) % FFT_SIZE;
			power[i] += (fftRe[src] * fftRe[src] + fftIm[src] * fftIm[src]) / FFT_SIZE;
		}
		spectrumFrames += 1;
	}
	if (!spectrumFrames) return { spectrum: null, frames: 0 };
	const spectrum = new Float32Array(FFT_SIZE);
	for (let i = 0; i < FFT_SIZE; i += 1) {
		spectrum[i] = Math.max(-140, 10 * Math.log10(power[i] / spectrumFrames + 1e-20));
	}
	return { spectrum, frames: spectrumFrames };
}

async function processFile(file, startSec, durationSec, centerHz, channelHz, decode) {
	const info = currentInfo ?? (await inspect(file));
	if (info.bitsPerSample !== 8 && info.bitsPerSample !== 16) {
		throw new Error('unsupported PCM sample size');
	}
	const startFrame = Math.max(0, Math.min(info.totalFrames, Math.floor(startSec * info.sampleRate)));
	const endFrame =
		durationSec > 0
			? Math.min(info.totalFrames, startFrame + Math.floor(durationSec * info.sampleRate))
			: info.totalFrames;
	const effectiveCenter = centerHz > 0 ? centerHz : info.centerHz;
	let decoder = null;
	if (decode) {
		if (!(channelHz > 0)) throw new Error('set a decoder channel first');
		decoder = await ensureCore();
		core._in_pcm_clear();
		if (!decoder._in_init(info.sampleRate, effectiveCenter, channelHz)) {
			throw new Error('could not initialize the 8400 decoder');
		}
	}
	let frame = startFrame;
	const playbackStart = performance.now();
	let totalFftFrames = 0;
	let voiceStarted = false;
	let voiceStartSec = 0;
	let voiceLastSec = 0;

	while (frame < endFrame && !cancelled) {
		if (decoder && pendingChannelHz > 0) {
			channelHz = pendingChannelHz;
			pendingChannelHz = 0;
			decoder._in_pcm_clear();
			decoder._in_init(info.sampleRate, effectiveCenter, channelHz);
		}
		const count = Math.min(BLOCK_SAMPLES, endFrame - frame);
		const byteStart = info.dataOffset + frame * info.bytesPerFrame;
		const bytes = new Uint8Array(
			await file.slice(byteStart, byteStart + count * info.bytesPerFrame).arrayBuffer()
		);
		const available = Math.floor(bytes.length / info.bytesPerFrame);
		if (available <= 0) break;
		if (decoder) {
			decoder.HEAPU8.set(bytes.subarray(0, available * info.bytesPerFrame), corePtr);
			if (info.bytesPerSample === 1) decoder._in_process_u8(corePtr, available);
			else decoder._in_process_s16(corePtr, available);
			for (;;) {
				const count = decoder._in_pcm_read(pcmPtr, 4096);
				if (count <= 0) break;
				const pcm = decoder.HEAP16.subarray(pcmPtr >> 1, (pcmPtr >> 1) + count);
				for (let i = 0; i < pcm.length; i += 1) pcmBatch.push(pcm[i]);
			}
			flushPcm();
			const voiceCount = Number(decoder._in_voice_frames());
			if (voiceCount > 0) {
				if (!voiceStarted) {
					voiceStarted = true;
					voiceStartSec = (frame + available) / info.sampleRate;
				}
				voiceLastSec = (frame + available) / info.sampleRate;
			}
			post('decoder', {
				locked: decoder._in_locked(),
				ebno: decoder._in_ebno(),
				voiceFrames: voiceCount,
				pcmAvailable: Number(decoder._in_pcm_available())
			});
		}
		const result = averageSpectrum(bytes, info, 0, available);
		if (result.spectrum) {
			totalFftFrames += result.frames;
			post(
				'spectrum',
				{
					data: result.spectrum,
					centerHz: effectiveCenter,
					sampleRate: info.sampleRate,
					frames: totalFftFrames
				},
				[result.spectrum.buffer]
			);
			post('progress', {
				processed: frame - startFrame + available,
				total: endFrame - startFrame,
				seconds: (frame + available) / info.sampleRate
			});
		}
		frame += available;
		const target = playbackStart + ((frame - startFrame) / info.sampleRate) * 1000;
		const wait = target - performance.now();
		if (wait > 0 && !cancelled) {
			await new Promise((resolve) => setTimeout(resolve, wait));
		} else {
			await new Promise((resolve) => setTimeout(resolve, 0));
		}
	}
	flushPcm(true);
	if (decoder && voiceStarted) {
		post('voice', {
			centerHz: effectiveCenter,
			channelHz,
			voiceFrames: Number(decoder._in_voice_frames()),
			durationSec: Math.max(0, voiceLastSec - voiceStartSec)
		});
	}
	if (decoder) {
		post('decoder', {
			locked: decoder._in_locked(),
			ebno: decoder._in_ebno(),
			voiceFrames: Number(decoder._in_voice_frames()),
			pcmAvailable: 0
		});
	}
	post('done', { cancelled });
}

self.onmessage = (event) => {
	const message = event.data || {};
	if (message.type === 'inspect') {
		currentFile = message.file;
		currentInfo = null;
		inspect(message.file)
			.then((info) => {
				currentInfo = info;
				post('file', { info });
			})
			.catch((error) => post('error', { message: error instanceof Error ? error.message : String(error) }));
		return;
	}
	if (message.type === 'start') {
		if (running) return;
		cancelled = false;
		running = true;
		processFile(
			message.file ?? currentFile,
			Number(message.startSec) || 0,
			Number(message.durationSec) || 0,
			Number(message.centerHz) || 0,
			Number(message.channelHz) || 0,
			Boolean(message.decode)
		)
			.catch((error) => {
				post('error', {
					message: error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error)
				});
			})
			.finally(() => {
				running = false;
			});
		return;
	}
	if (message.type === 'cancel') {
		cancelled = true;
	}
	if (message.type === 'tune') {
		const hz = Number(message.channelHz) || 0;
		if (hz > 0) pendingChannelHz = hz;
	}
};
