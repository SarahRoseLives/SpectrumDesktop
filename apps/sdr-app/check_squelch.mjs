import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wasm = readFileSync(join(here, 'sdr_core.wasm'));
const server = http.createServer((request, response) => {
	response.writeHead(200, { 'Content-Type': 'application/wasm' });
	response.end(wasm);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const createSdrModule = (await import(pathToFileURL(join(here, 'sdr_core.mjs')).href)).default;
const core = await createSdrModule({
	locateFile: (file) =>
		file === 'sdr_core.wasm' ? `http://127.0.0.1:${port}/sdr_core.wasm` : file
});

const blockSamples = 4096;
const blockBytes = blockSamples * 2;
const iqPtr = core._malloc(blockBytes);
let rng = 0x12345678;
const noise = () => {
	rng = (rng * 1664525 + 1013904223) >>> 0;
	return (rng / 0xffffffff) * 2 - 1;
};

function run(amplitude, blocks) {
	const levels = [];
	for (let block = 0; block < blocks; block += 1) {
		const iq = new Uint8Array(core.HEAP8.buffer, iqPtr, blockBytes);
		for (let index = 0; index < blockSamples; index += 1) {
			const re = noise() * amplitude;
			const im = noise() * amplitude;
			iq[index * 2] = Math.max(0, Math.min(255, Math.round(re * 127.5 + 127.5)));
			iq[index * 2 + 1] = Math.max(0, Math.min(255, Math.round(im * 127.5 + 127.5)));
		}
		core._sdr_process_rtl(iqPtr, blockBytes);
		const count = core._sdr_audio_count();
		if (!count) continue;
		const audio = new Float32Array(
			core.HEAPF32.buffer,
			core._sdr_audio_ptr(),
			count
		).slice();
		let sum = 0;
		for (const sample of audio) sum += sample * sample;
		levels.push(Math.sqrt(sum / audio.length));
		core._sdr_audio_clear();
	}
	return levels;
}

core._sdr_init(2_400_000, 48_000);
core._sdr_set_mode(1, 12_500);
core._sdr_set_offset(100_000);
core._sdr_set_volume(1);

core._sdr_set_squelch(-45, 1);
const low = run(0.005, 20).slice(-5);
assert.ok(low.every((level) => level < 1e-6), `low noise should be muted: ${low}`);

const high = run(0.5, 20).slice(-5);
assert.ok(high.every((level) => level > 0.01), `high noise should open squelch: ${high}`);

core._sdr_set_squelch(-120, 0);
const open = run(0.005, 20).slice(-5);
assert.ok(open.every((level) => level > 0.01), `squelch off should pass audio: ${open}`);

core._free(iqPtr);
server.close();
console.log('squelch gate: low RF muted, high RF open, disabled gate passes audio.');
