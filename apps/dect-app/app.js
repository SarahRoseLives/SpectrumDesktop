const US_CHANNELS = [
	[1921.536, 'US-0'], [1923.264, 'US-1'], [1924.992, 'US-2'], [1926.72, 'US-3'],
	[1928.448, 'US-4'], [1930.176, 'US-5'], [1931.904, 'US-6'], [1933.632, 'US-7'],
	[1935.36, 'US-8'], [1937.088, 'US-9']
];
const EU_CHANNELS = [
	[1897.344, 'EU-0'], [1895.616, 'EU-1'], [1893.888, 'EU-2'], [1892.16, 'EU-3'],
	[1890.432, 'EU-4'], [1888.704, 'EU-5'], [1886.976, 'EU-6'], [1885.248, 'EU-7'],
	[1883.52, 'EU-8'], [1881.792, 'EU-9']
];
const BLOCK_BYTES = 131072;

import { createEventLog } from './event-log.js';

const $ = (id) => document.getElementById(id);
const ui = {
	start: $('start'), stop: $('stop'), auto: $('auto'), band: $('band'), channel: $('channel'),
	gain: $('gain'), gainLabel: $('gain-label'), status: $('status'), hint: $('hint'),
	notice: $('notice'), error: $('error'), packets: $('packets'), parts: $('parts'),
	voice: $('voice'), frames: $('frames'), pcm: $('pcm'), audio: $('audio'),
	log: $('log'), logCount: $('log-count')
};

let core = null;
let port = null;
let eventLogWrite = false;
const eventLog = createEventLog({ onError: (message) => log(message, 'error') });
let version = '1.0.0';
let running = false;
let scanning = false;
let scanIndex = 0;
let scanToken = 0;
let stopRequested = false;
let autoScan = true;
let band = 'US';
let channel = '0';
let gain = 8;
let bufferPtr = 0;
let pcmRead = 0;
let voiceLostAt = 0;
let logId = 0;
let logs = [];

const audioRing = new Float32Array(32768);
let audio = null;
let audioNode = null;
let audioRead = 0;
let audioWrite = 0;
let audioPrimed = false;
let lastAudioSample = 0;
let audioUnderruns = 0;
let audioDrops = 0;
let audioLogged = false;

function log(text, tone = 'normal') {
	logs = [...logs.slice(-119), { text, tone, time: new Date().toLocaleTimeString(undefined, { hour12: false }) }];
	ui.log.replaceChildren(...logs.map((line) => {
		const row = document.createElement('div');
		if (line.tone !== 'normal') row.className = line.tone;
		const time = document.createElement('span');
		time.className = 'time';
		time.textContent = line.time;
		const body = document.createElement('span');
		body.textContent = line.text;
		row.append(time, body);
		return row;
	}));
	ui.logCount.textContent = `${logs.length} lines`;
	ui.log.scrollTop = ui.log.scrollHeight;
}

function showError(message) {
	ui.error.textContent = message;
	ui.error.hidden = false;
}

function clearError() {
	ui.error.hidden = true;
	ui.error.textContent = '';
}

function channels() {
	return band === 'US' ? US_CHANNELS : EU_CHANNELS;
}

function channelLabel(index) {
	const row = channels()[Number(index)];
	return row ? `${row[1]} / ${row[0].toFixed(3)} MHz` : String(index);
}

function populateChannels() {
	ui.channel.replaceChildren(...channels().map((row, index) => {
		const option = document.createElement('option');
		option.value = String(index);
		option.textContent = channelLabel(String(index));
		return option;
	}));
	ui.channel.value = channel;
}

function status(value) {
	ui.status.textContent = `[${value}]`;
	ui.status.className = `state mono ${value}`;
}

function setRunning(value) {
	running = value;
	ui.start.disabled = value || !core || !port;
	ui.stop.disabled = !value;
	ui.band.disabled = value;
	ui.channel.disabled = value || autoScan;
	ui.auto.disabled = value;
}

function unlockAudio() {
	if (!audio) {
		audio = new AudioContext({ sampleRate: 8000 });
		audio.onstatechange = () => {
			ui.audio.textContent = audio?.state ?? 'off';
		};
		ui.audio.textContent = audio.state;
		audioNode = audio.createScriptProcessor(1024, 0, 1);
		audioNode.onaudioprocess = (event) => {
			if (!audioLogged) {
				audioLogged = true;
				log(`audio callback running at ${audio?.sampleRate ?? 0} Hz`, 'ok');
			}
			const out = event.outputBuffer.getChannelData(0);
			if (audioWrite - audioRead >= 1600) audioPrimed = true;
			for (let i = 0; i < out.length; i += 1) {
				if (audioPrimed && audioRead < audioWrite) {
					lastAudioSample = audioRing[audioRead & (audioRing.length - 1)];
					out[i] = lastAudioSample;
					audioRead += 1;
				} else {
					if (audioPrimed) audioUnderruns += 1;
					lastAudioSample *= 0.999;
					out[i] = lastAudioSample;
				}
			}
		};
		audioNode.connect(audio.destination);
	}
	if (audio.state !== 'running') {
		void audio.resume().then(() => {
			ui.audio.textContent = audio?.state ?? 'off';
			log(`audio output enabled at ${audio?.sampleRate ?? 0} Hz`, 'ok');
		}).catch((error) => log(`audio resume failed: ${error}`, 'warn'));
	}
}

function pushPcm() {
	if (!core || !audio) return;
	const total = core._nb_pcm_count();
	if (total <= pcmRead) return;
	const ptr = core._nb_pcm_ptr();
	const count = total - pcmRead;
	if (ptr && count > 0) {
		const samples = new Int16Array(core.HEAP16.buffer, ptr + pcmRead * 2, count);
		if (!audioLogged) {
			let peak = 0;
			for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
			log(`audio ${audio.state}; first PCM ${count} samples peak ${peak}`, 'ok');
		}
		for (let i = 0; i < samples.length; i += 1) {
			const next = audioWrite + 1;
			if (next - audioRead > audioRing.length) {
				audioRead += 1;
				audioDrops += 1;
			}
			audioRing[audioWrite & (audioRing.length - 1)] = Math.tanh((samples[i] / 32768) * gain);
			audioWrite = next;
		}
	}
	pcmRead = total;
}

function readStats() {
	if (!core) return { packets: 0, active: 0, voice: 0, voiceFrames: 0, pcm: 0 };
	return JSON.parse(core.UTF8ToString(core._nb_stats()));
}

function renderStats(stats) {
	ui.packets.textContent = String(stats.packets);
	ui.parts.textContent = String(stats.active);
	ui.voice.textContent = String(stats.voice);
	ui.frames.textContent = String(stats.voiceFrames);
	ui.pcm.textContent = String(stats.pcm);
}

function feed(data) {
	if (!core || !running) return;
	core.HEAP8.set(data, bufferPtr);
	core._nb_feed(bufferPtr, data.byteLength);
	const stats = readStats();
	renderStats(stats);
	pushPcm();
	if (stats.voice > 0) {
		voiceLostAt = 0;
		status('voice');
	} else if (autoScan && !scanning && running) {
		const now = performance.now();
		if (!voiceLostAt) voiceLostAt = now;
		else if (now - voiceLostAt > 1500) {
			voiceLostAt = 0;
			log('voice lost; rescanning', 'warn');
			void runAutoScan(++scanToken);
		}
	}
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runAutoScan(token) {
	if (!port || !core) return;
	scanning = true;
	while (!stopRequested && running && token === scanToken) {
		const rows = channels();
		const current = scanIndex % rows.length;
		const [mhz, label] = rows[current];
		port.postMessage({ type: 'forge:sdr:tune', frequencyHz: mhz * 1e6 });
		core._nb_reset();
		pcmRead = 0;
		voiceLostAt = 0;
		renderStats({ packets: 0, active: 0, voice: 0, voiceFrames: 0, pcm: 0 });
		status('scanning');
		log(`scan ${label} / ${mhz.toFixed(3)} MHz`);
		await sleep(1200);
		if (stopRequested || token !== scanToken) break;
		const stats = readStats();
		renderStats(stats);
		if (stats.voice > 0) {
			status('voice');
			scanning = false;
			log(`voice parts found on ${label}`, 'ok');
			eventLog.emit({
				eventType: 'dect.voice',
				level: 'info',
				frequencyHz: mhz * 1e6,
				channel: label,
				protocol: 'DECT',
				summary: `voice active on ${label}`,
				data: stats
			});
			return;
		}
		if (stats.voiceFrames > 0) log(`${label}: voice frames without a voice part; continuing`, 'warn');
		scanIndex = (current + 1) % rows.length;
	}
	scanning = false;
}

async function loadCore() {
	if (core) return;
	try {
		const module = await import('./dect_core.mjs');
		core = await module.default();
		ui.start.disabled = !port;
		log('decoder loaded', 'ok');
	} catch (error) {
		showError(`decoder load failed: ${error instanceof Error ? error.message : String(error)}`);
	}
}

async function start() {
	clearError();
	await loadCore();
	if (!core || !port) {
		showError('Device bridge is not ready.');
		return;
	}
	unlockAudio();
	stopRequested = false;
	scanToken += 1;
	scanning = false;
	pcmRead = 0;
	voiceLostAt = 0;
	audioRead = 0;
	audioWrite = 0;
	audioPrimed = false;
	lastAudioSample = 0;
	audioUnderruns = 0;
	audioDrops = 0;
	audioLogged = false;
	core._nb_reset();
	bufferPtr = core._malloc(BLOCK_BYTES);
	if (!bufferPtr) {
		showError('Could not allocate the IQ buffer.');
		return;
	}
	const [mhz] = channels()[Number(channel)];
	setRunning(true);
	status(autoScan ? 'scanning' : 'running');
	const token = ++scanToken;
	port.postMessage({
		type: 'forge:sdr:start',
		options: {
			frequencyHz: mhz * 1e6,
			sampleRateHz: 4608000,
			lnaGain: 32,
			vgaGain: 20,
			amp: false,
			antenna: false,
			blockBytes: BLOCK_BYTES
		}
	});
	log(`capture requested on ${channelLabel(channel)}`);
	if (autoScan) void runAutoScan(token);
}

function stop() {
	stopRequested = true;
	scanToken += 1;
	scanning = false;
	port?.postMessage({ type: 'forge:sdr:stop' });
	if (bufferPtr && core) {
		core._free(bufferPtr);
		bufferPtr = 0;
	}
	audioRead = 0;
	audioWrite = 0;
	audioPrimed = false;
	lastAudioSample = 0;
	setRunning(false);
	status('idle');
	log(`capture stopped (audio underruns ${audioUnderruns}, drops ${audioDrops})`);
}

ui.start.addEventListener('click', () => void start());
ui.stop.addEventListener('click', stop);
ui.auto.addEventListener('change', () => {
	autoScan = ui.auto.checked;
	ui.channel.disabled = running || autoScan;
});
ui.band.addEventListener('change', () => {
	band = ui.band.value;
	channel = '0';
	populateChannels();
});
ui.channel.addEventListener('change', () => {
	channel = ui.channel.value;
});
ui.gain.addEventListener('input', () => {
	gain = Number(ui.gain.value);
	ui.gainLabel.textContent = `${gain}×`;
});

populateChannels();
window.addEventListener('message', (event) => {
	const data = event.data;
	if (data?.type === 'forge:init') {
		version = data.app?.version ?? version;
		eventLogWrite = Boolean(data.features?.eventLogWrite);
		if (port) eventLog.attach(port, eventLogWrite);
		log(`DECT ${version} mounted`);
	} else if (data?.type === 'forge:port') {
		port = event.ports[0] ?? null;
		if (!port) return;
		port.onmessage = (message) => {
			const payload = message.data;
			eventLog.handle(payload);
			if (payload?.type === 'forge:sdr:iq' && payload.data instanceof ArrayBuffer) {
				feed(new Uint8Array(payload.data));
			} else if (payload?.type === 'forge:sdr:error') {
				showError(payload.message ?? 'device error');
				log(`device error: ${payload.message ?? 'unknown'}`, 'error');
				if (running) {
					setRunning(false);
					status('failed');
				}
			} else if (payload?.type === 'forge:sdr:stopped') {
				if (running) {
					setRunning(false);
					status('idle');
				}
			} else if (payload?.type === 'forge:sdr:started') {
				log('device stream started', 'ok');
			}
		};
		ui.start.disabled = !core;
		log('device bridge ready', 'ok');
	}
});
window.parent.postMessage({ type: 'forge:ready' }, '*');
void loadCore();
