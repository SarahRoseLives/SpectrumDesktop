import assert from "node:assert/strict";
import fs from "node:fs";
import { decodeBaudotCodes, encodeBaudot } from "./baudot.js";
import { decodeRttySamples, normalizeRttyText, synthesizeRtty } from "./rtty.js";

const expected = "THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG 0123456789";

assert.equal(decodeBaudotCodes(encodeBaudot("CQ TEST 123")).text, "CQ TEST 123");

for (const reverse of [false, true]) {
	const audio = synthesizeRtty(expected, 8000, {
		baud: 45.45,
		center: 1000,
		shift: 170,
		reverse
	});
	const decoded = decodeRttySamples(audio, 8000, {
		baud: 45.45,
		center: 1000,
		shift: 170,
		reverse
	});
	assert.equal(normalizeRttyText(decoded.text), expected, `loopback reverse=${reverse}`);
}

for (const baud of [45.45, 50, 75, 100]) {
	const text = "RTTY LOOPBACK 0123456789";
	const audio = synthesizeRtty(text, 8000, { baud, center: 1000, shift: 170 });
	const decoded = decodeRttySamples(audio, 8000, { baud, center: 1000, shift: 170 });
	assert.equal(normalizeRttyText(decoded.text), text, `loopback baud=${baud}`);
}

const samplePath = process.env.RTTY_SAMPLE;
if (samplePath) {
	const wav = fs.readFileSync(samplePath);
	let offset = 12;
	let sampleRate = 8000;
	let samples = null;
	while (offset < wav.length) {
		const id = wav.toString("ascii", offset, offset + 4);
		const size = wav.readUInt32LE(offset + 4);
		if (id === "fmt ") sampleRate = wav.readUInt32LE(offset + 12);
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
	assert.ok(samples, "RTTY_SAMPLE has no WAV data chunk");
	const decoded = decodeRttySamples(samples, sampleRate, {
		baud: 45.45,
		center: 1000,
		shift: 170,
		reverse: true
	});
	assert.ok(
		normalizeRttyText(decoded.text).includes("THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG"),
		`sample decoded: ${decoded.text}`
	);
	console.log(`Sigidwiki RTTY sample: ${decoded.text.trim()}`);
}

console.log("RTTY loopback, Baudot shifts, baud rates, and decoder pass.");
