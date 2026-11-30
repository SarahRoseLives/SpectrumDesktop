const $ = (id) => document.getElementById(id);
const ui = {
	status: $('status'),
	pubkey: $('pubkey'),
	start: $('start'),
	stop: $('stop'),
	frequency: $('frequency'),
	sf: $('sf'),
	bw: $('bw'),
	cr: $('cr'),
	gain: $('gain'),
	atten: $('atten'),
	arm: $('arm'),
	name: $('name'),
	role: $('role'),
	error: $('error'),
	radioState: $('radio-state'),
	noise: $('noise'),
	captures: $('captures'),
	decoded: $('decoded'),
	txCount: $('tx-count'),
	channelKey: $('channel-key'),
	message: $('message'),
	send: $('send'),
	advert: $('advert'),
	messages: $('messages'),
	messageCount: $('message-count'),
	packets: $('packets'),
	packetCount: $('packet-count'),
	contacts: $('contacts'),
	contactCount: $('contact-count')
};

const worker = new Worker('./worker.js', { type: 'module' });
let workerReady = false;
let workerStarted = false;
let shellPort = null;
let settingsKey = 'meshcore-trx:settings:anonymous';
let settings = {
	seed: randomSeed(),
	frequency: 910.525,
	sf: 7,
	bw: 62500,
	cr: 8,
	gain: 35,
	atten: 10,
	name: 'MeshCoreTRX',
	role: 0,
	channelKey: ''
};
let armed = false;
let rxRequested = false;
let running = false;
let txInProgress = false;
let txWasRunning = false;
let txData = null;

function hex(bytes) {
	return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function randomSeed() {
	const seed = new Uint8Array(32);
	crypto.getRandomValues(seed);
	return hex(seed);
}

function loadSettings() {
	try {
		const raw = localStorage.getItem(settingsKey);
		if (raw) {
			const saved = JSON.parse(raw);
			if (saved && typeof saved === 'object') settings = { ...settings, ...saved };
		}
	} catch {
		// Use defaults when storage is unavailable.
	}
	if (typeof settings.seed !== 'string' || settings.seed.length !== 64) settings.seed = randomSeed();
	settings.frequency = Number(settings.frequency) || 910.525;
	settings.sf = Number(settings.sf) || 7;
	settings.bw = Number(settings.bw) || 62500;
	settings.cr = Number(settings.cr) || 8;
	settings.gain = Number(settings.gain) || 35;
	settings.atten = Number(settings.atten) || 10;
	ui.frequency.value = String(settings.frequency);
	ui.sf.value = String(settings.sf);
	ui.bw.value = String(settings.bw);
	ui.cr.value = String(settings.cr);
	ui.gain.value = String(settings.gain);
	ui.atten.value = String(settings.atten);
	ui.name.value = settings.name;
	ui.role.value = String(settings.role);
	ui.channelKey.value = settings.channelKey || '';
}

function saveSettings() {
	settings = {
		...settings,
		frequency: Number(ui.frequency.value) || 910.525,
		sf: Number(ui.sf.value) || 7,
		bw: Number(ui.bw.value) || 62500,
		cr: Number(ui.cr.value) || 8,
		gain: Number(ui.gain.value) || 35,
		atten: Number(ui.atten.value) || 10,
		name: ui.name.value.trim() || 'MeshCoreTRX',
		role: Number(ui.role.value) || 0,
		channelKey: ui.channelKey.value.trim()
	};
	try {
		localStorage.setItem(settingsKey, JSON.stringify(settings));
	} catch {
		// Settings remain session-local when storage is unavailable.
	}
}

function setError(message = '') {
	ui.error.textContent = message;
	ui.error.hidden = !message;
}

function setStatus(value, live = false) {
	ui.status.textContent = `[ ${value} ]`;
	const tone = value === 'transmitting' ? ' tx' : live ? ' live' : '';
	ui.status.className = `state mono${tone}`;
	ui.radioState.className = value === 'transmitting' ? 'tx' : '';
	ui.start.disabled = running || rxRequested;
	ui.stop.disabled = !running && !rxRequested;
	ui.radioState.textContent = value;
}

function postShell(message, transfer) {
	if (!shellPort) {
		setError('Device bridge is not ready.');
		return;
	}
	shellPort.postMessage(message, transfer);
}

function startReceiver() {
	if (!shellPort) return;
	if (typeof settings.seed !== 'string' || settings.seed.length !== 64) {
		settings.seed = randomSeed();
		saveSettings();
	}
	if (!workerReady) {
		rxRequested = true;
		setStatus('loading core');
		return;
	}
	if (!workerStarted) {
		worker.postMessage({
			type: 'start',
			config: {
				seed: settings.seed,
				name: settings.name,
				role: settings.role,
				sf: settings.sf,
				bw: settings.bw,
				cr: settings.cr,
				channelKey: settings.channelKey
			}
		});
		workerStarted = true;
	} else {
		worker.postMessage({ type: 'configure', sf: settings.sf, bw: settings.bw, cr: settings.cr });
	}
	rxRequested = true;
	setStatus('starting RX', true);
	postShell({
		type: 'forge:sdr:start',
		options: {
			kind: 'pluto',
			frequencyHz: Math.round(settings.frequency * 1e6),
			sampleRateHz: 3_840_000,
			gainDb: settings.gain,
			bandwidthHz: 200_000,
			blockBytes: 262144
		}
	});
}

function stopReceiver() {
	rxRequested = false;
	running = false;
	postShell({ type: 'forge:sdr:stop' });
	setStatus('idle');
}

function sendGroup() {
	if (!armed) {
		setError('Arm TX before sending.');
		return;
	}
	const text = ui.message.value.trim();
	if (!text) return;
	if (!workerStarted) {
		setError('Start the radio first.');
		return;
	}
	worker.postMessage({ type: 'send-group', text });
	ui.message.value = '';
}

function sendAdvert() {
	if (!armed) {
		setError('Arm TX before sending an advert.');
		return;
	}
	if (!workerStarted) {
		setError('Start the radio first.');
		return;
	}
	worker.postMessage({ type: 'advert' });
}

function transmit(data) {
	if (!shellPort) {
		setError('Device bridge is not ready.');
		return;
	}
	txData = data;
	txInProgress = true;
	txWasRunning = running || rxRequested;
	setStatus('transmitting', true);
	postShell({
		type: 'forge:sdr:tx:start',
		options: {
			kind: 'pluto',
			frequencyHz: Math.round(settings.frequency * 1e6),
			sampleRateHz: 3_840_000,
			attenuationDb: settings.atten,
			bandwidthHz: settings.bw
		}
	});
}

function renderMessages(messages = []) {
	ui.messageCount.textContent = `${messages.length} message${messages.length === 1 ? '' : 's'}`;
	if (!messages.length) {
		ui.messages.replaceChildren(Object.assign(document.createElement('p'), {
			className: 'empty',
			textContent: rxRequested ? 'Listening for MeshCore group traffic.' : 'Start RX to receive MeshCore group traffic.'
		}));
		return;
	}
	const fragment = document.createDocumentFragment();
	for (const message of messages.slice(-200)) {
		const row = document.createElement('article');
		row.className = `message${message.outgoing ? ' outgoing' : ''}`;
		const meta = document.createElement('span');
		meta.textContent = `${message.outgoing ? 'TX' : 'RX'} · ${message.channel || 'public'} · ${message.sender || 'unknown'}`;
		const text = document.createElement('p');
		text.textContent = message.text || '';
		row.append(meta, text);
		fragment.append(row);
	}
	ui.messages.replaceChildren(fragment);
	ui.messages.scrollTop = ui.messages.scrollHeight;
}

function renderPackets(packets = []) {
	ui.packetCount.textContent = String(packets.length);
	if (!packets.length) {
		ui.packets.replaceChildren(Object.assign(document.createElement('p'), { className: 'empty', textContent: 'No packets yet.' }));
		return;
	}
	const fragment = document.createDocumentFragment();
	for (const packet of packets.slice(-200)) {
		const row = document.createElement('div');
		row.className = 'packet';
		row.append(
			Object.assign(document.createElement('span'), { textContent: packet.type || 'packet' }),
			Object.assign(document.createElement('span'), { textContent: `${packet.route || ''} · ${packet.hops || 0} hops` })
		);
		fragment.append(row);
	}
	ui.packets.replaceChildren(fragment);
}

function renderContacts(contacts = []) {
	ui.contactCount.textContent = String(contacts.length);
	if (!contacts.length) {
		ui.contacts.replaceChildren(Object.assign(document.createElement('p'), { className: 'empty', textContent: 'No contacts yet.' }));
		return;
	}
	const fragment = document.createDocumentFragment();
	for (const contact of contacts.slice(0, 40)) {
		const row = document.createElement('div');
		row.className = 'packet';
		row.append(
			Object.assign(document.createElement('span'), { textContent: contact.name || 'unknown' }),
			Object.assign(document.createElement('span'), { textContent: contact.hasLocation ? 'located' : contact.pub || '' })
		);
		fragment.append(row);
	}
	ui.contacts.replaceChildren(fragment);
}

function renderState(state) {
	if (state.pub) ui.pubkey.textContent = `identity ${state.pub.slice(0, 12)}…`;
	renderMessages(state.messages);
	renderPackets(state.packets);
	renderContacts(state.contacts);
	const stats = state.stats || {};
	ui.noise.textContent = Number.isFinite(stats.noise) ? stats.noise.toExponential(2) : '--';
	ui.captures.textContent = String(stats.captures ?? 0);
	ui.decoded.textContent = String(stats.decoded ?? 0);
	ui.txCount.textContent = String(stats.tx ?? 0);
}

worker.onmessage = (event) => {
	const data = event.data ?? {};
	if (data.type === 'ready') {
		workerReady = true;
		if (rxRequested) startReceiver();
	} else if (data.type === 'started') {
		workerStarted = true;
	} else if (data.type === 'state') {
		renderState(data.state || {});
	} else if (data.type === 'tx' && data.data instanceof ArrayBuffer) {
		transmit(data.data);
	} else if (data.type === 'error') {
		setError(data.message || 'MeshCoreTRX error');
	}
};
worker.postMessage({ type: 'load' });

window.addEventListener('message', (event) => {
	const data = event.data ?? {};
	if (data.type === 'forge:init') {
		const userId = data.session?.id;
		if (typeof userId === 'string' && userId) settingsKey = `meshcore-trx:settings:${userId}`;
		loadSettings();
		return;
	}
	if (data.type === 'forge:port') {
		shellPort = event.ports[0] ?? null;
		if (!shellPort) return;
		shellPort.onmessage = (message) => {
			const payload = message.data ?? {};
			if (payload.type === 'forge:sdr:iq' && payload.data instanceof ArrayBuffer) {
				worker.postMessage({ type: 'iq', data: payload.data }, [payload.data]);
			} else if (payload.type === 'forge:sdr:started') {
				running = true;
				rxRequested = true;
				setStatus('receiving', true);
			} else if (payload.type === 'forge:sdr:stopped') {
				running = false;
				if (!txInProgress) setStatus('idle');
			} else if (payload.type === 'forge:sdr:tx:started') {
				if (txData) {
					postShell({ type: 'forge:sdr:tx:write', data: txData }, [txData]);
					txData = null;
				}
			} else if (payload.type === 'forge:sdr:tx:written') {
				postShell({ type: 'forge:sdr:tx:stop' });
			} else if (payload.type === 'forge:sdr:tx:stopped') {
				txInProgress = false;
				txData = null;
				worker.postMessage({ type: 'reset' });
				if (txWasRunning) {
					txWasRunning = false;
					setTimeout(() => startReceiver(), 120);
				} else {
					setStatus('idle');
				}
			} else if (payload.type === 'forge:sdr:error') {
				setError(payload.message || 'device error');
				txInProgress = false;
				txData = null;
				if (txWasRunning) {
					txWasRunning = false;
					setTimeout(() => startReceiver(), 120);
				} else if (!running) {
					setStatus('idle');
				}
			}
		};
	}
});

ui.arm.addEventListener('change', () => {
	armed = ui.arm.checked;
	if (!armed) setError('');
});
ui.start.addEventListener('click', () => startReceiver());
ui.stop.addEventListener('click', stopReceiver);
ui.send.addEventListener('click', sendGroup);
ui.message.addEventListener('keydown', (event) => {
	if (event.key === 'Enter') sendGroup();
});
ui.advert.addEventListener('click', sendAdvert);
for (const element of [ui.frequency, ui.sf, ui.bw, ui.cr, ui.gain, ui.atten, ui.name, ui.role, ui.channelKey]) {
	element.addEventListener('change', saveSettings);
}
ui.role.addEventListener('change', () => {
	if (workerStarted) worker.postMessage({ type: 'role', role: Number(ui.role.value) || 0 });
});
setStatus('idle');
window.parent.postMessage({ type: 'forge:ready' }, '*');
