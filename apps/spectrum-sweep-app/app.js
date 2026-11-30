const $ = (id) => document.getElementById(id);
const ui = {
  status: $("sweep-status"),
  source: $("sweep-source"),
  bias: $("sweep-bias"),
  startBtn: $("sweep-start"),
  stopBtn: $("sweep-stop"),
  device: $("sweep-device"),
  error: $("sweep-error"),
  notice: $("sweep-notice"),
  startMHz: $("sweep-start-mhz"),
  stopMHz: $("sweep-stop-mhz"),
  dwell: $("sweep-dwell"),
  fft: $("sweep-fft"),
  airspyGain: $("sweep-airspy-gain"),
  airspyMode: $("sweep-airspy-mode"),
  airspyGainSlider: $("sweep-airspy-gain-slider"),
  airspyGainLabel: $("sweep-airspy-gain-label"),
  rtlGain: $("sweep-rtl-gain"),
  rtlAuto: $("sweep-rtl-auto"),
  rtlGainSlider: $("sweep-rtl-gain-slider"),
  rtlGainLabel: $("sweep-rtl-gain-label"),
  hackrfGain: $("sweep-hackrf-gain"),
  hackrfLna: $("sweep-hackrf-lna"),
  hackrfVga: $("sweep-hackrf-vga"),
  hackrfLnaLabel: $("sweep-hackrf-lna-label"),
  hackrfVgaLabel: $("sweep-hackrf-vga-label"),
  spanLabel: $("sweep-span-label"),
  segments: $("sweep-segments"),
  resolution: $("sweep-resolution"),
  time: $("sweep-time"),
  count: $("sweep-count"),
  marker: $("sweep-marker"),
  spectrum: $("sweep-spectrum"),
  waterfall: $("sweep-waterfall"),
  waterfallLabel: $("sweep-waterfall-label"),
  verdict: $("sweep-verdict"),
};

const PRESETS = {
  fm: [88, 108],
  air: [118, 137],
  "2m": [144, 148],
  "70cm": [430, 450],
  wide: [100, 200],
};
const SOURCE_RATE = { airspy: 10_000_000, rtl: 2_400_000, hackrf: 8_000_000 };
const GLOBAL_BINS = 2048;
const DB_FLOOR = -120;
const DB_CEIL = -20;
const WATERFALL_ROWS = 180;

let port = null;
let worker = null;
let running = false;
let starting = false;
let sweepGeneration = 0;
let sampleFormat = "u8";
let actualRate = 0;
let phase = "idle";
let activeSegmentId = null;
let segmentSeq = 0;
let segments = new Map();
let pendingWorkers = 0;
let spectrumBins = new Float32Array(GLOBAL_BINS).fill(DB_FLOOR);
let baseBins = new Float32Array(GLOBAL_BINS).fill(DB_FLOOR);
let waterfallRows = [];
let sweeps = 0;
let chartGeometry = null;
let hoverBin = null;
let lastSweepAt = 0;
let streamReady = false;
let startedGeneration = 0;
let tuneResolver = null;
let tuneTimer = 0;

function settingKey() {
  return "spectrum-sweep:settings";
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(settingKey()) || "null");
    if (!saved) return;
    if (typeof saved.source === "string" && SOURCE_RATE[saved.source])
      ui.source.value = saved.source;
    if (Number.isFinite(Number(saved.startMHz)))
      ui.startMHz.value = String(saved.startMHz);
    if (Number.isFinite(Number(saved.stopMHz)))
      ui.stopMHz.value = String(saved.stopMHz);
    if (saved.dwell) {
      const allowed = Array.from(ui.dwell.options, (option) => option.value);
      ui.dwell.value = allowed.includes(String(saved.dwell))
        ? String(saved.dwell)
        : "80";
    }
    if (saved.fft) ui.fft.value = String(saved.fft);
    ui.bias.checked = saved.bias === true;
    if (Number.isFinite(Number(saved.airspyGain)))
      ui.airspyGainSlider.value = String(saved.airspyGain);
    if (saved.airspyMode === "linear") ui.airspyMode.value = "linear";
    if (typeof saved.rtlAuto === "boolean") ui.rtlAuto.checked = saved.rtlAuto;
    if (Number.isFinite(Number(saved.rtlGain)))
      ui.rtlGainSlider.value = String(saved.rtlGain);
    if (Number.isFinite(Number(saved.hackrfLna)))
      ui.hackrfLna.value = String(saved.hackrfLna);
    if (Number.isFinite(Number(saved.hackrfVga)))
      ui.hackrfVga.value = String(saved.hackrfVga);
  } catch {
    // Local settings are optional.
  }
  updateRangeLabel();
  updateGainControls();
}

function saveSettings() {
  try {
    localStorage.setItem(
      settingKey(),
      JSON.stringify({
        source: ui.source.value,
        startMHz: Number(ui.startMHz.value),
        stopMHz: Number(ui.stopMHz.value),
        dwell: Number(ui.dwell.value),
        fft: Number(ui.fft.value),
        bias: ui.bias.checked,
        airspyGain: Number(ui.airspyGainSlider.value),
        airspyMode: ui.airspyMode.value,
        rtlAuto: ui.rtlAuto.checked,
        rtlGain: Number(ui.rtlGainSlider.value),
        hackrfLna: Number(ui.hackrfLna.value),
        hackrfVga: Number(ui.hackrfVga.value),
      }),
    );
  } catch {
    // Local settings are optional.
  }
}

function setStatus(value, error = false) {
  ui.status.textContent = `[${value}]`;
  ui.status.className = `state mono ${error ? "error" : value === "running" ? "running" : "ready"}`;
  setControls();
}

function setControls() {
  ui.startBtn.disabled = running || starting || !port;
  ui.stopBtn.disabled = !running && !starting;
  ui.source.disabled = running || starting;
  ui.startMHz.disabled = running || starting;
  ui.stopMHz.disabled = running || starting;
  ui.dwell.disabled = running || starting;
  ui.fft.disabled = running || starting;
  ui.bias.disabled = running || starting;
  ui.airspyMode.disabled = running || starting;
  ui.airspyGainSlider.disabled = running || starting;
  ui.rtlAuto.disabled = running || starting;
  ui.rtlGainSlider.disabled = running || starting || ui.rtlAuto.checked;
  ui.hackrfLna.disabled = running || starting;
  ui.hackrfVga.disabled = running || starting;
}

function setError(message = "") {
  ui.error.textContent = message;
  ui.error.hidden = !message;
}

function setNotice(message) {
  ui.notice.textContent = message;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function send(payload) {
  port?.postMessage(payload);
}

function parseRange() {
  const startMHz = Number(ui.startMHz.value);
  const stopMHz = Number(ui.stopMHz.value);
  if (
    !Number.isFinite(startMHz) ||
    !Number.isFinite(stopMHz) ||
    startMHz <= 0 ||
    stopMHz <= startMHz
  ) {
    throw new Error("enter a valid start and stop frequency");
  }
  if ((stopMHz - startMHz) * 1e6 > 6_000_000_000) {
    throw new Error("range is too large");
  }
  return {
    startHz: Math.round(startMHz * 1e6),
    stopHz: Math.round(stopMHz * 1e6),
  };
}

function updateRangeLabel() {
  try {
    const range = parseRange();
    ui.spanLabel.textContent = formatHz(range.stopHz - range.startHz);
  } catch {
    ui.spanLabel.textContent = "—";
  }
}

function formatHz(hz) {
  if (!Number.isFinite(hz)) return "—";
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(3)} GHz`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(3)} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(1)} kHz`;
  return `${Math.round(hz)} Hz`;
}

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker("./sweep-worker.js");
  worker.onmessage = (event) => {
    const data = event.data;
    if (!data || data.type !== "bins") return;
    pendingWorkers = Math.max(0, pendingWorkers - 1);
    const segment = segments.get(data.id);
    if (!segment) return;
    if (!segment.power) segment.power = new Float32Array(data.power.length);
    for (let index = 0; index < data.power.length; index += 1) {
      segment.power[index] += data.power[index];
    }
    segment.count += 1;
  };
  worker.onerror = (event) => {
    setError(`FFT worker error: ${event.message || "failed to load"}`);
    phase = "idle";
  };
  return worker;
}

function generationMatches() {
  return running && startedGeneration === sweepGeneration;
}

function sourceOptions() {
  const source = ui.source.value;
  const base = {
    kind: source,
    frequencyHz: 100_000_000,
    sampleRateHz: SOURCE_RATE[source],
    blockBytes: source === "rtl" ? 8192 : 262144,
  };
  const bias = ui.bias.checked;
  if (source === "airspy") {
    return {
      ...base,
      gainMode: ui.airspyMode.value,
      gainDb: Number(ui.airspyGainSlider.value),
      biasTee: bias,
    };
  }
  if (source === "hackrf") {
    return {
      ...base,
      lnaGain: Number(ui.hackrfLna.value),
      vgaGain: Number(ui.hackrfVga.value),
      amp: false,
      antenna: bias,
    };
  }
  return {
    ...base,
    autoGain: ui.rtlAuto.checked,
    gainDb: ui.rtlAuto.checked ? undefined : Number(ui.rtlGainSlider.value),
    ppm: 0,
    biasTee: bias,
  };
}

function updateGainControls() {
  const source = ui.source.value;
  ui.airspyGain.hidden = source !== "airspy";
  ui.rtlGain.hidden = source !== "rtl";
  ui.hackrfGain.hidden = source !== "hackrf";
  ui.airspyGainLabel.textContent = ui.airspyGainSlider.value;
  ui.rtlGainLabel.textContent = ui.rtlAuto.checked
    ? "auto"
    : ui.rtlGainSlider.value + " dB";
  ui.rtlGainSlider.disabled = running || starting || ui.rtlAuto.checked;
  ui.hackrfLnaLabel.textContent = ui.hackrfLna.value;
  ui.hackrfVgaLabel.textContent = ui.hackrfVga.value;
}

async function startSweep() {
  if (!port || running || starting) return;
  let range;
  try {
    range = parseRange();
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
    return;
  }
  setError("");
  starting = true;
  running = true;
  streamReady = false;
  sweepGeneration += 1;
  waterfallRows = [];
  sweeps = 0;
  baseBins = new Float32Array(GLOBAL_BINS).fill(DB_FLOOR);
  spectrumBins = Float32Array.from(baseBins);
  setStatus("connecting");
  setNotice(
    `Opening ${ui.source.options[ui.source.selectedIndex]?.text ?? ui.source.value}…`,
  );
  ensureWorker();
  saveSettings();
  const midpoint = Math.round((range.startHz + range.stopHz) / 2);
  send({
    type: "forge:sdr:start",
    options: { ...sourceOptions(), frequencyHz: midpoint },
  });
}

async function stopSweep() {
  running = false;
  starting = false;
  streamReady = false;
  sweepGeneration += 1;
  phase = "idle";
  if (tuneResolver) {
    const resolve = tuneResolver;
    tuneResolver = null;
    clearTimeout(tuneTimer);
    resolve();
  }
  activeSegmentId = null;
  send({ type: "forge:sdr:stop" });
  setStatus("idle");
  setNotice("Sweep stopped.");
}

function tuneTo(frequencyHz) {
  return new Promise((resolve) => {
    if (tuneResolver) tuneResolver();
    clearTimeout(tuneTimer);
    tuneResolver = resolve;
    tuneTimer = setTimeout(() => {
      tuneResolver = null;
      resolve();
    }, 700);
    send({ type: "forge:sdr:tune", frequencyHz });
  });
}

function sweepCenters(startHz, stopHz, sampleRate) {
  const usable = sampleRate * 0.8;
  const centers = [];
  if (stopHz - startHz <= usable) {
    centers.push(Math.round((startHz + stopHz) / 2));
    return { centers, usable };
  }
  for (
    let center = startHz + usable / 2;
    center - usable / 2 < stopHz;
    center += usable
  ) {
    centers.push(Math.round(center));
  }
  if (centers.length === 0) centers.push(Math.round((startHz + stopHz) / 2));
  return { centers, usable };
}

async function waitForSegment(segment, timeout = 420) {
  const waitStarted = performance.now();
  while (
    running &&
    segment.count === 0 &&
    performance.now() - waitStarted < timeout
  ) {
    await delay(12);
  }
}

function applySegment(segment, range, rate, usable, target) {
  if (!segment.power || !segment.count) return;
  const count = segment.count;
  const span = Math.max(1, range.stopHz - range.startHz);
  for (let bin = 0; bin < segment.power.length; bin += 1) {
    const shifted =
      bin < segment.power.length / 2 ? bin : bin - segment.power.length;
    const offset = (shifted / segment.power.length) * rate;
    if (Math.abs(offset) > usable / 2) continue;
    const frequency = segment.center + offset;
    if (frequency < range.startHz || frequency > range.stopHz) continue;
    const globalIndex = Math.round(
      ((frequency - range.startHz) / span) * (GLOBAL_BINS - 1),
    );
    if (globalIndex < 0 || globalIndex >= GLOBAL_BINS) continue;
    const value = segment.power[bin] / count;
    if (value > target[globalIndex]) target[globalIndex] = value;
  }
}

async function sweepLoop(generation) {
  if (!running || generation !== sweepGeneration) return;
  let range;
  try {
    range = parseRange();
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
    await stopSweep();
    return;
  }
  const rate = actualRate || SOURCE_RATE[ui.source.value];
  const fftSize = Number(ui.fft.value) || 1024;
  const dwell = Number(ui.dwell.value) || 80;
  const settle = Math.max(25, Math.round(dwell * 0.3));
  const { centers, usable } = sweepCenters(range.startHz, range.stopHz, rate);
  segments = new Map();
  pendingWorkers = 0;
  spectrumBins = Float32Array.from(baseBins);
  const started = performance.now();
  ui.segments.textContent = String(centers.length);
  ui.resolution.textContent = `${Math.round(rate / fftSize)} Hz`;

  for (let index = 0; index < centers.length; index += 1) {
    if (!running || generation !== sweepGeneration) return;
    const center = centers[index];
    const segment = { id: ++segmentSeq, center, power: null, count: 0 };
    segments.set(segment.id, segment);
    await tuneTo(center);
    phase = "settling";
    setNotice(
      `Sweeping ${index + 1} / ${centers.length} · ${formatHz(center)}`,
    );
    await delay(settle);
    if (!running || generation !== sweepGeneration) return;
    phase = "collecting";
    activeSegmentId = segment.id;
    await delay(dwell);
    phase = "idle";
    activeSegmentId = null;
    await waitForSegment(segment);
    ui.time.textContent = `${((performance.now() - started) / 1000).toFixed(1)} s`;
    ui.waterfallLabel.textContent = `sweep in progress · ${index + 1}/${centers.length} segments`;
  }

  if (!running || generation !== sweepGeneration) return;
  const next = Float32Array.from(baseBins);
  for (const segment of segments.values())
    applySegment(segment, range, rate, usable, next);
  waterfallRows.unshift(Float32Array.from(next));
  if (waterfallRows.length > WATERFALL_ROWS)
    waterfallRows.length = WATERFALL_ROWS;
  baseBins = Float32Array.from(next);
  spectrumBins = next;
  sweeps += 1;
  lastSweepAt = performance.now();
  ui.count.textContent = String(sweeps);
  ui.waterfallLabel.textContent = `${sweeps} sweep${sweeps === 1 ? "" : "s"} · ${centers.length} segments`;
  ui.verdict.textContent = `[ ${centers.length} segments · ${formatHz(range.stopHz - range.startHz)} span · ${Math.round(rate / fftSize)} Hz bins ]`;
  drawSpectrum();
  drawWaterfall();
  if (running && generation === sweepGeneration) {
    await delay(20);
    void sweepLoop(generation);
  }
}

function drawSpectrum() {
  const canvas = ui.spectrum;
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const left = 42;
  const right = 12;
  const top = 12;
  const bottom = 24;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const x = (index) => left + (index / (GLOBAL_BINS - 1)) * plotWidth;
  const y = (db) =>
    top +
    (1 - Math.max(0, Math.min(1, (db - DB_FLOOR) / (DB_CEIL - DB_FLOOR)))) *
      plotHeight;
  ctx.font = "9px ui-monospace, monospace";
  ctx.strokeStyle = "rgba(36,49,61,.8)";
  ctx.fillStyle = "#7d8e9b";
  ctx.lineWidth = 1;
  for (let row = 0; row <= 5; row += 1) {
    const db = DB_FLOOR + ((DB_CEIL - DB_FLOOR) * row) / 5;
    const py = y(db);
    ctx.beginPath();
    ctx.moveTo(left, py);
    ctx.lineTo(width - right, py);
    ctx.stroke();
    ctx.fillText(`${Math.round(db)}`, 8, py + 3);
  }
  for (let col = 0; col <= 4; col += 1) {
    const px = left + (plotWidth * col) / 4;
    ctx.beginPath();
    ctx.moveTo(px, top);
    ctx.lineTo(px, top + plotHeight);
    ctx.stroke();
    const hz = (() => {
      try {
        const range = parseRange();
        return range.startHz + ((range.stopHz - range.startHz) * col) / 4;
      } catch {
        return 0;
      }
    })();
    ctx.textAlign = col === 0 ? "left" : col === 4 ? "right" : "center";
    ctx.fillText(formatHz(hz), px, height - 6);
  }
  ctx.beginPath();
  for (let index = 0; index < GLOBAL_BINS; index += 1) {
    const px = x(index);
    const py = y(spectrumBins[index]);
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  const gradient = ctx.createLinearGradient(0, top, 0, top + plotHeight);
  gradient.addColorStop(0, "rgba(99,230,255,.18)");
  gradient.addColorStop(1, "rgba(99,230,255,0)");
  ctx.lineTo(x(GLOBAL_BINS - 1), top + plotHeight);
  ctx.lineTo(left, top + plotHeight);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.beginPath();
  for (let index = 0; index < GLOBAL_BINS; index += 1) {
    const px = x(index);
    const py = y(spectrumBins[index]);
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = "#63e6ff";
  ctx.lineWidth = 1.3;
  ctx.stroke();
  if (hoverBin !== null) {
    const px = x(hoverBin);
    ctx.strokeStyle = "rgba(255,255,255,.45)";
    ctx.beginPath();
    ctx.moveTo(px, top);
    ctx.lineTo(px, top + plotHeight);
    ctx.stroke();
  }
  chartGeometry = { left, top, width: plotWidth, height: plotHeight };
}

function drawWaterfall() {
  const canvas = ui.waterfall;
  const rows = waterfallRows;
  if (!rows.length) return;
  const rowHeight = 2;
  canvas.width = GLOBAL_BINS;
  canvas.height = WATERFALL_ROWS * rowHeight;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const image = ctx.createImageData(GLOBAL_BINS, canvas.height);
  for (let row = 0; row < rows.length; row += 1) {
    const values = rows[row];
    for (let repeat = 0; repeat < rowHeight; repeat += 1) {
      const pixelRow = row * rowHeight + repeat;
      for (let col = 0; col < GLOBAL_BINS; col += 1) {
        const value = Math.max(
          0,
          Math.min(1, (values[col] - DB_FLOOR) / (DB_CEIL - DB_FLOOR)),
        );
        const offset = (pixelRow * GLOBAL_BINS + col) * 4;
        if (value < 0.28) {
          image.data[offset] = 2;
          image.data[offset + 1] = 20 + Math.round(value * 80);
          image.data[offset + 2] = 28 + Math.round(value * 120);
        } else if (value < 0.68) {
          image.data[offset] = Math.round(30 + value * 100);
          image.data[offset + 1] = Math.round(150 + value * 100);
          image.data[offset + 2] = Math.round(180 + value * 70);
        } else {
          image.data[offset] = Math.round(210 + value * 45);
          image.data[offset + 1] = Math.round(190 + value * 60);
          image.data[offset + 2] = Math.round(80 + value * 100);
        }
        image.data[offset + 3] = 255;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
}

function pointerBin(event) {
  if (!chartGeometry) return null;
  const rect = ui.spectrum.getBoundingClientRect();
  const x = event.clientX - rect.left;
  if (x < chartGeometry.left || x > chartGeometry.left + chartGeometry.width)
    return null;
  return Math.round(
    ((x - chartGeometry.left) / chartGeometry.width) * (GLOBAL_BINS - 1),
  );
}

ui.spectrum.addEventListener("pointermove", (event) => {
  const bin = pointerBin(event);
  hoverBin = bin;
  if (bin === null) ui.marker.textContent = "move over the spectrum to inspect";
  else {
    const range = (() => {
      try {
        return parseRange();
      } catch {
        return null;
      }
    })();
    if (range) {
      const hz =
        range.startHz +
        ((range.stopHz - range.startHz) * bin) / (GLOBAL_BINS - 1);
      ui.marker.textContent = `${formatHz(hz)} · ${spectrumBins[bin].toFixed(1)} dB`;
    }
  }
  drawSpectrum();
});
ui.spectrum.addEventListener("pointerleave", () => {
  hoverBin = null;
  ui.marker.textContent = "move over the spectrum to inspect";
  drawSpectrum();
});

for (const input of [
  ui.airspyMode,
  ui.airspyGainSlider,
  ui.rtlAuto,
  ui.rtlGainSlider,
  ui.hackrfLna,
  ui.hackrfVga,
]) {
  input.addEventListener("input", () => {
    updateGainControls();
    saveSettings();
  });
  input.addEventListener("change", () => {
    updateGainControls();
    saveSettings();
  });
}

ui.startBtn.addEventListener("click", () => void startSweep());
ui.stopBtn.addEventListener("click", () => void stopSweep());
ui.source.addEventListener("change", () => {
  saveSettings();
  updateRangeLabel();
  updateGainControls();
});
for (const input of [ui.startMHz, ui.stopMHz, ui.dwell, ui.fft]) {
  input.addEventListener("change", () => {
    updateRangeLabel();
    saveSettings();
  });
}
document.querySelectorAll(".presets button").forEach((button) => {
  button.addEventListener("click", () => {
    const preset = PRESETS[button.dataset.preset];
    if (!preset) return;
    ui.startMHz.value = String(preset[0]);
    ui.stopMHz.value = String(preset[1]);
    document
      .querySelectorAll(".presets button")
      .forEach((item) => item.classList.toggle("selected", item === button));
    updateRangeLabel();
    saveSettings();
  });
});
if ("ResizeObserver" in window) {
  const observer = new ResizeObserver(() => drawSpectrum());
  observer.observe(ui.spectrum);
}

window.addEventListener("message", (event) => {
  const data = event.data;
  if (data?.type === "forge:init") {
    loadSettings();
    return;
  }
  if (data?.type === "forge:port") {
    port = event.ports[0] ?? null;
    if (!port) return;
    port.onmessage = (message) => {
      const payload = message.data;
      if (payload?.type === "forge:sdr:started") {
        actualRate =
          Number(payload.sampleRateHz) || SOURCE_RATE[ui.source.value];
        sampleFormat = payload.sampleFormat === "i8" ? "i8" : "u8";
        ui.device.textContent = `${payload.info?.name ?? ui.source.value} · ${(actualRate / 1e6).toFixed(3)} MS/s`;
        starting = false;
        running = true;
        streamReady = false;
        startedGeneration = sweepGeneration;
        setStatus("running");
        setNotice(
          `Waiting for ${ui.source.options[ui.source.selectedIndex]?.text ?? ui.source.value} data…`,
        );
      } else if (payload?.type === "forge:sdr:tuned") {
        if (tuneResolver) {
          const resolve = tuneResolver;
          tuneResolver = null;
          clearTimeout(tuneTimer);
          resolve();
        }
      } else if (
        payload?.type === "forge:sdr:iq" &&
        payload.data instanceof ArrayBuffer
      ) {
        if (!streamReady && running && startedGeneration === sweepGeneration) {
          streamReady = true;
          setTimeout(() => {
            if (running && startedGeneration === sweepGeneration) {
              void sweepLoop(startedGeneration);
            }
          }, 80);
          return;
        }
        if (phase !== "collecting" || activeSegmentId === null || !worker)
          return;
        pendingWorkers += 1;
        worker.postMessage(
          {
            type: "iq",
            id: activeSegmentId,
            fftSize: Number(ui.fft.value) || 1024,
            format: sampleFormat,
            samples: payload.data,
          },
          [payload.data],
        );
      } else if (payload?.type === "forge:sdr:error") {
        running = false;
        starting = false;
        streamReady = false;
        phase = "idle";
        setStatus("error", true);
        setError(payload.message || "SDR stream failed");
      } else if (payload?.type === "forge:sdr:stopped") {
        running = false;
        starting = false;
        streamReady = false;
        phase = "idle";
        setStatus("idle");
      }
    };
    port.start?.();
    setControls();
  }
});

loadSettings();
setStatus("idle");
window.parent.postMessage({ type: "forge:ready" }, "*");
