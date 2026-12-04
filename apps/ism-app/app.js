/*
 * ISM 433.92 MHz receiver UI and shell bridge.
 * SpectrumDesktop original code. See decoder.js for the clean-room protocol work.
 */

import { createEventLog } from './event-log.js';

const $ = (id) => document.getElementById(id);
const ui = {
	status: $('status'),
	device: $('device'),
	frequency: $('frequency'),
	sampleRate: $('sample-rate'),
	ppm: $('ppm'),
	bias: $('bias'),
	start: $('start'),
	stop: $('stop'),
	reset: $('reset'),
	error: $('error'),
	statMessages: $('stat-messages'),
	statFrames: $('stat-frames'),
	statPulses: $('stat-pulses'),
	statPeak: $('stat-peak'),
	statNoise: $('stat-noise'),
	statThreshold: $('stat-threshold'),
	scope: $('scope'),
	scopeMeta: $('scope-meta'),
	messages: $('messages'),
	messageCount: $('message-count'),
	pulses: $('pulses'),
	pulseCount: $('pulse-count')
};

let port = null;
let worker = null;
let running = false;
let starting = false;
let sampleRate = 1_024_000;
let pulseHistory = [];
let messageCount = 0;
let eventLogWrite = false;
const eventLog = createEventLog({ onError: (message) => showError(message) });
let pulseTotal = 0;
const ctx = ui.scope.getContext('2d');

function send(type, payload = {}, transfer = []) {
	port?.postMessage({ type, ...payload }, transfer);
}

function showError(message) {
	ui.error.textContent = message;
	ui.error.hidden = !message;
}

function clearError() {
	showError('');
}

function setStatus(value, extra = '') {
	ui.status.textContent = value;
	ui.status.className = `state mono ${extra}`;
}

function frequencyHz() {
	return Math.round(Number(ui.frequency.value) * 1_000_000);
}

function formatUs(value) {
	if (value >= 1000) return `${(value / 1000).toFixed(2)} ms`;
	return `${Math.round(value)} µs`;
}

function drawScope() {
	const width = ui.scope.clientWidth || 1000;
	const height = ui.scope.clientHeight || 150;
	const ratio = window.devicePixelRatio || 1;
	if (ui.scope.width !== Math.floor(width * ratio) || ui.scope.height !== Math.floor(height * ratio)) {
		ui.scope.width = Math.floor(width * ratio);
		ui.scope.height = Math.floor(height * ratio);
	}
	ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
	ctx.fillStyle = '#05090d';
	ctx.fillRect(0, 0, width, height);
	ctx.strokeStyle = 'rgba(34,211,238,.08)';
	ctx.lineWidth = 1;
	for (let index = 1; index < 8; index += 1) {
		const x = (width * index) / 8;
		ctx.beginPath();
		ctx.moveTo(x, 0);
		ctx.lineTo(x, height);
		ctx.stroke();
	}
	if (!pulseHistory.length) {
		ctx.fillStyle = 'rgba(147,166,176,.45)';
		ctx.font = '10px ui-monospace, monospace';
		ctx.fillText('waiting for an OOK burst', 12, height / 2);
		return;
	}
	let total = pulseHistory.reduce((sum, pulse) => sum + pulse.us, 0);
	const span = Math.max(total, 1000);
	const scale = width / span;
	let x = 0;
	for (const pulse of pulseHistory) {
		const w = Math.max(1, pulse.us * scale);
		ctx.fillStyle = pulse.level === 1 ? 'rgba(251,191,36,.75)' : 'rgba(34,211,238,.16)';
		const h = pulse.level === 1 ? height * 0.64 : height * 0.24;
		ctx.fillRect(x, height - h - 8, w, h);
		x += w;
	}
	ctx.fillStyle = 'rgba(147,166,176,.55)';
	ctx.font = '9px ui-monospace, monospace';
	ctx.fillText(`${(span / 1000).toFixed(2)} ms`, 10, 14);
	ui.scopeMeta.textContent = `${pulseHistory.length} edges · ${(span / 1000).toFixed(2)} ms`;
}

function appendPulse(pulse) {
	pulseTotal += 1;
	pulseHistory.push(pulse);
	const total = pulseHistory.reduce((sum, item) => sum + item.us, 0);
	while (pulseHistory.length > 220 || total > 2_000_000) pulseHistory.shift();
	const row = document.createElement('div');
	row.className = pulse.level === 1 ? 'high' : 'low';
	row.textContent = `${pulse.level === 1 ? 'HIGH' : 'LOW '} ${formatUs(pulse.us)}`;
	ui.pulses.prepend(row);
	while (ui.pulses.childElementCount > 70) ui.pulses.lastElementChild?.remove();
	ui.pulseCount.textContent = `${pulseTotal} edges`;
	ui.pulses.scrollTop = 0;
	drawScope();
}

function renderMessages() {
	ui.messageCount.textContent = `${messageCount} messages`;
}

function addMessage(message) {
	messageCount += 1;
	renderMessages();
	const card = document.createElement('div');
	card.className = 'message';
	const head = document.createElement('div');
	head.className = 'message-head';
	const protocol = document.createElement('span');
	protocol.className = 'protocol';
	protocol.textContent = `[ ${message.protocol} ]`;
	const repeat = document.createElement('span');
	repeat.textContent = message.repeats > 1 ? `repeat ${message.repeats}` : 'new';
	head.append(protocol, repeat);
	const detail = document.createElement('div');
	detail.className = 'message-detail';
	const pairs =
		message.protocol === 'AlectoV1'
			? [
					['id', message.id, 'temp', `${message.temperature.toFixed(1)} °C`],
					['humidity', `${message.humidity} %`, 'flags', `0x${message.flags}`],
					['sync', formatUs(message.syncUs), 'unit', `${message.unitUs.toFixed(0)} µs`]
				]
			: [
					['address', message.address, 'button', message.button],
					['unit', `${message.unitUs.toFixed(1)} µs`, 'sync', formatUs(message.syncUs)]
				];
	for (const [labelA, valueA, labelB, valueB] of pairs) {
		const a = document.createElement('span');
		a.textContent = labelA;
		const b = document.createElement('strong');
		b.textContent = valueA;
		const c = document.createElement('span');
		c.textContent = labelB;
		const d = document.createElement('strong');
		d.textContent = valueB;
		detail.append(a, b, c, d);
	}
	const bits = document.createElement('div');
	bits.className = 'message-bits';
	bits.textContent = message.bits;
	card.append(head, detail, bits);
	ui.messages.prepend(card);
	eventLog.emit({
		eventType: 'ism.frame',
		level: 'info',
		frequencyHz: 433_920_000,
		channel: '433.920 MHz',
		protocol: message.protocol,
		summary: message.protocol === 'AlectoV1'
			? `${message.protocol} · ${message.temperature.toFixed(1)} °C · ${message.humidity} %`
			: `${message.protocol} · ${message.address}`,
		data: message
	});
	while (ui.messages.childElementCount > 60) ui.messages.lastElementChild?.remove();
}

function updateStats(stats) {
	ui.statMessages.textContent = String(stats.frames);
	ui.statFrames.textContent = String(stats.frames);
	ui.statPulses.textContent = String(stats.edges);
	ui.statPeak.textContent = Math.round(stats.peak).toString();
	ui.statNoise.textContent = Math.round(stats.noise).toString();
	ui.statThreshold.textContent = Math.round(stats.noise + (stats.peak - stats.noise) * 0.42).toString();
}

function startWorker() {
	worker?.terminate();
	pulseHistory = [];
	messageCount = 0;
	pulseTotal = 0;
	ui.messages.replaceChildren();
	ui.pulses.replaceChildren();
	ui.pulses.textContent = 'No pulses captured.';
	ui.pulseCount.textContent = '0 edges';
	renderMessages();
	drawScope();
	worker = new Worker('./ism-worker.js', { type: 'module' });
	worker.postMessage({ type: 'reset', sampleRate });
	worker.onmessage = (event) => {
		const message = event.data || {};
		if (message.type === 'pulse' && message.pulse) appendPulse(message.pulse);
		else if (message.type === 'message' && message.message) addMessage(message.message);
		else if (message.type === 'stats' && message.stats) updateStats(message.stats);
	};
	worker.onerror = (event) => {
		showError(event.message || 'ISM decoder worker failed');
		stop();
	};
}

function start() {
	if (!port || running || starting) return;
	const hz = frequencyHz();
	if (!Number.isFinite(hz) || hz < 1 || hz > 6_000_000_000) {
		showError('enter a valid receive frequency');
		return;
	}
	clearError();
	sampleRate = Number(ui.sampleRate.value);
	startWorker();
	starting = true;
	setStatus('arming');
	ui.start.disabled = true;
	ui.stop.disabled = false;
	send('forge:sdr:start', {
		options: {
			kind: 'rtl',
			frequencyHz: hz,
			sampleRateHz: sampleRate,
			ppm: Number(ui.ppm.value) || 0,
			autoGain: true,
			biasTee: ui.bias.checked,
			blockBytes: 8192
		}
	});
}

function stop(fromShell = false) {
	if (!running && !starting) return;
	if (!fromShell) send('forge:sdr:stop');
	running = false;
	starting = false;
	worker?.terminate();
	worker = null;
	setStatus('idle');
	ui.start.disabled = !port;
	ui.stop.disabled = true;
	ui.sampleRate.disabled = false;
}

function reset() {
	pulseHistory = [];
	messageCount = 0;
	pulseTotal = 0;
	ui.messages.replaceChildren();
	ui.messages.innerHTML = '<div class="empty mono">No decodable OOK frames yet. EV1527 remotes are the first supported protocol.</div>';
	ui.pulses.replaceChildren();
	ui.pulses.textContent = 'No pulses captured.';
	ui.pulseCount.textContent = '0 edges';
	renderMessages();
	worker?.postMessage({ type: 'reset', sampleRate });
	drawScope();
}

ui.start.addEventListener('click', start);
ui.stop.addEventListener('click', stop);
ui.reset.addEventListener('click', reset);
ui.frequency.addEventListener('change', () => {
	if (running) send('forge:sdr:tune', { frequencyHz: frequencyHz() });
});
ui.sampleRate.addEventListener('change', () => {
	sampleRate = Number(ui.sampleRate.value);
});
ui.bias.addEventListener('change', () => {
	if (running) send('forge:sdr:bias-tee', { enabled: ui.bias.checked });
});
window.addEventListener('resize', drawScope);
window.addEventListener('pagehide', () => {
	if (running || starting) send('forge:sdr:stop');
});
window.addEventListener('message', (event) => {
	const data = event.data || {};
	if (data.type === 'forge:init') {
		eventLogWrite = Boolean(data.features?.eventLogWrite);
		if (port) eventLog.attach(port, eventLogWrite);
		ui.device.textContent = data.session?.name ? `signed in · ${data.session.name}` : 'signed in';
		return;
	}
	if (data.type === 'forge:port') {
		port = event.ports[0] ?? null;
		if (!port) return;
		port.onmessage = (message) => {
			const payload = message.data || {};
			eventLog.handle(payload);
			if (payload.type === 'forge:sdr:iq' && payload.data instanceof ArrayBuffer) {
				worker?.postMessage({ type: 'iq', data: payload.data }, [payload.data]);
			} else if (payload.type === 'forge:sdr:started') {
				starting = false;
				running = true;
				ui.sampleRate.disabled = true;
				setStatus('receiving', 'running');
				ui.device.textContent = payload.info?.name
					? `${payload.info.name} · ${payload.info.serialNumber ?? 'ready'}`
					: 'RTL-SDR running';
				clearError();
			} else if (payload.type === 'forge:sdr:stopped') {
				if (running || starting) stop(true);
			} else if (payload.type === 'forge:sdr:bias-tee') {
				ui.bias.checked = Boolean(payload.enabled);
				if (payload.error) showError(payload.error);
			} else if (payload.type === 'forge:sdr:error') {
				showError(payload.message || 'RTL-SDR error');
				stop(true);
				setStatus('failed', 'failed');
			}
		};
		eventLog.attach(port, eventLogWrite);
		ui.start.disabled = false;
		drawScope();
		return;
	}
});
window.parent.postMessage({ type: 'forge:ready' }, '*');
renderMessages();
drawScope();
