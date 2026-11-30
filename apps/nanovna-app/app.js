import {
  NanoVnaSession,
  VnaError,
  analyzeSweep,
  buildCalibration,
  calibrationMatches,
  formatHz,
  formatImpedance,
  summarize,
} from "./vna.js";
import { toTouchstone } from "./touchstone.js";

const $ = (id) => document.getElementById(id);
const ui = {
  status: $("vna-status"),
  connect: $("vna-connect"),
  disconnect: $("vna-disconnect"),
  device: $("vna-device"),
  error: $("vna-error"),
  toast: $("vna-toast"),
  model: $("vna-model"),
  calCard: $("vna-calibration-card"),
  calStatus: $("vna-cal-status"),
  calDetail: $("vna-cal-detail"),
  start: $("vna-start"),
  stop: $("vna-stop"),
  points: $("vna-points"),
  view: $("vna-view"),
  sweepStart: $("vna-start-sweep"),
  sweepStop: $("vna-stop-sweep"),
  calibrate: $("vna-calibrate"),
  export: $("vna-export"),
  resetCal: $("vna-reset-cal"),
  calPanel: $("vna-cal-panel"),
  calClose: $("vna-cal-close"),
  calMessage: $("vna-cal-message"),
  calApply: $("vna-cal-apply"),
  swr: $("vna-swr"),
  swrNote: $("vna-swr-note"),
  resonance: $("vna-resonance"),
  impedance: $("vna-impedance"),
  phase: $("vna-phase"),
  bandwidth: $("vna-bandwidth"),
  returnLoss: $("vna-return-loss"),
  chartTitle: $("vna-chart-title"),
  marker: $("vna-marker"),
  chart: $("vna-chart"),
  empty: $("vna-empty"),
  verdict: $("vna-verdict"),
};

const PRESETS = {
  hf: [1, 30],
  "6m": [50, 54],
  "2m": [144, 148],
  "70cm": [430, 450],
  gmrs: [462, 468],
  air: [118, 137],
};

let port = null;
let bridgeReady = false;
let ready = false;
let userId = "anonymous";
let appVersion = "";
let session = null;
let deviceInfo = null;
let connected = false;
let connecting = false;
let running = false;
let sweepPromise = null;
let sweepToken = 0;
let settings = { startMHz: 144, stopMHz: 148, points: 101, view: "swr" };
let calibration = null;
let capture = null;
let lastSweep = [];
let analyzed = [];
let chartGeometry = null;
let hoverIndex = null;
let pendingFile = null;
let resizeObserver = null;

function key(name) {
  return `spectrum-vna:${name}:${userId}`;
}

function setStatus(value) {
  ui.status.textContent = `[${value}]`;
  ui.status.className = `state mono ${value}`;
  setControls();
}

function setError(message = "") {
  ui.error.textContent = message;
  ui.error.hidden = !message;
}

function setToast(message = "") {
  ui.toast.textContent = message;
  ui.toast.hidden = !message;
  if (message) {
    window.clearTimeout(setToast.timer);
    setToast.timer = window.setTimeout(() => setToast(""), 4200);
  }
}
setToast.timer = 0;

function setControls() {
  ui.connect.disabled = !port || connected || connecting;
  ui.disconnect.disabled = !connected;
  ui.start.disabled = !connected || running || connecting;
  ui.stop.disabled = !connected || !running;
  ui.calibrate.disabled = !connected || connecting;
  ui.export.disabled = !analyzed.length || !port;
  ui.resetCal.disabled = !calibration || running;
}

function readSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem(key("settings")) || "null");
    if (!stored || typeof stored !== "object") return;
    settings = {
      startMHz: Number(stored.startMHz) || 144,
      stopMHz: Number(stored.stopMHz) || 148,
      points: Number(stored.points) || 101,
      view: stored.view === "smith" ? "smith" : "swr",
    };
    ui.start.value = String(settings.startMHz);
    ui.stop.value = String(settings.stopMHz);
    ui.points.value = String(settings.points);
    ui.view.value = settings.view;
  } catch {
    settings = { startMHz: 144, stopMHz: 148, points: 101, view: "swr" };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(key("settings"), JSON.stringify(settings));
  } catch {
    // Local settings are optional.
  }
}

function readCalibration() {
  try {
    const stored = JSON.parse(
      localStorage.getItem(key("calibration")) || "null",
    );
    if (!stored || !stored.standards) return;
    const terms = buildCalibration(
      stored.standards.open,
      stored.standards.short,
      stored.standards.load,
    );
    calibration = {
      startHz: Number(stored.startHz),
      stopHz: Number(stored.stopHz),
      points: Number(stored.points),
      standards: stored.standards,
      terms,
      createdAt: stored.createdAt || "",
    };
  } catch {
    calibration = null;
  }
}

function writeCalibration() {
  if (!calibration) {
    localStorage.removeItem(key("calibration"));
    return;
  }
  try {
    localStorage.setItem(
      key("calibration"),
      JSON.stringify({
        startHz: calibration.startHz,
        stopHz: calibration.stopHz,
        points: calibration.points,
        standards: calibration.standards,
        createdAt: calibration.createdAt,
      }),
    );
  } catch {
    setError("Calibration is too large for this browser storage.");
  }
}

function rangeInputs() {
  const startMHz = Number(ui.start.value);
  const stopMHz = Number(ui.stop.value);
  const points = Number(ui.points.value);
  if (
    !Number.isFinite(startMHz) ||
    !Number.isFinite(stopMHz) ||
    !Number.isFinite(points)
  ) {
    throw new VnaError("enter a valid frequency range and point count");
  }
  if (startMHz <= 0 || stopMHz <= startMHz) {
    throw new VnaError("stop frequency must be above start frequency");
  }
  if (deviceInfo) {
    if (startMHz * 1e6 < deviceInfo.minHz || stopMHz * 1e6 > deviceInfo.maxHz) {
      throw new VnaError(
        `range must stay within ${formatHz(deviceInfo.minHz)} to ${formatHz(deviceInfo.maxHz)}`,
      );
    }
    if (points > deviceInfo.points) {
      throw new VnaError(
        `this NanoVNA supports at most ${deviceInfo.points} points`,
      );
    }
  }
  return {
    startHz: Math.round(startMHz * 1e6),
    stopHz: Math.round(stopMHz * 1e6),
    points,
  };
}

function calibrationForRange(range) {
  if (!calibration) return null;
  return calibrationMatches(
    calibration,
    range.startHz,
    range.stopHz,
    range.points,
  )
    ? calibration.terms
    : null;
}

function updateCalCard(range = null) {
  ui.calCard.classList.remove("good", "bad");
  if (!calibration) {
    ui.calStatus.textContent = "No calibration loaded";
    ui.calDetail.textContent =
      "Run Open, Short, and 50 Ω Load at the antenna connector for meaningful SWR.";
    return;
  }
  const matches = range ? calibrationForRange(range) : null;
  if (range && !matches) {
    ui.calCard.classList.add("bad");
    ui.calStatus.textContent = "Calibration does not match this sweep";
    ui.calDetail.textContent = `Saved for ${formatHz(calibration.startHz)}–${formatHz(calibration.stopHz)} at ${calibration.points} points. Recalibrate after changing the range.`;
    return;
  }
  ui.calCard.classList.add("good");
  ui.calStatus.textContent = "Calibration loaded";
  ui.calDetail.textContent = `${formatHz(calibration.startHz)}–${formatHz(calibration.stopHz)} · ${calibration.points} points`;
}

function renderSummary() {
  const summary = summarize(analyzed);
  const range = safeRange();
  const hasCal = range ? Boolean(calibrationForRange(range)) : false;
  if (!summary) {
    ui.swr.textContent = "—";
    ui.swrNote.textContent = "no sweep";
    ui.resonance.textContent = "—";
    ui.impedance.textContent = "—";
    ui.phase.textContent = "—";
    ui.bandwidth.textContent = "—";
    ui.returnLoss.textContent = "—";
    ui.verdict.textContent = "[ waiting for measurements ]";
    ui.empty.hidden = false;
    return;
  }
  const min = summary.min;
  ui.swr.textContent = min.swr.toFixed(2);
  ui.swrNote.textContent = hasCal ? "calibrated" : "raw — needs calibration";
  ui.resonance.textContent = formatHz(min.frequencyHz);
  ui.impedance.textContent = formatImpedance(min.z);
  ui.phase.textContent = `phase ${min.phaseDeg.toFixed(1)}°`;
  ui.bandwidth.textContent = summary.bandwidthHz
    ? formatHz(summary.bandwidthHz)
    : "not in range";
  ui.returnLoss.textContent = `return loss ${min.returnLoss.toFixed(1)} dB`;
  ui.empty.hidden = true;

  if (!hasCal) {
    ui.verdict.textContent =
      "[ uncalibrated ] The analyzer is showing the raw measurement. Connect Open, Short, and 50 Ω Load to remove the fixture and cable response.";
    return;
  }
  const swr = min.swr;
  const quality =
    swr <= 1.5 ? "strong match" : swr <= 2 ? "usable match" : "poor match";
  const edge = summary.atRangeEdge
    ? " The minimum sits at the edge of this sweep."
    : "";
  const bandwidth = summary.bandwidthHz
    ? ` The 2:1 bandwidth is ${formatHz(summary.bandwidthHz)}.`
    : " No 2:1 bandwidth is visible inside this range.";
  ui.verdict.textContent = `[ ${quality} ] Minimum SWR ${swr.toFixed(2)} at ${formatHz(min.frequencyHz)}.${bandwidth}${edge}`;
}

function safeRange() {
  try {
    return rangeInputs();
  } catch {
    return null;
  }
}

function applySweep(raw) {
  const range = safeRange();
  if (!range) return;
  lastSweep = raw;
  const terms = calibrationForRange(range);
  analyzed = analyzeSweep(raw, terms);
  updateCalCard(range);
  renderSummary();
  drawChart();
  setControls();
}

function drawChart() {
  const canvas = ui.chart;
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));
  if (
    canvas.width !== Math.floor(width * dpr) ||
    canvas.height !== Math.floor(height * dpr)
  ) {
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }
  const context = canvas.getContext("2d");
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  if (!analyzed.length) {
    chartGeometry = null;
    return;
  }
  if (ui.view.value === "smith") drawSmith(context, width, height);
  else drawSwr(context, width, height);
}

function drawSwr(context, width, height) {
  const margin = { left: 50, right: 18, top: 18, bottom: 32 };
  const chartWidth = width - margin.left - margin.right;
  const chartHeight = height - margin.top - margin.bottom;
  const minF = analyzed[0].frequencyHz;
  const maxF = analyzed[analyzed.length - 1].frequencyHz;
  const span = Math.max(1, maxF - minF);
  const yMax = 10;
  const x = (frequency) =>
    margin.left + ((frequency - minF) / span) * chartWidth;
  const y = (swr) =>
    margin.top +
    chartHeight -
    ((Math.min(yMax, Math.max(1, swr)) - 1) / (yMax - 1)) * chartHeight;

  context.save();
  context.font = "10px ui-monospace, monospace";
  context.fillStyle = "#7c8d9b";
  context.strokeStyle = "rgba(36,48,60,0.75)";
  context.lineWidth = 1;
  for (let value = 1; value <= yMax; value += 1) {
    const py = y(value);
    context.beginPath();
    context.moveTo(margin.left, py);
    context.lineTo(width - margin.right, py);
    context.stroke();
    if (value % 2 === 0 || value === 1) {
      context.fillText(String(value), 20, py + 3);
    }
  }
  for (let index = 0; index <= 4; index += 1) {
    const frequency = minF + (span * index) / 4;
    const px = x(frequency);
    context.beginPath();
    context.moveTo(px, margin.top);
    context.lineTo(px, margin.top + chartHeight);
    context.stroke();
    context.fillStyle = "#7c8d9b";
    context.textAlign = index === 0 ? "left" : index === 4 ? "right" : "center";
    context.fillText(shortFrequency(frequency), px, height - 10);
  }

  context.beginPath();
  analyzed.forEach((point, index) => {
    const px = x(point.frequencyHz);
    const py = y(point.swr);
    if (index === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  });
  const gradient = context.createLinearGradient(
    0,
    margin.top,
    0,
    margin.top + chartHeight,
  );
  gradient.addColorStop(0, "rgba(98,230,255,0.18)");
  gradient.addColorStop(1, "rgba(98,230,255,0)");
  context.lineTo(
    x(analyzed[analyzed.length - 1].frequencyHz),
    margin.top + chartHeight,
  );
  context.lineTo(x(analyzed[0].frequencyHz), margin.top + chartHeight);
  context.closePath();
  context.fillStyle = gradient;
  context.fill();
  context.beginPath();
  analyzed.forEach((point, index) => {
    const px = x(point.frequencyHz);
    const py = y(point.swr);
    if (index === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  });
  context.strokeStyle = "#62e6ff";
  context.lineWidth = 2;
  context.stroke();

  const summary = summarize(analyzed);
  if (summary) {
    const markerX = x(summary.min.frequencyHz);
    const markerY = y(summary.min.swr);
    context.strokeStyle = "rgba(255,196,107,0.45)";
    context.setLineDash([3, 4]);
    context.beginPath();
    context.moveTo(markerX, margin.top);
    context.lineTo(markerX, margin.top + chartHeight);
    context.stroke();
    context.setLineDash([]);
    context.fillStyle = "#ffc46b";
    context.beginPath();
    context.arc(markerX, markerY, 4, 0, Math.PI * 2);
    context.fill();
  }
  if (hoverIndex !== null && analyzed[hoverIndex]) {
    const point = analyzed[hoverIndex];
    const px = x(point.frequencyHz);
    const py = y(point.swr);
    context.strokeStyle = "rgba(255,255,255,0.55)";
    context.beginPath();
    context.moveTo(px, margin.top);
    context.lineTo(px, margin.top + chartHeight);
    context.stroke();
    context.fillStyle = "#ffffff";
    context.beginPath();
    context.arc(px, py, 3, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
  chartGeometry = {
    left: margin.left,
    top: margin.top,
    width: chartWidth,
    height: chartHeight,
    minF,
    span,
  };
}

function drawSmith(context, width, height) {
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.max(20, Math.min(width, height) / 2 - 28);
  context.save();
  context.strokeStyle = "rgba(36,48,60,0.9)";
  context.fillStyle = "#070b10";
  context.lineWidth = 1;
  context.beginPath();
  context.arc(cx, cy, radius, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.strokeStyle = "rgba(98,230,255,0.22)";
  context.beginPath();
  context.moveTo(cx - radius, cy);
  context.lineTo(cx + radius, cy);
  context.moveTo(cx, cy - radius);
  context.lineTo(cx, cy + radius);
  context.stroke();
  for (const gamma of [0.25, 0.5, 0.75]) {
    context.beginPath();
    context.arc(cx, cy, radius * gamma, 0, Math.PI * 2);
    context.stroke();
  }
  context.beginPath();
  analyzed.forEach((point, index) => {
    const px = cx + point.gamma.re * radius;
    const py = cy - point.gamma.im * radius;
    if (index === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  });
  context.strokeStyle = "#62e6ff";
  context.lineWidth = 1.7;
  context.stroke();
  const summary = summarize(analyzed);
  if (summary) {
    const px = cx + summary.min.gamma.re * radius;
    const py = cy - summary.min.gamma.im * radius;
    context.fillStyle = "#ffc46b";
    context.beginPath();
    context.arc(px, py, 4, 0, Math.PI * 2);
    context.fill();
  }
  if (hoverIndex !== null && analyzed[hoverIndex]) {
    const point = analyzed[hoverIndex];
    const px = cx + point.gamma.re * radius;
    const py = cy - point.gamma.im * radius;
    context.fillStyle = "#ffffff";
    context.beginPath();
    context.arc(px, py, 3, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
  chartGeometry = null;
}

function shortFrequency(hz) {
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(2)}G`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(1)}M`;
  return `${Math.round(hz / 1e3)}k`;
}

function updateMarker(index) {
  hoverIndex = index;
  if (index === null || !analyzed[index]) {
    ui.marker.textContent = "move over the chart to inspect";
  } else {
    const point = analyzed[index];
    ui.marker.textContent = `${formatHz(point.frequencyHz)} · SWR ${point.swr.toFixed(2)} · ${formatImpedance(point.z)}`;
  }
  drawChart();
}

function pointerIndex(event) {
  if (!chartGeometry) return null;
  const rect = ui.chart.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const ratio = Math.max(
    0,
    Math.min(1, (x - chartGeometry.left) / chartGeometry.width),
  );
  const frequency = chartGeometry.minF + chartGeometry.span * ratio;
  let closest = 0;
  let distance = Infinity;
  for (let index = 0; index < analyzed.length; index += 1) {
    const next = Math.abs(analyzed[index].frequencyHz - frequency);
    if (next < distance) {
      distance = next;
      closest = index;
    }
  }
  return closest;
}

function setPreset(name) {
  const preset = PRESETS[name];
  if (!preset) return;
  ui.start.value = String(preset[0]);
  ui.stop.value = String(preset[1]);
  document.querySelectorAll(".presets button").forEach((button) => {
    button.classList.toggle("selected", button.dataset.preset === name);
  });
  settings.startMHz = preset[0];
  settings.stopMHz = preset[1];
  saveSettings();
  updateCalCard(safeRange());
}

function inputChanged() {
  settings.startMHz = Number(ui.start.value) || 0;
  settings.stopMHz = Number(ui.stop.value) || 0;
  settings.points = Number(ui.points.value) || 101;
  saveSettings();
  try {
    rangeInputs();
    updateCalCard(safeRange());
    setError("");
  } catch (error) {
    updateCalCard(null);
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function connect() {
  if (!port) {
    setError("The shell serial bridge is not ready.");
    return;
  }
  setError("");
  connecting = true;
  setStatus("connecting");
  port.postMessage({
    type: "forge:serial:start",
    options: {
      baudRate: 115200,
      dataBits: 8,
      stopBits: 1,
      parity: "none",
      flowControl: "none",
    },
  });
}

async function disconnected(message = "") {
  running = false;
  sweepToken += 1;
  if (session) session.close();
  session = null;
  connected = false;
  connecting = false;
  if (sweepPromise) {
    await sweepPromise.catch(() => undefined);
    sweepPromise = null;
  }
  ui.device.textContent = "no serial device";
  ui.model.textContent = "NanoVNA";
  setStatus("idle");
  if (message) setError(message);
}

async function serialOpened(info) {
  session = new NanoVnaSession(async (bytes) => {
    if (!port) throw new VnaError("shell bridge is not ready");
    const buffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    );
    port.postMessage({ type: "forge:serial:write", data: buffer }, [buffer]);
  });
  connected = true;
  connecting = false;
  ui.device.textContent = `${info?.name ?? "serial device"} · ${info?.detail ?? ""}`;
  try {
    deviceInfo = await session.info();
    if (deviceInfo.protocol !== 'h') {
      throw new VnaError('This release supports NanoVNA-H and NanoVNA-H4. NanoVNA V2 support is next.');
    }
    await session.disableCalibration();
    ui.model.textContent = deviceInfo.board;
    ui.device.textContent = `${deviceInfo.board} · ${deviceInfo.version}`;
    readCalibration();
    updateCalCard(safeRange());
    setStatus("connected");
    setError("");
    await startSweep();
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
    await disconnected();
  }
}

function stopSerial() {
  port?.postMessage({ type: "forge:serial:stop" });
}

async function startSweep() {
  if (!session || !connected || running) return;
  let range;
  try {
    range = rangeInputs();
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
    return;
  }
  setError("");
  settings.startMHz = range.startHz / 1e6;
  settings.stopMHz = range.stopHz / 1e6;
  settings.points = range.points;
  saveSettings();
  updateCalCard(range);
  running = true;
  const token = ++sweepToken;
  setStatus("sweeping");
  sweepPromise = (async () => {
    try {
      while (running && connected && token === sweepToken) {
        const raw = await session.scan(
          range.startHz,
          range.stopHz,
          range.points,
        );
        if (!running || token !== sweepToken) break;
        applySweep(raw);
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    } catch (error) {
      if (token === sweepToken) {
        running = false;
        setError(error instanceof Error ? error.message : String(error));
        setStatus(connected ? "connected" : "error");
      }
    } finally {
      if (token === sweepToken) {
        running = false;
        sweepPromise = null;
        if (connected) setStatus("connected");
      }
    }
  })();
}

async function stopSweep() {
  running = false;
  sweepToken += 1;
  if (sweepPromise) await sweepPromise.catch(() => undefined);
  sweepPromise = null;
  if (connected) setStatus("connected");
}

async function openCalibration() {
  if (!session || !connected) {
    setError("Connect the NanoVNA first.");
    return;
  }
  await stopSweep();
  let range;
  try {
    range = rangeInputs();
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
    return;
  }
  capture = {
    startHz: range.startHz,
    stopHz: range.stopHz,
    points: range.points,
    standards: {},
  };
  lastSweep = [];
  analyzed = [];
  ui.empty.hidden = false;
  ui.calPanel.hidden = false;
  ui.calMessage.textContent = "";
  ui.calApply.disabled = true;
  document.querySelectorAll(".cal-step").forEach((step) => {
    step.classList.remove("done");
    step.querySelector(".cal-state").textContent = "pending";
    step.querySelector(".cal-capture").disabled = false;
  });
  ui.start.disabled = true;
  ui.stop.disabled = true;
  setStatus("calibrating");
  renderSummary();
  drawChart();
  setControls();
}

function closeCalibration() {
  capture = null;
  ui.calPanel.hidden = true;
  ui.calMessage.textContent = "";
  setStatus(connected ? "connected" : "idle");
  setControls();
}

async function captureStandard(standard) {
  if (!session || !capture) return;
  const step = document.querySelector(`.cal-step[data-standard="${standard}"]`);
  const button = step?.querySelector(".cal-capture");
  if (button) button.disabled = true;
  ui.calMessage.textContent = `capturing ${standard}…`;
  try {
    const raw = await session.scan(
      capture.startHz,
      capture.stopHz,
      capture.points,
    );
    capture.standards[standard] = raw;
    step?.classList.add("done");
    const state = step?.querySelector(".cal-state");
    if (state) state.textContent = `${raw.length} points`;
    ui.calMessage.textContent = `${standard} captured.`;
    const complete = ["open", "short", "load"].every(
      (name) => capture.standards[name],
    );
    ui.calApply.disabled = !complete;
    if (complete)
      ui.calMessage.textContent =
        "All standards captured. Apply the calibration.";
  } catch (error) {
    ui.calMessage.textContent =
      error instanceof Error ? error.message : String(error);
    if (button) button.disabled = false;
  }
}

function applyCalibration() {
  if (!capture) return;
  try {
    const terms = buildCalibration(
      capture.standards.open,
      capture.standards.short,
      capture.standards.load,
    );
    calibration = {
      startHz: capture.startHz,
      stopHz: capture.stopHz,
      points: capture.points,
      standards: capture.standards,
      terms,
      createdAt: new Date().toISOString(),
    };
    writeCalibration();
    updateCalCard(safeRange());
    closeCalibration();
    setToast("Calibration applied.");
    void startSweep();
  } catch (error) {
    ui.calMessage.textContent =
      error instanceof Error ? error.message : String(error);
  }
}

function clearCalibration() {
  calibration = null;
  writeCalibration();
  updateCalCard(safeRange());
  setToast("Calibration cleared.");
  setControls();
}

function exportSweep() {
  if (!port || !analyzed.length) return;
  const text = toTouchstone(analyzed, deviceInfo ?? {});
  const id = `vna-${Date.now()}`;
  pendingFile = { id, text };
  const name = `spectrum-vna-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.s1p`;
  port.postMessage({
    type: "forge:file:save",
    id,
    suggestedName: name,
    description: "Spectrum VNA Touchstone",
    mime: "text/plain",
    extensions: ["s1p"],
  });
}

function writePendingFile(id) {
  if (!pendingFile || pendingFile.id !== id || !port) return;
  const bytes = new TextEncoder().encode(pendingFile.text);
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
  port.postMessage({ type: "forge:file:write", id, data: buffer }, [buffer]);
  port.postMessage({ type: "forge:file:finish", id, patches: [] });
}

function handleBridgeMessage(payload) {
  if (
    payload?.type === "forge:serial:data" &&
    payload.data instanceof ArrayBuffer
  ) {
    session?.push(new Uint8Array(payload.data));
    return;
  }
  if (payload?.type === "forge:serial:opened") {
    void serialOpened(payload.info);
    return;
  }
  if (payload?.type === "forge:serial:error") {
    void disconnected(payload.message ?? "serial error");
    return;
  }
  if (payload?.type === "forge:serial:closed") {
    void disconnected(payload.message ?? "serial device disconnected");
    return;
  }
  if (payload?.type === "forge:serial:stopped") {
    void disconnected();
    return;
  }
  if (payload?.type === "forge:file:opened" && payload.id) {
    writePendingFile(payload.id);
    return;
  }
  if (payload?.type === "forge:file:closed") {
    pendingFile = null;
    setToast("Saved .s1p file.");
    setStatus(connected ? "connected" : "idle");
    return;
  }
  if (payload?.type === "forge:file:cancelled") {
    pendingFile = null;
    setToast("File save cancelled.");
    return;
  }
  if (payload?.type === "forge:file:error") {
    pendingFile = null;
    setError(payload.message ?? "file save failed");
  }
}

ui.connect.addEventListener("click", connect);
ui.disconnect.addEventListener("click", stopSerial);
ui.sweepStart.addEventListener("click", () => void startSweep());
ui.sweepStop.addEventListener("click", () => void stopSweep());
ui.calibrate.addEventListener("click", () => void openCalibration());
ui.calClose.addEventListener("click", closeCalibration);
ui.calApply.addEventListener("click", applyCalibration);
ui.resetCal.addEventListener("click", clearCalibration);
ui.export.addEventListener("click", exportSweep);
ui.start.addEventListener("change", inputChanged);
ui.stop.addEventListener("change", inputChanged);
ui.points.addEventListener("change", inputChanged);
ui.view.addEventListener("change", () => {
  settings.view = ui.view.value;
  saveSettings();
  drawChart();
});
document.querySelectorAll(".presets button").forEach((button) => {
  button.addEventListener("click", () => setPreset(button.dataset.preset));
});
document.querySelectorAll(".cal-capture").forEach((button) => {
  button.addEventListener(
    "click",
    () => void captureStandard(button.dataset.standard),
  );
});
ui.chart.addEventListener("pointermove", (event) =>
  updateMarker(pointerIndex(event)),
);
ui.chart.addEventListener("pointerleave", () => updateMarker(null));
if ("ResizeObserver" in window) {
  resizeObserver = new ResizeObserver(() => drawChart());
  resizeObserver.observe(ui.chart.parentElement);
}

window.addEventListener("message", (event) => {
  const data = event.data;
  if (data?.type === "forge:init") {
    ready = true;
    userId =
      typeof data.session?.id === "string" ? data.session.id : "anonymous";
    appVersion = data.app?.version ?? "";
    readSettings();
    readCalibration();
    updateCalCard(safeRange());
    setControls();
    return;
  }
  if (data?.type === "forge:port") {
    port = event.ports[0] ?? null;
    if (!port) return;
    bridgeReady = true;
    port.onmessage = (message) => handleBridgeMessage(message.data);
    port.start?.();
    setControls();
    return;
  }
});

readSettings();
updateCalCard();
setStatus("idle");
window.parent.postMessage({ type: "forge:ready" }, "*");
