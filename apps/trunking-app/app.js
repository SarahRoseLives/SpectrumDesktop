const $ = (id) => document.getElementById(id);
const ui = {
	start: $('start'), stop: $('stop'), control: $('control'), gain: $('gain'), bias: $('bias'),
	audio: $('audio'), volume: $('volume'), audioGain: $('audio-gain'), audioGainLabel: $('audio-gain-label'), mode: $('mode'), status: $('status'), notice: $('notice'),
	error: $('error'), controlOut: $('control-out'), nac: $('nac'), wacn: $('wacn'), sysid: $('sysid'),
	site: $('site'), blocks: $('blocks'), grants: $('grants'), frames: $('frames'),
	audioState: $('audio-state'), grantList: $('grants-list'), grantCount: $('grant-count'),
	log: $('log'), logCount: $('log-count')
};

let port = null;
let worker = null;
let running = false;
let mode = 'control';
let controlHz = 771181250;
let voiceHz = 0;
let lastGrantAt = 0;
let lastVoiceAt = 0;
let pendingGrant = null;
let voiceTimer = 0;
let version = '0.1.0';
let logs = [];
let grantRows = [];
let stats = {};

const audioRing = new Float32Array(32768);
let audio = null;
let audioNode = null;
let audioRead = 0;
let audioWrite = 0;
let audioPrimed = false;
let lastAudioSample = 0;
let audioVolume = 0.8;
let audioGain = 4;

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

function setStatus(value) {
	ui.status.textContent = `[${value}]`;
	ui.status.className = `state mono ${value}`;
}

function setMode(value) {
	mode = value;
	ui.mode.textContent = `[ ${value} ]`;
	ui.mode.className = `mode mono ${value}`;
}

function setRunning(value) {
	running = value;
	ui.start.disabled = value || !port || !worker;
	ui.stop.disabled = !value;
	ui.control.disabled = value;
	ui.gain.disabled = value;
	ui.bias.disabled = value;
}

function formatMHz(hz) {
	return hz ? `${(hz / 1e6).toFixed(5)} MHz` : '—';
}

function formatHex(value, digits = 3) {
	return value ? `0x${value.toString(16).toUpperCase().padStart(digits, '0')}` : '—';
}

function unlockAudio() {
	if (!audio) {
		audio = new AudioContext({ sampleRate: 8000 });
		audio.onstatechange = () => {
			ui.audioState.textContent = audio?.state ?? 'off';
		};
		ui.audioState.textContent = audio.state;
		audioNode = audio.createScriptProcessor(1024, 0, 1);
		audioNode.onaudioprocess = (event) => {
			const out = event.outputBuffer.getChannelData(0);
			if (audioWrite - audioRead >= 1600) audioPrimed = true;
			for (let i = 0; i < out.length; i += 1) {
				if (audioPrimed && audioRead < audioWrite) {
					lastAudioSample = audioRing[audioRead & (audioRing.length - 1)];
					out[i] = lastAudioSample;
					audioRead += 1;
				} else {
					lastAudioSample *= 0.999;
					out[i] = lastAudioSample;
				}
			}
		};
		audioNode.connect(audio.destination);
	}
	if (audio.state !== 'running') {
		void audio.resume().then(() => {
			ui.audioState.textContent = audio?.state ?? 'off';
			log(`audio output enabled at ${audio?.sampleRate ?? 0} Hz`, 'ok');
		}).catch((error) => log(`audio resume failed: ${error}`, 'warn'));
	}
}

function pushAudio(samples) {
	if (!samples?.length || !ui.audio.checked) return;
	for (let i = 0; i < samples.length; i += 1) {
		const next = audioWrite + 1;
		if (next - audioRead > audioRing.length) audioRead += 1;
		audioRing[audioWrite & (audioRing.length - 1)] = Math.tanh((samples[i] / 32768) * audioVolume * audioGain);
		audioWrite = next;
	}
}

function resetAudio() {
	audioRead = 0;
	audioWrite = 0;
	audioPrimed = false;
	lastAudioSample = 0;
}

function ensureWorker() {
	if (worker) return;
	worker = new Worker('./core-worker.js', { type: 'module' });
	worker.onerror = (event) => {
		showError(`decoder worker error: ${event.message || 'failed to load'}`);
	};
	worker.onmessage = (event) => {
		const message = event.data;
		if (message.type === 'ready') {
			ui.start.disabled = !port;
			log('P25 decoder ready', 'ok');
		} else if (message.type === 'worker-error') {
			showError(`decoder error: ${message.message}`);
		} else if (message.type === 'mode-set') {
			// The worker has cleared its P25 state for the new tuning.
		} else if (message.type === 'result') {
			handleResult(message);
		}
	};
}

function handleResult(message) {
	stats = message.stats ?? {};
	renderStats();
	for (const event of message.events ?? []) handleEvent(event);
	if (message.pcm) pushAudio(message.pcm);
	if (mode === 'voice') {
		if ((stats.voiceFrames ?? 0) > 0) {
			lastVoiceAt = performance.now();
			armVoiceTimeout();
		}
		if (stats.done) returnToControl('call ended');
	}
}

function handleEvent(event) {
	if (event.type === 'network') {
		log(`network WACN ${formatHex(event.wacn, 5)} system ${formatHex(event.sysid)}`, 'ok');
	} else if (event.type === 'site') {
		log(`RFSS ${event.rfss} site ${event.site}`, 'ok');
	} else if (event.type === 'identifier') {
		log(`identifier ${event.id}: base ${formatMHz(event.base)} spacing ${event.spacing * 5} Hz`);
	} else if (event.type === 'grant') {
		addGrant(event);
		if (event.encrypted) {
			log(`grant ${formatMHz(event.freq)} group ${event.group} is encrypted; not followed`, 'warn');
		} else {
			log(`grant ${formatMHz(event.freq)} group ${event.group} source ${event.source}`, 'ok');
			followGrant(event);
		}
	} else if (event.type === 'grant-unknown') {
		log(`grant on channel ${event.channel}; identifier not learned yet`, 'warn');
	} else if (event.type === 'call') {
		log(`voice call group ${event.group} source ${event.source}`, 'ok');
	} else if (event.type === 'voice-start') {
		log(`P25 voice active (${event.frames} frames, ${event.bad} bad)`, 'ok');
	} else if (event.type === 'encrypted') {
		log(`voice is encrypted (ALGID ${event.algid}); muting`, 'warn');
	} else if (event.type === 'call-end') {
		if (mode === 'voice') returnToControl(event.reason ?? 'call ended');
	} else if (event.type === 'crc-fail') {
		log(`control block ${event.block} failed CRC`, 'warn');
	} else if (event.type === 'control') {
		log(`secondary control channel ${event.channel}`);
	}
}

function addGrant(event) {
	grantRows = [{ ...event, at: new Date().toLocaleTimeString(undefined, { hour12: false }) }, ...grantRows].slice(0, 40);
	ui.grantCount.textContent = String(grantRows.length);
	ui.grantList.replaceChildren(...grantRows.map((row) => {
		const element = document.createElement('div');
		element.className = `grant${row.encrypted ? ' encrypted' : ''}${row.freq === voiceHz ? ' voice' : ''}`;
		const time = document.createElement('time');
		time.textContent = row.at;
		const freq = document.createElement('b');
		freq.textContent = formatMHz(row.freq);
		const detail = document.createElement('span');
		detail.textContent = `tg ${row.group} · src ${row.source}${row.encrypted ? ' · enc' : ''}`;
		element.append(time, freq, detail);
		return element;
	}));
}

function followGrant(event) {
	if (!running || !event.freq) return;
	const now = performance.now();
	if (now - lastGrantAt < 900 && mode === 'voice') return;
	lastGrantAt = now;
	pendingGrant = event;
	lastVoiceAt = now;
	setMode('voice');
	setStatus('voice');
	voiceHz = event.freq;
	resetAudio();
	worker?.postMessage({ type: 'mode', mode: 1 });
	port?.postMessage({ type: 'forge:sdr:tune', frequencyHz: voiceHz });
	ui.controlOut.textContent = formatMHz(voiceHz);
	ui.notice.textContent = `Following voice grant on ${formatMHz(voiceHz)}. Returning to control when the call ends.`;
	log(`tune voice ${formatMHz(voiceHz)}`, 'ok');
	armVoiceTimeout();
}

function armVoiceTimeout() {
	clearTimeout(voiceTimer);
	voiceTimer = setTimeout(() => {
		if (mode === 'voice' && performance.now() - lastVoiceAt > 2600) {
			returnToControl('no voice');
		}
	}, 2800);
}

function returnToControl(reason) {
	if (!running || mode === 'control') return;
	setMode('control');
	setStatus('running');
	voiceHz = 0;
	pendingGrant = null;
	worker?.postMessage({ type: 'mode', mode: 0 });
	port?.postMessage({ type: 'forge:sdr:tune', frequencyHz: controlHz });
	ui.controlOut.textContent = formatMHz(controlHz);
	ui.notice.textContent = 'Returned to control channel. Voice follows the next clear grant.';
	log(`return to control: ${reason}`);
	clearTimeout(voiceTimer);
}

function renderStats() {
	ui.controlOut.textContent = formatMHz(mode === 'voice' ? voiceHz : controlHz);
	ui.nac.textContent = stats.nac && stats.nac !== 0xf7e ? formatHex(stats.nac) : '—';
	ui.wacn.textContent = stats.wacn ? formatHex(stats.wacn, 5) : '—';
	ui.sysid.textContent = stats.sysid ? formatHex(stats.sysid) : '—';
	ui.site.textContent = stats.rfss || stats.site ? `${stats.rfss ?? 0} / ${stats.site ?? 0}` : '—';
	ui.blocks.textContent = String(stats.packets ?? 0);
	ui.grants.textContent = String(stats.grants ?? 0);
	ui.frames.textContent = String(stats.voiceFrames ?? 0);
	ui.audioState.textContent = audio?.state ?? 'off';
}

function start() {
	clearError();
	unlockAudio();
	ensureWorker();
	controlHz = Math.round(Number(ui.control.value) * 1e6);
	if (!Number.isFinite(controlHz) || controlHz < 100e6 || controlHz > 1000e6) {
		showError('Enter a control channel between 100 and 1000 MHz.');
		return;
	}
	if (!port) {
		showError('Device bridge is not ready. Reopen the app.');
		return;
	}
	running = true;
	setRunning(true);
	setMode('control');
	setStatus('running');
	resetAudio();
	grantRows = [];
	ui.grantList.replaceChildren();
	ui.grantCount.textContent = '0';
	stats = {};
	renderStats();
	ui.notice.textContent = `Opening RTL-SDR on ${formatMHz(controlHz)} with bias tee ${ui.bias.checked ? 'on' : 'off'}.`;
	log(`start control ${formatMHz(controlHz)} gain ${ui.gain.value} dB`);
	worker?.postMessage({ type: 'start', mode: 0 });
	port.postMessage({
		type: 'forge:sdr:start',
		options: {
			kind: 'rtl',
			frequencyHz: controlHz,
			sampleRateHz: 2400000,
			gainDb: Number(ui.gain.value),
			biasTee: ui.bias.checked,
			blockBytes: 8192
		}
	});
}

function stop() {
	running = false;
	clearTimeout(voiceTimer);
	port?.postMessage({ type: 'forge:sdr:stop' });
	setRunning(false);
	setStatus('idle');
	setMode('control');
	voiceHz = 0;
	ui.notice.textContent = 'Stopped.';
	log('stopped');
}

ui.start.addEventListener('click', start);
ui.stop.addEventListener('click', stop);
ui.volume.addEventListener('input', () => {
	audioVolume = Number(ui.volume.value) / 100;
});
ui.audioGain.addEventListener('input', () => {
	audioGain = Number(ui.audioGain.value);
	ui.audioGainLabel.textContent = `${audioGain}×`;
});
ui.audio.addEventListener('change', () => {
	if (ui.audio.checked) unlockAudio();
});

window.addEventListener('message', (event) => {
	const data = event.data;
	if (data?.type === 'forge:init') {
		version = data.app?.version ?? version;
		log(`Spectrum Trunking ${version} mounted`);
	} else if (data?.type === 'forge:port') {
		port = event.ports[0] ?? null;
		if (!port) return;
		port.onmessage = (message) => {
			const payload = message.data;
			if (payload?.type === 'forge:sdr:iq' && payload.data instanceof ArrayBuffer) {
				if (!running || !worker) return;
				worker.postMessage({ type: 'feed', buffer: payload.data }, [payload.data]);
			} else if (payload?.type === 'forge:sdr:started') {
				log('RTL-SDR stream started', 'ok');
				ui.notice.textContent = 'Listening for P25 control channel.';
			} else if (payload?.type === 'forge:sdr:error') {
				showError(payload.message ?? 'device error');
				log(`device error: ${payload.message ?? 'unknown'}`, 'error');
				if (running) stop();
			} else if (payload?.type === 'forge:sdr:stopped') {
				if (running) {
					running = false;
					setRunning(false);
					setStatus('idle');
				}
			}
		};
		ui.start.disabled = !worker;
		log('device bridge ready', 'ok');
	}
});

ensureWorker();
renderStats();
window.parent.postMessage({ type: 'forge:ready' }, '*');
