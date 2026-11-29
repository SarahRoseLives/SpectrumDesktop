/*
 * ACARS multi-channel receiver UI and shell bridge.
 * SpectrumDesktop original code. The decoder is in acars.js.
 */

const $ = (id) => document.getElementById(id);
const ui = {
	status: $('status'),
	device: $('device'),
	channels: $('channels'),
	start: $('start'),
	stop: $('stop'),
	reset: $('reset'),
	bias: $('bias'),
	band: $('band'),
	error: $('error'),
	statMessages: $('stat-messages'),
	statFrames: $('stat-frames'),
	statSignal: $('stat-signal'),
	statChannels: $('stat-channels'),
	messages: $('messages'),
	messageCount: $('message-count'),
	channelList: $('channel-list'),
	channelCount: $('channel-count')
};

const DEFAULT_CHANNELS = [131.525, 131.725, 131.825];
const SAMPLE_RATE = 2_400_000;
let port = null;
let worker = null;
let running = false;
let starting = false;
let channels = [...DEFAULT_CHANNELS];
let centerMHz = 131.675;
let messageCount = 0;
let frameCount = 0;
const channelCounts = new Map();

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

function parseChannels() {
	const values = ui.channels.value
		.split(/[,\s]+/)
		.map((value) => Number(value))
		.filter((value) => Number.isFinite(value) && value > 1 && value < 6000);
	const unique = [...new Set(values.map((value) => value.toFixed(3)))].map(Number);
	if (unique.length < 1 || unique.length > 8) {
		throw new Error('enter 1 to 8 channels');
	}
	const min = Math.min(...unique);
	const max = Math.max(...unique);
	if (max - min > 2) throw new Error('channels must fit within a 2 MHz bandpass');
	return { list: unique, center: (min + max) / 2 };
}

function renderChannels() {
	ui.channelList.replaceChildren(
		...channels.map((mhz) => {
			const row = document.createElement('div');
			row.className = 'channel';
			const name = document.createElement('strong');
			name.textContent = `${mhz.toFixed(3)} MHz`;
			const count = document.createElement('span');
			count.className = 'count';
			const value = channelCounts.get(mhz.toFixed(3)) ?? 0;
			count.textContent = `${value} frames`;
			if (value > 0) row.classList.add('active');
			row.append(name, count);
			return row;
		})
	);
	ui.channelCount.textContent = `${channels.length} channels`;
	ui.statChannels.textContent = String(channels.length);
}

function updateCodeInfo() {
	try {
		const parsed = parseChannels();
		ui.band.textContent = `center ${parsed.center.toFixed(3)} MHz · ${(SAMPLE_RATE / 1e6).toFixed(1)} MS/s`;
		ui.start.disabled = !port || running || starting;
		return parsed;
	} catch (error) {
		ui.band.textContent = error instanceof Error ? error.message : 'invalid channels';
		ui.start.disabled = true;
		return null;
	}
}

function showEmpty() {
	ui.messages.replaceChildren();
	const empty = document.createElement('div');
	empty.className = 'empty mono';
	empty.textContent = 'No ACARS frames yet. Start the receiver and tune an active channel.';
	ui.messages.append(empty);
}

function addMessage(message) {
	ui.messages.querySelector('.empty')?.remove();
	messageCount += 1;
	frameCount += 1;
	const key = Number(message.channel).toFixed(3);
	channelCounts.set(key, (channelCounts.get(key) ?? 0) + 1);
	ui.statMessages.textContent = String(messageCount);
	ui.statFrames.textContent = String(frameCount);
	ui.statSignal.textContent = `${Number(message.channel).toFixed(3)} MHz`;
	ui.messageCount.textContent = `${messageCount} messages`;
	renderChannels();

	const card = document.createElement('div');
	card.className = 'message';
	const head = document.createElement('div');
	head.className = 'message-head';
	const mode = document.createElement('span');
	mode.className = 'mode';
	mode.textContent = `[ ${message.mode || 'ACARS'} · ${message.label || '—'} ]`;
	const time = document.createElement('span');
	time.textContent = new Date().toLocaleTimeString();
	head.append(mode, time);
	const meta = document.createElement('div');
	meta.className = 'message-meta';
	const cells = [
		['channel', `${Number(message.channel).toFixed(3)} MHz`],
		['tail', message.address || '—'],
		['ack', message.ack || '—'],
		['block', message.block || '—'],
		['crc', message.crc || '—'],
		['mode', message.mode || '—']
	];
	for (const [label, value] of cells) {
		const keyEl = document.createElement('span');
		keyEl.textContent = label;
		const valueEl = document.createElement('strong');
		valueEl.textContent = value;
		meta.append(keyEl, valueEl);
	}
	const text = document.createElement('div');
	text.className = 'message-text';
	text.textContent = message.text || '(no text)';
	const raw = document.createElement('div');
	raw.className = 'message-raw';
	raw.textContent = message.raw || '';
	card.append(head, meta, text, raw);
	ui.messages.prepend(card);
	while (ui.messages.childElementCount > 80) ui.messages.lastElementChild?.remove();
}

function startWorker() {
	worker?.terminate();
	messageCount = 0;
	frameCount = 0;
	channelCounts.clear();
	showEmpty();
	ui.statMessages.textContent = '0';
	ui.statFrames.textContent = '0';
	ui.statSignal.textContent = '—';
	ui.messageCount.textContent = '0 messages';
	renderChannels();
	worker = new Worker('./acars-worker.js', { type: 'module' });
	worker.postMessage({ type: 'init', channels });
	worker.onmessage = (event) => {
		const message = event.data || {};
		if (message.type === 'message' && message.message) addMessage(message.message);
	};
	worker.onerror = (event) => {
		showError(event.message || 'ACARS decoder worker failed');
		stop();
	};
}

function start() {
	if (!port || running || starting) return;
	let parsed;
	try {
		parsed = parseChannels();
	} catch (error) {
		showError(error instanceof Error ? error.message : 'invalid channels');
		return;
	}
	clearError();
	channels = parsed.list;
	centerMHz = parsed.center;
	startWorker();
	starting = true;
	setStatus('arming');
	ui.start.disabled = true;
	ui.stop.disabled = false;
	ui.channels.disabled = true;
	send('forge:sdr:start', {
		options: {
			kind: 'rtl',
			frequencyHz: Math.round(centerMHz * 1_000_000),
			sampleRateHz: SAMPLE_RATE,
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
	ui.channels.disabled = false;
}

function reset() {
	messageCount = 0;
	frameCount = 0;
	channelCounts.clear();
	ui.statMessages.textContent = '0';
	ui.statFrames.textContent = '0';
	ui.statSignal.textContent = '—';
	ui.messageCount.textContent = '0 messages';
	showEmpty();
	renderChannels();
}

ui.start.addEventListener('click', start);
ui.stop.addEventListener('click', () => stop(false));
ui.reset.addEventListener('click', reset);
ui.channels.addEventListener('input', updateCodeInfo);
ui.bias.addEventListener('change', () => {
	if (running) send('forge:sdr:bias-tee', { enabled: ui.bias.checked });
});
window.addEventListener('pagehide', () => {
	if (running || starting) send('forge:sdr:stop');
});
window.addEventListener('message', (event) => {
	const data = event.data || {};
	if (data.type === 'forge:init') {
		ui.device.textContent = data.session?.name ? `signed in · ${data.session.name}` : 'signed in';
		return;
	}
	if (data.type === 'forge:port') {
		port = event.ports[0] ?? null;
		if (!port) return;
		port.onmessage = (message) => {
			const payload = message.data || {};
			if (payload.type === 'forge:sdr:iq' && payload.data instanceof ArrayBuffer) {
				worker?.postMessage({ type: 'iq', data: payload.data }, [payload.data]);
			} else if (payload.type === 'forge:sdr:started') {
				starting = false;
				running = true;
				setStatus('receiving', 'running');
				ui.device.textContent = payload.info?.name
					? `${payload.info.name} · ${payload.info.serialNumber ?? 'ready'}`
					: `RTL-SDR · ${channels.length} channels`;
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
		updateCodeInfo();
		return;
	}
});
channels = [...DEFAULT_CHANNELS];
ui.channels.value = channels.map((value) => value.toFixed(3)).join(', ');
window.parent.postMessage({ type: 'forge:ready' }, '*');
renderChannels();
updateCodeInfo();
