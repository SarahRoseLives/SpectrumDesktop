const $ = (id) => document.getElementById(id);
const ui = {
	status: $('status'), device: $('device'), freqLabel: $('freq-label'), spanLabel: $('span-label'),
	fftLabel: $('fft-label'), spectrum: $('spectrum'), waterfall: $('waterfall'),
	grant: $('grant'), start: $('start'), stop: $('stop'), frequency: $('frequency'),
	sampleRate: $('sample-rate'), modes: document.querySelectorAll('input[name="sdr-mode"]'),
	bandwidth: $('bandwidth'), ppm: $('ppm'), sourceMeta: $('source-meta'), radioMeta: $('radio-meta'),
	sdrKind: $('sdr-kind'), rtlBiasField: $('rtl-bias-field'), hackrfControls: $('hackrf-controls'),
	sourceRateRow: $('source-rate-row'), rtlPpmField: $('rtl-ppm-field'),
	hackrfLna: $('hackrf-lna'), hackrfVga: $('hackrf-vga'), hackrfAmp: $('hackrf-amp'), hackrfAntenna: $('hackrf-antenna'),
	airspyControls: $('airspy-controls'), airspyGain: $('airspy-gain'), airspyGainLabel: $('airspy-gain-label'),
	plutoControls: $('pluto-controls'), plutoGain: $('pluto-gain'), plutoGainLabel: $('pluto-gain-label'),
	lnaLabel: $('lna-label'), vgaLabel: $('vga-label'),
	biasTee: $('bias-tee'), biasLabel: $('bias-label'), readBias: $('read-bias'),
	squelch: $('squelch'),
	squelchLabel: $('squelch-label'), volume: $('volume'), volumeLabel: $('volume-label'),
	readCenter: $('read-center'), readVfo: $('read-vfo'), readMode: $('read-mode'), readRate: $('read-rate'),
	readAudio: $('read-audio'), readFft: $('read-fft'),
	display: document.querySelector('.display'), splitter: $('display-split'),
	notice: $('notice'), error: $('error'), dropOverlay: $('drop-overlay')
};

const WATERFALL_ROWS = 180;
const WATERFALL_BINS = 1024;
const MODES = ['AM', 'NFM', 'WFM'];
const SDR_SOURCES = {
	rtl: {
		kind: 'rtl',
		label: 'RTL-SDR',
		rates: [2400000, 2048000, 1024000],
		minHz: 100000,
		maxHz: 1766000000
	},
	hackrf: {
		kind: 'hackrf',
		label: 'HackRF',
		rates: [20000000, 16000000, 10000000, 8000000, 5000000, 2400000, 2048000],
		minHz: 100000,
		maxHz: 6000000000
	},
	'airspy-r2': {
		kind: 'airspy',
		label: 'Airspy R2',
		rates: [10000000, 2500000],
		minHz: 24000000,
		maxHz: 1750000000
	},
	'airspy-mini': {
		kind: 'airspy',
		label: 'Airspy Mini',
		rates: [6000000, 3000000],
		minHz: 24000000,
		maxHz: 1750000000
	},
	pluto: {
		kind: 'pluto',
		label: 'PlutoSDR+',
		rates: [10000000, 5000000, 2500000],
		minHz: 325000000,
		maxHz: 3800000000
	}
};

let bridgePort = null;
let worker = null;
let audioContext = null;
let audioNode = null;
let running = false;
let starting = false;
let granted = false;
let centerHz = 100000000;
let vfoHz = centerHz;
let sampleRate = 2400000;
let mode = 0;
let bandwidth = 10000;
let ppm = 0;
let sdrSource = 'rtl';
let sdrKind = 'rtl';
let sdrFormat = 'u8';
let squelchOn = false;
let biasTeeOn = false;
let volume = 0.8;
let fftSize = 4096;
let smoothedBins = null;
let pendingRow = false;
let displayDirty = false;
let rafId = 0;
let fftFloor = -120;
let fftCeil = -40;
let dbSpan = 60;
let waterfallFront = null;
let waterfallBack = null;
let waterfallRow = null;
let waterfallDirty = true;
let spectrumCtx = null;
let waterfallCtx = null;
let vfoDragging = false;
let vfoDragTarget = null;
let centerDragging = false;
let centerDragTarget = null;
let centerStartX = 0;
let centerStartHz = 0;
let centerStartOffset = 0;
let centerTuneTimer = 0;
let fftHeightPx = 0;
let splitDragging = false;

function mono(text) {
	ui.status.textContent = text;
}

function showError(message) {
	ui.error.textContent = message;
	ui.error.hidden = false;
}

function clearError() {
	ui.error.hidden = true;
	ui.error.textContent = '';
}

function setRunning(value) {
	running = value;
	starting = false;
	ui.start.disabled = value;
	ui.stop.disabled = !value;
	ui.sampleRate.disabled = value;
	ui.ppm.disabled = value;
	ui.status.textContent = value ? 'receiving' : 'idle';
	ui.start.classList.toggle('active', value);
	updateSourceControls();
	updateBiasReadout();
}

function sourceConfig() {
	return SDR_SOURCES[sdrSource] ?? SDR_SOURCES.rtl;
}

function populateSampleRates(explicitRates, preferredRate) {
	const rates = explicitRates?.length ? explicitRates : sourceConfig().rates;
	const current = Number(preferredRate ?? ui.sampleRate.value);
	const next = rates.includes(current) ? current : rates[0];
	ui.sampleRate.replaceChildren(
		...rates.map((rate) => new Option(rateLabel(rate), String(rate)))
	);
	ui.sampleRate.value = String(next);
	if (next !== sampleRate) {
		sampleRate = next;
		worker?.postMessage({ type: 'init', sampleRate, audioRate: 48000 });
		updateReadouts();
		clearDisplayData();
	}
}

function updateSourceControls() {
	const source = sourceConfig();
	ui.rtlBiasField.hidden = source.kind !== 'rtl' && source.kind !== 'airspy';
	ui.rtlPpmField.hidden = source.kind !== 'rtl';
	ui.sourceRateRow.classList.toggle('single', source.kind !== 'rtl');
	ui.hackrfControls.hidden = source.kind !== 'hackrf';
	ui.airspyControls.hidden = source.kind !== 'airspy';
	ui.plutoControls.hidden = source.kind !== 'pluto';
	ui.frequency.min = (source.minHz / 1e6).toString();
	ui.frequency.max = (source.maxHz / 1e6).toString();
	ui.sourceMeta.textContent = `${source.label} · ${(sampleRate / 1e6).toFixed(3)} MS/s`;
	ui.sdrKind.disabled = running || starting;
	ui.hackrfLna.disabled = running || starting;
	ui.hackrfVga.disabled = running || starting;
	ui.hackrfAmp.disabled = running || starting;
	ui.hackrfAntenna.disabled = running || starting;
	ui.airspyGain.disabled = running || starting;
	ui.plutoGain.disabled = running || starting;
	ui.lnaLabel.textContent = `${ui.hackrfLna.value} dB`;
	ui.vgaLabel.textContent = `${ui.hackrfVga.value} dB`;
	ui.airspyGainLabel.textContent = ui.airspyGain.value;
	ui.plutoGainLabel.textContent = `${ui.plutoGain.value} dB`;
}

function rateLabel(rate) {
	return `${(rate / 1e6).toFixed(rate % 1000000 ? 3 : 0)} MS/s`;
}

function updateBiasReadout() {
	ui.readBias.textContent = running ? (biasTeeOn ? 'on' : 'off') : 'off';
	ui.biasLabel.textContent = running ? (biasTeeOn ? 'on' : 'off') : biasTeeOn ? 'armed' : 'off';
}

function updateReadouts() {
	ui.freqLabel.textContent = `VFO ${(vfoHz / 1e6).toFixed(6)} MHz`;
	ui.spanLabel.textContent = `${(sampleRate / 1e6).toFixed(3)} MHz span`;
	ui.readCenter.textContent = `${(centerHz / 1e6).toFixed(6)} MHz`;
	ui.readVfo.textContent = `${(vfoHz / 1e6).toFixed(6)} MHz`;
	ui.readMode.textContent = MODES[mode];
	ui.readRate.textContent = `${(sampleRate / 1e6).toFixed(3)} MS/s`;
	ui.readFft.textContent = `${fftSize} bins`;
	ui.squelchLabel.textContent = squelchOn ? `${ui.squelch.value} dBFS` : 'off';
	ui.volumeLabel.textContent = `${ui.volume.value}%`;
	ui.sourceMeta.textContent = `${sourceConfig().label} · ${(sampleRate / 1e6).toFixed(3)} MS/s`;
	ui.radioMeta.textContent = `${MODES[mode]} · ${(bandwidth / 1000).toFixed(bandwidth % 1000 ? 1 : 0)} kHz`;
}

function setMode(next) {
	mode = Math.max(0, Math.min(MODES.length - 1, Number(next) || 0));
	for (const input of ui.modes) input.checked = Number(input.value) === mode;
	if (mode === 2) ui.bandwidth.value = '200000';
	else if (mode === 0) ui.bandwidth.value = '10000';
	else if (mode === 1) ui.bandwidth.value = '12500';
	bandwidth = Number(ui.bandwidth.value);
	applyDspConfig();
	updateReadouts();
	scheduleDraw();
}

function send(type, payload = {}, transfer = []) {
	if (!bridgePort) {
		showError('the shell bridge is not ready yet');
		return;
	}
	bridgePort.postMessage({ type, ...payload }, transfer);
}

function resizeCanvas(canvas) {
	const dpr = window.devicePixelRatio || 1;
	const rect = canvas.getBoundingClientRect();
	const width = Math.max(1, Math.floor(rect.width * dpr));
	const height = Math.max(1, Math.floor(rect.height * dpr));
	if (canvas.width !== width || canvas.height !== height) {
		canvas.width = width;
		canvas.height = height;
	}
	return { width, height, dpr };
}

function makeContexts() {
	spectrumCtx = ui.spectrum.getContext('2d', { alpha: false });
	waterfallCtx = ui.waterfall.getContext('2d', { alpha: false });
	makeWaterfallBuffers();
	drawEmpty();
}

function makeWaterfallBuffers() {
	const make = () => {
		const canvas = document.createElement('canvas');
		canvas.width = WATERFALL_BINS;
		canvas.height = WATERFALL_ROWS;
		const ctx = canvas.getContext('2d', { alpha: false });
		ctx.fillStyle = '#050a0e';
		ctx.fillRect(0, 0, WATERFALL_BINS, WATERFALL_ROWS);
		return canvas;
	};
	waterfallFront = make();
	waterfallBack = make();
	waterfallRow = waterfallFront.getContext('2d').createImageData(WATERFALL_BINS, 1);
	waterfallDirty = true;
}

function scheduleDraw(row = false) {
	if (row) pendingRow = true;
	displayDirty = true;
	if (!rafId) rafId = requestAnimationFrame(drawFrame);
}

function drawFrame() {
	rafId = 0;
	if (!displayDirty || !spectrumCtx) return;
	displayDirty = false;

	const { width, height } = resizeCanvas(ui.spectrum);
	spectrumCtx.fillStyle = '#071018';
	spectrumCtx.fillRect(0, 0, width, height);
	drawGrid(spectrumCtx, width, height);

	if (smoothedBins) {
		const count = Math.max(64, Math.min(2048, Math.floor(width)));
		const bins = resampleBins(smoothedBins, count);
		updateFftRange(bins);
		drawTrace(spectrumCtx, bins, width, height);
		drawVfo(spectrumCtx, width, height);
		if (pendingRow) {
			addWaterfallRow(smoothedBins, fftFloor, fftCeil);
			pendingRow = false;
			waterfallDirty = true;
		}
	}
	if (waterfallDirty) {
		drawWaterfall();
		waterfallDirty = false;
	}
}

function drawEmpty() {
	if (!spectrumCtx) return;
	resizeCanvas(ui.spectrum);
	resizeCanvas(ui.waterfall);
	waterfallDirty = true;
	scheduleDraw();
}

function drawGrid(ctx, width, height) {
	ctx.save();
	ctx.strokeStyle = 'rgba(34, 211, 238, 0.13)';
	ctx.fillStyle = 'rgba(147, 166, 176, 0.7)';
	ctx.lineWidth = 1;
	ctx.font = `${Math.max(9, Math.round(9 * (window.devicePixelRatio || 1)))}px ui-monospace, monospace`;
	for (let i = 0; i <= 4; i += 1) {
		const x = (width * i) / 4;
		ctx.beginPath();
		ctx.moveTo(x, 0);
		ctx.lineTo(x, height);
		ctx.stroke();
		const mhz = (centerHz + ((i / 4) - 0.5) * sampleRate) / 1e6;
		ctx.fillText(`${mhz.toFixed(4)}`, Math.min(Math.max(x + 4, 4), width - 58), height - 6);
	}
	for (let i = 1; i < 4; i += 1) {
		const y = (height * i) / 4;
		ctx.beginPath();
		ctx.moveTo(0, y);
		ctx.lineTo(width, y);
		ctx.stroke();
	}
	ctx.restore();
}

function updateSpectrum(bins) {
	fftSize = bins.length;
	if (!smoothedBins || smoothedBins.length !== bins.length) {
		smoothedBins = Float32Array.from(bins);
	} else {
		for (let i = 0; i < bins.length; i += 1) {
			smoothedBins[i] = smoothedBins[i] * 0.64 + bins[i] * 0.36;
		}
	}
	ui.readFft.textContent = `${bins.length} bins`;
	ui.readAudio.textContent = audioNode ? 'on' : 'off';
	scheduleDraw(true);
}

function shiftSpectrum(deltaHz) {
	if (!smoothedBins || !Number.isFinite(deltaHz) || deltaHz === 0) return;
	const shift = (deltaHz / sampleRate) * smoothedBins.length;
	const out = new Float32Array(smoothedBins.length);
	const floor = fftFloor < -119 ? -120 : fftFloor;
	for (let i = 0; i < out.length; i += 1) {
		const source = i + shift;
		const low = Math.floor(source);
		if (low < 0 || low >= smoothedBins.length - 1) {
			out[i] = floor;
		} else {
			const fraction = source - low;
			out[i] = smoothedBins[low] * (1 - fraction) + smoothedBins[low + 1] * fraction;
		}
	}
	smoothedBins = out;
}

function resampleBins(bins, count) {
	const out = new Float32Array(count);
	const ratio = bins.length / count;
	for (let i = 0; i < count; i += 1) {
		const start = Math.floor(i * ratio);
		const end = Math.max(start + 1, Math.floor((i + 1) * ratio));
		let sum = 0;
		for (let j = start; j < end; j += 1) sum += bins[j];
		out[i] = sum / (end - start);
	}
	return out;
}

function updateFftRange(bins) {
	let min = Infinity;
	for (const value of bins) if (value < min) min = value;
	const targetFloor = Math.max(-125, Math.min(-35, min - 4));
	fftFloor = fftFloor < -119 ? targetFloor : fftFloor * 0.94 + targetFloor * 0.06;
	fftCeil = fftFloor + dbSpan;
}

function drawTrace(ctx, bins, width, height) {
	const yFor = (db) =>
		height - Math.max(0, Math.min(1, (db - fftFloor) / (fftCeil - fftFloor))) * height;

	ctx.beginPath();
	for (let i = 0; i < bins.length; i += 1) {
		const x = (i / (bins.length - 1)) * width;
		const y = yFor(bins[i]);
		if (i === 0) ctx.moveTo(x, y);
		else ctx.lineTo(x, y);
	}
	ctx.lineTo(width, height);
	ctx.lineTo(0, height);
	ctx.closePath();
	const fill = ctx.createLinearGradient(0, 0, 0, height);
	fill.addColorStop(0, 'rgba(34, 211, 238, 0.26)');
	fill.addColorStop(1, 'rgba(34, 211, 238, 0.01)');
	ctx.fillStyle = fill;
	ctx.fill();

	ctx.beginPath();
	for (let i = 0; i < bins.length; i += 1) {
		const x = (i / (bins.length - 1)) * width;
		const y = yFor(bins[i]);
		if (i === 0) ctx.moveTo(x, y);
		else ctx.lineTo(x, y);
	}
	ctx.strokeStyle = '#22d3ee';
	ctx.lineWidth = Math.max(1, window.devicePixelRatio || 1);
	ctx.stroke();
}

function drawVfo(ctx, width, height) {
	const left = centerHz - sampleRate / 2;
	const x = ((vfoHz - left) / sampleRate) * width;
	if (x < -20 || x > width + 20) return;
	const passband = (mode === 2 ? 200000 : bandwidth) / sampleRate * width;
	const dpr = window.devicePixelRatio || 1;
	ctx.save();
	ctx.fillStyle = 'rgba(34, 211, 238, 0.08)';
	ctx.fillRect(x - passband / 2, 0, passband, height);
	ctx.strokeStyle = vfoDragging ? '#f8fafc' : 'rgba(34, 211, 238, 0.92)';
	ctx.lineWidth = Math.max(1, dpr);
	ctx.beginPath();
	ctx.moveTo(x, 0);
	ctx.lineTo(x, height);
	ctx.stroke();
	ctx.fillStyle = '#22d3ee';
	ctx.beginPath();
	ctx.moveTo(x, 0);
	ctx.lineTo(x - 6 * dpr, 10 * dpr);
	ctx.lineTo(x + 6 * dpr, 10 * dpr);
	ctx.closePath();
	ctx.fill();
	const label = `${(vfoHz / 1e6).toFixed(6)}`;
	ctx.font = `${Math.max(9, Math.round(9 * dpr))}px ui-monospace, monospace`;
	const labelWidth = ctx.measureText(label).width;
	const labelX = Math.min(Math.max(x + 7 * dpr, 4), width - labelWidth - 8);
	ctx.fillStyle = '#071018';
	ctx.fillRect(labelX - 3, 12 * dpr, labelWidth + 6, 13 * dpr);
	ctx.fillStyle = '#67e8f9';
	ctx.fillText(label, labelX, 22 * dpr);
	ctx.restore();
}

function drawWaterfall() {
	const { width, height } = resizeCanvas(ui.waterfall);
	waterfallCtx.fillStyle = '#050a0e';
	waterfallCtx.fillRect(0, 0, width, height);
	waterfallCtx.drawImage(
		waterfallFront,
		0,
		0,
		WATERFALL_BINS,
		WATERFALL_ROWS,
		0,
		0,
		width,
		height
	);
	waterfallDirty = false;
}

function addWaterfallRow(bins, floor, ceiling) {
	const ctx = waterfallBack.getContext('2d', { alpha: false });
	ctx.drawImage(
		waterfallFront,
		0,
		0,
		WATERFALL_BINS,
		WATERFALL_ROWS - 1,
		0,
		1,
		WATERFALL_BINS,
		WATERFALL_ROWS - 1
	);
	const image = waterfallRow;
	for (let x = 0; x < WATERFALL_BINS; x += 1) {
		const start = Math.floor((x / WATERFALL_BINS) * bins.length);
		const end = Math.max(start + 1, Math.floor(((x + 1) / WATERFALL_BINS) * bins.length));
		let value = -125;
		for (let i = start; i < end; i += 1) value = Math.max(value, bins[i]);
		const [r, g, b] = colorFor(value, floor, ceiling);
		image.data[x * 4] = r;
		image.data[x * 4 + 1] = g;
		image.data[x * 4 + 2] = b;
		image.data[x * 4 + 3] = 255;
	}
	ctx.putImageData(image, 0, 0);
	const previous = waterfallFront;
	waterfallFront = waterfallBack;
	waterfallBack = previous;
}

function colorFor(db, floor, ceiling) {
	const t = Math.max(0, Math.min(1, (db - floor) / (ceiling - floor)));
	if (t < 0.25) return [10 + 10 * (t / 0.25), 30 + 130 * (t / 0.25), 80 + 120 * (t / 0.25)];
	if (t < 0.55) return [20, 160 + 80 * ((t - 0.25) / 0.3), 200 - 160 * ((t - 0.25) / 0.3)];
	if (t < 0.8) return [40 + 210 * ((t - 0.55) / 0.25), 240, 40];
	return [250, 240 - 190 * ((t - 0.8) / 0.2), 40];
}

async function ensureAudio() {
	if (!audioContext) {
		audioContext = new AudioContext({ sampleRate: 48000 });
		await audioContext.audioWorklet.addModule('./audio-worklet.js');
		audioNode = new AudioWorkletNode(audioContext, 'sdr-audio');
		audioNode.connect(audioContext.destination);
	}
	if (audioContext.state !== 'running') await audioContext.resume();
	ui.readAudio.textContent = audioContext.state;
}

function ensureWorker() {
	if (worker) return;
	worker = new Worker('./dsp-worker.js', { type: 'module' });
	worker.onerror = (event) => showError(`DSP worker error: ${event.message || 'failed to load'}`);
	worker.onmessage = (event) => {
		const message = event.data;
		if (message.type === 'worker-error') {
			showError(`DSP worker error: ${message.message}`);
			return;
		}
		if (message.type === 'ready') {
			ui.notice.textContent = 'DSP worker ready.';
			return;
		}
		if (message.type === 'spectrum') {
			updateSpectrum(message.bins);
			return;
		}
		if (message.type === 'audio') {
			audioNode?.port.postMessage({ type: 'pcm', samples: message.samples });
			return;
		}
	};
	worker.postMessage({ type: 'init', sampleRate, audioRate: 48000 });
	postVfo();
	applyDspConfig();
}

function applyDspConfig() {
	if (!worker) return;
	worker.postMessage({
		type: 'config',
		config: {
			mode,
			bandwidth,
			squelch: Number(ui.squelch.value),
			squelchOn,
			volume
		}
	});
}

async function start() {
	if (starting || running) return;
	clearError();
	starting = true;
	ui.start.disabled = true;
	try {
		await ensureAudio();
		ensureWorker();
		postVfo();
		applyDspConfig();
		send('forge:sdr:start', {
			options: {
				kind: sdrKind,
				frequencyHz: centerHz,
				sampleRateHz: sampleRate,
				ppm: sdrKind === 'rtl' ? ppm : 0,
				biasTee: sdrKind === 'hackrf' ? false : biasTeeOn,
				gainDb: sourceConfig().kind === 'pluto' ? Number(ui.plutoGain.value) : Number(ui.airspyGain.value),
				lnaGain: Number(ui.hackrfLna.value),
				vgaGain: Number(ui.hackrfVga.value),
				amp: ui.hackrfAmp.checked,
				antenna: ui.hackrfAntenna.checked,
				blockBytes: sdrKind === 'rtl' ? 8192 : 262144
			}
		});
		ui.notice.textContent = `Opening ${sourceConfig().label}…`;
	} catch (error) {
		starting = false;
		ui.start.disabled = false;
		showError(error instanceof Error ? error.message : String(error));
	}
}

function stop() {
	if (!running && !starting) return;
	send('forge:sdr:stop');
	setRunning(false);
	ui.notice.textContent = 'Receiver stopped.';
}

function requestDevice() {
	clearError();
	send('forge:sdr:request-device', { kind: sdrKind });
	ui.notice.textContent = `Approve ${sourceConfig().label} access in the shell prompt.`;
}

function fmtDevice(info) {
	if (!info) return 'no device';
	const label = info?.model ? `${info.name || 'Airspy'} ${info.model}` : info?.name || sourceConfig().label;
	return `${label} · ${info?.serialNumber || 'no serial'}`;
}

function handleBridge(event) {
	const data = event.data ?? {};
	if (data.type === 'forge:sdr:started') {
		granted = true;
		if (data.kind === 'rtl' || data.kind === 'hackrf') {
			sdrKind = data.kind;
		} else if (data.kind === 'airspy') {
			sdrKind = 'airspy';
			if (data.model === 'Mini') sdrSource = 'airspy-mini';
			else if (data.model === 'R2') sdrSource = 'airspy-r2';
			if (Array.isArray(data.sampleRates) && data.sampleRates.length) {
				populateSampleRates(
					data.sampleRates.filter((rate) => Number.isFinite(rate) && rate >= 1000000),
					data.sampleRateHz
				);
			}
		}
		ui.sdrKind.value = sdrSource;
		sdrFormat =
			data.sampleFormat === 'i8'
				? 'i8'
				: data.sampleFormat === 'u16le12'
					? 'u16le12'
					: data.sampleFormat === 'i16le12'
						? 'i16le12'
						: 'u8';
		worker?.postMessage({ type: 'format', format: sdrFormat });
		if (typeof data.biasTee === 'boolean') biasTeeOn = data.biasTee;
		ui.biasTee.checked = biasTeeOn;
		setRunning(true);
		ui.device.textContent = fmtDevice(data.info);
		ui.notice.textContent = `${sourceConfig().label} · ${sdrFormat} IQ · ${(data.sampleRateHz ?? sampleRate) / 1e6} MS/s`;
		return;
	}
	if (data.type === 'forge:sdr:iq' && data.data) {
		worker?.postMessage({ type: 'iq', data: data.data }, [data.data]);
		return;
	}
	if (data.type === 'forge:sdr:stopped') {
		setRunning(false);
		ui.notice.textContent = 'Receiver stopped. Bias tee is off.';
		return;
	}
	if (data.type === 'forge:sdr:bias-tee') {
		if (data.error) {
			biasTeeOn = false;
			ui.biasTee.checked = false;
			updateBiasReadout();
			showError(`Bias tee: ${data.error}`);
			ui.notice.textContent = 'Bias tee control failed; receiver is unchanged.';
			return;
		}
		biasTeeOn = data.enabled === true;
		ui.biasTee.checked = biasTeeOn;
		updateBiasReadout();
		clearError();
		ui.notice.textContent = biasTeeOn ? 'Bias tee enabled.' : 'Bias tee disabled.';
		return;
	}
	if (data.type === 'forge:sdr:error') {
		setRunning(false);
		showError(data.message || 'SDR error');
		if (/granted|device|SDR/i.test(data.message || '')) {
			ui.notice.textContent = `Select the ${sourceConfig().label} from the shell device prompt.`;
		}
		return;
	}
	if (data.type === 'forge:sdr:device-granted') {
		granted = true;
		if (data.kind === 'rtl' || data.kind === 'hackrf') {
			sdrKind = data.kind;
		} else if (data.kind === 'airspy') {
			sdrKind = 'airspy';
		}
		updateSourceControls();
		ui.device.textContent = fmtDevice(data.info);
		ui.notice.textContent = `${sourceConfig().label} connected. Press Start.`;
		clearError();
	}
}

window.addEventListener('message', (event) => {
	const data = event.data ?? {};
	if (data.type === 'forge:init') {
		ui.notice.textContent = `Signed in as ${data.session?.name ?? 'operator'}. Select and connect an SDR.`;
		return;
	}
	if (data.type === 'forge:port') {
		bridgePort = event.ports[0];
		bridgePort.onmessage = handleBridge;
		ui.start.disabled = false;
		return;
	}
});

function clampFrequency(value) {
	if (!Number.isFinite(value)) return centerHz;
	const source = sourceConfig();
	return Math.max(source.minHz, Math.min(source.maxHz, value));
}

function vfoOffset() {
	const half = sampleRate * 0.49;
	return Math.max(-half, Math.min(half, vfoHz - centerHz));
}

function postVfo() {
	worker?.postMessage({ type: 'vfo', offsetHz: vfoOffset() });
}

function clearDisplayData() {
	smoothedBins = null;
	fftFloor = -120;
	if (waterfallFront && waterfallBack) {
		for (const canvas of [waterfallFront, waterfallBack]) {
			const ctx = canvas.getContext('2d', { alpha: false });
			ctx.fillStyle = '#050a0e';
			ctx.fillRect(0, 0, WATERFALL_BINS, WATERFALL_ROWS);
		}
		waterfallDirty = true;
	}
	drawEmpty();
}

function setVfoValue(value, retuneIfOutside = true) {
	let next = clampFrequency(value);
	const half = sampleRate * 0.49;
	if (retuneIfOutside && Math.abs(next - centerHz) > half) {
		centerHz = next;
		next = centerHz;
		clearDisplayData();
		if (running) send('forge:sdr:tune', { frequencyHz: centerHz });
	}
	vfoHz = Math.max(centerHz - half, Math.min(centerHz + half, next));
	ui.frequency.value = (vfoHz / 1e6).toFixed(6);
	postVfo();
	updateReadouts();
	scheduleDraw();
}

function frequencyAtPointer(event) {
	const canvas = event.currentTarget instanceof HTMLCanvasElement ? event.currentTarget : ui.spectrum;
	const rect = canvas.getBoundingClientRect();
	if (!rect.width) return vfoHz;
	const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
	return centerHz + (fraction - 0.5) * sampleRate;
}

function beginVfoDrag(event) {
	if (event.button !== 0) return;
	event.preventDefault();
	vfoDragging = true;
	vfoDragTarget = event.currentTarget;
	vfoDragTarget?.classList.add('dragging-vfo');
	vfoDragTarget?.setPointerCapture?.(event.pointerId);
	setVfoValue(frequencyAtPointer(event), false);
}

function moveVfoDrag(event) {
	if (!vfoDragging) return;
	setVfoValue(frequencyAtPointer(event), false);
}

function endVfoDrag(event) {
	if (!vfoDragging) return;
	vfoDragging = false;
	vfoDragTarget?.classList.remove('dragging-vfo');
	vfoDragTarget?.releasePointerCapture?.(event.pointerId);
	vfoDragTarget = null;
}

function wireVfoSurface(surface) {
	surface.addEventListener('pointerdown', beginVfoDrag);
	surface.addEventListener('pointermove', moveVfoDrag);
	surface.addEventListener('pointerup', endVfoDrag);
	surface.addEventListener('pointercancel', endVfoDrag);
	surface.addEventListener('dblclick', recenterOnVfo);
}

function queueCenterTune() {
	if (!running || centerTuneTimer) return;
	centerTuneTimer = window.setTimeout(() => {
		centerTuneTimer = 0;
		if (running) send('forge:sdr:tune', { frequencyHz: centerHz });
	}, 50);
}

function flushCenterTune() {
	if (centerTuneTimer) {
		clearTimeout(centerTuneTimer);
		centerTuneTimer = 0;
	}
	if (running) send('forge:sdr:tune', { frequencyHz: centerHz });
}

function beginCenterDrag(event) {
	if (event.button !== 0) return;
	event.preventDefault();
	centerDragging = true;
	centerDragTarget = event.currentTarget;
	centerStartX = event.clientX;
	centerStartHz = centerHz;
	centerStartOffset = vfoHz - centerHz;
	centerDragTarget?.classList.add('dragging-center');
	centerDragTarget?.setPointerCapture?.(event.pointerId);
}

function moveCenterDrag(event) {
	if (!centerDragging) return;
	const rect = centerDragTarget?.getBoundingClientRect();
	if (!rect?.width) return;
	const deltaHz = ((event.clientX - centerStartX) / rect.width) * sampleRate;
	const previousCenter = centerHz;
	centerHz = clampFrequency(centerStartHz - deltaHz);
	vfoHz = clampFrequency(centerHz + centerStartOffset);
	// Move the visible trace immediately while the hardware coalesces retunes.
	shiftSpectrum(centerHz - previousCenter);
	ui.frequency.value = (vfoHz / 1e6).toFixed(6);
	updateReadouts();
	scheduleDraw();
	queueCenterTune();
}

function endCenterDrag(event) {
	if (!centerDragging) return;
	centerDragging = false;
	centerDragTarget?.classList.remove('dragging-center');
	centerDragTarget?.releasePointerCapture?.(event.pointerId);
	centerDragTarget = null;
	flushCenterTune();
}

function wireCenterSurface(surface) {
	surface.addEventListener('pointerdown', beginCenterDrag);
	surface.addEventListener('pointermove', moveCenterDrag);
	surface.addEventListener('pointerup', endCenterDrag);
	surface.addEventListener('pointercancel', endCenterDrag);
}

function recenterOnVfo() {
	centerHz = clampFrequency(vfoHz);
	vfoHz = centerHz;
	if (running) send('forge:sdr:tune', { frequencyHz: centerHz });
	clearDisplayData();
	updateReadouts();
	postVfo();
}

function applyFftHeight(clientY) {
	const rect = ui.display.getBoundingClientRect();
	const available = Math.max(210, rect.height - 24 - 8);
	const next = Math.min(Math.max(clientY - rect.top - 24, 120), available - 90);
	fftHeightPx = next;
	ui.display.style.gridTemplateRows = `24px ${next}px 8px minmax(90px, 1fr)`;
	scheduleDraw();
}

function beginSplitDrag(event) {
	if (event.button !== 0) return;
	event.preventDefault();
	splitDragging = true;
	ui.splitter.setPointerCapture?.(event.pointerId);
	applyFftHeight(event.clientY);
}

function moveSplitDrag(event) {
	if (!splitDragging) return;
	applyFftHeight(event.clientY);
}

function endSplitDrag(event) {
	if (!splitDragging) return;
	splitDragging = false;
	ui.splitter.releasePointerCapture?.(event.pointerId);
}

function zoomFft(event) {
	event.preventDefault();
	dbSpan = Math.max(20, Math.min(100, dbSpan * (event.deltaY > 0 ? 1.12 : 0.9)));
	scheduleDraw();
}

function wireControls() {
	wireVfoSurface(ui.spectrum);
	wireCenterSurface(ui.waterfall);
	ui.spectrum.addEventListener('wheel', zoomFft, { passive: false });
	ui.splitter.addEventListener('pointerdown', beginSplitDrag);
	ui.splitter.addEventListener('pointermove', moveSplitDrag);
	ui.splitter.addEventListener('pointerup', endSplitDrag);
	ui.splitter.addEventListener('pointercancel', endSplitDrag);
	ui.grant.addEventListener('click', requestDevice);
	ui.start.addEventListener('click', () => void start());
	ui.stop.addEventListener('click', stop);
	ui.sdrKind.addEventListener('change', () => {
		sdrSource = SDR_SOURCES[ui.sdrKind.value] ? ui.sdrKind.value : 'rtl';
		sdrKind = sourceConfig().kind;
		granted = false;
		populateSampleRates();
		centerHz = clampFrequency(centerHz);
		vfoHz = clampFrequency(vfoHz);
		ui.frequency.value = (vfoHz / 1e6).toFixed(6);
		ui.device.textContent = 'no device';
		ui.notice.textContent = `Select a ${sourceConfig().label} source and press Connect.`;
		updateSourceControls();
		updateReadouts();
		postVfo();
		scheduleDraw();
	});
	ui.hackrfLna.addEventListener('input', updateSourceControls);
	ui.hackrfVga.addEventListener('input', updateSourceControls);
	ui.airspyGain.addEventListener('input', updateSourceControls);
	ui.plutoGain.addEventListener('input', updateSourceControls);
	ui.biasTee.addEventListener('change', () => {
		biasTeeOn = ui.biasTee.checked;
		updateBiasReadout();
		if (running) {
			send('forge:sdr:bias-tee', { enabled: biasTeeOn });
			ui.notice.textContent = biasTeeOn ? 'Enabling bias tee…' : 'Disabling bias tee…';
		} else {
			ui.notice.textContent = biasTeeOn
				? 'Bias tee will be enabled when the receiver starts.'
				: 'Bias tee is off.';
		}
	});
	ui.frequency.addEventListener('change', () => {
		const next = Number(ui.frequency.value) * 1e6;
		if (Number.isFinite(next)) setVfoValue(next, true);
	});
	ui.sampleRate.addEventListener('change', () => {
		sampleRate = Number(ui.sampleRate.value);
		worker?.postMessage({ type: 'init', sampleRate, audioRate: 48000 });
		postVfo();
		updateReadouts();
		clearDisplayData();
	});
	for (const input of ui.modes) {
		input.addEventListener('change', () => {
			if (input.checked) setMode(Number(input.value));
		});
	}
	ui.bandwidth.addEventListener('change', () => {
		bandwidth = Number(ui.bandwidth.value);
		applyDspConfig();
		updateReadouts();
		scheduleDraw();
	});
	ui.ppm.addEventListener('change', () => {
		ppm = Number(ui.ppm.value) || 0;
		if (running) ui.notice.textContent = 'Stop and restart to apply PPM/gain changes.';
	});
	ui.squelch.addEventListener('input', () => {
		squelchOn = Number(ui.squelch.value) > -119;
		applyDspConfig();
		updateReadouts();
	});
	ui.volume.addEventListener('input', () => {
		volume = Number(ui.volume.value) / 100;
		applyDspConfig();
		updateReadouts();
	});
	window.addEventListener('resize', () => {
		if (fftHeightPx) applyFftHeight(ui.display.getBoundingClientRect().top + 24 + fftHeightPx);
		waterfallDirty = true;
		drawEmpty();
	});
}

function init() {
	makeContexts();
	const checkedMode = [...ui.modes].find((input) => input.checked);
	if (checkedMode) mode = Number(checkedMode.value);
	populateSampleRates();
	wireControls();
	updateReadouts();
	updateSourceControls();
	setRunning(false);
	window.parent.postMessage({ type: 'forge:ready' }, '*');
}

try {
	init();
} catch (error) {
	showError(error instanceof Error ? error.message : String(error));
}
