const BLOCK_BYTES = 131072;

let core = null;
let bufferPtr = 0;
let started = false;
let config = { frequencyHz: 910525000, sf: 7, bw: 62500, fs: 250000, sourceRate: 250000, format: 'u8' };
let lastStatsAt = 0;

function postError(message) {
	self.postMessage({ type: 'error', message });
}

async function loadCore() {
	try {
		const module = await import('./meshcore_core.mjs');
		core = await module.default();
		bufferPtr = core._malloc(BLOCK_BYTES);
		if (!bufferPtr) throw new Error('Could not allocate the IQ buffer.');
		self.postMessage({ type: 'core-ready' });
	} catch (error) {
		postError(`decoder load failed: ${error instanceof Error ? error.message : String(error)}`);
	}
}

function applyKeys(keys) {
	if (!core) return;
	core._mc_clear_keys();
	for (const key of keys ?? []) {
		if (!key?.enabled || !Array.isArray(key.bytes)) continue;
		const label = new TextEncoder().encode(key.label || 'Private');
		const bytes = Uint8Array.from(key.bytes);
		if (bytes.length !== 16 && bytes.length !== 32) continue;
		const labelPtr = core._malloc(label.length + 1);
		const keyPtr = core._malloc(bytes.length);
		if (!labelPtr || !keyPtr) {
			if (labelPtr) core._free(labelPtr);
			if (keyPtr) core._free(keyPtr);
			continue;
		}
		core.HEAPU8.set(label, labelPtr);
		core.HEAPU8[labelPtr + label.length] = 0;
		core.HEAPU8.set(bytes, keyPtr);
		const hash = core._mc_add_key(labelPtr, keyPtr, bytes.length);
		core._free(labelPtr);
		core._free(keyPtr);
		self.postMessage({ type: 'key-hash', id: key.id, hash });
	}
}

function drainEvents() {
	if (!core) return;
	for (;;) {
		const ptr = core._mc_poll_event();
		if (!ptr) break;
		const raw = core.UTF8ToString(ptr);
		try {
			const packet = JSON.parse(raw);
			packet.frequencyHz = config.frequencyHz;
			packet.receivedAt = Date.now();
			self.postMessage({ type: 'packet', packet });
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			const match = /position (\d+)/.exec(message);
			const position = match ? Number(match[1]) : 0;
			const excerpt = raw.slice(Math.max(0, position - 90), position + 90);
			postError(`packet parse failed: ${message}\nnear: ${excerpt}`);
		}
	}
}

function postStats(force = false) {
	if (!core) return;
	const now = performance.now();
	if (!force && now - lastStatsAt < 150) return;
	lastStatsAt = now;
	try {
		const stats = JSON.parse(core.UTF8ToString(core._mc_stats()));
		stats.frequencyHz = config.frequencyHz;
		self.postMessage({ type: 'stats', stats });
	} catch (error) {
		postError(`stats parse failed: ${error instanceof Error ? error.message : String(error)}`);
	}
}

function start(next) {
	if (!core) return;
	config = { ...config, ...next };
	if (!core._mc_init(config.sf, config.bw, config.fs, config.thresholdDb ?? 3)) {
		postError(core.UTF8ToString(core._mc_error()) || 'decoder initialization failed');
		started = false;
		return;
	}
	applyKeys(config.keys);
	started = true;
	self.postMessage({ type: 'started', config });
	postStats(true);
}

self.onmessage = (event) => {
	const data = event.data ?? {};
	if (data.type === 'load') {
		void loadCore();
		return;
	}
	if (!core) return;
	if (data.type === 'start') {
		start(data.config ?? {});
	} else if (data.type === 'stop') {
		started = false;
		core._mc_reset();
		postStats(true);
		self.postMessage({ type: 'stopped' });
	} else if (data.type === 'retune') {
		config.frequencyHz = Number(data.frequencyHz) || config.frequencyHz;
		core._mc_reset();
		postStats(true);
	} else if (data.type === 'keys') {
		applyKeys(data.keys);
		core._mc_reset();
	} else if (data.type === 'reset') {
		core._mc_reset();
		postStats(true);
	} else if (data.type === 'iq' && data.data instanceof ArrayBuffer) {
		if (!started) return;
		let bytes = new Uint8Array(data.data);
		const factor = Math.max(1, Math.round((Number(config.sourceRate) || config.fs) / config.fs));
		if (factor > 1) {
			const pairs = Math.floor(bytes.byteLength / 2);
			const outPairs = Math.floor(pairs / factor);
			const reduced = new Uint8Array(outPairs * 2);
			for (let n = 0; n < outPairs; n += 1) {
				let sumI = 0;
				let sumQ = 0;
				for (let k = 0; k < factor; k += 1) {
					sumI += bytes[(n * factor + k) * 2];
					sumQ += bytes[(n * factor + k) * 2 + 1];
				}
				reduced[n * 2] = Math.round(sumI / factor);
				reduced[n * 2 + 1] = Math.round(sumQ / factor);
			}
			bytes = reduced;
		}
		if (bytes.byteLength > BLOCK_BYTES) return;
		core.HEAPU8.set(bytes, bufferPtr);
		core._mc_feed(bufferPtr, bytes.byteLength);
		drainEvents();
		postStats();
	}
};
