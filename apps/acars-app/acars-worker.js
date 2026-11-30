import { AcarsBank } from './acars.js';

let bank = null;
let format = 'u8';
let sourceRate = 2_400_000;
const targetRate = 2_400_000;

function resample(bytes) {
	if (sourceRate === targetRate || bytes.byteLength < 8) return bytes;
	const pairs = Math.floor(bytes.byteLength / 2);
	const outPairs = Math.floor((pairs * targetRate) / sourceRate);
	const out = new Uint8Array(outPairs * 2);
	const step = sourceRate / targetRate;
	for (let n = 0; n < outPairs; n += 1) {
		const pos = n * step;
		const index = Math.min(pairs - 2, Math.floor(pos));
		const frac = pos - index;
		for (let c = 0; c < 2; c += 1) {
			const a = bytes[index * 2 + c];
			const b = bytes[(index + 1) * 2 + c];
			out[n * 2 + c] = Math.round(a + (b - a) * frac);
		}
	}
	return out;
}

function convert(buffer) {
	const source = new Uint8Array(buffer);
	if (format !== 'u16le12') return source;
	const view = new DataView(source.buffer, source.byteOffset, source.byteLength);
	const out = new Uint8Array(Math.floor(source.byteLength / 2));
	for (let i = 0; i < out.length; i += 1) out[i] = view.getUint16(i * 2, true) >> 4;
	return out;
}

self.onmessage = (event) => {
	const message = event.data || {};
	if (message.type === 'init') {
		format = message.format === 'u16le12' ? 'u16le12' : 'u8';
		sourceRate = Number(message.sourceRate) || targetRate;
		bank = new AcarsBank({
			channelsMHz: message.channels,
			inputRate: targetRate,
			onMessage: (decoded) => self.postMessage({ type: 'message', message: decoded })
		});
		return;
	}
	if (message.type === 'iq' && message.data instanceof ArrayBuffer) {
		bank?.feedIQ(resample(convert(message.data)));
	}
};
