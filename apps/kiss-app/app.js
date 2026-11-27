import {
	KissDecoder,
	decodeAx25Info,
	encodeAx25UiFrame,
	encodeKissFrame,
	formatAddress,
	formatAx25Path,
	kissTypeName,
	parseAx25,
	parseAddress,
	toHex
} from './kiss.js';

const $ = (id) => document.getElementById(id);
const ui = {
	status: $('kiss-status'),
	serial: $('transport-serial'),
	bluetooth: $('transport-bluetooth'),
	bleOptions: $('ble-options'),
	baud: $('baud'),
	dataBits: $('data-bits'),
	stopBits: $('stop-bits'),
	parity: $('parity'),
	flow: $('flow'),
	service: $('service-uuid'),
	tx: $('tx-uuid'),
	rx: $('rx-uuid'),
	connect: $('kiss-connect'),
	disconnect: $('kiss-disconnect'),
	error: $('kiss-error'),
	source: $('kiss-source'),
	destination: $('kiss-destination'),
	path: $('kiss-path'),
	port: $('kiss-port'),
	payload: $('kiss-payload'),
	send: $('kiss-send'),
	log: $('kiss-log'),
	count: $('kiss-count'),
	clear: $('kiss-clear'),
	export: $('kiss-export')
};

let port = null;
let bridgeReady = false;
let connected = false;
let transport = 'serial';
let logs = [];
let logId = 0;
const decoder = new KissDecoder(onKissFrame);
ui.baud.value = '9600';

function append(direction, text, detail = '') {
	logs = [...logs.slice(-499), { id: ++logId, time: new Date().toLocaleTimeString(undefined, { hour12: false }), direction, text, detail }];
	renderLog();
}

function renderLog() {
	ui.count.textContent = `${logs.length} lines`;
	if (!logs.length) {
		ui.log.replaceChildren(Object.assign(document.createElement('p'), { className: 'empty', textContent: 'connect a TNC to receive AX.25 frames' }));
		return;
	}
	const fragment = document.createDocumentFragment();
	for (const entry of logs) {
		const row = document.createElement('div');
		row.className = `entry ${entry.direction}`;
		row.title = entry.detail;
		row.append(
			Object.assign(document.createElement('span'), { className: 'time', textContent: entry.time }),
			Object.assign(document.createElement('strong'), { textContent: entry.direction }),
			Object.assign(document.createElement('span'), { className: 'text', textContent: entry.text })
		);
		fragment.append(row);
	}
	ui.log.replaceChildren(fragment);
	ui.log.scrollTop = ui.log.scrollHeight;
}

function setError(message = '') {
	ui.error.textContent = message;
	ui.error.hidden = !message;
}

function setStatus(value) {
	ui.status.textContent = `[${value}]`;
	ui.status.className = `state mono ${value}`;
	ui.connect.disabled = value === 'connecting';
	ui.disconnect.disabled = !connected;
	ui.send.disabled = !connected;
}

function chooseTransport(next) {
	transport = next;
	ui.serial.classList.toggle('selected', next === 'serial');
	ui.bluetooth.classList.toggle('selected', next === 'bluetooth');
	ui.bleOptions.hidden = next !== 'bluetooth';
}

function onKissFrame(frame) {
	if (frame.command !== 0) {
		append('kiss', `KISS ${kissTypeName(frame.command)} port ${frame.port} len=${frame.data.length}`, toHex(frame.data));
		return;
	}
	const ax25 = parseAx25(frame.data);
	if (!ax25) {
		append('rx', `KISS data / port ${frame.port} / ${frame.data.length} bytes`, toHex(frame.data));
		return;
	}
	const route = `${formatAddress(ax25.source)} → ${formatAddress(ax25.destination)}`;
	const via = formatAx25Path(ax25);
	const info = decodeAx25Info(ax25);
	append('rx', `${route}${via ? ` via ${via}` : ''}${info ? `: ${info}` : ''}`, toHex(frame.data));
}

function connect() {
	if (!port) {
		setError('The shell bridge is not ready.');
		return;
	}
	setError('');
	setStatus('connecting');
	const options =
		transport === 'serial'
			? {
					transport,
					baudRate: Number(ui.baud.value),
					dataBits: Number(ui.dataBits.value),
					stopBits: Number(ui.stopBits.value),
					parity: ui.parity.value,
					flowControl: ui.flow.value
				}
			: {
					transport,
					serviceUuid: ui.service.value.trim(),
					txUuid: ui.tx.value.trim(),
					rxUuid: ui.rx.value.trim()
				};
	port.postMessage({ type: 'forge:tnc:start', options });
}

function disconnect() {
	port?.postMessage({ type: 'forge:tnc:stop' });
	connected = false;
	setStatus('idle');
}

function send() {
	if (!port || !connected) return;
	setError('');
	try {
		const frame = encodeAx25UiFrame({
			source: ui.source.value,
			destination: ui.destination.value,
			path: ui.path.value.split(',').map((item) => item.trim()).filter(Boolean),
			info: ui.payload.value
		});
		const command = (Number(ui.port.value) & 0x0f) << 4;
		const packet = encodeKissFrame(command, frame);
		const buffer = packet.buffer.slice(packet.byteOffset, packet.byteOffset + packet.byteLength);
		port.postMessage({ type: 'forge:tnc:write', data: buffer }, [buffer]);
		append(
			'tx',
			`${formatAddress(parseAddress(ui.source.value))} → ${formatAddress(parseAddress(ui.destination.value))}: ${ui.payload.value}`,
			toHex(frame)
		);
	} catch (error) {
		setError(error instanceof Error ? error.message : String(error));
		append('system', `send failed: ${setErrorMessage(error)}`);
	}
}

function setErrorMessage(error) {
	return error instanceof Error ? error.message : String(error);
}

function exportLog() {
	const body = logs.map((entry) => `${entry.time} ${entry.direction.toUpperCase()} ${entry.text}${entry.detail ? ` [${entry.detail}]` : ''}`).join('\n');
	const blob = new Blob([`${body}\n`], { type: 'text/plain' });
	const link = document.createElement('a');
	link.href = URL.createObjectURL(blob);
	link.download = `kiss-console-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

ui.serial.addEventListener('click', () => chooseTransport('serial'));
ui.bluetooth.addEventListener('click', () => chooseTransport('bluetooth'));
ui.connect.addEventListener('click', connect);
ui.disconnect.addEventListener('click', disconnect);
ui.send.addEventListener('click', send);
ui.clear.addEventListener('click', () => {
	logs = [];
	renderLog();
});
ui.export.addEventListener('click', exportLog);

window.addEventListener('message', (event) => {
	const data = event.data;
	if (data?.type === 'forge:init') {
		bridgeReady = true;
		append('system', `KissConsole ${data.app?.version ?? ''} mounted`);
	} else if (data?.type === 'forge:port') {
		port = event.ports[0] ?? null;
		if (!port) return;
		port.onmessage = (message) => {
			const payload = message.data;
			if (payload?.type === 'forge:tnc:opened') {
				connected = true;
				setStatus('connected');
				setError('');
				append('system', `connected: ${payload.info?.name ?? 'TNC'} / ${payload.info?.detail ?? ''}`);
			} else if (payload?.type === 'forge:tnc:data' && payload.data instanceof ArrayBuffer) {
				decoder.push(new Uint8Array(payload.data));
			} else if (payload?.type === 'forge:tnc:error') {
				connected = false;
				setStatus('error');
				setError(payload.message ?? 'TNC error');
				append('system', `TNC error: ${payload.message ?? 'unknown'}`);
			} else if (payload?.type === 'forge:tnc:closed') {
				connected = false;
				setStatus('error');
				setError(payload.message ?? 'TNC disconnected');
				append('system', payload.message ?? 'TNC disconnected');
			} else if (payload?.type === 'forge:tnc:stopped') {
				connected = false;
				setStatus('idle');
			}
		};
		bridgeReady = true;
		append('system', 'device bridge ready');
	}
});

setStatus('idle');
window.parent.postMessage({ type: 'forge:ready' }, '*');
