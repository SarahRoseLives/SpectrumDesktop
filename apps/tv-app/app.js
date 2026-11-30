import { createCloudSettings } from './cloud-settings.js';

/*
 * Spectrum TV: NTSC-M transmit UI and shell bridge.
 * SpectrumDesktop original code. See ntsc-worker.js for the signal generator.
 */

const $ = (id) => document.getElementById(id);
const ui = {
	status: $('status'),
	device: $('device'),
	subtitle: $('subtitle'),
	modeNote: $('mode-note'),
	signalMeta: $('signal-meta'),
	txMeta: $('tx-meta'),
	mode: $('mode'),
	transport: $('transport'),
	transportField: $('transport-field'),
	channel: $('channel'),
	frequency: $('frequency'),
	videoLabel: $('video-label'),
	audioLabel: $('audio-label'),
	sampleLabel: $('sample-label'),
	videoFreq: $('video-freq'),
	audioFreq: $('audio-freq'),
	sampleRate: $('sample-rate'),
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
	statsFpsLabel: $('stat-fps-label'),
	preview: $('preview'),
	screenState: $('screen-state'),
	monitorSource: $('monitor-source'),
	monitorFootLeft: $('monitor-foot-left'),
	monitorFootRight: $('monitor-foot-right'),
	video: $('video'),
	error: $('error'),
	notice: $('notice'),
	syncNote: $('settings-sync-note'),
	syncUpgrade: $('settings-sync-upgrade')
};

const NTSC_SAMPLE_RATE = 16_000_000;
const DVB_S_SAMPLE_RATE = 2_000_000;
const DVB_S_BASEBAND = 1_750_000;
const DVB_S_FREQUENCY = 1250;
const DVB_S_GAIN = 30;
const NTSC_GAIN = 10;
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

function isDvbs() {
	return ui.mode.value === 'dvbs';
}

function isLiveDvbs() {
	return isDvbs() && ui.transport.value === 'live';
}

function modeConfig() {
	return isDvbs()
		? {
				mode: 'dvbs',
				sampleRate: DVB_S_SAMPLE_RATE,
				baseband: DVB_S_BASEBAND,
				frequency: DVB_S_FREQUENCY,
				gain: DVB_S_GAIN,
				amp: true
			}
		: {
				mode: 'ntsc',
				sampleRate: NTSC_SAMPLE_RATE,
				baseband: NTSC_SAMPLE_RATE,
				frequency: 427.25,
				gain: NTSC_GAIN,
				amp: false
			};
}

function updateFrequencyReadout() {
	const carrier = Number(ui.frequency.value);
	const dvbs = isDvbs();
	const valid = Number.isFinite(carrier) && carrier >= 1 && carrier <= 6000;
	ui.videoLabel.textContent = dvbs ? 'carrier' : 'video';
	ui.audioLabel.textContent = dvbs ? 'symbol rate' : 'audio';
	ui.videoFreq.textContent = valid ? `${carrier.toFixed(3)} MHz` : 'invalid';
	ui.audioFreq.textContent = valid
		? dvbs
			? '1.000 Msps'
			: `${(carrier + 4.5).toFixed(3)} MHz`
		: 'invalid';
	ui.sampleRate.textContent = dvbs ? '2.000 MS/s' : '16.000 MS/s';
	ui.start.disabled = !bridgePort || !valid || !ui.arm.checked || running || starting;
}

function applyChannelPreset() {
	if (isDvbs()) return;
	const value = CHANNELS[ui.channel.value];
	if (value === undefined) return;
	ui.frequency.value = value.toFixed(3);
	updateFrequencyReadout();
}

function markCustomFrequency() {
	if (isDvbs()) return;
	const video = Number(ui.frequency.value);
	const preset = Object.entries(CHANNELS).find(([, hz]) => Math.abs(hz - video) < 0.0005);
	ui.channel.value = preset?.[0] ?? 'custom';
}

function updateGainReadout() {
	ui.gainLabel.textContent = `${ui.gain.value} dB`;
}

function updateModeUi() {
	if (!ui.mode) return;
	const dvbs = isDvbs();
	const live = isLiveDvbs();
	ui.subtitle.textContent = dvbs
		? 'HackRF One · DVB-S / NTSC-M television exciter · DeviceBroker'
		: 'HackRF One · analog television exciter · DeviceBroker';
	ui.signalMeta.textContent = dvbs
		? live
			? 'DVB-S · H.264 live · QPSK 1/2'
			: 'DVB-S · MPEG-2 test · QPSK 1/2'
		: 'NTSC-M';
	ui.txMeta.textContent = dvbs ? '2 MS/s · 1.75 MHz BB' : '16 MS/s';
	ui.transportField.hidden = !dvbs;
	ui.transport.disabled = !dvbs || running || starting;
	ui.channel.disabled = dvbs || running || starting;
	ui.mode.disabled = running || starting;
	ui.source.disabled = (dvbs && !live) || running || starting;
	ui.camera.disabled = (dvbs && !live) || running || starting || cameraSource;
	ui.audio.disabled = dvbs || running || starting;
	ui.callsign.disabled = (dvbs && !live) || running || starting;
	ui.gain.disabled = running || starting;
	ui.amp.disabled = running || starting;
	ui.modeNote.hidden = !dvbs;
	if (ui.source.options[0]) ui.source.options[0].textContent = 'color bars / test pattern';
	ui.sourceHelp.textContent = dvbs
		? live
			? 'The preview canvas — test pattern or camera — is encoded live to H.264 and sent as the DVB-S video program. Live mode is video-only; choose the MPEG-2 test transport for audio.'
			: 'The MPEG-2 test transport is a bundled 30-second loop with SMPTE bars and 1 kHz audio. The preview canvas is not transmitted in this mode.'
		: 'Default is a generated 75% color-bar pattern. The camera stays local.';
	ui.monitorSource.textContent = dvbs
		? live
			? `${ui.source.value === 'camera' ? 'camera input' : '75% color bars'} / H.264 live`
			: 'bundled MPEG-TS / MPEG-2 test'
		: ui.source.value === 'camera'
			? 'camera input / 525i'
			: '75% color bars / 525i';
	ui.monitorFootLeft.textContent = dvbs
		? live
			? 'DVB-S · H.264 · QPSK · 1000 ksps · FEC 1/2'
			: 'DVB-S · MPEG-2 · QPSK · 1000 ksps · FEC 1/2'
		: 'NTSC-M · 525 lines · 29.97 fps';
	ui.monitorFootRight.textContent = dvbs
		? live
			? 'baseband 2 MS/s · RRC 0.35 · live H.264'
			: 'baseband 2 MS/s · RRC 0.35 · test transport'
		: 'baseband 16 MS/s · 4.5 MHz audio';
	ui.statsFpsLabel.textContent = dvbs ? (live ? 'video rate' : 'modulation') : 'frame rate';
	if (!live) ui.statsFps.textContent = dvbs ? 'QPSK 1/2' : '0 fps';
	updateFrequencyReadout();
	updateGainReadout();
}

function applyModeDefaults() {
	const config = modeConfig();
	ui.frequency.value = config.frequency.toFixed(3);
	ui.gain.value = String(config.gain);
	ui.amp.checked = config.amp;
	if (isDvbs()) {
		ui.channel.value = 'custom';
		ui.source.value = 'pattern';
		ui.transport.value = 'live';
		stopCamera();
	} else {
		ui.channel.value = 'catv58';
		applyChannelPreset();
	}
	updateModeUi();
}

function updateStartEnabled() {
	updateModeUi();
}

function ensureWorker() {
	if (worker) return;
	const dvbs = isDvbs();
	const live = isLiveDvbs();
	worker = new Worker(dvbs ? './dvb-s-worker.js' : './ntsc-worker.js', { type: 'module' });
	worker.onmessage = (event) => {
		const message = event.data || {};
		if (message.type === 'block' && message.data instanceof ArrayBuffer) {
			pendingPulls = Math.max(0, pendingPulls - 1);
			if (!bridgePort || (!buffering && !running)) return;
			readyBlocks.push(message.data);
			pumpTx();
			return;
		}
		if (message.type === 'error') {
			showError(message.message || 'DVB-S worker failed');
			stopLocal('fault');
		}
	};
	worker.onerror = (event) => {
		showError(event.message || `${dvbs ? 'DVB-S' : 'NTSC'} worker failed`);
		stopLocal('fault');
	};
	worker.postMessage({
		type: 'init',
		sampleRate: dvbs ? DVB_S_SAMPLE_RATE : NTSC_SAMPLE_RATE,
		width: VIDEO_WIDTH,
		height: VIDEO_HEIGHT,
		audio: ui.audio.checked,
		live,
		streamUrl: './dvbs-test.ts'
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
	const dvbs = isDvbs();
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
	ctx.fillText(dvbs ? 'DVB-S TEST TRANSPORT' : callSign, 20, 30);
	ctx.textAlign = 'right';
	ctx.fillStyle = '#22d3ee';
	ctx.fillText(`SPECTRUM TV · ${dvbs ? 'DVB-S' : 'NTSC-M'}`, VIDEO_WIDTH - 20, 30);
	ctx.textAlign = 'left';
	ctx.fillStyle = '#edf7f9';
	ctx.font = '16px ui-monospace, monospace';
	ctx.fillText(
		`${dvbs ? 'CARRIER' : 'VIDEO'} ${Number(ui.frequency.value).toFixed(3)} MHz`,
		20,
		VIDEO_HEIGHT - 31
	);
	ctx.fillText(
		dvbs ? 'QPSK · 1000 ksps' : `AUDIO ${(Number(ui.frequency.value) + 4.5).toFixed(3)} MHz`,
		20,
		VIDEO_HEIGHT - 10
	);
	ctx.textAlign = 'right';
	ctx.fillStyle = '#22d3ee';
	ctx.fillText(now.toLocaleTimeString(), VIDEO_WIDTH - 20, VIDEO_HEIGHT - 31);
	ctx.fillStyle = '#93a6b0';
	ctx.fillText(
		running ? `ON AIR · ${dvbs ? 'DVB-S' : 'CABLE 58'}` : `STANDBY · ${dvbs ? 'DVB-S' : 'CABLE 58'}`,
		VIDEO_WIDTH - 20,
		VIDEO_HEIGHT - 10
	);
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
	frameTimer = setInterval(drawFrame, isLiveDvbs() ? 40 : 66);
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
	if (!isDvbs() || isLiveDvbs()) ui.statsFps.textContent = `${elapsed > 0 ? Math.round(frames / elapsed) : 0} fps`;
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
	if (isDvbs() && !isLiveDvbs()) {
		throw new Error('the MPEG-2 test transport does not transmit the camera');
	}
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
	ui.monitorSource.textContent = isDvbs() ? 'camera input / H.264 live' : 'camera input / 525i';
	ui.camera.textContent = '[ camera ready ]';
	ui.camera.disabled = true;
	ui.sourceHelp.textContent = 'Camera is local to this browser. Nothing is uploaded.';
}

function stopCamera() {
	for (const track of cameraStream?.getTracks() ?? []) track.stop();
	cameraStream = null;
	cameraSource = false;
	ui.video.srcObject = null;
	ui.source.value = 'pattern';
	ui.camera.textContent = '[ enable camera ]';
	ui.camera.disabled = false;
	ui.sourceHelp.textContent =
		'Default is a generated 75% color-bar pattern. The camera stays local.';
}

async function startTransmitter() {
	if (!bridgePort || running || starting) return;
	const config = modeConfig();
	const live = isLiveDvbs();
	const useFrames = !isDvbs() || live;
	const carrier = Number(ui.frequency.value);
	if (!Number.isFinite(carrier) || carrier < 1 || carrier > 6000) {
		showError('enter a valid carrier between 1 and 6000 MHz');
		return;
	}
	if (!ui.arm.checked) {
		showError('confirm the transmit authorization checklist first');
		return;
	}
	clearError();
	if (useFrames && ui.source.value === 'camera' && !cameraStream) {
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
	ui.notice.textContent = `Starting ${isDvbs() ? (live ? 'DVB-S live H.264' : 'DVB-S MPEG-2 test') : 'NTSC-M'} transmit; approve the HackRF request if prompted.`;
	updateModeUi();
	ensureWorker();
	if (useFrames) startFrameLoop();
	buffering = true;
	for (let index = 0; index < TX_BUFFER_BLOCKS; index += 1) requestBlock();
	send('forge:sdr:tx:start', {
		options: {
			frequencyHz: Math.round(carrier * 1_000_000),
			sampleRateHz: config.sampleRate,
			vgaGain: Number(ui.gain.value),
			amp: ui.amp.checked,
			antenna: false,
			basebandFilterHz: config.baseband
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
		ui.notice.textContent = isDvbs()
			? 'DVB-S is selected at 1250.000 MHz. Confirm the frequency, then start.'
			: 'Select cable 58, confirm the frequency, then start. The shell will request the HackRF.';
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
		frames = 0;
		startedAt = performance.now();
		setStatus('transmitting', 'live');
		setScreenState(true);
		ui.notice.textContent = `On air: ${Number(ui.frequency.value).toFixed(3)} MHz ${isDvbs() ? 'DVB-S' : 'NTSC-M'}. Stop immediately if the signal is not intended.`;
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
		ui.notice.textContent = isDvbs()
			? `Signed in as ${data.session?.name ?? 'operator'}. DVB-S defaults to 1250.000 MHz.`
			: `Signed in as ${data.session?.name ?? 'operator'}. Cable 58 is selected.`;
	}
}

function wireUi() {
	ui.mode.addEventListener('change', () => {
		if (running || starting) return;
		applyModeDefaults();
	});
	ui.transport.addEventListener('change', () => {
		if (running || starting) return;
		if (ui.transport.value !== 'live') stopCamera();
		updateModeUi();
	});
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
	applyModeDefaults();
	drawFrame();
	window.parent.postMessage({ type: 'forge:ready' }, '*');
}

try {
	init();
} catch (error) {
	showError(error instanceof Error ? error.message : String(error));
}
