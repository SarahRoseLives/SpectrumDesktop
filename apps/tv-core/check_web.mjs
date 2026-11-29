import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const modulePath = join(here, '..', 'tv-app', 'ntsc_core.mjs');
const moduleUrl = pathToFileURL(modulePath).href;
const createTvModule = (await import(moduleUrl)).default;
const core = await createTvModule({ locateFile: (file) => join(here, '..', 'tv-app', file) });
core._tv_init(16_000_000, 640, 480);
const framePtr = core._malloc(640 * 480 * 4);
const outPtr = core._malloc(65_536 * 2);
const frame = new Uint8ClampedArray(640 * 480 * 4);
for (let index = 0; index < frame.length; index += 4) {
	frame[index] = 190;
	frame[index + 1] = 170;
	frame[index + 2] = 40;
	frame[index + 3] = 255;
}
core.HEAPU8.set(frame, framePtr);
core._tv_frame(framePtr);
let min = 127;
let max = -128;
let checksum = 0;
let qChecksum = 0;
for (let block = 0; block < 160; block += 1) {
	core._tv_generate(outPtr, 65_536);
	const output = core.HEAP8.subarray(outPtr, outPtr + 65_536 * 2);
	for (let index = 0; index < output.length; index += 2) {
		const magnitude = Math.hypot(output[index], output[index + 1]);
		min = Math.min(min, magnitude);
		max = Math.max(max, magnitude);
		checksum = (checksum + output[index]) | 0;
		qChecksum = (qChecksum + output[index + 1]) | 0;
		if (output[index + 1] === undefined) throw new Error('missing Q sample');
	}
}
if (min === max) throw new Error('flat NTSC output');
if (max < 100 || min > 64) throw new Error('NTSC sync/contrast range is invalid');
console.log(`ntsc core ok: 16 MS/s NTSC block generation, min=${min.toFixed(1)} max=${max.toFixed(1)} checksum=${checksum} qchecksum=${qChecksum}`);
