import {
	KissDecoder,
	addressControlType,
	decodeAx25Info,
	encodeAx25Frame,
	encodeAx25UiFrame,
	encodeIFrameControl,
	encodeKissFrame,
	encodeSFrameControl,
	encodeUFrameControl,
	formatAddress,
	formatAx25Path,
	kissTypeName,
	parseAx25,
	parseAddress,
	toHex
} from './kiss.js';
import { createEventLog } from './event-log.js';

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
	modeUi: $('kiss-mode-ui'),
	modeSession: $('kiss-mode-session'),
	modeLabel: $('kiss-mode-label'),
	uiCompose: $('kiss-ui-compose'),
	sessionCompose: $('kiss-session-compose'),
	source: $('kiss-source'),
	destination: $('kiss-destination'),
	path: $('kiss-path'),
	port: $('kiss-port'),
	payload: $('kiss-payload'),
	send: $('kiss-send'),
	sessionSource: $('kiss-session-source'),
	sessionDestination: $('kiss-session-destination'),
	sessionPath: $('kiss-session-path'),
	sessionPort: $('kiss-session-port'),
	sessionConnect: $('kiss-session-connect'),
	sessionDisconnect: $('kiss-session-disconnect'),
	sessionState: $('kiss-session-state'),
	sessionInput: $('kiss-session-input'),
	sessionSend: $('kiss-session-send'),
	log: $('kiss-log'),
	count: $('kiss-count'),
	clear: $('kiss-clear'),
	export: $('kiss-export')
};

let port = null;
let eventLogWrite = false;
const eventLog = createEventLog({ onError: (message) => setError(message) });
let bridgeReady = false;
let connected = false;
let transport = 'serial';
let logs = [];
let logId = 0;
let composeMode = 'ui';
const decoder = new KissDecoder(onKissFrame);

const session = {
	state: 'idle',
	local: '',
	remote: '',
	path: [],
	port: 0,
	vs: 0,
	vr: 0,
	queue: [],
	unacked: null,
	timer: null,
	retries: 0
};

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

function refreshSessionControls() {
	ui.sessionConnect.disabled = !connected || session.state !== 'idle';
	ui.sessionDisconnect.disabled = session.state === 'idle';
	ui.sessionSend.disabled = !connected || session.state !== 'connected';
}

function setStatus(value) {
	ui.status.textContent = `[${value}]`;
	ui.status.className = `state mono ${value}`;
	ui.connect.disabled = value === 'connecting';
	ui.disconnect.disabled = !connected;
	ui.send.disabled = !connected;
	refreshSessionControls();
}

function setSessionState(value) {
	session.state = value;
	ui.sessionState.textContent = `[${value}]`;
	ui.sessionState.className = `session-state ${value}`;
	refreshSessionControls();
}

function chooseTransport(next) {
	transport = next;
	ui.serial.classList.toggle('selected', next === 'serial');
	ui.bluetooth.classList.toggle('selected', next === 'bluetooth');
	ui.bleOptions.hidden = next !== 'bluetooth';
}

function chooseMode(next) {
	composeMode = next;
	ui.modeUi.classList.toggle('selected', next === 'ui');
	ui.modeSession.classList.toggle('selected', next === 'session');
	ui.uiCompose.hidden = next !== 'ui';
	ui.sessionCompose.hidden = next !== 'session';
	ui.modeLabel.textContent = next === 'ui' ? 'AX.25 UI frame' : 'AX.25 connected session';
}

function onKissFrame(frame) {
	if (frame.command !== 0) {
		append('kiss', `KISS ${kissTypeName(frame.command)} port ${frame.port} len=${frame.data.length}`, toHex(frame.data));
		return;
	}
	const ax25 = parseAx25(frame.data);
	if (!ax25) {
		append('rx', `KISS data / port ${frame.port} / ${frame.data.length} bytes`, toHex(frame.data));
		eventLog.emit({
			eventType: 'kiss.rx',
			level: 'info',
			protocol: 'AX.25/KISS',
			channel: `port ${frame.port}`,
			summary: `${frame.data.length} byte KISS data frame`,
			raw: toHex(frame.data)
		});
		return;
	}
	const type = addressControlType(ax25.control);
	const route = `${formatAddress(ax25.source)} → ${formatAddress(ax25.destination)}`;
	const via = formatAx25Path(ax25);
	const info = decodeAx25Info(ax25);
	eventLog.emit({
		eventType: 'kiss.rx',
		level: 'info',
		protocol: 'AX.25/KISS',
		channel: `port ${frame.port}`,
		summary: `${type} ${route}${info ? `: ${info}` : ''}`.slice(0, 500),
		data: { type, route, via, info },
		raw: toHex(frame.data)
	});
	if (type === 'UI') {
		append('rx', `${route}${via ? ` via ${via}` : ''}${info ? `: ${info}` : ''}`, toHex(frame.data));
		return;
	}
	handleSessionFrame(ax25, frame.port, type);
}

function sendAx25Packet(frame) {
	if (!port) throw new Error('The shell bridge is not ready.');
	const packet = encodeKissFrame((session.port & 15) << 4, frame);
	const buffer = packet.buffer.slice(packet.byteOffset, packet.byteOffset + packet.byteLength);
	port.postMessage({ type: 'forge:tnc:write', data: buffer }, [buffer]);
}

function sessionFrame(control, info) {
	return encodeAx25Frame({
		source: session.local,
		destination: session.remote,
		path: session.path,
		control,
		info
	});
}

function sendSessionU(type, poll = false) {
	const frame = sessionFrame(encodeUFrameControl(type, poll));
	sendAx25Packet(frame);
	append('tx', `[session] ${type} ${session.remote}`, toHex(frame));
}

function sendSessionS(type, poll = false) {
	const control = encodeSFrameControl(type, session.vr, poll);
	sendAx25Packet(sessionFrame(control));
	append('tx', `[session] ${type} nr=${session.vr}`, toHex(sessionFrame(control)));
}

function clearSessionTimer() {
	if (session.timer !== null) {
		clearTimeout(session.timer);
		session.timer = null;
	}
}

function startSessionTimer(callback) {
	clearSessionTimer();
	session.timer = setTimeout(callback, 10_000);
}

function readSessionIdentity() {
	const local = ui.sessionSource.value.trim();
	const remote = ui.sessionDestination.value.trim();
	if (!local) throw new Error('enter a local callsign');
	if (!remote) throw new Error('enter a remote callsign');
	parseAddress(local);
	parseAddress(remote);
	const path = ui.sessionPath.value.split(',').map((item) => item.trim()).filter(Boolean);
	path.forEach(parseAddress);
	session.local = local;
	session.remote = remote;
	session.path = path;
	session.port = Math.max(0, Math.min(15, Number(ui.sessionPort.value) || 0));
}

function resetSession(reason = '') {
	clearSessionTimer();
	session.queue = [];
	session.unacked = null;
	session.vs = 0;
	session.vr = 0;
	session.retries = 0;
	setSessionState('idle');
	if (reason) append('system', reason);
}

function failSession(message) {
	resetSession();
	setError(message);
	append('system', message);
}

function connectSession() {
	if (!connected) {
		setError('Connect the TNC first.');
		return;
	}
	if (session.state !== 'idle') return;
	setError('');
	try {
		readSessionIdentity();
	} catch (error) {
		setError(setErrorMessage(error));
		return;
	}
	session.vs = 0;
	session.vr = 0;
	session.retries = 0;
	session.queue = [];
	session.unacked = null;
	setSessionState('connecting');
	append('system', `session connecting to ${session.remote}`);
	sendSessionU('SABM', true);
	startSessionTimer(retryConnect);
}

function retryConnect() {
	if (session.state !== 'connecting') return;
	session.retries += 1;
	if (session.retries > 3) {
		failSession(`session to ${session.remote} timed out`);
		return;
	}
	append('system', `retrying SABM (${session.retries}/3)`);
	sendSessionU('SABM', true);
	startSessionTimer(retryConnect);
}

function disconnectSession() {
	if (session.state === 'idle') return;
	clearSessionTimer();
	setSessionState('disconnecting');
	append('system', `disconnecting from ${session.remote}`);
	sendSessionU('DISC', true);
	startSessionTimer(retryDisconnect);
}

function retryDisconnect() {
	if (session.state !== 'disconnecting') return;
	session.retries += 1;
	if (session.retries > 3) {
		resetSession(`disconnected from ${session.remote} after timeout`);
		return;
	}
	sendSessionU('DISC', true);
	startSessionTimer(retryDisconnect);
}

function handleSessionFrame(ax25, framePort, type) {
	const receivedRemote = formatAddress(ax25.source);
	const receivedLocal = formatAddress(ax25.destination);
	append('rx', `[session] ${type} ${receivedRemote} → ${receivedLocal}`, toHex(new Uint8Array([ax25.control])));
	if (type === 'SABM' || type === 'SABME') {
		if (session.state === 'idle' || session.state === 'connecting') {
			session.local = receivedLocal;
			session.remote = receivedRemote;
			session.path = ax25.path.map(formatAddress);
			session.port = framePort;
			ui.sessionSource.value = session.local;
			ui.sessionDestination.value = session.remote;
			ui.sessionPath.value = session.path.join(',');
			ui.sessionPort.value = String(session.port);
			session.vs = 0;
			session.vr = 0;
			setSessionState('connected');
			sendSessionU('UA', true);
			append('system', `session connected from ${session.remote}`);
		} else {
			sendSessionU('DM', true);
		}
		return;
	}
	if (type === 'UA') {
		if (session.state === 'connecting') {
			clearSessionTimer();
			session.retries = 0;
			setSessionState('connected');
			append('system', `session connected to ${session.remote}`);
		} else if (session.state === 'disconnecting') {
			resetSession(`disconnected from ${session.remote}`);
		}
		return;
	}
	if (type === 'DISC') {
		sendSessionU('UA', true);
		resetSession(`remote ${receivedRemote} disconnected the session`);
		return;
	}
	if (type === 'DM') {
		failSession(`session with ${receivedRemote} refused or disconnected`);
		return;
	}
	if (type === 'I') {
		if (session.state !== 'connected') {
			append('system', `ignored I frame while session is ${session.state}`);
			return;
		}
		const ns = (ax25.control >> 1) & 7;
		const nr = (ax25.control >> 5) & 7;
		ackOutgoing(nr);
		if (ns === session.vr) {
			const text = decodeAx25Info(ax25);
			append('rx', `[session] ${receivedRemote}: ${text}`, toHex(ax25.info));
			session.vr = (session.vr + 1) % 8;
			sendSessionS('RR');
		} else {
			append('system', `out-of-order I frame ns=${ns}, expected ${session.vr}`);
			sendSessionS('RR');
		}
		return;
	}
	if (type === 'RR' || type === 'RNR' || type === 'REJ') {
		const nr = (ax25.control >> 5) & 7;
		ackOutgoing(nr);
		if (type === 'REJ' && session.unacked) {
			sendAx25Packet(session.unacked.frame);
			startSessionTimer(retryI);
		}
		return;
	}
	append('system', `unhandled session frame: ${type}`);
}

function ackOutgoing(nr) {
	if (!session.unacked) return;
	if (nr !== (session.unacked.ns + 1) % 8) return;
	clearSessionTimer();
	session.unacked = null;
	session.retries = 0;
	sendQueued();
}

function sendQueued() {
	if (session.state !== 'connected' || session.unacked || session.queue.length === 0) return;
	const info = session.queue.shift();
	const ns = session.vs;
	const control = encodeIFrameControl(ns, session.vr);
	const frame = sessionFrame(control, info);
	session.unacked = { ns, frame };
	session.vs = (session.vs + 1) % 8;
	sendAx25Packet(frame);
	append('tx', `[session] I ${session.remote}: ${decodeBytes(info)}`, toHex(frame));
	startSessionTimer(retryI);
}

function retryI() {
	if (!session.unacked || session.state !== 'connected') return;
	session.retries += 1;
	if (session.retries > 3) {
		failSession(`session to ${session.remote} timed out`);
		return;
	}
	append('system', `retrying I frame (${session.retries}/3)`);
	sendAx25Packet(session.unacked.frame);
	startSessionTimer(retryI);
}

function sendSessionText() {
	if (session.state !== 'connected' || !connected) {
		setError('Connect an AX.25 session first.');
		return;
	}
	setError('');
	const bytes = new TextEncoder().encode(ui.sessionInput.value);
	if (!bytes.length) return;
	for (let offset = 0; offset < bytes.length; offset += 200) {
		session.queue.push(bytes.slice(offset, offset + 200));
	}
	ui.sessionInput.value = '';
	sendQueued();
}

function decodeBytes(bytes) {
	return new TextDecoder().decode(bytes);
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
	resetSession();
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
ui.sessionConnect.addEventListener('click', connectSession);
ui.sessionDisconnect.addEventListener('click', disconnectSession);
ui.sessionSend.addEventListener('click', sendSessionText);
ui.modeUi.addEventListener('click', () => chooseMode('ui'));
ui.modeSession.addEventListener('click', () => chooseMode('session'));
ui.clear.addEventListener('click', () => {
	logs = [];
	renderLog();
});
ui.export.addEventListener('click', exportLog);

window.addEventListener('message', (event) => {
	const data = event.data;
	if (data?.type === 'forge:init') {
		bridgeReady = true;
		eventLogWrite = Boolean(data.features?.eventLogWrite);
		if (port) eventLog.attach(port, eventLogWrite);
		append('system', `KissConsole ${data.app?.version ?? ''} mounted`);
	} else if (data?.type === 'forge:port') {
		port = event.ports[0] ?? null;
		if (!port) return;
		port.onmessage = (message) => {
			const payload = message.data;
			eventLog.handle(payload);
			if (payload?.type === 'forge:tnc:opened') {
				connected = true;
				setStatus('connected');
				setError('');
				append('system', `connected: ${payload.info?.name ?? 'TNC'} / ${payload.info?.detail ?? ''}`);
			} else if (payload?.type === 'forge:tnc:data' && payload.data instanceof ArrayBuffer) {
				decoder.push(new Uint8Array(payload.data));
			} else if (payload?.type === 'forge:tnc:error') {
				connected = false;
				resetSession();
				setStatus('error');
				setError(payload.message ?? 'TNC error');
				append('system', `TNC error: ${payload.message ?? 'unknown'}`);
			} else if (payload?.type === 'forge:tnc:closed') {
				connected = false;
				resetSession();
				setStatus('error');
				setError(payload.message ?? 'TNC disconnected');
				append('system', payload.message ?? 'TNC disconnected');
			} else if (payload?.type === 'forge:tnc:stopped') {
				connected = false;
				resetSession();
				setStatus('idle');
			}
		};
		eventLog.attach(port, eventLogWrite);
		bridgeReady = true;
		append('system', 'device bridge ready');
	}
});

chooseMode('ui');
setSessionState('idle');
setStatus('idle');
window.parent.postMessage({ type: 'forge:ready' }, '*');
