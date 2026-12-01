import assert from "node:assert/strict";
import fs from "node:fs";
import {
	decodePsk31Samples,
	encodePsk31Bits,
	normalizePsk31Text,
	synthesizePsk31
} from "./psk31.js";

const expected = "The quick brown fox jumps over the lazy dog 1234567890";

for (const invert of [false, true]) {
	const audio = synthesizePsk31(expected, 8000, { center: 1500, invert });
	const decoded = decodePsk31Samples(audio, 8000, { center: 1500, invert });
	assert.equal(normalizePsk31Text(decoded.text), expected, `PSK31 loopback invert=${invert}`);
}

const bits = encodePsk31Bits("PSK31", { center: 1500 });
assert.match(bits, /^0{64}/);
assert.deepEqual(bits.slice(0, 64), "0".repeat(64));

const samplePath = process.env.PSK_SAMPLE;
if (samplePath) {
	const wav = fs.readFileSync(samplePath);
	let offset = 12;
	let samples = null;
	while (offset < wav.length) {
		const id = wav.toString("ascii", offset, offset + 4);
		const size = wav.readUInt32LE(offset + 4);
		if (id === "data") {
			const data = wav.subarray(offset + 8, offset + 8 + size);
			samples = new Float32Array(data.length / 2);
			for (let index = 0; index < samples.length; index += 1) {
				samples[index] = data.readInt16LE(index * 2) / 32768;
			}
			break;
		}
		offset += 8 + size + (size & 1);
	}
	assert.ok(samples, "PSK_SAMPLE has no WAV data chunk");
	const decoded = decodePsk31Samples(samples, 8000, { center: 1510, invert: true });
	assert.ok(
		normalizePsk31Text(decoded.text).includes(expected),
		`sample decoded: ${decoded.text}`
	);
	console.log(`Sigidwiki PSK31 sample: ${decoded.text.trim()}`);
}

console.log("PSK31 TX synthesis, RX phase lock, Varicode, and loopback pass.");
