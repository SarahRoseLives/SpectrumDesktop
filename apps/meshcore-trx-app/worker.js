const BLOCK_BYTES = 1_048_576;
let core = null;
let bufferPtr = 0;
let started = false;
let lastStateAt = 0;

function postError(message) {
	self.postMessage({ type: 'error', message });
}

async function loadCore() {
	try {
		const module = await import('./meshcore_trx_core.mjs');
		core = await module.default();
		bufferPtr = core._malloc(BLOCK_BYTES);
		if (!bufferPtr) throw new Error('Could not allocate the Pluto IQ buffer.');
		self.postMessage({ type: 'ready' });
	} catch (error) {
		postError(`MeshCoreTRX core failed: ${error instanceof Error ? error.message : String(error)}`);
	}
}

function allocText(value) {
	const encoded = new TextEncoder().encode(value);
	const pointer = core._malloc(encoded.length + 1);
	core.HEAPU8.set(encoded, pointer);
	core.HEAPU8[pointer + encoded.length] = 0;
	return { pointer, encoded };
}

function bytesFromHex(value) {
	const clean = value.trim().replace(/\s+/g, '');
	if (clean.length !== 32 && clean.length !== 64) return null;
	if (!/^[0-9a-f]+$/i.test(clean)) return null;
	const bytes = new Uint8Array(clean.length / 2);
	for (let index = 0; index < bytes.length; index += 1) {
		bytes[index] = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16);
	}
	return bytes;
}

function start(config) {
	if (!core) return;
	const seed = bytesFromHex(config.seed);
	if (!seed || seed.length !== 32) {
		postError('identity seed is invalid');
		return;
	}
	const seedPtr = core._malloc(seed.length);
	core.HEAPU8.set(seed, seedPtr);
	const name = allocText(config.name || 'MeshCoreTRX');
	const ok = core._mcx_init(
		seedPtr,
		seed.length,
		name.pointer,
		Number(config.role) === 1 ? 1 : 0,
		0,
		0,
		0,
		Number(config.sf) || 7,
		Number(config.bw) || 62500,
		Number(config.cr) || 8,
		3
	);
	core._free(seedPtr);
	core._free(name.pointer);
	if (!ok) {
		postError(core.UTF8ToString(core._mcx_error()) || 'MeshCoreTRX init failed');
		started = false;
		return;
	}
	const key = bytesFromHex(config.channelKey || '');
	if (key) {
		const keyPtr = core._malloc(key.length);
		core.HEAPU8.set(key, keyPtr);
		const label = allocText('Private');
		core._mcx_add_channel(label.pointer, keyPtr, key.length);
		core._free(label.pointer);
		core._free(keyPtr);
	}
	started = true;
	postState(true);
	self.postMessage({ type: 'started', config });
}

function postState(force = false) {
	if (!core || !started) return;
	const now = performance.now();
	if (!force && now - lastStateAt < 100) return;
	lastStateAt = now;
	try {
		const state = JSON.parse(core.UTF8ToString(core._mcx_state()));
		self.postMessage({ type: 'state', state });
	} catch (error) {
		postError(`state parse failed: ${error instanceof Error ? error.message : String(error)}`);
	}
}

function pollTx() {
	if (!core || !started) return;
	core._mcx_poll_tx();
	const length = core._mcx_tx_len();
	if (length <= 0) return;
	const data = core.HEAPU8.slice(core._mcx_tx_ptr(), core._mcx_tx_ptr() + length).buffer;
	core._mcx_clear_tx();
	self.postMessage({ type: 'tx', data }, [data]);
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
		core._mcx_reset();
		postState(true);
		self.postMessage({ type: 'stopped' });
	} else if (data.type === 'reset') {
		core._mcx_reset();
	} else if (data.type === 'configure') {
		if (!core._mcx_configure(
			Number(data.sf) || 7,
			Number(data.bw) || 62500,
			Number(data.cr) || 8,
			3
		)) {
			postError(core.UTF8ToString(core._mcx_error()) || 'decoder configuration failed');
		}
	} else if (data.type === 'role') {
		if (!core._mcx_set_role(Number(data.role) === 1 ? 1 : 0)) {
			postError(core.UTF8ToString(core._mcx_error()) || 'role change failed');
		}
		postState(true);
	} else if (data.type === 'send-group' && typeof data.text === 'string') {
		const text = allocText(data.text.slice(0, 240));
		core._mcx_send_group(0, text.pointer);
		core._free(text.pointer);
		postState(true);
		pollTx();
	} else if (data.type === 'advert') {
		core._mcx_send_advert();
		postState(true);
		pollTx();
	} else if (data.type === 'iq' && data.data instanceof ArrayBuffer) {
		if (!started) return;
		const bytes = new Uint8Array(data.data);
		if (bytes.byteLength > BLOCK_BYTES) return;
		core.HEAPU8.set(bytes, bufferPtr);
		core._mcx_feed_iq16(bufferPtr, bytes.byteLength);
		pollTx();
		postState();
	}
};
