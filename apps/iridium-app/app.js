/*
 * Spectrum Iridium: local IQ file analyzer.
 * The decoder core is being built clean-room; this UI currently exposes real
 * file intake, spectrum, waterfall, and processing progress without demos.
 */

const $ = (id) => document.getElementById(id);
const ui = {
	file: $('file'),
	fileName: $('file-name'),
	fileMeta: $('file-meta'),
	startSec: $('start-sec'),
	durationSec: $('duration-sec'),
	start: $('start'),
	stop: $('stop'),
	status: $('status'),
	device: $('device'),
	progress: $('progress'),
	statsBursts: $('stat-bursts'),
	statsFrames: $('stat-frames'),
	statsMessages: $('stat-messages'),
	statsTime: $('stat-time'),
	spectrum: $('spectrum'),
	waterfall: $('waterfall'),
	spectrumMeta: $('spectrum-meta'),
	log: $('log'),
	error: $('error')
};

const spectrumCtx = ui.spectrum.getContext('2d');
const waterfallCtx = ui.waterfall.getContext('2d');
let worker = null;
let selectedFile = null;
let audioInfo = null;
let running = false;
let ready = false;
let lastSpectrum = null;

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

function ensureWorker() {
	if (worker) return;
	worker = new Worker('./worker.js', { type: 'module' });
	worker.onmessage = (event) => {
		const message = event.data || {};
		if (message.type === 'ready') {
			ready = true;
			updateStart();
			return;
		}
		if (message.type === 'error') {
			showError(message.message || 'IQ processing failed');
			stopLocal('fault');
			return;
		}
		if (message.type === 'file') {
			audioInfo = message;
			ui.fileMeta.textContent = `${message.sampleRate.toLocaleString()} S/s · ${formatHz(message.centerHz)} · ${message.durationSec.toFixed(2)} s`;
			return;
		}
		if (message.type === 'progress') {
			const pct = message.total > 0 ? (message.processed / message.total) * 100 : 0;
			ui.progress.style.width = `${Math.min(100, pct).toFixed(1)}%`;
			ui.statsTime.textContent = `${message.seconds.toFixed(1)} s`;
			return;
		}
		if (message.type === 'spectrum') {
			drawSpectrum(message.data, message.centerHz, message.sampleRate);
			ui.statsBursts.textContent = String(message.bursts);
			ui.statsFrames.textContent = String(message.frames);
			ui.statsMessages.textContent = String(message.messages);
			return;
		}
		if (message.type === 'messages') {
			renderMessages(message.items || []);
			return;
		}
		if (message.type === 'done') {
			setStatus('idle');
			running = false;
			ui.stop.disabled = true;
			ui.start.disabled = !ready || !selectedFile;
			ui.progress.style.width = message.cancelled ? ui.progress.style.width : '100%';
		}
	};
	worker.onerror = (event) => {
		showError(event.message || 'Iridium worker failed');
		stopLocal('fault');
	};
	worker.postMessage({ type: 'init' });
}

function renderMessages(items) {
	if (!items.length) return;
	ui.log.innerHTML = '';
	for (const item of items.slice(-80)) {
		const row = document.createElement('p');
		const type = document.createElement('strong');
		type.textContent = `${item.type} `;
		type.className = 'msg-type';
		row.appendChild(type);
		const text = item.pretty || item.text || '';
		row.appendChild(document.createTextNode(text));
		ui.log.appendChild(row);
	}
	ui.log.scrollTop = ui.log.scrollHeight;
}

function drawSpectrum(values, centerHz, sampleRate) {
	const canvas = ui.spectrum;
	const width = canvas.width;
	const height = canvas.height;
	const ctx = spectrumCtx;
	ctx.fillStyle = '#050a0e';
	ctx.fillRect(0, 0, width, height);
	if (!values?.length) return;
	let min = Infinity;
	let max = -Infinity;
	for (const value of values) {
		if (value < min) min = value;
		if (value > max) max = value;
	}
	const lower = Math.max(-125, min);
	const upper = Math.max(lower + 10, max);
	ctx.beginPath();
	for (let x = 0; x < width; x += 1) {
		const index = Math.min(values.length - 1, Math.floor((x / width) * values.length));
		const y = height - ((values[index] - lower) / (upper - lower)) * (height - 20) - 10;
		if (x === 0) ctx.moveTo(x, y);
		else ctx.lineTo(x, y);
	}
	ctx.strokeStyle = '#22d3ee';
	ctx.lineWidth = 1;
	ctx.stroke();
	const startHz = centerHz - sampleRate / 2;
	const endHz = centerHz + sampleRate / 2;
	ui.spectrumMeta.textContent = `${(startHz / 1e6).toFixed(3)} – ${(endHz / 1e6).toFixed(3)} MHz`;
	lastSpectrum = values;
	drawWaterfall(values, lower, upper);
}

function drawWaterfall(values, lower, upper) {
	const canvas = ui.waterfall;
	const ctx = waterfallCtx;
	if (canvas.width !== values.length) canvas.width = values.length;
	ctx.drawImage(canvas, 0, 1);
	const row = ctx.createImageData(values.length, 1);
	for (let i = 0; i < values.length; i += 1) {
		const value = Math.max(0, Math.min(1, (values[i] - lower) / (upper - lower)));
		const index = i * 4;
		row.data[index] = Math.round(255 * Math.min(1, value * 1.8));
		row.data[index + 1] = Math.round(140 * value);
		row.data[index + 2] = Math.round(255 * (1 - value) * 0.7);
		row.data[index + 3] = 255;
	}
	ctx.putImageData(row, 0, 0);
}

function updateStart() {
	ui.start.disabled = !ready || !selectedFile || running;
	ui.stop.disabled = !running;
}

function start() {
	if (!selectedFile || running) return;
	showError('');
	ensureWorker();
	if (!ready) return;
	running = true;
	ui.start.disabled = true;
	ui.stop.disabled = false;
	setStatus('processing', 'arming');
	ui.progress.style.width = '0%';
	worker.postMessage({
		type: 'start',
		file: selectedFile,
		startSec: Number(ui.startSec.value) || 0,
		durationSec: Number(ui.durationSec.value) || 0
	});
}

function stopLocal(reason = 'idle') {
	running = false;
	updateStart();
	if (reason === 'fault') setStatus('fault', 'fault');
	else if (reason === 'idle') setStatus('idle');
}

function stop() {
	if (!running) return;
	worker?.postMessage({ type: 'cancel' });
	stopLocal('idle');
}

function loadFile(file) {
	selectedFile = file;
	audioInfo = null;
	ui.fileName.textContent = file.name;
	ui.fileMeta.textContent = `${(file.size / 1e9).toFixed(2)} GB · ready to process`;
	ui.device.textContent = file.name.toLowerCase().endsWith('.wav') ? 'WAV IQ' : 'IQ file';
	ui.fileName.title = file.name;
	worker?.postMessage({ type: 'cancel' });
	ensureWorker();
	updateStart();
}

function init() {
	ui.file.addEventListener('change', () => {
		const file = ui.file.files?.[0];
		if (file) loadFile(file);
	});
	ui.start.addEventListener('click', start);
	ui.stop.addEventListener('click', stop);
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
	window.parent.postMessage({ type: 'forge:ready' }, '*');
}

init();
