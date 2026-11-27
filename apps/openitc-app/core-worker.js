let core = null;
let loading = null;
let ptr = 0;
let capacity = 0;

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
			core._oitc_reset(
				message.centerHz,
				message.sampleRateHz,
				message.maxErrors ?? 8,
				message.scanWidth ?? 7
			);
			return;
		}
		if (message?.type === 'feed' && message.buffer instanceof ArrayBuffer) {
			const bytes = new Uint8Array(message.buffer);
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
