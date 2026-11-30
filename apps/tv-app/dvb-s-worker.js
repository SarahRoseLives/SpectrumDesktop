/*
 * Spectrum TV DVB-S worker.
 * Encodes either a live H.264 canvas transport or the bundled MPEG-2 test
 * transport into QPSK baseband using the HackDVBS-compatible pipeline.
 * The shell DeviceBroker owns the HackRF.
 */

import { DVBSEncoder } from './dvb-s-encoder.js';
import { MPEGTSMuxer } from './dvbs-ts.js';

const TS_PACKET_SIZE = 188;
const SAMPLES_PER_PACKET = 3264;
const FRAME_RATE = 25;
const VIDEO_BITRATE = 700_000;

let encoder = new DVBSEncoder();
let stream = null;
let streamPosition = 0;
let samples = new Int8Array(0);
let samplePosition = 0;
let loading = null;
let queue = Promise.resolve();
let live = false;
let muxer = null;
let videoEncoder = null;
let width = 640;
let height = 480;
let frameIndex = 0;
let lastFrameTimestamp = -1;

async function loadStream(url) {
	if (stream) return;
	if (!loading) {
		loading = fetch(url)
			.then((response) => {
				if (!response.ok) throw new Error(`DVB-S test transport failed (${response.status})`);
				return response.arrayBuffer();
			})
			.then((buffer) => {
				stream = new Uint8Array(buffer);
				if (stream.length < TS_PACKET_SIZE || stream[0] !== 0x47) {
					throw new Error('DVB-S test transport is not an MPEG-TS stream');
				}
				self.postMessage({ type: 'loaded', bytes: stream.length, packets: stream.length / TS_PACKET_SIZE });
			})
			.catch((error) => {
				loading = null;
				throw error;
			});
	}
	await loading;
}

function postError(error) {
	self.postMessage({
		type: 'error',
		message: error instanceof Error ? error.message : String(error)
	});
}

async function initVideo() {
	if (typeof VideoEncoder === 'undefined') {
		throw new Error('this browser does not expose H.264 WebCodecs encoding');
	}
	const config = {
		codec: 'avc1.42001E',
		width,
		height,
		bitrate: VIDEO_BITRATE,
		framerate: FRAME_RATE,
		latencyMode: 'realtime',
		avc: { format: 'annexb' }
	};
	const support = await VideoEncoder.isConfigSupported(config);
	if (!support.supported) throw new Error('H.264 WebCodecs encoding is not supported');
	muxer = new MPEGTSMuxer();
	videoEncoder = new VideoEncoder({
		output: (chunk, metadata) => {
			try {
				const data = new Uint8Array(chunk.byteLength);
				chunk.copyTo(data);
				void metadata;
				const ticks = Math.round((chunk.timestamp / 1_000_000) * 90_000);
				muxer.addH264(data, chunk.type === 'key', ticks);
			} catch (error) {
				postError(error);
			}
		},
		error: (error) => postError(error)
	});
	videoEncoder.configure(config);
	self.postMessage({ type: 'live-ready', codec: config.codec, framerate: FRAME_RATE });
}

function nextTestPacket() {
	if (streamPosition >= stream.length) streamPosition = 0;
	const packet = stream.subarray(streamPosition, streamPosition + TS_PACKET_SIZE);
	if (packet[0] !== 0x47) throw new Error('DVB-S transport lost TS sync');
	streamPosition += TS_PACKET_SIZE;
	return packet;
}

function nextTsPacket() {
	if (!live) return nextTestPacket();
	return muxer.nextPacket();
}

function nextPacket() {
	samples = encoder.encode(nextTsPacket());
	samplePosition = 0;
}

function generate(count) {
	const output = new Int8Array(count * 2);
	let written = 0;
	while (written < output.length) {
		if (samplePosition >= samples.length) nextPacket();
		const available = samples.length - samplePosition;
		const take = Math.min(available, output.length - written);
		output.set(samples.subarray(samplePosition, samplePosition + take), written);
		samplePosition += take;
		written += take;
	}
	return output;
}

function encodeFrame(message) {
	if (!live || !videoEncoder || videoEncoder.state !== 'configured') return;
	const source = message.data;
	const buffer =
		source instanceof ArrayBuffer
			? source
			: ArrayBuffer.isView(source)
				? source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength)
				: null;
	if (!buffer || buffer.byteLength < width * height * 4) return;
	const timestamp = Math.round((frameIndex * 1_000_000) / FRAME_RATE);
	const frame = new VideoFrame(buffer, {
		format: 'RGBA',
		codedWidth: width,
		codedHeight: height,
		timestamp,
		duration: Math.round(1_000_000 / FRAME_RATE)
	});
	videoEncoder.encode(frame, { keyFrame: frameIndex % (FRAME_RATE * 2) === 0 });
	frame.close();
	lastFrameTimestamp = timestamp;
	frameIndex += 1;
}

async function handle(message) {
	if (message.type === 'init') {
		live = message.live === true;
		encoder = new DVBSEncoder();
		streamPosition = 0;
		samples = new Int8Array(0);
		samplePosition = 0;
		stream = null;
		loading = null;
		muxer = null;
		videoEncoder = null;
		frameIndex = 0;
		lastFrameTimestamp = -1;
		width = Math.max(320, Math.min(1280, Number(message.width) || 640));
		height = Math.max(240, Math.min(720, Number(message.height) || 480));
		if (live) {
			await initVideo();
			self.postMessage({ type: 'ready', live: true, width, height });
		} else {
			await loadStream(message.streamUrl || './dvbs-test.ts');
			self.postMessage({ type: 'ready', live: false, samplesPerPacket: SAMPLES_PER_PACKET });
		}
		return;
	}
	if (message.type === 'frame') {
		encodeFrame(message);
		return;
	}
	if (message.type === 'reset') {
		if (live) {
			videoEncoder?.close();
			videoEncoder = null;
			muxer = null;
			frameIndex = 0;
			lastFrameTimestamp = -1;
			await initVideo();
		} else {
			encoder.reset();
			streamPosition = 0;
		}
		samples = new Int8Array(0);
		samplePosition = 0;
		return;
	}
	if (message.type === 'pull') {
		if (!stream && !live) throw new Error('DVB-S test transport is not loaded');
		if (!muxer && live) throw new Error('DVB-S live encoder is not ready');
		const count = Math.max(1, Math.min(1_048_576, Math.floor(Number(message.count)) || 65_536));
		const data = generate(count);
		self.postMessage({ type: 'block', data: data.buffer, samples: count }, [data.buffer]);
	}
}

self.onmessage = (event) => {
	queue = queue
		.then(() => handle(event.data || {}))
		.catch((error) => postError(error));
};
