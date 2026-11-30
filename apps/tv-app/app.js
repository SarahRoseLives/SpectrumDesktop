import { createCloudSettings } from './cloud-settings.js';

/*
 * Spectrum TV: NTSC-M transmit UI and shell bridge.
 * SpectrumDesktop original code. See ntsc-worker.js for the signal generator.
 */

const $ = (id) => document.getElementById(id);
const ui = {
	status: $('status'),
	device: $('device'),
	signalMeta: $('signal-meta'),
	txMeta: $('tx-meta'),
	mode: $('mode'),
	channel: $('channel'),
	frequency: $('frequency'),
	videoFreq: $('video-freq'),
	audioFreq: $('audio-freq'),
	source: $('source'),
	callsign: $('callsign'),
	audio: $('audio'),
	camera: $('camera'),
	sourceHelp: $('source-help'),
	gain: $('gain'),
	gainLabel: $('gain-label'),
	amp: $('amp'),
	arm: $('arm'),
	start: $('start'),
	stop: $('stop'),
	statsDuration: $('stat-duration'),
	statsMb: $('stat-mb'),
	statsBlocks: $('stat-blocks'),
	statsFps: $('stat-fps'),
	preview: $('preview'),
	screenState: $('screen-state'),
	monitorSource: $('monitor-source'),
	video: $('video'),
	error: $('error'),
	notice: $('notice'),
	syncNote: $('settings-sync-note'),
	syncUpgrade: $('settings-sync-upgrade')
};

const SAMPLE_RATE = 16_000_000;
const VIDEO_WIDTH = 640;
const VIDEO_HEIGHT = 480;
const AUDIO_OFFSET = 4_500_000;
const BLOCK_SAMPLES = 65_536;
const TX_BUFFER_BLOCKS = 16;
const CHANNELS = {
	catv58: 427.25,
	catv57: 421.25,
	catv59: 433.25,
	catv60: 439.25,
	vhf3: 61.25
};
const COLORS = ['#bfbfbf', '#bfbf00', '#00bfbf', '#00bf00', '#bf00bf', '#bf0000', '#0000bf'];

const ctx = ui.preview.getContext('2d', { alpha: false, willReadFrequently: true });
let bridgePort = null;
let cloudEnabled = false;
let worker = null;
let running = false;
let starting = false;
let startedAt = 0;
let sentBytes = 0;
let blocks = 0;
let frames = 0;
let frameTimer = null;
let statsTimer = null;
let cameraStream = null;
let cameraSource = false;
let blockInFlight = 0;
let pendingPulls = 0;
let readyBlocks = [];
let buffering = false;
let lastStatus = '';

function send(type, payload = {}, transfer = []) {
	bridgePort?.postMessage({ type, ...payload }, transfer);
}

function showError(message) {
	ui.error.textContent = message ? `[ error ] ${message}` : '';
	ui.error.hidden = !message;
}

function clearError() {
	showError('');
}

function setStatus(text, variant = '') {
	lastStatus = text;
	ui.status.textContent = text;
	ui.status.className = `state mono${variant ? ` ${variant}` : ''}`;
}

function setScreenState(onAir) {
	ui.screenState.textContent = onAir ? '[ ON AIR ]' : '[ OFF AIR ]';
	ui.screenState.classList.toggle('live', onAir);
}

function videoHz() {
	return Math.round(Number(ui.frequency.value) * 1_000_000);
}

function audioHz() {
	return videoHz() + AUDIO_OFFSET;
}

function updateFrequencyReadout() {
	const video = Number(ui.frequency.value);
	const valid = Number.isFinite(video) && video >= 1 && video <= 6000;
	ui.videoFreq.textContent = valid ? `${video.toFixed(3)} MHz` : 'invalid';
	ui.audioFreq.textContent = valid ? `${(video + 4.5).toFixed(3)} MHz` : 'invalid';
	ui.start.disabled = !bridgePort || !valid || !ui.arm.checked || running || starting;
}

function applyChannelPreset() {
	const value = CHANNELS[ui.channel.value];
	if (value === undefined) return;
	ui.frequency.value = value.toFixed(3);
	updateFrequencyReadout();
}

function markCustomFrequency() {
	const video = Number(ui.frequency.value);
	const preset = Object.entries(CHANNELS).find(([, hz]) => Math.abs(hz - video) < 0.0005);
	ui.channel.value = preset?.[0] ?? 'custom';
}

function updateGainReadout() {
	ui.gainLabel.textContent = `${ui.gain.value} dB`;
}

function updateStartEnabled() {
	updateFrequencyReadout();
}

function ensureWorker() {
	if (worker) return;
	worker = new Worker('./ntsc-worker.js', { type: 'module' });
	worker.onmessage = (event) => {
		const message = event.data || {};
		if (message.type === 'block' && message.data instanceof ArrayBuffer) {
			pendingPulls = Math.max(0, pendingPulls - 1);
			if (!bridgePort || (!buffering && !running)) return;
			readyBlocks.push(message.data);
			pumpTx();
		}
	};
	worker.onerror = (event) => {
		showError(event.message || 'NTSC worker failed');
		stopLocal('fault');
	};
	worker.postMessage({
		type: 'init',
		sampleRate: SAMPLE_RATE,
		width: VIDEO_WIDTH,
		height: VIDEO_HEIGHT,
		audio: ui.audio.checked
	});
}

function requestBlock() {
	if ((!running && !buffering) || !worker) return;
	if (readyBlocks.length + pendingPulls >= TX_BUFFER_BLOCKS) return;
	pendingPulls += 1;
	worker.postMessage({ type: 'pull', count: BLOCK_SAMPLES });
}

function pumpTx() {
	if (!running || !bridgePort) return;
	while (blockInFlight < TX_BUFFER_BLOCKS && readyBlocks.length > 0) {
		const block = readyBlocks.shift();
		blockInFlight += 1;
		send('forge:sdr:tx:write', { data: block }, [block]);
	}
	while (readyBlocks.length + pendingPulls < TX_BUFFER_BLOCKS) requestBlock();
}

function drawPattern() {
	const now = new Date();
	const callSign = ui.callsign.value.trim().toUpperCase() || 'N0CALL';
	const colors = COLORS.map((hex) => hex);
	const barWidth = VIDEO_WIDTH / 7;
	for (let index = 0; index < 7; index += 1) {
		ctx.fillStyle = colors[index];
		ctx.fillRect(index * barWidth, 0, Math.ceil(barWidth), VIDEO_HEIGHT);
	}
	// Keep the reference pattern full-frame like HackTV's colour-bar source.
	ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
	ctx.fillRect(0, 0, VIDEO_WIDTH, 42);
	ctx.fillRect(0, VIDEO_HEIGHT - 58, VIDEO_WIDTH, 58);
	ctx.fillStyle = '#edf7f9';
	ctx.font = '700 23px ui-monospace, monospace';
	ctx.textAlign = 'left';
	ctx.fillText(callSign, 20, 30);
	ctx.textAlign = 'right';
	ctx.fillStyle = '#22d3ee';
	ctx.fillText('SPECTRUM TV · NTSC-M', VIDEO_WIDTH - 20, 30);
	ctx.textAlign = 'left';
	ctx.fillStyle = '#edf7f9';
	ctx.font = '16px ui-monospace, monospace';
	ctx.fillText(`VIDEO ${Number(ui.frequency.value).toFixed(3)} MHz`, 20, VIDEO_HEIGHT - 31);
	ctx.fillText(`AUDIO ${(Number(ui.frequency.value) + 4.5).toFixed(3)} MHz`, 20, VIDEO_HEIGHT - 10);
	ctx.textAlign = 'right';
	ctx.fillStyle = '#22d3ee';
	ctx.fillText(now.toLocaleTimeString(), VIDEO_WIDTH - 20, VIDEO_HEIGHT - 31);
	ctx.fillStyle = '#93a6b0';
	ctx.fillText(running ? 'ON AIR · CABLE 58' : 'STANDBY · CABLE 58', VIDEO_WIDTH - 20, VIDEO_HEIGHT - 10);
}

function drawCamera() {
	if (ui.video.readyState >= 2) {
		ctx.drawImage(ui.video, 0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
		ctx.fillStyle = 'rgba(5, 9, 13, 0.55)';
		ctx.fillRect(0, 0, VIDEO_WIDTH, 33);
		ctx.fillStyle = '#edf7f9';
		ctx.font = '700 20px ui-monospace, monospace';
		ctx.textAlign = 'left';
		ctx.fillText(ui.callsign.value.trim().toUpperCase() || 'N0CALL', 18, 24);
		ctx.textAlign = 'right';
		ctx.fillStyle = '#22d3ee';
		ctx.fillText('SPECTRUM TV · CAMERA', VIDEO_WIDTH - 18, 24);
	} else {
		drawPattern();
	}
}

function drawFrame() {
	if (cameraSource) drawCamera();
	else drawPattern();
	if (!worker) return;
	const image = ctx.getImageData(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
	frames += 1;
	worker.postMessage({ type: 'frame', data: image.data }, [image.data.buffer]);
}

function startFrameLoop() {
	drawFrame();
	if (frameTimer) clearInterval(frameTimer);
	frameTimer = setInterval(drawFrame, 66);
}

function stopFrameLoop() {
	if (frameTimer) clearInterval(frameTimer);
	frameTimer = null;
}

function updateStats() {
	const elapsed = startedAt ? (performance.now() - startedAt) / 1000 : 0;
	ui.statsDuration.textContent = `${elapsed.toFixed(1)} s`;
	ui.statsMb.textContent = `${(sentBytes / 1_000_000).toFixed(1)} MB`;
	ui.statsBlocks.textContent = String(blocks);
	ui.statsFps.textContent = `${elapsed > 0 ? Math.round(frames / elapsed) : 0} fps`;
}

function startStats() {
	if (statsTimer) clearInterval(statsTimer);
	statsTimer = setInterval(updateStats, 250);
	updateStats();
}

function stopStats() {
	if (statsTimer) clearInterval(statsTimer);
	statsTimer = null;
	updateStats();
}

async function startCamera() {
	if (!navigator.mediaDevices?.getUserMedia) {
		throw new Error('camera capture is not available in this browser');
	}
	if (cameraStream) return;
	cameraStream = await navigator.mediaDevices.getUserMedia({
		video: { width: { ideal: VIDEO_WIDTH }, height: { ideal: VIDEO_HEIGHT }, frameRate: { ideal: 30 } },
		audio: false
	});
	ui.video.srcObject = cameraStream;
	await ui.video.play();
	cameraSource = true;
	ui.source.value = 'camera';
	ui.monitorSource.textContent = 'camera input / 525i';
	ui.camera.textContent = '[ camera ready ]';
	ui.camera.disabled = true;
	ui.sourceHelp.textContent = 'Camera is local to this browser. Nothing is uploaded.';
}

function stopCamera() {
	for (const track of cameraStream?.getTracks() ?? []) track.stop();
	cameraStream = null;
	cameraSource = false;
	ui.video.srcObject = null;
	ui.camera.textContent = '[ enable camera ]';
	ui.camera.disabled = false;
	ui.sourceHelp.textContent =
		'Default is a generated 75% color-bar pattern. The camera stays local.';
}

async function startTransmitter() {
	if (!bridgePort || running || starting) return;
	const video = Number(ui.frequency.value);
	if (!Number.isFinite(video) || video < 1 || video > 6000) {
		showError('enter a valid video carrier between 1 and 6000 MHz');
		return;
	}
	if (!ui.arm.checked) {
		showError('confirm the transmit authorization checklist first');
		return;
	}
	clearError();
	if (ui.source.value === 'camera' && !cameraStream) {
		try {
			await startCamera();
		} catch (error) {
			showError(error instanceof Error ? error.message : String(error));
			return;
		}
	}
	starting = true;
	blockInFlight = 0;
	pendingPulls = 0;
	readyBlocks = [];
	sentBytes = 0;
	blocks = 0;
	frames = 0;
	startedAt = 0;
	ui.start.disabled = true;
	ui.stop.disabled = false;
	setStatus('arming', 'arming');
	setScreenState(false);
	ui.notice.textContent = 'Starting the shell transmitter; approve the HackRF request if prompted.';
	ensureWorker();
	startFrameLoop();
	buffering = true;
	for (let index = 0; index < TX_BUFFER_BLOCKS; index += 1) requestBlock();
	send('forge:sdr:tx:start', {
		options: {
			frequencyHz: Math.round(video * 1_000_000),
			sampleRateHz: SAMPLE_RATE,
			vgaGain: Number(ui.gain.value),
			amp: ui.amp.checked,
			antenna: false,
			basebandFilterHz: SAMPLE_RATE
		}
	});
}

function stopLocal(reason = 'idle') {
	running = false;
	starting = false;
	buffering = false;
	blockInFlight = 0;
	pendingPulls = 0;
	readyBlocks = [];
	stopFrameLoop();
	stopStats();
	if (worker) {
		worker.terminate();
		worker = null;
	}
	if (reason === 'fault') {
		setStatus('fault', 'fault');
		ui.notice.textContent = 'Transmitter stopped after an error.';
	} else if (reason === 'idle') {
		setStatus('idle');
		ui.notice.textContent =
			'Select cable 58, confirm the frequency, then start. The shell will request the HackRF.';
	} else {
		setStatus(reason);
	}
	setScreenState(false);
	updateStartEnabled();
	ui.stop.disabled = true;
}

function stopTransmitter() {
	if (!running && !starting) return;
	send('forge:sdr:tx:stop');
	stopLocal('idle');
}

function handleDeviceGranted(info) {
	ui.device.textContent = info?.name ? `${info.name} · ${info.serialNumber ?? 'ready'}` : 'HackRF ready';
	if (starting) {
		setStatus('requesting device', 'arming');
	}
}

function saveLocalCallsign() {
	try {
		localStorage.setItem('spectrum-tv:callsign', ui.callsign.value);
	} catch {
		// Keep the callsign in memory when storage is unavailable.
	}
}

function applyCloudCallsign(data) {
	if (typeof data?.callsign !== 'string') return;
	ui.callsign.value = data.callsign.slice(0, 32);
	saveLocalCallsign();
}

const cloudSettings = createCloudSettings({
	schemaVersion: 1,
	snapshot: () => ({ callsign: ui.callsign.value }),
	saveLocal: saveLocalCallsign,
	applyRemote: applyCloudCallsign,
	onStatus: (enabled) => {
		if (ui.syncNote) ui.syncNote.hidden = enabled;
	}
});
if (ui.syncUpgrade) ui.syncUpgrade.addEventListener('click', () => cloudSettings.openPremium());

function handleBridge(data) {
	cloudSettings.handle(data);
	if (data.type === 'forge:sdr:tx:started') {
		starting = false;
		running = true;
		buffering = false;
		if (data.info) {
			ui.device.textContent = `${data.info.name ?? 'HackRF'} · ${data.info.serialNumber ?? 'ready'}`;
		}
		blockInFlight = 0;
		startedAt = performance.now();
		setStatus('transmitting', 'live');
		setScreenState(true);
		ui.notice.textContent = `On air: ${Number(ui.frequency.value).toFixed(3)} MHz. Stop immediately if the signal is not intended.`;
		startStats();
		pumpTx();
		return;
	}
	if (data.type === 'forge:sdr:tx:written') {
		blockInFlight = Math.max(0, blockInFlight - 1);
		sentBytes += Number(data.bytes) || 0;
		blocks += 1;
		pumpTx();
		return;
	}
	if (data.type === 'forge:sdr:tx:stopped') {
		if (running || starting) stopLocal('idle');
		return;
	}
	if (data.type === 'forge:sdr:device-granted') {
		handleDeviceGranted(data.info);
		return;
	}
	if (data.type === 'forge:sdr:error') {
		showError(data.message || 'transmit failed');
		if (running || starting) stopLocal('fault');
		return;
	}
	if (data.type === 'forge:init') {
		ui.notice.textContent = `Signed in as ${data.session?.name ?? 'operator'}. Cable 58 is selected.`;
	}
}

function wireUi() {
	ui.channel.addEventListener('change', applyChannelPreset);
	ui.frequency.addEventListener('input', () => {
		markCustomFrequency();
		updateFrequencyReadout();
	});
	ui.gain.addEventListener('input', updateGainReadout);
	ui.callsign.addEventListener('input', () => {
		cloudSettings.scheduleSave();
	});
	ui.audio.addEventListener('change', () => {
		worker?.postMessage({ type: 'audio', enabled: ui.audio.checked });
	});
	ui.source.addEventListener('change', async () => {
		if (ui.source.value === 'camera') {
			try {
				await startCamera();
			} catch (error) {
				showError(error instanceof Error ? error.message : String(error));
				ui.source.value = 'pattern';
				stopCamera();
			}
		} else {
			stopCamera();
		}
		ui.monitorSource.textContent =
			ui.source.value === 'camera' ? 'camera input / 525i' : '75% color bars / 525i';
	});
	ui.camera.addEventListener('click', async () => {
		try {
			await startCamera();
		} catch (error) {
			showError(error instanceof Error ? error.message : String(error));
		}
	});
	ui.arm.addEventListener('change', updateStartEnabled);
	ui.start.addEventListener('click', () => void startTransmitter());
	ui.stop.addEventListener('click', stopTransmitter);
	window.addEventListener('pagehide', () => {
		if (running || starting) send('forge:sdr:tx:stop');
	});
}

window.addEventListener('message', (event) => {
	const data = event.data || {};
	if (data.type === 'forge:init') {
		cloudEnabled = Boolean(data.features?.appSettingsSync);
		handleBridge(data);
		return;
	}
	if (data.type === 'forge:port') {
		bridgePort = event.ports[0];
		bridgePort.onmessage = (message) => handleBridge(message.data || {});
		cloudSettings.attach(bridgePort, cloudEnabled);
		updateStartEnabled();
		return;
	}
	handleBridge(data);
});

function init() {
	wireUi();
	const saved = localStorage.getItem('spectrum-tv:callsign');
	if (saved) ui.callsign.value = saved;
	applyChannelPreset();
	updateGainReadout();
	updateFrequencyReadout();
	drawFrame();
	window.parent.postMessage({ type: 'forge:ready' }, '*');
}

try {
	init();
} catch (error) {
	showError(error instanceof Error ? error.message : String(error));
}
