import assert from 'node:assert/strict';
import { AdsbDemodulator, decodeCPR, parseHexFrame } from './adsb.js';

const even = parseHexFrame('8D40621D58C382D690C8AC2863A7', 1_000);
const odd = parseHexFrame('8D40621D58C386435CC412692AD6', 1_100);
assert.equal(even.icao, '40621D');
assert.equal(even.typeCode, 11);
assert.equal(even.altitudeFt, 38000);
assert.equal(even.odd, false);
assert.equal(odd.odd, true);
const position = decodeCPR(even, odd, false);
assert.ok(position);
assert.ok(Math.abs(position.lat - 52.2572021484375) < 1e-6, `lat ${position.lat}`);
assert.ok(Math.abs(position.lon - 3.91937255859375) < 1e-6, `lon ${position.lon}`);

const ident = parseHexFrame('8D4840D6202CC371C32CE0576098');
assert.equal(ident.icao, '4840D6');
assert.equal(ident.callsign, 'KLM1023');

const velocity = parseHexFrame('8D485020994409940838175B284F');
assert.equal(velocity.icao, '485020');
assert.equal(velocity.typeCode, 19);
assert.equal(velocity.velocitySubtype, 1);
assert.ok(velocity.groundSpeedKt === 159, `speed ${velocity.groundSpeedKt}`);
assert.ok(Math.abs(velocity.trackDeg - 182.88) < 0.1, `track ${velocity.trackDeg}`);
assert.equal(velocity.verticalRateFpm, -832);

function frameIq(hex, sampleRate, amplitude = 180) {
	const bytes = hex.match(/../g).map((value) => Number.parseInt(value, 16));
	const bits = [];
	for (const byte of bytes) {
		for (let bit = 7; bit >= 0; bit -= 1) bits.push((byte >> bit) & 1);
	}
	const preamblePulses = [
		[0, 0.5],
		[1, 1.5],
		[3.5, 4],
		[4.5, 5]
	];
	const durationUs = 120;
	const total = Math.ceil((durationUs / 1_000_000) * sampleRate);
	const samples = new Uint8Array((total + Math.ceil(sampleRate / 1000)) * 2);
	for (let n = 0; n < total; n += 1) {
		const us = (n / sampleRate) * 1_000_000;
		let high = false;
		if (us < 8) {
			high = preamblePulses.some(([from, to]) => us >= from && us < to);
		} else {
			const bitIndex = Math.min(111, Math.floor((us - 8) / 1));
			const half = (us - 8) % 1 < 0.5;
			high = bits[bitIndex] ? half : !half;
		}
		samples[n * 2] = high ? 128 + amplitude : 128;
		samples[n * 2 + 1] = 128;
	}
	return samples;
}

const found = [];
for (const sampleRate of [2_400_000, 3_000_000, 4_000_000]) {
	const found = [];
	const demod = new AdsbDemodulator({ sourceRate: sampleRate, onFrame: (frame) => found.push(frame) });
	demod.feed(frameIq('8D4840D6202CC371C32CE0576098', sampleRate));
	assert.equal(found.length, 1, `demod samples at ${sampleRate}`);
	assert.equal(found[0].callsign, 'KLM1023');
}
console.log('ADS-B parser, CPR, velocity, and synthetic PPM demod pass at 2.4/3/4 MS/s.');
