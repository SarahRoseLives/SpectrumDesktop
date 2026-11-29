/*
 * Spectrum TV NTSC worker.
 * The real-time signal math lives in ntsc_core.wasm; this wrapper copies
 * RGBA frames into wasm memory and returns contiguous signed I/Q blocks.
 * SpectrumDesktop original code.
 */

import createTvModule from './ntsc_core.mjs';

const BLOCK_SAMPLES = 65_536;
const VIDEO_WIDTH = 640;
const VIDEO_HEIGHT = 480;
const SAMPLE_RATE = 10_000_000;

let core = null;
let framePtr = 0;
let outPtr = 0;
let ready = false;
let width = VIDEO_WIDTH;
let height = VIDEO_HEIGHT;

const moduleReady = createTvModule()
	.then((instance) => {
		core = instance;
		core._tv_init(SAMPLE_RATE, width, height);
		framePtr = core._malloc(width * height * 4);
		outPtr = core._malloc(BLOCK_SAMPLES * 2);
		ready = true;
		self.postMessage({ type: 'ready' });
	})
	.catch((error) => {
		self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
	});

function ensureReady() {
	return ready && core && framePtr && outPtr;
}

self.onmessage = async (event) => {
	await moduleReady;
	if (!ensureReady()) return;
	const message = event.data || {};
	if (message.type === 'init') {
		width = Math.max(320, Math.min(1280, Number(message.width) || VIDEO_WIDTH));
		height = Math.max(240, Math.min(720, Number(message.height) || VIDEO_HEIGHT));
		core._tv_init(Number(message.sampleRate) || SAMPLE_RATE, width, height);
		core._tv_audio(message.audio === false ? 0 : 1);
		if (framePtr) core._free(framePtr);
		if (outPtr) core._free(outPtr);
		framePtr = core._malloc(width * height * 4);
		outPtr = core._malloc(BLOCK_SAMPLES * 2);
		return;
	}
	if (message.type === 'audio') {
		core._tv_audio(message.enabled ? 1 : 0);
		return;
	}
	if (message.type === 'reset') {
		core._tv_reset();
		return;
	}
	if (message.type === 'frame') {
		const data = message.data;
		if (!(data instanceof Uint8ClampedArray) || data.length < width * height * 4) return;
		core.HEAPU8.set(data, framePtr);
		core._tv_frame(framePtr);
		return;
	}
	if (message.type === 'pull') {
		const samples = Math.max(1, Math.min(BLOCK_SAMPLES, Math.floor(message.count) || BLOCK_SAMPLES));
		core._tv_generate(outPtr, samples);
		const data = core.HEAP8.subarray(outPtr, outPtr + samples * 2).slice();
		self.postMessage({ type: 'block', data: data.buffer, samples }, [data.buffer]);
	}
};
