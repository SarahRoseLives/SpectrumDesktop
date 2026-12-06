import { createEventLog } from './event-log.js';

const $ = (id) => document.getElementById(id);
const ui = {
	file: $('file'),
	drop: $('drop'),
	fileName: $('file-name'),
	fileMeta: $('file-meta'),
	centerMhz: $('center-mhz'),
	channelMhz: $('channel-mhz'),
	decode: $('decode'),
	volume: $('volume'),
	decoderMeta: $('decoder-meta'),
	placeDecoder: $('place-decoder'),
	startSec: $('start-sec'),
	durationSec: $('duration-sec'),
	autoScale: $('auto-scale'),
	start: $('start'),
	stop: $('stop'),
	status: $('status'),
	device: $('device'),
	progress: $('progress'),
	statRate: $('stat-rate'),
	statDuration: $('stat-duration'),
	statTime: $('stat-time'),
	statFrames: $('stat-frames'),
	statLock: $('stat-lock'),
	statEbno: $('stat-ebno'),
	statVoice: $('stat-voice'),
	statAudio: $('stat-audio'),
	spectrum: $('spectrum'),
	waterfall: $('waterfall'),
	spectrumMeta: $('spectrum-meta'),
	error: $('error')
};

const spectrumCtx = ui.spectrum.getContext('2d');
const waterfallCtx = ui.waterfall.getContext('2d');
let worker = null;
let selectedFile = null;
let fileInfo = null;
let running = false;
let autoScale = true;
let lastSpectrum = null;
let viewCenterHz = 0;
let viewSpanHz = 0;
let placingDecoder = false;
let viewDrag = null;
const WATERFALL_WIDTH = 1024;
let audioCtx = null;
let audioGain = null;
let audioNext = 0;
let audioSeconds = 0;
const audioSources = new Set();
const eventLog = createEventLog({ onError: (message) => showError(message) });
let bridgePort = null;
let eventLogWrite = false;

function setStatus(text, variant = '') {
	ui.status.textContent = text;
	ui.status.className = `state mono${variant ? ` ${variant}` : ''}`;
}

function showError(message) {
	ui.error.textContent = message ? `[ error ] ${message}` : '';
	ui.error.hidden = !message;
}

function formatHz(hz) {
	if (!hz) return 'unknown';
	return `${(hz / 1e6).toFixed(6)} MHz`;
}

function formatRate(rate) {
	return `${(rate / 1e6).toFixed(4)} MS/s`;
}

function ensureAudio() {
	if (!audioCtx) {
		audioCtx = new AudioContext();
		audioGain = audioCtx.createGain();
		audioGain.gain.value = Number(ui.volume.value) || 0.8;
		audioGain.connect(audioCtx.destination);
	}
	if (audioCtx.state === 'suspended') audioCtx.resume();
	return audioCtx;
}

function stopAudio() {
	for (const source of audioSources) {
		try { source.stop(); } catch {}
	}
	audioSources.clear();
	audioNext = 0;
}

function startAudio() {
	stopAudio();
	const ctx = ensureAudio();
	audioNext = ctx.currentTime + 0.05;
	audioSeconds = 0;
	ui.statAudio.textContent = '0.0 s';
}

function scheduleAudio(samples) {
	if (!samples?.length) return;
	const ctx = ensureAudio();
	const buffer = ctx.createBuffer(1, samples.length, 8000);
	const data = buffer.getChannelData(0);
	for (let i = 0; i < samples.length; i += 1) data[i] = samples[i] / 32768;
	const source = ctx.createBufferSource();
	source.buffer = buffer;
	source.connect(audioGain);
	const start = Math.max(audioNext, ctx.currentTime + 0.05);
	source.start(start);
	audioNext = start + buffer.duration;
	audioSources.add(source);
	source.onended = () => audioSources.delete(source);
	audioSeconds += samples.length / 8000;
	ui.statAudio.textContent = `${audioSeconds.toFixed(1)} s`;
}

function updateStart() {
	ui.start.disabled = !fileInfo || running;
	ui.stop.disabled = !running;
}

function ensureWorker() {
	if (worker) return worker;
	worker = new Worker('./worker.js', { type: 'module' });
	worker.onmessage = (event) => {
		const message = event.data || {};
		if (message.type === 'file') {
			fileInfo = message.info;
			ui.fileMeta.textContent = `${formatRate(fileInfo.sampleRate)} · ${formatHz(fileInfo.centerHz)} · ${fileInfo.durationSec.toFixed(2)} s`;
			ui.centerMhz.value = fileInfo.centerHz ? (fileInfo.centerHz / 1e6).toFixed(6) : ui.centerMhz.value;
			ui.channelMhz.value = fileInfo.centerHz ? (fileInfo.centerHz / 1e6).toFixed(6) : ui.channelMhz.value;
			viewCenterHz = fileInfo.centerHz || Number(ui.centerMhz.value) * 1e6;
			viewSpanHz = fileInfo.sampleRate;
			clearWaterfall();
			ui.statRate.textContent = (fileInfo.sampleRate / 1e6).toFixed(4);
			ui.statDuration.textContent = `${fileInfo.durationSec.toFixed(1)} s`;
			ui.device.textContent = `${fileInfo.bitsPerSample}-bit WAV IQ`;
			updateStart();
			return;
		}
		if (message.type === 'error') {
			showError(message.message || 'IQ processing failed');
			setStatus('fault', 'fault');
			running = false;
			stopAudio();
			updateStart();
			return;
		}
		if (message.type === 'decoder') {
			ui.statLock.textContent = message.locked ? 'locked' : 'searching';
			ui.statLock.style.color = message.locked ? 'var(--green)' : 'var(--dim)';
			ui.statEbno.textContent = `${Number(message.ebno || 0).toFixed(1)} dB`;
			ui.statVoice.textContent = String(message.voiceFrames || 0);
			ui.decoderMeta.textContent = message.locked
				? `8400 locked · ${Number(message.ebno || 0).toFixed(1)} dB · ${message.voiceFrames || 0} voice frames`
				: `searching channel · ${Number(message.ebno || 0).toFixed(1)} dB`;
			return;
		}
		if (message.type === 'audio') {
			scheduleAudio(message.samples);
			return;
		}
		if (message.type === 'voice') {
			eventLog.emit({
				eventType: 'inmarsat.voice',
				level: 'info',
				observedAt: new Date().toISOString(),
				frequencyHz: message.channelHz,
				centerHz: message.centerHz,
				protocol: 'Inmarsat Aero',
				summary: `8400 voice · ${Number(message.durationSec || 0).toFixed(1)} s`,
				data: {
					channelHz: message.channelHz,
					centerHz: message.centerHz,
					voiceFrames: message.voiceFrames,
					durationSec: message.durationSec
				}
			});
			eventLog.flush();
			return;
		}
		if (message.type === 'progress') {
			const pct = message.total > 0 ? (message.processed / message.total) * 100 : 0;
			ui.progress.style.width = `${Math.min(100, pct).toFixed(1)}%`;
			ui.statTime.textContent = `${message.seconds.toFixed(1)} s`;
			return;
		}
		if (message.type === 'spectrum') {
			drawSpectrum(message.data, message.centerHz, message.sampleRate);
			ui.statFrames.textContent = String(message.frames);
			return;
		}
		if (message.type === 'done') {
			running = false;
			setStatus('idle');
			updateStart();
		}
	};
	worker.onerror = (event) => {
		showError(event.message || 'IQ worker failed');
		setStatus('fault', 'fault');
		stopAudio();
		running = false;
		updateStart();
	};
	return worker;
}

function viewStartHz() {
	return viewCenterHz - viewSpanHz / 2;
}

function clampView() {
	if (!lastSpectrum) return;
	const half = lastSpectrum.sampleRate / 2;
	viewSpanHz = Math.max(Math.min(viewSpanHz, lastSpectrum.sampleRate), Math.max(20000, lastSpectrum.sampleRate / 4096));
	const minCenter = lastSpectrum.centerHz - half + viewSpanHz / 2;
	const maxCenter = lastSpectrum.centerHz + half - viewSpanHz / 2;
	viewCenterHz = minCenter > maxCenter ? lastSpectrum.centerHz : Math.max(minCenter, Math.min(maxCenter, viewCenterHz));
}

function redrawSpectrum() {
	if (lastSpectrum) drawSpectrum(lastSpectrum.values, lastSpectrum.centerHz, lastSpectrum.sampleRate);
}

function resetView() {
	if (!lastSpectrum) return;
	viewCenterHz = lastSpectrum.centerHz;
	viewSpanHz = lastSpectrum.sampleRate;
	redrawSpectrum();
}

function zoomAt(clientX, canvas, deltaY) {
	if (!lastSpectrum) return;
	const rect = canvas.getBoundingClientRect();
	const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
	const anchorHz = viewCenterHz + (frac - 0.5) * viewSpanHz;
	const factor = deltaY > 0 ? 1.25 : 0.8;
	const minSpan = Math.max(20000, lastSpectrum.sampleRate / 4096);
	viewSpanHz = Math.max(minSpan, Math.min(lastSpectrum.sampleRate, viewSpanHz * factor));
	viewCenterHz = anchorHz - (frac - 0.5) * viewSpanHz;
	clampView();
	redrawSpectrum();
}

function tuneAt(clientX, canvas) {
	if (!lastSpectrum) return;
	const rect = canvas.getBoundingClientRect();
	const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
	const hz = viewCenterHz + (frac - 0.5) * viewSpanHz;
	ui.channelMhz.value = (hz / 1e6).toFixed(6);
	placingDecoder = false;
	ui.decoderMeta.textContent = `decoder placed at ${(hz / 1e6).toFixed(6)} MHz`;
	if (running && ui.decode.checked) worker?.postMessage({ type: 'tune', channelHz: hz });
	redrawSpectrum();
}

function drawSpectrum(values, centerHz, sampleRate) {
	const canvas = ui.spectrum;
	const ctx = spectrumCtx;
	ctx.fillStyle = '#03070a';
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	if (!values?.length) return;
	if (viewCenterHz === 0 && centerHz) viewCenterHz = centerHz;
	if (viewSpanHz <= 0) viewSpanHz = sampleRate;
	let min = Infinity;
	let max = -Infinity;
	for (const value of values) {
		if (value < min) min = value;
		if (value > max) max = value;
	}
	const lower = autoScale ? Math.max(-130, min) : -120;
	const upper = autoScale ? Math.max(lower + 10, max) : 0;
	ctx.beginPath();
	for (let x = 0; x < canvas.width; x += 1) {
		const hz = viewStartHz() + (x / canvas.width) * viewSpanHz;
		const index = Math.max(0, Math.min(values.length - 1, Math.floor(((hz - centerHz) / sampleRate + 0.5) * values.length)));
		const y = canvas.height - ((values[index] - lower) / (upper - lower)) * (canvas.height - 24) - 12;
		if (x === 0) ctx.moveTo(x, y);
		else ctx.lineTo(x, y);
	}
	ctx.strokeStyle = '#22d3ee';
	ctx.lineWidth = 1;
	ctx.stroke();
	ui.spectrumMeta.textContent = centerHz
		? `${(viewStartHz() / 1e6).toFixed(3)} – ${((viewStartHz() + viewSpanHz) / 1e6).toFixed(3)} MHz · ${(viewSpanHz / 1e6).toFixed(3)} MHz span`
		: 'center unknown';
	const channelHz = Number(ui.channelMhz.value) * 1e6;
	if (centerHz && channelHz) {
		const x = ((channelHz - viewStartHz()) / viewSpanHz) * canvas.width;
		if (x >= 0 && x <= canvas.width) {
			ctx.strokeStyle = '#fbbf24';
			ctx.beginPath();
			ctx.moveTo(x, 0);
			ctx.lineTo(x, canvas.height);
			ctx.stroke();
			ctx.fillStyle = '#fbbf24';
			ctx.font = '10px ui-monospace, monospace';
			ctx.fillText(`${(channelHz / 1e6).toFixed(6)}`, Math.min(canvas.width - 74, Math.max(4, x + 4)), 13);
		}
	}
	lastSpectrum = { values, centerHz, sampleRate };
	drawWaterfall(values, lower, upper);
}

function clearWaterfall() {
	if (ui.waterfall.width !== WATERFALL_WIDTH) ui.waterfall.width = WATERFALL_WIDTH;
	waterfallCtx.clearRect(0, 0, ui.waterfall.width, ui.waterfall.height);
}

function drawWaterfall(values, lower, upper) {
	const canvas = ui.waterfall;
	const ctx = waterfallCtx;
	if (canvas.width !== WATERFALL_WIDTH) {
		canvas.width = WATERFALL_WIDTH;
		ctx.clearRect(0, 0, canvas.width, canvas.height);
	}
	ctx.drawImage(canvas, 0, 1);
	const row = ctx.createImageData(canvas.width, 1);
	for (let i = 0; i < canvas.width; i += 1) {
		const hz = viewStartHz() + (i / canvas.width) * viewSpanHz;
		const src = Math.max(0, Math.min(values.length - 1, Math.floor(((hz - lastSpectrum.centerHz) / lastSpectrum.sampleRate + 0.5) * values.length)));
		const value = Math.max(0, Math.min(1, (values[src] - lower) / (upper - lower)));
		const index = i * 4;
		row.data[index] = Math.round(255 * Math.min(1, value * 1.8));
		row.data[index + 1] = Math.round(140 * value);
		row.data[index + 2] = Math.round(255 * (1 - value) * 0.7);
		row.data[index + 3] = 255;
	}
	ctx.putImageData(row, 0, 0);
}

function loadFile(file) {
	selectedFile = file;
	fileInfo = null;
	ui.fileName.textContent = file.name;
	ui.fileName.title = file.name;
	ui.fileMeta.textContent = `${(file.size / 1e9).toFixed(2)} GB · reading header`;
	ui.device.textContent = 'WAV IQ';
	ui.progress.style.width = '0%';
	ui.statTime.textContent = '0.0 s';
	ui.statFrames.textContent = '0';
	clearWaterfall();
	stopAudio();
	showError('');
	ui.statLock.textContent = '—';
	ui.statEbno.textContent = '—';
	ui.statVoice.textContent = '0';
	ui.statAudio.textContent = '0.0 s';
	ui.decoderMeta.textContent = 'Click the spectrum to tune the 8400 carrier.';
	updateStart();
	ensureWorker().postMessage({ type: 'inspect', file });
}

function start() {
	if (!selectedFile || !fileInfo || running) return;
	showError('');
	stopAudio();
	if (ui.decode.checked) startAudio();
	running = true;
	setStatus('processing', 'arming');
	ui.progress.style.width = '0%';
	clearWaterfall();
	updateStart();
	const centerHz = Number(ui.centerMhz.value) * 1e6;
	ensureWorker().postMessage({
		type: 'start',
		file: selectedFile,
		startSec: Number(ui.startSec.value) || 0,
		durationSec: Number(ui.durationSec.value) || 0,
		centerHz,
		channelHz: Number(ui.channelMhz.value) * 1e6,
		decode: ui.decode.checked
	});
}

function stop() {
	if (!running) return;
	worker?.postMessage({ type: 'cancel' });
	stopAudio();
	running = false;
	setStatus('idle');
	updateStart();
}

function init() {
	ui.file.addEventListener('change', () => {
		const file = ui.file.files?.[0];
		if (file) loadFile(file);
	});
	ui.start.addEventListener('click', start);
	ui.stop.addEventListener('click', stop);
	ui.autoScale.addEventListener('click', () => {
		autoScale = !autoScale;
		ui.autoScale.classList.toggle('active', autoScale);
	});
	ui.centerMhz.addEventListener('change', () => {
		if (!fileInfo || running) return;
		const center = Number(ui.centerMhz.value) * 1e6;
		if (!(center > 0)) return;
		viewCenterHz = center;
		viewSpanHz = fileInfo.sampleRate;
		clearWaterfall();
	});
	ui.volume.addEventListener('input', () => {
		if (audioGain) audioGain.gain.value = Number(ui.volume.value);
	});
	ui.placeDecoder.addEventListener('click', () => {
		placingDecoder = true;
		ui.decoderMeta.textContent = 'click a spectrum peak to place the 8400 decoder';
	});
	for (const canvas of [ui.spectrum, ui.waterfall]) {
		canvas.addEventListener('pointerdown', (event) => {
			if (!lastSpectrum) return;
			viewDrag = { pointerId: event.pointerId, startX: event.clientX, center: viewCenterHz, span: viewSpanHz, moved: false, canvas };
			canvas.setPointerCapture?.(event.pointerId);
			canvas.classList.add('panning');
		});
		canvas.addEventListener('pointermove', (event) => {
			if (!viewDrag || viewDrag.pointerId !== event.pointerId) return;
			const dx = event.clientX - viewDrag.startX;
			if (Math.abs(dx) > 3) viewDrag.moved = true;
			if (!viewDrag.moved) return;
			const rect = canvas.getBoundingClientRect();
			viewCenterHz = viewDrag.center - (dx / rect.width) * viewDrag.span;
			clampView();
			redrawSpectrum();
		});
		canvas.addEventListener('pointerup', (event) => {
			if (!viewDrag || viewDrag.pointerId !== event.pointerId) return;
			const wasClick = !viewDrag.moved;
			const target = viewDrag.canvas;
			viewDrag = null;
			canvas.classList.remove('panning');
			if (wasClick && target === ui.spectrum) tuneAt(event.clientX, target);
		});
		canvas.addEventListener('pointercancel', () => {
			viewDrag = null;
			canvas.classList.remove('panning');
		});
		canvas.addEventListener('wheel', (event) => {
			event.preventDefault();
			zoomAt(event.clientX, canvas, event.deltaY);
		}, { passive: false });
		canvas.addEventListener('dblclick', () => resetView());
	}
	document.body.addEventListener('dragover', (event) => {
		event.preventDefault();
		document.body.classList.add('dragging');
	});
	document.body.addEventListener('dragleave', () => document.body.classList.remove('dragging'));
	document.body.addEventListener('drop', (event) => {
		event.preventDefault();
		document.body.classList.remove('dragging');
		const file = event.dataTransfer?.files?.[0];
		if (file) loadFile(file);
	});
	ensureWorker();
	updateStart();
	window.addEventListener('message', (event) => {
		const data = event.data ?? {};
		eventLog.handle(data);
		if (data.type === 'forge:init') {
			eventLogWrite = Boolean(data.features?.eventLogWrite);
			if (bridgePort) eventLog.attach(bridgePort, eventLogWrite);
		}
		if (data.type === 'forge:port') {
			bridgePort = event.ports[0];
			bridgePort.onmessage = (next) => eventLog.handle(next.data);
			eventLog.attach(bridgePort, eventLogWrite);
		}
	});
	window.parent.postMessage({ type: 'forge:ready' }, '*');
}

init();
