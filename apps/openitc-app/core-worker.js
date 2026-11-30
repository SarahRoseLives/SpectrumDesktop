let core = null;
let loading = null;
let ptr = 0;
let capacity = 0;
let format = 'u8';
let sourceRate = 2304000;
const targetRate = 2304000;

function resample(bytes) {
	if (sourceRate === targetRate || bytes.byteLength < 8) return bytes;
	const pairs = Math.floor(bytes.byteLength / 2);
	const outPairs = Math.floor((pairs * targetRate) / sourceRate);
	const out = new Uint8Array(outPairs * 2);
	const step = sourceRate / targetRate;
	for (let n = 0; n < outPairs; n += 1) {
		let pos = n * step;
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
	const bytes = new Uint8Array(buffer);
	if (format !== 'u16le12') return bytes;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const out = new Uint8Array(Math.floor(bytes.byteLength / 2));
	for (let i = 0; i < out.length; i += 1) out[i] = view.getUint16(i * 2, true) >> 4;
	return out;
}

function post(payload) {
	self.postMessage(payload);
}

async function load() {
	if (core) return;
	if (loading) return loading;
	loading = (async () => {
		const module = await import('./openitc_core.mjs');
		core = await module.default();
		ensure(262144);
		post({ type: 'ready' });
	})();
	try {
		await loading;
	} finally {
		loading = null;
	}
}

function ensure(bytes) {
	if (ptr && capacity >= bytes) return;
	if (ptr) core._free(ptr);
	ptr = core._malloc(bytes);
	capacity = bytes;
	if (!ptr) throw new Error('could not allocate the IQ buffer');
}

function readResult(text, packets = false) {
	const parsed = JSON.parse(text);
	post({
		type: 'result',
		packets: parsed.packets ?? [],
		chunks: parsed.chunks ?? 0,
		syncHits: parsed.syncHits ?? 0,
		totalPackets: parsed.totalPackets ?? 0,
		scanStart: parsed.scanStart ?? 0,
		scanWidth: parsed.scanWidth ?? 0
	});
	(void packets);
}

self.onmessage = async (event) => {
	const message = event.data;
	try {
		if (message?.type === 'init') {
			await load();
			return;
		}
		if (!core) return;
		if (message?.type === 'reset') {
			format = message.format === 'u16le12' ? 'u16le12' : 'u8';
			sourceRate = Number(message.sampleRateHz) || targetRate;
			core._oitc_reset(
				message.centerHz,
				targetRate,
				message.maxErrors ?? 8,
				message.scanWidth ?? 7
			);
			return;
		}
		if (message?.type === 'feed' && message.buffer instanceof ArrayBuffer) {
			const bytes = resample(convert(message.buffer));
			ensure(bytes.byteLength);
			core.HEAP8.set(bytes, ptr);
			readResult(core.UTF8ToString(core._oitc_feed(ptr, bytes.byteLength)));
			return;
		}
		if (message?.type === 'flush') {
			readResult(core.UTF8ToString(core._oitc_flush()), true);
		}
	} catch (error) {
		post({
			type: 'error',
			message: error instanceof Error ? error.message : String(error)
		});
	}
};

void load().catch((error) => {
	post({
		type: 'error',
		message: error instanceof Error ? error.message : String(error)
	});
});
