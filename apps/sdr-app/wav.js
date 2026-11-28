const META_CHUNK = 'sdr ';
const RF64_DATA_SIZE = 0xffffffff;

export const IQ_FORMATS = ['u8', 'i8', 'i16le', 'u16le12', 'i16le12', 'f32le'];

const FORMATS = {
	u8: { label: 'u8 (RTL-SDR)', bytes: 1, bits: 8 },
	i8: { label: 'i8 (HackRF)', bytes: 1, bits: 8 },
	i16le: { label: 's16le (WAV / GNU Radio)', bytes: 2, bits: 16 },
	u16le12: { label: 'u16 12-bit (Airspy)', bytes: 2, bits: 16 },
	i16le12: { label: 'i16 12-bit (PlutoSDR)', bytes: 2, bits: 16 },
	f32le: { label: 'f32 (complex float)', bytes: 4, bits: 32 }
};

export function isIqFormat(value) {
	return Object.hasOwn(FORMATS, value);
}

export function formatBytes(format) {
	return (FORMATS[format] ?? FORMATS.u8).bytes;
}

export function formatBits(format) {
	return (FORMATS[format] ?? FORMATS.u8).bits;
}

export function formatLabel(format) {
	return (FORMATS[format] ?? FORMATS.u8).label;
}

export function bytesPerFrame(format) {
	return formatBytes(format) * 2;
}

export function inferFormatFromName(name) {
	const extension = String(name).toLowerCase().split('.').pop() ?? '';
	if (['cu8', 'u8', 'raw8'].includes(extension)) return 'u8';
	if (['cs8', 'i8'].includes(extension)) return 'i8';
	if (['cf32', 'fc32', 'f32', 'complex', 'cfile'].includes(extension)) return 'f32le';
	if (['u16'].includes(extension)) return 'u16le12';
	return 'i16le';
}

export function suggestedRecordingName({ centerHz, sampleRateHz, date = new Date() }) {
	const stamp = date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
	const center = (centerHz / 1e6).toFixed(3);
	const rate = (sampleRateHz / 1e6).toFixed(3);
	return `spectrum-sdr_${stamp}_${center}MHz_${rate}MSps.wav`;
}

function writeAscii(view, offset, text) {
	for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
}

function chunkSize(payloadLength) {
	return payloadLength + (payloadLength % 2);
}

export function buildWavHeader(metadata) {
	const format = isIqFormat(metadata.format) ? metadata.format : 'u8';
	const bits = formatBits(format);
	const blockAlign = bytesPerFrame(format);
	const sampleRate = Math.max(1, Math.round(Number(metadata.sampleRateHz) || 1));
	const json = new TextEncoder().encode(
		JSON.stringify({
			...metadata,
			format,
			sampleRateHz: sampleRate,
			blockAlign,
			bitsPerSample: bits
		})
	);
	const metaSize = chunkSize(json.byteLength);
	const headerBytes = 12 + (8 + 28) + (8 + 16) + (8 + metaSize) + 8;
	const header = new Uint8Array(headerBytes);
	const view = new DataView(header.buffer);
	let offset = 0;

	writeAscii(view, offset, 'RF64');
	view.setUint32(offset + 4, RF64_DATA_SIZE, true);
	writeAscii(view, offset + 8, 'WAVE');
	offset += 12;

	writeAscii(view, offset, 'ds64');
	view.setUint32(offset + 4, 28, true);
	// riffSize, dataSize, sampleCount, tableLength. Sizes are patched on close.
	view.setBigUint64(offset + 8, 0n, true);
	view.setBigUint64(offset + 16, 0n, true);
	view.setBigUint64(offset + 24, 0n, true);
	view.setUint32(offset + 32, 0, true);
	offset += 36;

	writeAscii(view, offset, 'fmt ');
	view.setUint32(offset + 4, 16, true);
	view.setUint16(offset + 8, 1, true);
	view.setUint16(offset + 10, 2, true);
	view.setUint32(offset + 12, sampleRate, true);
	view.setUint32(offset + 16, sampleRate * blockAlign, true);
	view.setUint16(offset + 20, blockAlign, true);
	view.setUint16(offset + 22, bits, true);
	offset += 24;

	writeAscii(view, offset, META_CHUNK);
	view.setUint32(offset + 4, json.byteLength, true);
	header.set(json, offset + 8);
	offset += 8 + metaSize;

	writeAscii(view, offset, 'data');
	view.setUint32(offset + 4, RF64_DATA_SIZE, true);

	return header;
}

export function buildWavSizePatch({ headerBytes, dataBytes, blockAlign }) {
	const view = new DataView(new ArrayBuffer(24));
	const totalBytes = headerBytes + dataBytes;
	view.setBigUint64(0, BigInt(Math.max(0, totalBytes - 8)), true);
	view.setBigUint64(8, BigInt(Math.max(0, dataBytes)), true);
	view.setBigUint64(
		16,
		BigInt(Math.floor(dataBytes / Math.max(1, blockAlign))),
		true
	);
	return { position: 20, data: new Uint8Array(view.buffer) };
}

function readAscii(view, offset, length) {
	let text = '';
	for (let i = 0; i < length; i += 1) text += String.fromCharCode(view.getUint8(offset + i));
	return text;
}

export function parseWavHeader(buffer, fileSize = 0) {
	const view = new DataView(buffer);
	if (buffer.byteLength < 12) throw new Error('WAV file is too small');
	const magic = readAscii(view, 0, 4);
	if (magic !== 'RIFF' && magic !== 'RF64') throw new Error('not a RIFF/RF64 WAV file');
	if (readAscii(view, 8, 4) !== 'WAVE') throw new Error('WAV file has no WAVE header');

	let offset = 12;
	let fmt = null;
	let metadata = null;
	let dataOffset = -1;
	let dataSize = -1;
	let ds64DataSize = -1;

	while (offset + 8 <= buffer.byteLength) {
		const id = readAscii(view, offset, 4);
		let size = view.getUint32(offset + 4, true);
		const payload = offset + 8;
		if (id === 'ds64') {
			if (size < 28 || payload + size > buffer.byteLength) throw new Error('invalid ds64 chunk');
			ds64DataSize = Number(view.getBigUint64(payload + 8, true));
			if (size < 28) throw new Error('invalid ds64 chunk');
		} else if (id === 'fmt ') {
			if (size < 16 || payload + size > buffer.byteLength) throw new Error('invalid WAV fmt chunk');
			const audioFormat = view.getUint16(payload, true);
			const channels = view.getUint16(payload + 2, true);
			const sampleRate = view.getUint32(payload + 4, true);
			const byteRate = view.getUint32(payload + 8, true);
			const blockAlign = view.getUint16(payload + 12, true);
			const bitsPerSample = view.getUint16(payload + 14, true);
			fmt = { audioFormat, channels, sampleRate, byteRate, blockAlign, bitsPerSample };
		} else if (id === META_CHUNK) {
			if (payload + size > buffer.byteLength) throw new Error('invalid Spectrum SDR metadata chunk');
			const text = new TextDecoder()
				.decode(new Uint8Array(buffer, payload, size))
				.replace(/\0+$/g, '');
			try {
				metadata = JSON.parse(text);
			} catch {
				metadata = null;
			}
		} else if (id === 'data') {
			dataOffset = payload;
			dataSize = size === RF64_DATA_SIZE && ds64DataSize >= 0 ? ds64DataSize : size;
			break;
		}
		offset = payload + chunkSize(size);
	}

	if (!fmt) throw new Error('WAV file has no fmt chunk');
	if (dataOffset < 0) throw new Error('WAV data chunk was not found in the header');
	if (fmt.channels !== 2) throw new Error('IQ WAV files must have two channels (I/Q)');
	if (dataSize < 0 || dataSize === RF64_DATA_SIZE) {
		dataSize = fileSize > dataOffset ? fileSize - dataOffset : buffer.byteLength - dataOffset;
	}
	if (fileSize > 0) dataSize = Math.min(dataSize, Math.max(0, fileSize - dataOffset));

	let format = null;
	if (metadata && isIqFormat(metadata.format)) format = metadata.format;
	else if (fmt.audioFormat === 1 && fmt.bitsPerSample === 8) format = 'u8';
	else if (fmt.audioFormat === 1 && fmt.bitsPerSample === 16) format = 'i16le';
	else if (fmt.audioFormat === 3 && fmt.bitsPerSample === 32) format = 'f32le';
	if (!format) {
		throw new Error(
			`unsupported WAV sample format: ${fmt.bitsPerSample}-bit format ${fmt.audioFormat}`
		);
	}

	const frameBytes = bytesPerFrame(format);
	return {
		container: 'wav',
		format,
		sampleRateHz: metadata?.sampleRateHz || fmt.sampleRate,
		centerHz: Number.isFinite(metadata?.centerHz) ? metadata.centerHz : null,
		dataOffset,
		dataBytes: Math.floor(dataSize / frameBytes) * frameBytes,
		frameBytes,
		blockAlign: fmt.blockAlign || frameBytes,
		bitsPerSample: fmt.bitsPerSample,
		metadata
	};
}

export function parseRawIq(name, fileSize, fallback = {}) {
	const format = inferFormatFromName(name);
	const frameBytes = bytesPerFrame(format);
	return {
		container: 'raw',
		format,
		sampleRateHz: fallback.sampleRateHz,
		centerHz: fallback.centerHz,
		dataOffset: 0,
		dataBytes: Math.floor(fileSize / frameBytes) * frameBytes,
		frameBytes,
		blockAlign: frameBytes,
		bitsPerSample: formatBits(format),
		metadata: null
	};
}
