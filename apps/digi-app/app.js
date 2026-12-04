import { decodeBaudotCode } from "./baudot.js";
import { DigiAudioEngine } from "./audio-engine.js";
import { createEventLog } from "./event-log.js";
import {
	RTTY_DEFAULTS,
	RttyDecoder,
	clampRttyOptions,
	estimateRttyDuration,
	normalizeRttyText,
	rttyFrequencies,
	synthesizeRtty
} from "./rtty.js";
import {
	Psk31Decoder,
	clampPskOptions,
	estimatePsk31Duration,
	normalizePsk31Text,
	PSK31_DEFAULTS,
	synthesizePsk31
} from "./psk31.js";

const $ = (id) => document.getElementById(id);
const ui = {
	status: $("status"),
	audioState: $("audio-state"),
	mode: $("mode"),
	source: $("source"),
	start: $("start"),
	stop: $("stop"),
	loopbackRun: $("loopback-run"),
	loopbackResult: $("loopback-result"),
	rxCount: $("rx-count"),
	error: $("error"),
	tuningLabel: $("tuning-label"),
	waterfall: $("waterfall"),
	markMeter: $("mark-meter"),
	spaceMeter: $("space-meter"),
	tuningState: $("tuning-state"),
	rxText: $("rx-text"),
	rxLast: $("rx-last"),
	rxClear: $("rx-clear"),
	modeNote: $("mode-note"),
	baud: $("baud"),
	baudField: $("baud-field"),
	center: $("center"),
	shift: $("shift"),
	shiftField: $("shift-field"),
	reverse: $("reverse"),
	reverseField: $("reverse-field"),
	pskInvert: $("psk-invert"),
	pskInvertField: $("psk-invert-field"),
	pskResync: $("psk-resync"),
	pskResyncRow: $("psk-resync-row"),
	settingsHint: $("settings-hint"),
	meterALabel: $("meter-a-label"),
	meterBLabel: $("meter-b-label"),
	pttMode: $("ptt-mode"),
	serialBaud: $("serial-baud"),
	pttLead: $("ptt-lead"),
	pttTail: $("ptt-tail"),
	pttActiveLow: $("ptt-active-low"),
	pttConnect: $("ptt-connect"),
	pttDisconnect: $("ptt-disconnect"),
	pttTest: $("ptt-test"),
	pttStatus: $("ptt-status"),
	loopbackText: $("loopback-text"),
	loopbackRunPanel: $("loopback-run-panel"),
	loopbackState: $("loopback-state"),
	txText: $("tx-text"),
	monitor: $("monitor"),
	volume: $("volume"),
	send: $("send"),
	txClear: $("tx-clear"),
	txStatus: $("tx-status"),
	log: $("log"),
	logCount: $("log-count"),
	settingsLabel: $("settings-label")
};

const DEFAULT_SETTINGS = {
	mode: "rtty",
	baud: RTTY_DEFAULTS.baud,
	center: RTTY_DEFAULTS.center,
	rttyCenter: RTTY_DEFAULTS.center,
	pskCenter: PSK31_DEFAULTS.center,
	shift: RTTY_DEFAULTS.shift,
	reverse: false,
	pskInvert: false,
	source: "loopback",
	pttMode: "none",
	serialBaud: 9600,
	pttLead: 120,
	pttTail: 80,
	pttActiveLow: false,
	loopbackText: "THE QUICK BROWN FOX 12345",
	monitor: true,
	volume: 0.45
};

let settings = { ...DEFAULT_SETTINGS };
let port = null;
let userId = "anonymous";
let eventLogWrite = false;
let rxEventLine = "";
let rxEventTimer = 0;
const eventLog = createEventLog({ onError: (message) => log(message, "error") });
let appVersion = "0.1.0";
let running = false;
let serialConnected = false;
let serialConnecting = false;
let pttAsserted = false;
let transmitting = false;
let loopbackRunning = false;
let rxShift = "L";
let rxText = "";
let rxChars = 0;
let lastRx = "";
let detector = null;
let audioEngine = null;
let testEngine = null;
let testDetector = null;
let logs = [];
let logId = 0;
let latestStatus = { discriminator: 0, markPower: 0, spacePower: 0, inFrame: false };
let animationFrame = 0;
let lastUiAt = 0;
let lastSpectrumAt = 0;
let scope = {
	samples: new Float32Array(4096),
	write: 0,
	rows: [],
	width: 0,
	height: 0,
	dpr: 1
};

function settingsKey(name) {
	return `spectrum-digi:${name}:${userId}`;
}

function clampNumber(value, min, max, fallback) {
	const number = Number(value);
	return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

function loadSettings() {
	try {
		const stored = JSON.parse(localStorage.getItem(settingsKey("settings")) || "null");
		if (stored && typeof stored === "object") {
			settings = { ...DEFAULT_SETTINGS, ...stored };
		}
	} catch {
		settings = { ...DEFAULT_SETTINGS };
	}
	if (!["rtty", "psk31"].includes(settings.mode)) settings.mode = "rtty";
	settings.rttyCenter = clampNumber(
		settings.rttyCenter ?? settings.center,
		200,
		3600,
		DEFAULT_SETTINGS.rttyCenter
	);
	settings.pskCenter = clampNumber(settings.pskCenter, 200, 3600, DEFAULT_SETTINGS.pskCenter);
	settings.center = settings.mode === "psk31" ? settings.pskCenter : settings.rttyCenter;
	settings.baud = clampNumber(settings.baud, 20, 300, DEFAULT_SETTINGS.baud);
	settings.shift = clampNumber(settings.shift, 20, 1500, DEFAULT_SETTINGS.shift);
	settings.pskInvert = Boolean(settings.pskInvert);
	settings.serialBaud = clampNumber(settings.serialBaud, 1200, 115200, DEFAULT_SETTINGS.serialBaud);
	settings.pttLead = clampNumber(settings.pttLead, 0, 2000, DEFAULT_SETTINGS.pttLead);
	settings.pttTail = clampNumber(settings.pttTail, 0, 2000, DEFAULT_SETTINGS.pttTail);
	settings.volume = clampNumber(settings.volume, 0, 1, DEFAULT_SETTINGS.volume);
	if (!["loopback", "mic"].includes(settings.source)) settings.source = "loopback";
	if (!["none", "rts", "dtr"].includes(settings.pttMode)) settings.pttMode = "none";
	applySettingsToUi();
}

function saveSettings() {
	try {
		localStorage.setItem(settingsKey("settings"), JSON.stringify(settings));
	} catch {
		// Local settings are optional.
	}
}

function applySettingsToUi() {
	ui.mode.value = settings.mode;
	ui.baud.value = String(settings.baud);
	ui.center.value = String(Math.round(settings.center));
	ui.shift.value = String(settings.shift);
	ui.reverse.checked = settings.reverse;
	ui.pskInvert.checked = settings.pskInvert;
	ui.source.value = settings.source;
	ui.pttMode.value = settings.pttMode;
	ui.serialBaud.value = String(settings.serialBaud);
	ui.pttLead.value = String(settings.pttLead);
	ui.pttTail.value = String(settings.pttTail);
	ui.pttActiveLow.checked = settings.pttActiveLow;
	ui.loopbackText.value = settings.loopbackText;
	ui.monitor.checked = settings.monitor;
	ui.volume.value = String(Math.round(settings.volume * 100));
	audioEngine?.setVolume(settings.monitor ? settings.volume : 0);
	updateLabels();
}

function readSettingsFromUi() {
	const mode = ["rtty", "psk31"].includes(ui.mode.value) ? ui.mode.value : "rtty";
	const center = clampNumber(ui.center.value, 200, 3600, DEFAULT_SETTINGS.center);
	settings = {
		...settings,
		mode,
		baud: clampNumber(ui.baud.value, 20, 300, DEFAULT_SETTINGS.baud),
		center,
		rttyCenter: mode === "rtty" ? center : settings.rttyCenter,
		pskCenter: mode === "psk31" ? center : settings.pskCenter,
		shift: clampNumber(ui.shift.value, 20, 1500, DEFAULT_SETTINGS.shift),
		reverse: ui.reverse.checked,
		pskInvert: ui.pskInvert.checked,
		source: ui.source.value === "mic" ? "mic" : "loopback",
		pttMode: ["none", "rts", "dtr"].includes(ui.pttMode.value) ? ui.pttMode.value : "none",
		serialBaud: clampNumber(ui.serialBaud.value, 1200, 115200, DEFAULT_SETTINGS.serialBaud),
		pttLead: clampNumber(ui.pttLead.value, 0, 2000, DEFAULT_SETTINGS.pttLead),
		pttTail: clampNumber(ui.pttTail.value, 0, 2000, DEFAULT_SETTINGS.pttTail),
		pttActiveLow: ui.pttActiveLow.checked,
		loopbackText: ui.loopbackText.value.slice(0, 240),
		monitor: ui.monitor.checked,
		volume: clampNumber(Number(ui.volume.value) / 100, 0, 1, DEFAULT_SETTINGS.volume)
	};
	saveSettings();
	updateLabels();
	reconfigureDecoder();
	audioEngine?.setVolume(settings.monitor ? settings.volume : 0);
}

function applyModeVisibility() {
	const psk = settings.mode === "psk31";
	ui.baudField.hidden = psk;
	ui.shiftField.hidden = psk;
	ui.reverseField.hidden = psk;
	ui.pskInvertField.hidden = !psk;
	ui.pskResyncRow.hidden = !psk;
	ui.modeNote.textContent = psk ? "BPSK · 31.25 Bd" : "ITA2 · 5N1.5";
	ui.send.textContent = psk ? "[ send PSK31 ]" : "[ send RTTY ]";
	ui.settingsHint.textContent = psk
		? "Click the waterfall to tune the PSK31 carrier. The decoder finds the symbol phase automatically; use resync after tuning or drift."
		: "Click the waterfall to set the center frequency. RTTY polarity can be reversed.";
	ui.rxText.placeholder = psk
		? "Decoded PSK31 text appears here."
		: "Decoded RTTY text appears here.";
	ui.tuningState.textContent = psk ? "waiting for PSK31" : "waiting for audio";
}

function updateLabels() {
	applyModeVisibility();
	if (settings.mode === "psk31") {
		ui.tuningLabel.textContent = `carrier ${Math.round(settings.pskCenter)} Hz`;
		ui.settingsLabel.textContent = `PSK31 ${PSK31_DEFAULTS.baud} Bd · ${Math.round(settings.pskCenter)} Hz`;
		ui.meterALabel.textContent = "carrier";
		ui.meterBLabel.textContent = "lock";
	} else {
		const frequencies = rttyFrequencies(settings);
		ui.tuningLabel.textContent = `mark ${Math.round(frequencies.mark)} · space ${Math.round(frequencies.space)} Hz`;
		ui.settingsLabel.textContent = `RTTY ${settings.baud} Bd · ${settings.shift} Hz shift`;
		ui.meterALabel.textContent = "mark";
		ui.meterBLabel.textContent = "space";
	}
}

function setStatus(value) {
	ui.status.textContent = `[${value}]`;
	ui.status.className = `state mono ${value}`;
	ui.start.disabled = running || loopbackRunning;
	ui.stop.disabled = !running;
	ui.mode.disabled = running || loopbackRunning || transmitting;
	ui.source.disabled = running || loopbackRunning;
	ui.loopbackRun.disabled = running || loopbackRunning;
	ui.loopbackRunPanel.disabled = running || loopbackRunning;
	ui.send.disabled = transmitting || loopbackRunning;
	ui.pttConnect.disabled = serialConnected || serialConnecting;
	ui.pttDisconnect.disabled = !serialConnected;
	ui.pttTest.disabled = !serialConnected || settings.pttMode === "none";
}

function setError(message = "") {
	ui.error.textContent = message;
	ui.error.hidden = !message;
	if (message) log(message, "error");
}

function setAudioState(value) {
	ui.audioState.textContent = value;
	ui.audioState.className = `audio-state mono${value.includes("failed") ? " failed" : ""}`;
}

function log(text, tone = "") {
	logs = [...logs.slice(-119), { id: ++logId, text, tone, time: new Date().toLocaleTimeString(undefined, { hour12: false }) }];
	ui.logCount.textContent = `${logs.length} lines`;
	const fragment = document.createDocumentFragment();
	for (const entry of logs) {
		const row = document.createElement("div");
		const time = document.createElement("time");
		time.textContent = entry.time;
		const body = document.createElement("span");
		body.textContent = entry.text;
		if (entry.tone) row.className = entry.tone;
		row.append(time, body);
		fragment.append(row);
	}
	ui.log.replaceChildren(fragment);
	ui.log.scrollTop = ui.log.scrollHeight;
}

function renderRx() {
	ui.rxText.value = rxText;
	ui.rxText.scrollTop = ui.rxText.scrollHeight;
	ui.rxCount.textContent = `${rxChars} chars`;
	ui.rxLast.textContent = `last: ${lastRx || "—"}`;
}

function appendRx(text) {
	if (!text || text === "\r") return;
	rxChars += text.length;
	lastRx = text === "\n" ? "LF" : text.slice(-1);
	rxText += text;
	if (rxText.length > 24000) rxText = rxText.slice(-24000);
	rxEventLine += text;
	clearTimeout(rxEventTimer);
	if (text.includes("\n")) flushRxEvent();
	else rxEventTimer = setTimeout(flushRxEvent, 900);
	renderRx();
}

function flushRxEvent() {
	clearTimeout(rxEventTimer);
	const decoded = rxEventLine.replace(/\s+/g, " ").trim();
	rxEventLine = "";
	if (!decoded) return;
	eventLog.emit({
		eventType: "digi.rx",
		level: "info",
		channel: settings.mode.toUpperCase(),
		protocol: settings.mode === "psk31" ? "PSK31" : "RTTY",
		summary: decoded.slice(0, 500),
		data: {
			mode: settings.mode,
			centerHz: settings.center,
			baud: settings.baud,
			text: decoded
		}
	});
}

function handleCode(code) {
	const result = decodeBaudotCode(code, rxShift);
	rxShift = result.shift;
	appendRx(result.text);
}

function handleText(text) {
	appendRx(text);
}

function handleStatus(status) {
	latestStatus = status;
}

function createDecoder() {
	if (settings.mode === "psk31") {
		detector = new Psk31Decoder({
			...clampPskOptions({ center: settings.pskCenter, invert: settings.pskInvert }),
			sampleRate: 8000,
			onText: handleText,
			onStatus: handleStatus
		});
	} else {
		detector = new RttyDecoder({
			...clampRttyOptions(settings),
			sampleRate: 8000,
			onCode: handleCode,
			onStatus: handleStatus
		});
	}
}

function reconfigureDecoder() {
	if (settings.mode === "psk31") {
		detector?.reconfigure(clampPskOptions({ center: settings.pskCenter, invert: settings.pskInvert }));
	} else {
		detector?.reconfigure(clampRttyOptions(settings));
	}
}

function ensureAudioEngine() {
	if (!audioEngine) {
		audioEngine = new DigiAudioEngine({
			onSamples: (samples) => {
				pushScope(samples);
				detector?.feed(samples);
			},
			onError: (message) => {
				setError(message);
				if (running) {
					void stopRx();
				}
			}
		});
		audioEngine.setVolume(settings.monitor ? settings.volume : 0);
	}
	return audioEngine;
}

async function startRx() {
	if (running || loopbackRunning) return;
	setError("");
	readSettingsFromUi();
	rxShift = "L";
	createDecoder();
	latestStatus = {
		discriminator: 0,
		markPower: 0,
		spacePower: 0,
		inFrame: false,
		level: 0,
		locked: false
	};
	try {
		const engine = ensureAudioEngine();
		await engine.ensureContext();
		setAudioState(`${Math.round(engine.sampleRate)} Hz`);
		if (settings.source === "mic") {
			await engine.startMicrophone();
			log("microphone / line input open", "ok");
		} else {
			await engine.startLoopback();
			log("internal audio loopback open", "ok");
		}
		running = true;
		setStatus("receiving");
		ui.tuningState.textContent = "listening";
		startAnimation();
	} catch (error) {
		running = false;
		setStatus("failed");
		setAudioState("audio failed");
		setError(error instanceof Error ? error.message : String(error));
	}
}

async function stopRx() {
	running = false;
	cancelAnimation();
	await audioEngine?.stopCapture().catch(() => undefined);
	setStatus("idle");
	setAudioState("audio off");
	ui.tuningState.textContent =
		settings.mode === "psk31" ? "waiting for PSK31" : "waiting for audio";
	ui.markMeter.style.width = "0%";
	ui.spaceMeter.style.width = "0%";
	log("receiver stopped");
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function assertPtt(active) {
	if (settings.pttMode === "none") return;
	if (!serialConnected) throw new Error("serial PTT is not connected");
	const level = settings.pttActiveLow ? !active : active;
	const signals = settings.pttMode === "rts" ? { requestToSend: level } : { dataTerminalReady: level };
	port?.postMessage({ type: "forge:serial:signals", signals });
	pttAsserted = active;
	ui.pttStatus.textContent = active ? "keyed" : "ready";
}

async function sendTx() {
	if (transmitting || loopbackRunning) return;
	const text = ui.txText.value.trim();
	if (!text) {
		setError("Enter text to transmit.");
		return;
	}
	setError("");
	transmitting = true;
	setStatus("tx");
	ui.txStatus.textContent = "synthesizing";
	let keyed = false;
	try {
		const engine = ensureAudioEngine();
		await engine.ensureContext();
		if (settings.source === "loopback" && !running) await startRx();
		setStatus("tx");
		const samples =
			settings.mode === "psk31"
				? synthesizePsk31(text, engine.sampleRate, {
						...clampPskOptions({ center: settings.pskCenter, invert: settings.pskInvert }),
						amplitude: 0.32
					})
				: synthesizeRtty(text, engine.sampleRate, {
						...clampRttyOptions(settings),
						amplitude: 0.32
					});
		const seconds = samples.length / engine.sampleRate;
		if (settings.pttMode !== "none") {
			ui.txStatus.textContent = "PTT lead";
			await assertPtt(true);
			keyed = true;
			await sleep(settings.pttLead);
		}
		ui.txStatus.textContent = `transmitting ${seconds.toFixed(1)} s`;
		log(`TX ${settings.mode.toUpperCase()} ${text.length} chars / ${seconds.toFixed(1)} s`, "ok");
		await engine.transmit(samples, {
			loopback: settings.source === "loopback",
			monitor: settings.monitor
		});
		if (keyed) {
			ui.txStatus.textContent = "PTT tail";
			await sleep(settings.pttTail);
			await assertPtt(false);
			keyed = false;
		}
		ui.txStatus.textContent = "idle";
		log("transmission complete", "ok");
	} catch (error) {
		setError(error instanceof Error ? error.message : String(error));
		ui.txStatus.textContent = "failed";
	} finally {
		if (keyed) await assertPtt(false).catch(() => undefined);
		transmitting = false;
		setStatus(running ? "receiving" : "idle");
	}
}

function normalizeDecoded(mode, text) {
	return mode === "psk31" ? normalizePsk31Text(text) : normalizeRttyText(text);
}

async function runLoopbackTest() {
	if (loopbackRunning || transmitting) return;
	readSettingsFromUi();
	const mode = settings.mode;
	const text = (ui.loopbackText.value.trim() || DEFAULT_SETTINGS.loopbackText).slice(0, 240);
	const expected = normalizeDecoded(mode, text);
	loopbackRunning = true;
	setStatus("loopback");
	ui.loopbackResult.textContent = "running…";
	ui.loopbackResult.className = "result mono";
	ui.loopbackState.textContent = "running";
	ui.loopbackRun.textContent = "[ testing… ]";
	ui.loopbackRunPanel.textContent = "[ testing… ]";
	log(`loopback test (${mode.toUpperCase()}): ${text}`);
	let decoded = "";
	try {
		testEngine = new DigiAudioEngine({
			onSamples: (samples) => testDetector?.feed(samples),
			onError: (message) => {
				log(message, "error");
			}
		});
		const context = await testEngine.ensureContext();
		let synth;
		if (mode === "psk31") {
			synth = synthesizePsk31(text, context.sampleRate, {
				...clampPskOptions({ center: settings.pskCenter, invert: settings.pskInvert }),
				amplitude: 0.32
			});
			testDetector = new Psk31Decoder({
				...clampPskOptions({ center: settings.pskCenter, invert: settings.pskInvert }),
				sampleRate: 8000,
				onText: (char) => {
					decoded += char;
				}
			});
		} else {
			synth = synthesizeRtty(text, context.sampleRate, {
				...clampRttyOptions(settings),
				amplitude: 0.32
			});
			let testShift = "L";
			testDetector = new RttyDecoder({
				...clampRttyOptions(settings),
				sampleRate: 8000,
				onCode: (code) => {
					const result = decodeBaudotCode(code, testShift);
					testShift = result.shift;
					decoded += result.text;
				}
			});
		}
		await testEngine.startLoopback();
		const transmittingAudio = testEngine.transmit(synth, { loopback: true, monitor: false });
		const duration =
			mode === "psk31"
				? estimatePsk31Duration(text, context.sampleRate, {
						center: settings.pskCenter,
						invert: settings.pskInvert
					})
				: estimateRttyDuration(text, context.sampleRate, settings);
		const deadline = Date.now() + Math.max(4000, duration * 1000 + 3500);
		while (Date.now() < deadline && !normalizeDecoded(mode, decoded).includes(expected)) {
			await sleep(50);
		}
		await transmittingAudio;
		await sleep(250);
		const normalized = normalizeDecoded(mode, decoded);
		const pass = normalized.includes(expected);
		ui.loopbackResult.textContent = pass ? "PASS · TX → RX audio path" : "FAIL · text mismatch";
		ui.loopbackResult.className = `result mono ${pass ? "pass" : "fail"}`;
		ui.loopbackState.textContent = pass ? "pass" : "fail";
		log(
			pass
				? `loopback pass: ${decoded.trim()}`
				: `loopback fail: ${decoded.trim() || "(no decode)"}`,
			pass ? "ok" : "error"
		);
	} catch (error) {
		ui.loopbackResult.textContent = "FAIL · audio path";
		ui.loopbackResult.className = "result mono fail";
		ui.loopbackState.textContent = "fail";
		log(error instanceof Error ? error.message : String(error), "error");
	} finally {
		await testEngine?.close().catch(() => undefined);
		testEngine = null;
		testDetector = null;
		loopbackRunning = false;
		ui.loopbackRun.textContent = "[ run loopback test ]";
		ui.loopbackRunPanel.textContent = "[ run audio loopback ]";
		setStatus(running ? "receiving" : "idle");
	}
}

function connectSerial() {
	if (!port) {
		setError("The shell serial bridge is not ready.");
		return;
	}
	if (serialConnected || serialConnecting) return;
	setError("");
	serialConnecting = true;
	ui.pttStatus.textContent = "permission…";
	setStatus(running ? "receiving" : "idle");
	port.postMessage({
		type: "forge:serial:start",
		options: {
			baudRate: settings.serialBaud,
			dataBits: 8,
			stopBits: 1,
			parity: "none",
			flowControl: "none"
		}
	});
}

function disconnectSerial() {
	port?.postMessage({ type: "forge:serial:stop" });
	serialConnected = false;
	serialConnecting = false;
	pttAsserted = false;
	ui.pttStatus.textContent = "not connected";
	setStatus(running ? "receiving" : "idle");
}

async function testPtt() {
	if (!serialConnected) {
		setError("Connect the serial PTT interface first.");
		return;
	}
	if (settings.pttMode === "none") {
		setError("Choose RTS or DTR as the PTT line.");
		return;
	}
	try {
		ui.pttTest.disabled = true;
		log(`PTT test on ${settings.pttMode.toUpperCase()}${settings.pttActiveLow ? " active low" : ""}`);
		await assertPtt(true);
		await sleep(700);
		await assertPtt(false);
		log("PTT test complete", "ok");
	} catch (error) {
		setError(error instanceof Error ? error.message : String(error));
	} finally {
		ui.pttTest.disabled = false;
	}
}

function pushScope(samples) {
	for (let index = 0; index < samples.length; index += 1) {
		scope.samples[scope.write & (scope.samples.length - 1)] = samples[index];
		scope.write += 1;
	}
}

function spectrumBins() {
	const count = 128;
	const size = 256;
	const bins = new Float32Array(count);
	const start = Math.max(0, scope.write - size);
	for (let bin = 0; bin < count; bin += 1) {
		const frequency = (bin * 8000) / size;
		let real = 0;
		let imaginary = 0;
		for (let index = 0; index < size; index += 1) {
			const sample = scope.samples[(start + index) & (scope.samples.length - 1)];
			const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (size - 1));
			const angle = (2 * Math.PI * frequency * index) / 8000;
			real += sample * window * Math.cos(angle);
			imaginary -= sample * window * Math.sin(angle);
		}
		const magnitude = Math.hypot(real, imaginary) / size;
		bins[bin] = Math.min(1, Math.log10(1 + magnitude * 240) / 2.4);
	}
	return bins;
}

function resizeCanvas() {
	const canvas = ui.waterfall;
	const rect = canvas.getBoundingClientRect();
	const dpr = window.devicePixelRatio || 1;
	const width = Math.max(1, Math.round(rect.width * dpr));
	const height = Math.max(1, Math.round(rect.height * dpr));
	if (canvas.width !== width || canvas.height !== height) {
		canvas.width = width;
		canvas.height = height;
	}
	scope.width = rect.width;
	scope.height = rect.height;
	scope.dpr = dpr;
}

function drawWaterfall(now = 0) {
	resizeCanvas();
	const canvas = ui.waterfall;
	const context = canvas.getContext("2d");
	if (!context) return;
	const width = scope.width;
	const height = scope.height;
	const dpr = scope.dpr;
	context.setTransform(dpr, 0, 0, dpr, 0, 0);
	context.clearRect(0, 0, width, height);
	context.fillStyle = "#020507";
	context.fillRect(0, 0, width, height);
	const bins = spectrumBins();
	if (now - lastSpectrumAt >= 90) {
		lastSpectrumAt = now;
		scope.rows.push(bins);
		if (scope.rows.length > 96) scope.rows.shift();
	}
	const waterfallTop = height * 0.38;
	const rowHeight = Math.max(1, (height - waterfallTop) / 96);
	for (let row = 0; row < scope.rows.length; row += 1) {
		const values = scope.rows[row];
		const y = waterfallTop + (scope.rows.length - 1 - row) * rowHeight;
		for (let bin = 0; bin < values.length; bin += 1) {
			const value = values[bin];
			const red = Math.round(8 + value * 20);
			const green = Math.round(24 + value * 190);
			const blue = Math.round(36 + value * 200);
			context.fillStyle = `rgb(${red},${green},${blue})`;
			context.fillRect((bin * width) / values.length, y, width / values.length + 0.5, rowHeight + 0.5);
		}
	}
	const markers =
		settings.mode === "psk31"
			? [[settings.pskCenter, "#22d3ee"]]
			: [
					[rttyFrequencies(settings).mark, "#22d3ee"],
					[rttyFrequencies(settings).space, "#fbbf24"]
				];
	for (const [frequency, color] of markers) {
		const x = (frequency / 4000) * width;
		context.strokeStyle = color;
		context.globalAlpha = 0.65;
		context.beginPath();
		context.moveTo(x, 0);
		context.lineTo(x, height);
		context.stroke();
		context.globalAlpha = 1;
	}
	context.strokeStyle = "#34d399";
	context.lineWidth = 1;
	context.beginPath();
	for (let bin = 0; bin < bins.length; bin += 1) {
		const x = (bin * width) / bins.length;
		const y = height * 0.34 - bins[bin] * height * 0.3;
		if (bin === 0) context.moveTo(x, y);
		else context.lineTo(x, y);
	}
	context.stroke();
	context.fillStyle = "rgba(147,166,176,.7)";
	context.font = "8px ui-monospace, monospace";
	context.fillText("spectrum", 5, 11);
	context.fillText("waterfall", 5, waterfallTop + 11);
}

function updateLiveUi(now) {
	if (now - lastUiAt < 90) return;
	lastUiAt = now;
	if (settings.mode === "psk31") {
		const level = Math.min(100, (latestStatus.level || 0) * 500);
		ui.markMeter.style.width = `${level}%`;
		ui.spaceMeter.style.width = latestStatus.locked ? "100%" : "0%";
		ui.tuningState.textContent = latestStatus.locked ? "PSK31 lock" : "searching for phase";
		ui.tuningState.className = `tuning-state${latestStatus.locked ? " locked" : ""}`;
	} else {
		const mark = Math.min(100, Math.sqrt(latestStatus.markPower) * 1800);
		const space = Math.min(100, Math.sqrt(latestStatus.spacePower) * 1800);
		ui.markMeter.style.width = `${mark}%`;
		ui.spaceMeter.style.width = `${space}%`;
		if (latestStatus.inFrame) {
			ui.tuningState.textContent = "frame sync";
			ui.tuningState.className = "tuning-state locked";
		} else if (latestStatus.discriminator < -0.12) {
			ui.tuningState.textContent = "space";
			ui.tuningState.className = "tuning-state";
		} else if (latestStatus.discriminator > 0.12) {
			ui.tuningState.textContent = "mark";
			ui.tuningState.className = "tuning-state locked";
		} else {
			ui.tuningState.textContent =
				settings.source === "mic" ? "waiting for signal" : "waiting for audio";
			ui.tuningState.className = "tuning-state";
		}
	}
	drawWaterfall(now);
}

function startAnimation() {
	cancelAnimation();
	const frame = (now) => {
		if (!running) return;
		updateLiveUi(now);
		animationFrame = requestAnimationFrame(frame);
	};
	animationFrame = requestAnimationFrame(frame);
}

function cancelAnimation() {
	if (animationFrame) cancelAnimationFrame(animationFrame);
	animationFrame = 0;
}

function tuneFromPointer(event) {
	const rect = ui.waterfall.getBoundingClientRect();
	const frequency = ((event.clientX - rect.left) / rect.width) * 4000;
	const next = Math.round(Math.min(3600, Math.max(200, frequency)));
	ui.center.value = String(next);
	readSettingsFromUi();
	drawWaterfall(performance.now());
	log(`tuned center to ${next} Hz`);
}

function changeMode() {
	const next = ui.mode.value === "psk31" ? "psk31" : "rtty";
	if (next === settings.mode) return;
	if (running || loopbackRunning || transmitting) {
		ui.mode.value = settings.mode;
		return;
	}
	settings.mode = next;
	settings.center = next === "psk31" ? settings.pskCenter : settings.rttyCenter;
	saveSettings();
	applySettingsToUi();
	reconfigureDecoder();
	log(`mode set to ${next.toUpperCase()}`);
}

function handleBridgeMessage(payload) {
	if (payload?.type === "forge:serial:data") return;
	if (payload?.type === "forge:serial:opened") {
		serialConnecting = false;
		serialConnected = true;
		const serialInfo = payload.info?.detail ?? payload.info?.name ?? "serial device";
		ui.pttStatus.textContent = serialInfo;
		setStatus(running ? "receiving" : "idle");
		log(`serial PTT connected: ${serialInfo}`, "ok");
		return;
	}
	if (payload?.type === "forge:serial:error") {
		serialConnecting = false;
		serialConnected = false;
		pttAsserted = false;
		ui.pttStatus.textContent = "not connected";
		setError(payload.message ?? "serial error");
		setStatus(running ? "receiving" : "idle");
		return;
	}
	if (payload?.type === "forge:serial:closed") {
		serialConnecting = false;
		serialConnected = false;
		pttAsserted = false;
		ui.pttStatus.textContent = "disconnected";
		setStatus(running ? "receiving" : "idle");
		log(payload.message ?? "serial device disconnected", "warn");
		return;
	}
	if (payload?.type === "forge:serial:stopped") {
		serialConnecting = false;
		serialConnected = false;
		pttAsserted = false;
		ui.pttStatus.textContent = "not connected";
		setStatus(running ? "receiving" : "idle");
	}
}

window.addEventListener("message", (event) => {
	const data = event.data;
	if (data?.type === "forge:init") {
		userId = data.session?.id ?? userId;
		appVersion = data.app?.version ?? appVersion;
		eventLogWrite = Boolean(data.features?.eventLogWrite);
		if (port) eventLog.attach(port, eventLogWrite);
		loadSettings();
		log(`Spectrum Digi ${appVersion} ready`);
	} else if (data?.type === "forge:port") {
		port = event.ports[0] ?? null;
		if (!port) return;
		port.onmessage = (message) => {
			eventLog.handle(message.data);
			handleBridgeMessage(message.data);
		};
		eventLog.attach(port, eventLogWrite);
		setStatus(running ? "receiving" : "idle");
		log("shell bridge ready");
	}
});

for (const element of [
	ui.baud,
	ui.center,
	ui.shift,
	ui.reverse,
	ui.pskInvert,
	ui.pttMode,
	ui.serialBaud,
	ui.pttLead,
	ui.pttTail,
	ui.pttActiveLow,
	ui.loopbackText,
	ui.monitor,
	ui.volume
]) {
	element.addEventListener("change", readSettingsFromUi);
	element.addEventListener("input", readSettingsFromUi);
}

ui.start.addEventListener("click", () => void startRx());
ui.stop.addEventListener("click", () => void stopRx());
ui.send.addEventListener("click", () => void sendTx());
ui.txClear.addEventListener("click", () => {
	ui.txText.value = "";
});
ui.rxClear.addEventListener("click", () => {
	rxText = "";
	rxChars = 0;
	lastRx = "";
	renderRx();
});
ui.loopbackRun.addEventListener("click", () => void runLoopbackTest());
ui.loopbackRunPanel.addEventListener("click", () => void runLoopbackTest());
ui.pttConnect.addEventListener("click", connectSerial);
ui.pttDisconnect.addEventListener("click", disconnectSerial);
ui.pttTest.addEventListener("click", () => void testPtt());
ui.pttMode.addEventListener("change", () => setStatus(running ? "receiving" : "idle"));
ui.mode.addEventListener("change", changeMode);
ui.pskResync.addEventListener("click", () => {
	detector?.reset?.();
	log("PSK31 decoder resynchronized");
});
ui.waterfall.addEventListener("click", tuneFromPointer);
window.addEventListener("pagehide", () => {
	if (pttAsserted) {
		const signals = settings.pttMode === "rts" ? { requestToSend: settings.pttActiveLow } : { dataTerminalReady: settings.pttActiveLow };
		port?.postMessage({ type: "forge:serial:signals", signals });
	}
});

if ("ResizeObserver" in window) {
	new ResizeObserver(() => drawWaterfall(performance.now())).observe(ui.waterfall);
}

loadSettings();
renderRx();
updateLabels();
setStatus("idle");
setAudioState("audio off");
drawWaterfall();
window.parent.postMessage({ type: "forge:ready" }, "*");
