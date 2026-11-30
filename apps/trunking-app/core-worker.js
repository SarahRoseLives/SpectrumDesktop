import createTrunkingModule from './trunking_core.mjs';

let module = null;
let ready = false;
let iqPtr = 0;
let iqCapacity = 0;
let mode = 0;
let sourceRate = 2400000;
let format = 'u8';
const targetRate = 2400000;
const pending = [];


function convertIq(buffer) {
	const bytes = new Uint8Array(buffer);
	if (format !== 'u16le12') return bytes;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const out = new Uint8Array(Math.floor(bytes.byteLength / 2));
	for (let i = 0; i < out.length; i += 1) out[i] = view.getUint16(i * 2, true) >> 4;
	return out;
}

function resampleIq(bytes) {
	if (sourceRate === targetRate || bytes.byteLength < 8) return bytes;
	const pairs = Math.floor(bytes.byteLength / 2);
	const outPairs = Math.floor((pairs * targetRate) / sourceRate);
	const out = new Uint8Array(outPairs * 2);
	const step = sourceRate / targetRate;
	for (let n = 0; n < outPairs; n += 1) {
		let pos = n * step;
		let index = Math.floor(pos);
		if (index >= pairs - 1) index = pairs - 2;
		const frac = pos - index;
		for (let c = 0; c < 2; c += 1) {
			const a = bytes[index * 2 + c];
			const b = bytes[(index + 1) * 2 + c];
			out[n * 2 + c] = Math.round(a + (b - a) * frac);
		}
	}
	return out;
}

function ensureModule() {
	if (!module) {
		module = createTrunkingModule()
			.then((instance) => {
				module = instance;
				ready = true;
				self.postMessage({ type: 'ready' });
				for (const message of pending.splice(0)) handle(message);
				return instance;
			})
			.catch((error) => {
				self.postMessage({ type: 'worker-error', message: String(error) });
				throw error;
			});
	}
	return module;
}

function ensureIqBuffer(bytes) {
	if (bytes <= iqCapacity) return;
	if (iqPtr) module._free(iqPtr);
	iqPtr = module._malloc(bytes);
	iqCapacity = bytes;
}

function readStats() {
	const pointer = module._tr_stats();
	try {
		return JSON.parse(module.UTF8ToString(pointer));
	} catch {
		return {};
	}
}

function readEvents() {
	const pointer = module._tr_events();
	try {
		return JSON.parse(module.UTF8ToString(pointer));
	} catch {
		return [];
	}
}

function readPcm() {
	const count = module._tr_pcm_count();
	if (!count) return null;
	const samples = new Int16Array(module.HEAP16.buffer, module._tr_pcm_ptr(), count).slice();
	module._tr_pcm_clear();
	return samples;
}

function handle(message) {
	if (!ready) return;
	if (message.type === 'start') {
		mode = message.mode === 1 ? 1 : 0;
		sourceRate = Number(message.sampleRateHz) || 2400000;
		format = message.format === 'u16le12' ? 'u16le12' : 'u8';
		module._tr_set_nac(message.nac ?? 0xf7e);
		module._tr_reset(mode);
		self.postMessage({ type: 'mode-set', mode });
		return;
	}
	if (message.type === 'nac') {
		module._tr_set_nac(message.nac ?? 0xf7e);
		return;
	}
	if (message.type === 'mode') {
		mode = message.mode === 1 ? 1 : 0;
		module._tr_set_mode(mode);
		self.postMessage({ type: 'mode-set', mode });
		return;
	}
	if (message.type !== 'feed') return;
	const bytes = resampleIq(convertIq(message.buffer));
	ensureIqBuffer(bytes.byteLength);
	module.HEAP8.set(bytes, iqPtr);
	module._tr_feed(iqPtr, bytes.byteLength);
	const stats = readStats();
	const events = readEvents();
	const pcm = readPcm();
	self.postMessage({ type: 'result', stats, events, pcm }, pcm ? [pcm.buffer] : []);
}

self.onmessage = (event) => {
	if (!ready) {
		pending.push(event.data);
		void ensureModule();
		return;
	}
	handle(event.data);
};

void ensureModule();
