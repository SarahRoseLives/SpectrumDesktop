let fftSize = 1024;

function twiddle(index, count, inverse = false) {
	const angle = ((inverse ? 2 : -2) * Math.PI * index) / count;
	return [Math.cos(angle), Math.sin(angle)];
}

function fft(re, im) {
	const n = re.length;
	for (let i = 1, j = 0; i < n; i += 1) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) {
			[re[i], re[j]] = [re[j], re[i]];
			[im[i], im[j]] = [im[j], im[i]];
		}
	}
	for (let len = 2; len <= n; len <<= 1) {
		const half = len >> 1;
		const [wr, wi] = twiddle(1, len);
		for (let start = 0; start < n; start += len) {
			let cr = 1;
			let ci = 0;
			for (let k = 0; k < half; k += 1) {
				const j = start + k;
				const l = j + half;
				const tr = cr * re[l] - ci * im[l];
				const ti = cr * im[l] + ci * re[l];
				re[l] = re[j] - tr;
				im[l] = im[j] - ti;
				re[j] += tr;
				im[j] += ti;
				const nextR = cr * wr - ci * wi;
				ci = cr * wi + ci * wr;
				cr = nextR;
			}
		}
	}
}

function readSample(view, offset, format) {
	if (format === 'i8') {
		return view.getInt8(offset) / 128;
	}
	return (view.getUint8(offset) - 128) / 128;
}

function processBlock(buffer, format, size) {
	const view = new DataView(buffer);
	const available = Math.floor(buffer.byteLength / 2);
	const count = Math.min(size, available);
	if (count < 32) return null;
	const re = new Float32Array(count);
	const im = new Float32Array(count);
	for (let index = 0; index < count; index += 1) {
		const window = 0.5 * (1 - Math.cos((2 * Math.PI * index) / Math.max(1, count - 1)));
		re[index] = readSample(view, index * 2, format) * window;
		im[index] = readSample(view, index * 2 + 1, format) * window;
	}
	fft(re, im);
	const power = new Float32Array(count);
	for (let index = 0; index < count; index += 1) {
		const magnitude = (re[index] * re[index] + im[index] * im[index]) / count;
		power[index] = 10 * Math.log10(magnitude + 1e-15);
	}
	return power;
}

self.onmessage = (event) => {
	const data = event.data;
	if (!data || data.type !== 'iq') return;
	fftSize = Math.max(256, Math.min(4096, Number(data.fftSize) || 1024));
	const samples = new Uint8Array(data.samples);
	const chunks = [];
	const chunkBytes = fftSize * 2;
	for (let offset = 0; offset + chunkBytes <= samples.byteLength && chunks.length < 8; offset += chunkBytes) {
		const power = processBlock(samples.buffer.slice(samples.byteOffset + offset, samples.byteOffset + offset + chunkBytes), data.format, fftSize);
		if (power) chunks.push(power);
	}
	if (!chunks.length) return;
	const power = new Float32Array(fftSize);
	for (let index = 0; index < fftSize; index += 1) {
		let sum = 0;
		for (const chunk of chunks) sum += chunk[index];
		power[index] = sum / chunks.length;
	}
	self.postMessage({ type: 'bins', id: data.id, power }, [power.buffer]);
};
