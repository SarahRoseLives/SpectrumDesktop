import createSdrModule from './sdr_core.mjs';

let module = null;
let ready = false;
let iqPtr = 0;
let iqCapacity = 0;
let audioPort = null;
let lastFftSeq = 0;
let iqBlocks = 0;
let config = { mode: 0, bandwidth: 10000, squelch: -120, squelchOn: false, volume: 0.8 };
let offsetHz = 0;
let sampleFormat = 'u8';
let iqbusPort = null;
let iqbusEnabled = false;

const pending = [];
let initPromise = null;

function ensureModule() {
	if (!initPromise) {
		initPromise = createSdrModule()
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
	return initPromise;
}

function applyConfig() {
	if (!ready) return;
	module._sdr_set_mode(config.mode, config.bandwidth);
	module._sdr_set_squelch(config.squelch, config.squelchOn ? 1 : 0);
	module._sdr_set_volume(config.volume);
}

function ensureIqBuffer(bytes) {
	if (bytes <= iqCapacity) return;
	if (iqPtr) module._free(iqPtr);
	iqPtr = module._malloc(bytes);
	iqCapacity = bytes;
}

function handle(message) {
	if (!ready) return;
	if (message.type === 'init') {
		module._sdr_init(message.sampleRate, message.audioRate);
		module._sdr_set_offset(offsetHz);
		applyConfig();
		return;
	}
	if (message.type === 'config') {
		config = { ...config, ...message.config };
		applyConfig();
		return;
	}
	if (message.type === 'audio-port') {
		audioPort = message.port;
		return;
	}
	if (message.type === 'iqbus-port') {
		iqbusPort = message.port;
		return;
	}
	if (message.type === 'iqbus') {
		if (!message.enabled) {
			module._sdr_iqbus_disable();
			iqbusEnabled = false;
			self.postMessage({ type: 'iqbus-state', enabled: false });
			return;
		}
		module._sdr_iqbus_enable(
			Number(message.sampleRateHz) || 25000,
			Number(message.bandwidthHz) || 20000,
			Number(message.offsetHz) || 0
		);
		iqbusEnabled = true;
		self.postMessage({
			type: 'iqbus-state',
			enabled: true,
			sampleRateHz: module._sdr_iqbus_rate()
		});
		return;
	}
	if (message.type === 'iqbus-offset') {
		module._sdr_iqbus_set_offset(Number(message.offsetHz) || 0);
		return;
	}
	if (message.type === 'vfo') {
		offsetHz = Number(message.offsetHz) || 0;
		module._sdr_set_offset(offsetHz);
		return;
	}
	if (message.type === 'format') {
		sampleFormat = ['i8', 'i16le', 'u16le12', 'i16le12', 'f32le'].includes(message.format)
			? message.format
			: 'u8';
		return;
	}
	if (message.type !== 'iq') return;
	let bytes = new Uint8Array(message.data);
	if (sampleFormat === 'i8') {
		// HackRF delivers signed 8-bit IQ; the WASM core consumes centered u8.
		for (let i = 0; i < bytes.length; i += 1) bytes[i] ^= 0x80;
	} else if (sampleFormat === 'i16le') {
		// Standard signed 16-bit WAV/GNU Radio IQ.
		const source = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const converted = new Uint8Array(Math.floor(bytes.byteLength / 2));
		for (let i = 0; i < converted.length; i += 1) {
			converted[i] = (source.getInt16(i * 2, true) >> 8) + 128;
		}
		bytes = converted;
	} else if (sampleFormat === 'u16le12') {
		// Airspy delivers 12-bit samples in little-endian uint16 words.
		const source = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const converted = new Uint8Array(Math.floor(bytes.byteLength / 2));
		for (let i = 0; i < converted.length; i += 1) {
			converted[i] = source.getUint16(i * 2, true) >> 4;
		}
		bytes = converted;
	} else if (sampleFormat === 'i16le12') {
		// PlutoSDR delivers signed 12-bit samples in little-endian int16 words.
		const source = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const converted = new Uint8Array(Math.floor(bytes.byteLength / 2));
		for (let i = 0; i < converted.length; i += 1) {
			converted[i] = (source.getInt16(i * 2, true) >> 4) + 128;
		}
		bytes = converted;
	} else if (sampleFormat === 'f32le') {
		// GNU Radio complex float32 IQ.
		const source = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const converted = new Uint8Array(Math.floor(bytes.byteLength / 4));
		for (let i = 0; i < converted.length; i += 1) {
			const sample = source.getFloat32(i * 4, true);
			converted[i] = Math.max(0, Math.min(255, Math.round(sample * 127 + 128)));
		}
		bytes = converted;
	}
	iqBlocks += 1;
	ensureIqBuffer(bytes.byteLength);
	module.HEAP8.set(bytes, iqPtr);
	module._sdr_process_rtl(iqPtr, bytes.byteLength);

	if (iqbusEnabled && iqbusPort) {
		const count = module._sdr_iqbus_count();
		if (count > 0) {
			const seq = module._sdr_iqbus_seq();
			const data = new Int16Array(
				module.HEAP8.buffer,
				module._sdr_iqbus_ptr(),
				count
			).slice();
			module._sdr_iqbus_clear();
			try {
				iqbusPort.postMessage(
					{ type: 'iq', seq, capturedAt: Date.now(), data: data.buffer },
					[data.buffer]
				);
			} catch {
				iqbusEnabled = false;
				module._sdr_iqbus_disable();
			}
		}
	}

	const audioCount = module._sdr_audio_count();
	if (audioCount > 0) {
		const audio = new Float32Array(
			module.HEAPF32.buffer,
			module._sdr_audio_ptr(),
			audioCount
		).slice();
		module._sdr_audio_clear();
		if (audioPort) audioPort.postMessage({ type: 'pcm', samples: audio }, [audio.buffer]);
		else self.postMessage({ type: 'audio', samples: audio }, [audio.buffer]);
	}

	const seq = module._sdr_fft_seq();
	if (seq !== lastFftSeq) {
		lastFftSeq = seq;
		const bins = new Float32Array(
			module.HEAPF32.buffer,
			module._sdr_fft_ptr(),
			module._sdr_fft_size()
		).slice();
		self.postMessage({ type: 'spectrum', bins, seq }, [bins.buffer]);
	}
}

self.onmessage = (event) => {
	const message = event.data;
	if (!ready) {
		pending.push(message);
		void ensureModule();
		return;
	}
	handle(message);
};

void ensureModule();
