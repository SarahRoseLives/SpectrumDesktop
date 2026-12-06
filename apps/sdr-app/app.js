import {
  IQ_FORMATS,
  buildWavHeader,
  buildWavSizePatch,
  bytesPerFrame,
  formatLabel,
  parseRawIq,
  parseWavHeader,
  suggestedRecordingName,
} from "./wav.js";
import { createCloudSettings } from "./cloud-settings.js";

const $ = (id) => document.getElementById(id);
const ui = {
  status: $("status"),
  device: $("device"),
  freqLabel: $("freq-label"),
  spanLabel: $("span-label"),
  frequencyEntry: $("frequency-entry"),
  frequencyDigits: $("frequency-digits"),
  fftLabel: $("fft-label"),
  spectrum: $("spectrum"),
  waterfall: $("waterfall"),
  grant: $("grant"),
  start: $("start"),
  stop: $("stop"),
  frequency: $("frequency"),
  sampleRate: $("sample-rate"),
  modes: document.querySelectorAll('input[name="sdr-mode"]'),
  bandwidth: $("bandwidth"),
  ppm: $("ppm"),
  sourceMeta: $("source-meta"),
  radioMeta: $("radio-meta"),
  sdrKind: $("sdr-kind"),
  rtlBiasField: $("rtl-bias-field"),
  hackrfControls: $("hackrf-controls"),
  sourceRateRow: $("source-rate-row"),
  rtlPpmField: $("rtl-ppm-field"),
  hackrfLna: $("hackrf-lna"),
  hackrfVga: $("hackrf-vga"),
  hackrfAmp: $("hackrf-amp"),
  hackrfAntenna: $("hackrf-antenna"),
  airspyControls: $("airspy-controls"),
  airspyGain: $("airspy-gain"),
  airspyGainLabel: $("airspy-gain-label"),
  airspyGainField: $("airspy-gain-field"),
  airspyFree: $("airspy-free-controls"),
  airspyLna: $("airspy-lna"),
  airspyMixer: $("airspy-mixer"),
  airspyVga: $("airspy-vga"),
  airspyLnaLabel: $("airspy-lna-label"),
  airspyMixerLabel: $("airspy-mixer-label"),
  airspyVgaLabel: $("airspy-vga-label"),
  plutoControls: $("pluto-controls"),
  plutoGain: $("pluto-gain"),
  plutoGainLabel: $("pluto-gain-label"),
  lnaLabel: $("lna-label"),
  vgaLabel: $("vga-label"),
  biasTee: $("bias-tee"),
  biasLabel: $("bias-label"),
  readBias: $("read-bias"),
  squelch: $("squelch"),
  squelchLabel: $("squelch-label"),
  volume: $("volume"),
  volumeLabel: $("volume-label"),
  readCenter: $("read-center"),
  readVfo: $("read-vfo"),
  readMode: $("read-mode"),
  readRate: $("read-rate"),
  readAudio: $("read-audio"),
  readFft: $("read-fft"),
  display: document.querySelector(".display"),
  splitter: $("display-split"),
  notice: $("notice"),
  error: $("error"),
  dropOverlay: $("drop-overlay"),
  iqState: $("iq-state"),
  iqOpen: $("iq-open"),
  iqFile: $("iq-file"),
  iqPlay: $("iq-play"),
  iqStop: $("iq-stop"),
  iqClose: $("iq-close"),
  iqFileMeta: $("iq-file-meta"),
  iqFileName: $("iq-file-name"),
  iqFileDetail: $("iq-file-detail"),
  iqSettings: $("iq-settings"),
  iqFormat: $("iq-format"),
  iqRate: $("iq-rate"),
  iqCenter: $("iq-center"),
  iqProgressWrap: $("iq-progress-wrap"),
  iqProgress: $("iq-progress"),
  iqTime: $("iq-time"),
  iqDuration: $("iq-duration"),
  hardwareSourceControls: $("hardware-source-controls"),
  iqPlaybackSource: $("iq-playback-source"),
  record: $("record"),
  recordState: $("record-state"),
  recordHelp: $("record-help"),
  recordMeta: $("record-meta"),
  recordName: $("record-name"),
  recordDetail: $("record-detail"),
  librarySave: $("library-save"),
  libraryState: $("library-state"),
  iqbusSection: $("iqbus-section"),
  iqbusToggle: $("iqbus-toggle"),
  iqbusState: $("iqbus-state"),
  iqbusRate: $("iqbus-rate"),
  iqbusHelp: $("iqbus-help"),
  iqbusMeta: $("iqbus-meta"),
  iqbusName: $("iqbus-name"),
  iqbusDetail: $("iqbus-detail"),
};

const WATERFALL_ROWS = 180;
const WATERFALL_BINS = 1024;
const MODES = ["AM", "NFM", "WFM", "USB", "LSB"];
const FREQUENCY_DIGITS = 12;
const SDR_SOURCES = {
  rtl: {
    kind: "rtl",
    label: "RTL-SDR",
    rates: [2400000, 2048000, 1024000],
    minHz: 100000,
    maxHz: 1766000000,
  },
  hackrf: {
    kind: "hackrf",
    label: "HackRF",
    rates: [20000000, 16000000, 10000000, 8000000, 5000000, 2400000, 2048000],
    minHz: 100000,
    maxHz: 6000000000,
  },
  "airspy-r2": {
    kind: "airspy",
    label: "Airspy R2",
    rates: [10000000, 2500000],
    minHz: 24000000,
    maxHz: 1750000000,
  },
  "airspy-mini": {
    kind: "airspy",
    label: "Airspy Mini",
    rates: [6000000, 3000000],
    minHz: 24000000,
    maxHz: 1750000000,
  },
  pluto: {
    kind: "pluto",
    label: "PlutoSDR+",
    rates: [3840000, 1920000, 960000],
    minHz: 325000000,
    maxHz: 3800000000,
  },
};

let bridgePort = null;
let iqBusRole = null;
let iqBusEnabled = false;
let iqBusChannelId = "";
let iqBusPort = null;
let iqBusRequestId = "";
let iqBusState = "off";
let iqBusRate = 50000;
let iqBusActualRate = 50000;
let iqBusSubscribers = 0;
let iqBusUpdateTimer = 0;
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
let sdrSource = "rtl";
let appVersion = "0.6.22";
let userId = "anonymous";
let cloudEnabled = false;
let iqSource = false;
let sdrKind = "rtl";
let sdrFormat = "u8";
let squelchOn = false;
let biasTeeOn = false;
let volume = 0.8;
let fftSize = 4096;
let spectrumZoom = 1;
let viewOffsetHz = 0;
const MAX_SPECTRUM_ZOOM = 32;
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
let frequencyDeckBuilt = false;
let frequencyDeckHz = -1;
let playback = null;
let playbackPlaying = false;
let playbackTimer = 0;
let playbackStartWall = 0;
let liveSnapshot = null;
let recordRequestId = null;
let pendingRecording = null;
let recording = null;
let recordBuffers = [];
let recordBufferBytes = 0;
let recordFlushTimer = 0;
let recordOutstanding = 0;
let lastRecording = null;
const RECORD_MAX_AHEAD = 32 * 1024 * 1024;
const RECORD_CHUNK_BYTES = 256 * 1024;

function mono(text) {
  ui.status.textContent = text;
}

function showError(message) {
  ui.error.textContent = message;
  ui.error.hidden = false;
}

function clearError() {
  ui.error.hidden = true;
  ui.error.textContent = "";
}

function formatBytes(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GiB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MiB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KiB`;
  return `${value} B`;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0)
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

function recordingDuration() {
  if (!recording) return 0;
  return (
    recording.dataBytes /
    Math.max(1, recording.sampleRateHz * recording.blockAlign)
  );
}

function frequencyStepLabel(place) {
  const step = 10 ** place;
  if (place >= 9) return `${step / 1e9} GHz`;
  if (place >= 6) return `${step / 1e6} MHz`;
  if (place >= 3) return `${step / 1e3} kHz`;
  return `${step} Hz`;
}

function updateFrequencyEntry() {
  const hz = Math.max(0, Math.round(vfoHz));
  if (hz === frequencyDeckHz) return;
  frequencyDeckHz = hz;
  const digits = String(hz)
    .padStart(FREQUENCY_DIGITS, "0")
    .slice(-FREQUENCY_DIGITS);
  if (!frequencyDeckBuilt) {
    const fragment = document.createDocumentFragment();
    for (let index = 0; index < FREQUENCY_DIGITS; index += 1) {
      if (index > 0 && index % 3 === 0) {
        const dot = document.createElement("span");
        dot.className = "freq-dot mono";
        dot.textContent = ".";
        fragment.append(dot);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "freq-digit";
      button.dataset.place = String(FREQUENCY_DIGITS - 1 - index);
      fragment.append(button);
    }
    ui.frequencyDigits.replaceChildren(fragment);
    frequencyDeckBuilt = true;
  }
  const highest = hz > 0 ? Math.floor(Math.log10(hz)) : -1;
  const buttons = ui.frequencyDigits.querySelectorAll(".freq-digit");
  buttons.forEach((button, index) => {
    const place = Number(button.dataset.place);
    const digit = digits[index];
    button.textContent = digit;
    button.classList.toggle("dim", place > highest);
    button.setAttribute(
      "aria-label",
      `${digit} at ${frequencyStepLabel(place)}`,
    );
    button.title = `${frequencyStepLabel(place)} · scroll or click`;
  });
}

function nudgeVfoDigit(place, direction, multiplier = 1) {
  if (!Number.isInteger(place) || place < 0 || place >= FREQUENCY_DIGITS)
    return;
  const step =
    10 ** place * Math.max(1, multiplier) * Math.sign(direction || 1);
  setVfoValue(Math.round(vfoHz) + step, true);
}

function frequencyDigitFromEvent(event) {
  const target = event.target;
  return target instanceof Element ? target.closest(".freq-digit") : null;
}

function onFrequencyClick(event) {
  const digit = frequencyDigitFromEvent(event);
  if (!digit) return;
  event.preventDefault();
  nudgeVfoDigit(Number(digit.dataset.place), 1, event.shiftKey ? 10 : 1);
}

function onFrequencyContextMenu(event) {
  const digit = frequencyDigitFromEvent(event);
  if (!digit) return;
  event.preventDefault();
  event.stopPropagation();
  nudgeVfoDigit(Number(digit.dataset.place), -1, event.shiftKey ? 10 : 1);
}

function onFrequencyWheel(event) {
  const digit = frequencyDigitFromEvent(event);
  if (!digit) return;
  event.preventDefault();
  event.stopPropagation();
  const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
  if (delta === 0) return;
  nudgeVfoDigit(
    Number(digit.dataset.place),
    delta < 0 ? 1 : -1,
    event.shiftKey ? 10 : 1,
  );
}

function onFrequencyKeydown(event) {
  const digit = frequencyDigitFromEvent(event);
  if (!digit) return;
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
  event.preventDefault();
  nudgeVfoDigit(
    Number(digit.dataset.place),
    event.key === "ArrowUp" ? 1 : -1,
    event.shiftKey ? 10 : 1,
  );
}

function updateSourceMeta() {
  ui.sourceMeta.textContent = iqSource
    ? playback
      ? `IQ file · ${(sampleRate / 1e6).toFixed(3)} MS/s`
      : "IQ file · no file"
    : `${sourceConfig().label} · ${(sampleRate / 1e6).toFixed(3)} MS/s`;
}

function updateRecordUI() {
  const choosing = Boolean(recordRequestId);
  const writing = Boolean(recording && !recording.closing);
  const finalizing = Boolean(recording?.closing);
  ui.record.disabled =
    choosing || finalizing || Boolean(playback) || (!running && !recording);
  ui.record.textContent = choosing
    ? "choose file…"
    : writing || finalizing
      ? "stop recording"
      : "record IQ";
  ui.record.classList.toggle("active", writing || finalizing);
  ui.recordState.textContent = choosing
    ? "choose file"
    : finalizing
      ? "finalizing"
      : writing
        ? "recording"
        : lastRecording
          ? "saved"
          : running
            ? "ready"
            : "idle";
  if (iqSource) {
    ui.recordHelp.textContent = "Switch to an SDR source to record live IQ.";
  } else if (playback) {
    ui.recordHelp.textContent = "Close the IQ file to record live samples.";
  } else if (choosing) {
    ui.recordHelp.textContent = "Choose the save location in the shell prompt.";
  } else if (writing) {
    ui.recordHelp.textContent =
      "Writing device-native IQ to a local RF64 WAV. Nothing is uploaded.";
  } else if (finalizing) {
    ui.recordHelp.textContent = "Closing the file and patching the WAV sizes.";
  } else if (!running) {
    ui.recordHelp.textContent =
      "Start the receiver, then record a WAV IQ file to your local disk.";
  } else {
    ui.recordHelp.textContent =
      "Record device-native IQ to a local RF64 WAV. Nothing is uploaded.";
  }
  const shown = recording ?? lastRecording;
  ui.recordMeta.hidden = !shown;
  if (!shown) return;
  if (recording) {
    ui.recordName.textContent = recording.name;
    ui.recordDetail.textContent = `${formatLabel(recording.format)} · ${(recording.sampleRateHz / 1e6).toFixed(3)} MS/s · ${formatBytes(recording.dataBytes)} · ${formatDuration(recordingDuration())}`;
  } else {
    ui.recordName.textContent = shown.name;
    ui.recordDetail.textContent = `${shown.detail} · ${formatDuration(shown.duration)}`;
  }
}

function updatePlaybackUI() {
  const active = Boolean(playback);
  ui.iqState.textContent = !active
    ? "no file"
    : playbackPlaying
      ? "playing"
      : playback.offsetBytes >= playback.dataBytes
        ? "complete"
        : "loaded";
  ui.iqPlay.textContent = playbackPlaying ? "pause" : "play";
  ui.iqPlay.disabled = !active;
  ui.iqStop.disabled =
    !active || (!playbackPlaying && playback.offsetBytes === 0);
  ui.iqClose.disabled = !active;
  ui.iqOpen.disabled = playbackPlaying;
  ui.iqFileMeta.hidden = !active;
  ui.iqSettings.hidden = !active;
  ui.iqProgressWrap.hidden = !active;
  ui.iqFormat.disabled = !active || playbackPlaying;
  ui.iqRate.disabled = !active || playbackPlaying;
  ui.iqCenter.disabled = !active || playbackPlaying;
  if (!active) {
    ui.iqProgress.value = "0";
    ui.iqTime.textContent = "0:00";
    ui.iqDuration.textContent = "0:00";
    return;
  }
  const duration =
    playback.dataBytes /
    Math.max(1, playback.sampleRateHz * playback.frameBytes);
  const elapsed =
    playback.offsetBytes /
    Math.max(1, playback.sampleRateHz * playback.frameBytes);
  ui.iqFileName.textContent = playback.name;
  ui.iqFileDetail.textContent = `${playback.container.toUpperCase()} · ${formatLabel(playback.format)} · ${(playback.sampleRateHz / 1e6).toFixed(3)} MS/s · ${formatBytes(playback.dataBytes)}`;
  ui.iqFormat.value = playback.format;
  ui.iqRate.value = (playback.sampleRateHz / 1e6).toFixed(6);
  ui.iqCenter.value = (centerHz / 1e6).toFixed(6);
  ui.iqProgress.value = String(
    playback.dataBytes
      ? Math.round((playback.offsetBytes / playback.dataBytes) * 1000)
      : 0,
  );
  ui.iqTime.textContent = formatDuration(elapsed);
  ui.iqDuration.textContent = formatDuration(duration);
}

function updateIqUI() {
  updateRecordUI();
  updatePlaybackUI();
  updateIqBusUI();
}

function setRunning(value) {
  running = value;
  starting = false;
  ui.start.disabled = value || Boolean(playback) || iqSource;
  ui.stop.disabled = !value || Boolean(playback) || iqSource;
  ui.sampleRate.disabled = value || Boolean(playback) || iqSource;
  ui.ppm.disabled = value || Boolean(playback) || iqSource;
  ui.status.textContent = value
    ? "receiving"
    : playback
      ? "file ready"
      : iqSource
        ? "IQ source"
        : "idle";
  ui.start.classList.toggle("active", value);
  updateSourceControls();
  updateBiasReadout();
  updateRecordUI();
  updateIqBusUI();
}

function sourceConfig() {
  return SDR_SOURCES[sdrSource] ?? SDR_SOURCES.rtl;
}

function airspyGainMode() {
  const checked = document.querySelector(
    'input[name="airspy-gain-mode"]:checked',
  );
  const value =
    checked instanceof HTMLInputElement ? checked.value : "sensitive";
  return value === "linear" || value === "free" ? value : "sensitive";
}

function settingsStorageKey() {
  return `spectrum-sdr:settings:${userId}`;
}

function airspyGainModeValue() {
  const checked = document.querySelector(
    'input[name="airspy-gain-mode"]:checked',
  );
  return checked instanceof HTMLInputElement ? checked.value : "sensitive";
}

function setAirspyGainMode(mode) {
  for (const input of document.querySelectorAll(
    'input[name="airspy-gain-mode"]',
  )) {
    if (input instanceof HTMLInputElement) input.checked = input.value === mode;
  }
}

function settingsSnapshot() {
  return {
    source: sdrSource,
    centerHz,
    frequencyHz: vfoHz,
    sampleRate,
    mode,
    bandwidth,
    ppm,
    volume,
    squelch: Number(ui.squelch.value),
    squelchOn,
    biasTee: biasTeeOn,
    hackrfLna: Number(ui.hackrfLna.value),
    hackrfVga: Number(ui.hackrfVga.value),
    hackrfAmp: ui.hackrfAmp.checked,
    hackrfAntenna: ui.hackrfAntenna.checked,
    airspyGain: Number(ui.airspyGain.value),
    airspyGainMode: airspyGainModeValue(),
    airspyLna: Number(ui.airspyLna.value),
    airspyMixer: Number(ui.airspyMixer.value),
    airspyVga: Number(ui.airspyVga.value),
    plutoGain: Number(ui.plutoGain.value),
    spectrumZoom,
    viewOffsetHz,
    iqBusRate,
  };
}

function applyLibraryRecord(record) {
  const frequency = Number(record?.frequencyHz);
  if (Number.isFinite(frequency) && frequency > 0) {
    setVfoValue(frequency, true);
  }
  const modulation = String(record?.modulation ?? "").toUpperCase();
  const nextMode = MODES.indexOf(modulation);
  if (nextMode >= 0) setMode(nextMode);
  ui.libraryState.textContent = "opened";
  ui.notice.textContent = `Opened ${record?.title || "saved discovery"} from Signal Library.`;
}

function applySettings(saved = {}) {
  if (typeof saved.source === "string" && SDR_SOURCES[saved.source]) {
    sdrSource = saved.source;
  }
  sdrKind = sourceConfig().kind;
  ui.sdrKind.value = sdrSource;
  if (Number.isFinite(Number(saved.centerHz)) && Number(saved.centerHz) > 0) {
    centerHz = clampFrequency(Number(saved.centerHz));
  }
  if (
    Number.isFinite(Number(saved.frequencyHz)) &&
    Number(saved.frequencyHz) > 0
  ) {
    vfoHz = clampFrequency(Number(saved.frequencyHz));
  } else {
    vfoHz = centerHz;
  }
  ui.frequency.value = (vfoHz / 1e6).toFixed(6);
  populateSampleRates(undefined, Number(saved.sampleRate) || sampleRate);
  if (Number.isFinite(Number(saved.mode))) {
    mode = Math.max(0, Math.min(4, Math.round(Number(saved.mode))));
    setMode(mode);
  }
  if (Number.isFinite(Number(saved.bandwidth))) {
    bandwidth = Number(saved.bandwidth);
    ui.bandwidth.value = String(bandwidth);
  }
  ppm = Number(saved.ppm) || 0;
  ui.ppm.value = String(ppm);
  volume = Number.isFinite(Number(saved.volume))
    ? Number(saved.volume)
    : volume;
  ui.volume.value = String(Math.round(volume * 100));
  ui.squelch.value = String(Number(saved.squelch) || -120);
  squelchOn = saved.squelchOn === true;
  biasTeeOn = saved.biasTee === true;
  ui.biasTee.checked = biasTeeOn;
  const numeric = (key, element, fallback) => {
    const value = Number(saved[key]);
    if (Number.isFinite(value)) element.value = String(value);
    else element.value = String(fallback);
  };
  numeric("hackrfLna", ui.hackrfLna, 32);
  numeric("hackrfVga", ui.hackrfVga, 20);
  ui.hackrfAmp.checked = saved.hackrfAmp === true;
  ui.hackrfAntenna.checked = saved.hackrfAntenna === true;
  numeric("airspyGain", ui.airspyGain, 17);
  setAirspyGainMode(
    saved.airspyGainMode === "linear" || saved.airspyGainMode === "free"
      ? saved.airspyGainMode
      : "sensitive",
  );
  numeric("airspyLna", ui.airspyLna, 14);
  numeric("airspyMixer", ui.airspyMixer, 12);
  numeric("airspyVga", ui.airspyVga, 13);
  numeric("plutoGain", ui.plutoGain, 40);
  iqBusRate = [25000, 50000].includes(Number(saved.iqBusRate))
    ? Number(saved.iqBusRate)
    : 50000;
  if (ui.iqbusRate) ui.iqbusRate.value = String(iqBusRate);
  spectrumZoom = Math.max(
    1,
    Math.min(MAX_SPECTRUM_ZOOM, Number(saved.spectrumZoom) || 1),
  );
  viewOffsetHz = Number(saved.viewOffsetHz) || 0;
  spectrumView();
  updateSourceControls();
  updateReadouts();
  updateIqUI();
  postVfo();
  scheduleDraw();
}

function loadLocalSettings() {
  try {
    const saved = JSON.parse(
      localStorage.getItem(settingsStorageKey()) || "null",
    );
    if (saved && typeof saved === "object") applySettings(saved);
  } catch {
    // Keep defaults when storage is unavailable.
  }
}

const cloudSettings = createCloudSettings({
  schemaVersion: 1,
  snapshot: settingsSnapshot,
  saveLocal: () => {
    try {
      localStorage.setItem(
        settingsStorageKey(),
        JSON.stringify(settingsSnapshot()),
      );
    } catch {
      // Local settings are optional.
    }
  },
  applyRemote: (data) => {
    applySettings(data);
    try {
      localStorage.setItem(
        settingsStorageKey(),
        JSON.stringify(settingsSnapshot()),
      );
    } catch {
      // Local settings are optional.
    }
  },
});

function saveSettings() {
  cloudSettings.scheduleSave();
}

function populateSampleRates(explicitRates, preferredRate) {
  const rates = explicitRates?.length ? explicitRates : sourceConfig().rates;
  const current = Number(preferredRate ?? ui.sampleRate.value);
  const next = rates.includes(current) ? current : rates[0];
  ui.sampleRate.replaceChildren(
    ...rates.map((rate) => new Option(rateLabel(rate), String(rate))),
  );
  ui.sampleRate.value = String(next);
  if (next !== sampleRate) {
    sampleRate = next;
    worker?.postMessage({ type: "init", sampleRate, audioRate: 48000 });
    updateReadouts();
    clearDisplayData();
  }
}

function updateSourceControls() {
  const source = sourceConfig();
  ui.sdrKind.value = iqSource ? "iq" : sdrSource;
  ui.sdrKind.disabled = running || starting;
  ui.hardwareSourceControls.hidden = iqSource;
  ui.iqPlaybackSource.hidden = !iqSource;
  if (iqSource) {
    ui.frequency.min = "0.001";
    ui.frequency.max = "6000";
    updateSourceMeta();
    return;
  }
  ui.rtlBiasField.hidden = source.kind !== "rtl" && source.kind !== "airspy";
  ui.rtlPpmField.hidden = source.kind !== "rtl";
  ui.sourceRateRow.classList.toggle("single", source.kind !== "rtl");
  ui.hackrfControls.hidden = source.kind !== "hackrf";
  ui.airspyControls.hidden = source.kind !== "airspy";
  ui.plutoControls.hidden = source.kind !== "pluto";
  ui.frequency.min = (source.minHz / 1e6).toString();
  ui.frequency.max = (source.maxHz / 1e6).toString();
  updateSourceMeta();
  ui.sampleRate.disabled = running || starting;
  ui.ppm.disabled = running || starting;
  ui.hackrfLna.disabled = running || starting;
  ui.hackrfVga.disabled = running || starting;
  ui.hackrfAmp.disabled = running || starting;
  ui.hackrfAntenna.disabled = running || starting;
  ui.airspyGain.disabled = running || starting;
  ui.airspyLna.disabled = running || starting;
  ui.airspyMixer.disabled = running || starting;
  ui.airspyVga.disabled = running || starting;
  ui.plutoGain.disabled = running || starting;
  ui.lnaLabel.textContent = `${ui.hackrfLna.value} dB`;
  ui.vgaLabel.textContent = `${ui.hackrfVga.value} dB`;
  ui.airspyGainLabel.textContent = ui.airspyGain.value;
  ui.airspyLnaLabel.textContent = ui.airspyLna.value;
  ui.airspyMixerLabel.textContent = ui.airspyMixer.value;
  ui.airspyVgaLabel.textContent = ui.airspyVga.value;
  const freeMode = airspyGainMode() === "free";
  ui.airspyGainField.hidden = freeMode;
  ui.airspyFree.hidden = !freeMode;
  ui.plutoGainLabel.textContent = `${ui.plutoGain.value} dB`;
}

function rateLabel(rate) {
  return `${(rate / 1e6).toFixed(rate % 1000000 ? 3 : 0)} MS/s`;
}

function updateBiasReadout() {
  ui.readBias.textContent = running ? (biasTeeOn ? "on" : "off") : "off";
  ui.biasLabel.textContent = running
    ? biasTeeOn
      ? "on"
      : "off"
    : biasTeeOn
      ? "armed"
      : "off";
}

function updateReadouts() {
  ui.freqLabel.textContent = `VFO ${(vfoHz / 1e6).toFixed(6)} MHz`;
  const view = spectrumView();
  ui.spanLabel.textContent = `${(view.span / 1e6).toFixed(3)} MHz span${
    spectrumZoom > 1.001 ? ` · ${spectrumZoom.toFixed(1)}×` : ""
  }`;
  ui.readCenter.textContent = `${(centerHz / 1e6).toFixed(6)} MHz`;
  ui.readVfo.textContent = `${(vfoHz / 1e6).toFixed(6)} MHz`;
  ui.readMode.textContent = MODES[mode];
  ui.readRate.textContent = `${(sampleRate / 1e6).toFixed(3)} MS/s`;
  ui.readFft.textContent = `${fftSize} bins`;
  ui.squelchLabel.textContent = squelchOn ? `${ui.squelch.value} dBFS` : "off";
  ui.volumeLabel.textContent = `${ui.volume.value}%`;
  updateSourceMeta();
  ui.radioMeta.textContent = `${MODES[mode]} · ${(bandwidth / 1000).toFixed(bandwidth % 1000 ? 1 : 0)} kHz`;
  updateFrequencyEntry();
}

function setMode(next) {
  mode = Math.max(0, Math.min(MODES.length - 1, Number(next) || 0));
  for (const input of ui.modes) input.checked = Number(input.value) === mode;
  if (mode === 2) ui.bandwidth.value = "200000";
  else if (mode === 3 || mode === 4) ui.bandwidth.value = "2400";
  else if (mode === 0) ui.bandwidth.value = "10000";
  else if (mode === 1) ui.bandwidth.value = "12500";
  bandwidth = Number(ui.bandwidth.value);
  applyDspConfig();
  updateReadouts();
  scheduleDraw();
}

function send(type, payload = {}, transfer = []) {
  if (!bridgePort) {
    showError("the shell bridge is not ready yet");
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
  spectrumCtx = ui.spectrum.getContext("2d", { alpha: false });
  waterfallCtx = ui.waterfall.getContext("2d", { alpha: false });
  makeWaterfallBuffers();
  drawEmpty();
}

function makeWaterfallBuffers() {
  const make = () => {
    const canvas = document.createElement("canvas");
    canvas.width = WATERFALL_BINS;
    canvas.height = WATERFALL_ROWS;
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#050a0e";
    ctx.fillRect(0, 0, WATERFALL_BINS, WATERFALL_ROWS);
    return canvas;
  };
  waterfallFront = make();
  waterfallBack = make();
  waterfallRow = waterfallFront
    .getContext("2d")
    .createImageData(WATERFALL_BINS, 1);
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
  spectrumCtx.fillStyle = "#071018";
  spectrumCtx.fillRect(0, 0, width, height);
  drawGrid(spectrumCtx, width, height);

  if (smoothedBins) {
    const count = Math.max(64, Math.min(2048, Math.floor(width)));
    const view = spectrumView();
    const start = ((view.left - (centerHz - sampleRate / 2)) / sampleRate) * smoothedBins.length;
    const end = start + (view.span / sampleRate) * smoothedBins.length;
    const bins = resampleBins(smoothedBins, count, start, end);
    updateFftRange(bins);
    drawTrace(spectrumCtx, bins, width, height);
    drawVfo(spectrumCtx, width, height);
    if (pendingRow) {
      addWaterfallRow(smoothedBins, fftFloor, fftCeil, start, end);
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
  ctx.strokeStyle = "rgba(34, 211, 238, 0.13)";
  ctx.fillStyle = "rgba(147, 166, 176, 0.7)";
  ctx.lineWidth = 1;
  ctx.font = `${Math.max(9, Math.round(9 * (window.devicePixelRatio || 1)))}px ui-monospace, monospace`;
  for (let i = 0; i <= 4; i += 1) {
    const x = (width * i) / 4;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
    const view = spectrumView();
    const mhz = (view.left + (i / 4) * view.span) / 1e6;
    ctx.fillText(
      `${mhz.toFixed(4)}`,
      Math.min(Math.max(x + 4, 4), width - 58),
      height - 6,
    );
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
  ui.readAudio.textContent = audioNode ? "on" : "off";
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
      out[i] =
        smoothedBins[low] * (1 - fraction) + smoothedBins[low + 1] * fraction;
    }
  }
  smoothedBins = out;
}

function resampleBins(bins, count, rangeStart = 0, rangeEnd = bins.length) {
  const out = new Float32Array(count);
  const ratio = (rangeEnd - rangeStart) / count;
  for (let i = 0; i < count; i += 1) {
    const start = Math.floor(rangeStart + i * ratio);
    const end = Math.max(start + 1, Math.floor(rangeStart + (i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += bins[j] || -125;
    out[i] = sum / (end - start);
  }
  return out;
}

function updateFftRange(bins) {
  let min = Infinity;
  for (const value of bins) if (value < min) min = value;
  const targetFloor = Math.max(-125, Math.min(-35, min - 4));
  fftFloor =
    fftFloor < -119 ? targetFloor : fftFloor * 0.94 + targetFloor * 0.06;
  fftCeil = fftFloor + dbSpan;
}

function drawTrace(ctx, bins, width, height) {
  const yFor = (db) =>
    height -
    Math.max(0, Math.min(1, (db - fftFloor) / (fftCeil - fftFloor))) * height;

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
  fill.addColorStop(0, "rgba(34, 211, 238, 0.26)");
  fill.addColorStop(1, "rgba(34, 211, 238, 0.01)");
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.beginPath();
  for (let i = 0; i < bins.length; i += 1) {
    const x = (i / (bins.length - 1)) * width;
    const y = yFor(bins[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = "#22d3ee";
  ctx.lineWidth = Math.max(1, window.devicePixelRatio || 1);
  ctx.stroke();
}

function drawVfo(ctx, width, height) {
  const view = spectrumView();
  const x = ((vfoHz - view.left) / view.span) * width;
  if (x < -20 || x > width + 20) return;
  const passband = ((mode === 2 ? 200000 : bandwidth) / view.span) * width;
  const dpr = window.devicePixelRatio || 1;
  const sidebandStart =
    mode === 3 ? x : mode === 4 ? x - passband : x - passband / 2;
  ctx.save();
  ctx.fillStyle = "rgba(34, 211, 238, 0.08)";
  ctx.fillRect(sidebandStart, 0, passband, height);
  ctx.strokeStyle = vfoDragging ? "#f8fafc" : "rgba(34, 211, 238, 0.92)";
  ctx.lineWidth = Math.max(1, dpr);
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, height);
  ctx.stroke();
  ctx.fillStyle = "#22d3ee";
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
  ctx.fillStyle = "#071018";
  ctx.fillRect(labelX - 3, 12 * dpr, labelWidth + 6, 13 * dpr);
  ctx.fillStyle = "#67e8f9";
  ctx.fillText(label, labelX, 22 * dpr);
  ctx.restore();
}

function drawWaterfall() {
  const { width, height } = resizeCanvas(ui.waterfall);
  waterfallCtx.fillStyle = "#050a0e";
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
    height,
  );
  waterfallDirty = false;
}

function addWaterfallRow(bins, floor, ceiling, rangeStart = 0, rangeEnd = bins.length) {
  const ctx = waterfallBack.getContext("2d", { alpha: false });
  ctx.drawImage(
    waterfallFront,
    0,
    0,
    WATERFALL_BINS,
    WATERFALL_ROWS - 1,
    0,
    1,
    WATERFALL_BINS,
    WATERFALL_ROWS - 1,
  );
  const image = waterfallRow;
  for (let x = 0; x < WATERFALL_BINS; x += 1) {
    const start = Math.floor(rangeStart + (x / WATERFALL_BINS) * (rangeEnd - rangeStart));
    const end = Math.max(
      start + 1,
      Math.floor(rangeStart + ((x + 1) / WATERFALL_BINS) * (rangeEnd - rangeStart)),
    );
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
  if (t < 0.25)
    return [10 + 10 * (t / 0.25), 30 + 130 * (t / 0.25), 80 + 120 * (t / 0.25)];
  if (t < 0.55)
    return [20, 160 + 80 * ((t - 0.25) / 0.3), 200 - 160 * ((t - 0.25) / 0.3)];
  if (t < 0.8) return [40 + 210 * ((t - 0.55) / 0.25), 240, 40];
  return [250, 240 - 190 * ((t - 0.8) / 0.2), 40];
}

async function ensureAudio() {
  if (!audioContext) {
    audioContext = new AudioContext({ sampleRate: 48000 });
    await audioContext.audioWorklet.addModule("./audio-worklet.js");
    audioNode = new AudioWorkletNode(audioContext, "sdr-audio");
    audioNode.connect(audioContext.destination);
  }
  if (audioContext.state !== "running") await audioContext.resume();
  ui.readAudio.textContent = audioContext.state;
}

function ensureWorker() {
  if (worker) return;
  worker = new Worker("./dsp-worker.js", { type: "module" });
  worker.onerror = (event) =>
    showError(`DSP worker error: ${event.message || "failed to load"}`);
  worker.onmessage = (event) => {
    const message = event.data;
    if (message.type === "worker-error") {
      showError(`DSP worker error: ${message.message}`);
      return;
    }
    if (message.type === "ready") {
      ui.notice.textContent = "DSP worker ready.";
      return;
    }
    if (message.type === "iqbus-state") {
      if (message.enabled && Number.isFinite(Number(message.sampleRateHz))) {
        const next = Number(message.sampleRateHz);
        if (Math.abs(next - iqBusActualRate) > 0.5) {
          iqBusActualRate = next;
          scheduleIqBusUpdate();
        }
      }
      updateIqBusUI();
      return;
    }
    if (message.type === "spectrum") {
      updateSpectrum(message.bins);
      return;
    }
    if (message.type === "audio") {
      audioNode?.port.postMessage({ type: "pcm", samples: message.samples });
      return;
    }
  };
  worker.postMessage({ type: "init", sampleRate, audioRate: 48000 });
  syncIqBusWorker();
  postVfo();
  applyDspConfig();
}

function applyDspConfig() {
  if (!worker) return;
  worker.postMessage({
    type: "config",
    config: {
      mode,
      bandwidth,
      squelch: Number(ui.squelch.value),
      squelchOn,
      volume,
    },
  });
}

function initPlaybackWorker() {
  if (!playback) return;
  worker?.postMessage({
    type: "init",
    sampleRate: playback.sampleRateHz,
    audioRate: 48000,
  });
  worker?.postMessage({ type: "format", format: playback.format });
  postVfo();
  applyDspConfig();
}

function playbackBytesPerSecond() {
  return playback
    ? Math.max(1, playback.sampleRateHz * playback.frameBytes)
    : 1;
}

function clearPlaybackTimer() {
  if (!playbackTimer) return;
  clearTimeout(playbackTimer);
  playbackTimer = 0;
}

function updatePlaybackPosition(offsetBytes) {
  if (!playback) return;
  playback.offsetBytes =
    Math.floor(offsetBytes / playback.frameBytes) * playback.frameBytes;
  playback.offsetBytes = Math.max(
    0,
    Math.min(playback.dataBytes, playback.offsetBytes),
  );
}

async function openIqFile(file) {
  if (!file) return;
  if (recording || recordRequestId) {
    showError("stop the current recording before opening an IQ file");
    ui.iqFile.value = "";
    return;
  }
  clearError();
  if (running || starting) stop();
  iqSource = true;
  ui.sdrKind.value = "iq";
  const previous = playback;
  if (previous) {
    clearPlaybackTimer();
    playbackPlaying = false;
    playback = null;
  } else {
    liveSnapshot = {
      sampleRate,
      centerHz,
      vfoHz,
      sdrFormat,
    };
  }
  try {
    const headerBytes = Math.min(file.size, 4 * 1024 * 1024);
    const head = new Uint8Array(await file.slice(0, headerBytes).arrayBuffer());
    const magic =
      head.length >= 4
        ? String.fromCharCode(head[0], head[1], head[2], head[3])
        : "";
    const isWav = head.length >= 12 && (magic === "RIFF" || magic === "RF64");
    const parsed = isWav
      ? parseWavHeader(head.buffer, file.size)
      : parseRawIq(file.name, file.size, {
          sampleRateHz: liveSnapshot?.sampleRate ?? sampleRate,
          centerHz: liveSnapshot?.centerHz ?? centerHz,
        });
    if (!parsed.dataBytes) throw new Error("IQ file has no sample data");
    playback = {
      ...parsed,
      file,
      name: file.name,
      offsetBytes: 0,
    };
    sampleRate = parsed.sampleRateHz;
    centerHz = Number.isFinite(parsed.centerHz) ? parsed.centerHz : centerHz;
    vfoHz = centerHz;
    ui.frequency.value = (vfoHz / 1e6).toFixed(6);
    ui.device.textContent = file.name;
    ui.status.textContent = "file ready";
    ui.start.disabled = true;
    ui.stop.disabled = true;
    ui.grant.disabled = true;
    clearDisplayData();
    updateReadouts();
    updateSourceControls();
    updateIqUI();
    ui.notice.textContent = `${file.name} loaded. Press play to stream it through the receiver.`;
  } catch (error) {
    playback = previous ?? null;
    if (previous) {
      ui.device.textContent = previous.name;
      ui.status.textContent = "file ready";
    } else {
      liveSnapshot = null;
      ui.device.textContent = "IQ file source";
      ui.status.textContent = "IQ source";
    }
    ui.start.disabled = true;
    ui.stop.disabled = true;
    ui.grant.disabled = true;
    clearDisplayData();
    updateReadouts();
    updateSourceControls();
    updateIqUI();
    showError(error instanceof Error ? error.message : String(error));
  }
  ui.iqFile.value = "";
}

async function playPlayback() {
  if (!playback || playbackPlaying) return;
  try {
    await ensureAudio();
    ensureWorker();
    if (playback.offsetBytes >= playback.dataBytes) playback.offsetBytes = 0;
    initPlaybackWorker();
    syncIqBusWorker();
    clearDisplayData();
    playbackPlaying = true;
    if (iqBusEnabled) scheduleIqBusUpdate();
    playbackStartWall =
      performance.now() -
      (playback.offsetBytes / playbackBytesPerSecond()) * 1000;
    ui.status.textContent = "playing file";
    ui.notice.textContent = `Playing ${playback.name}.`;
    updateIqUI();
    void pumpPlayback();
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
}

function pausePlayback() {
  if (!playbackPlaying) return;
  clearPlaybackTimer();
  playbackPlaying = false;
  ui.status.textContent = "file paused";
  ui.notice.textContent = "IQ playback paused.";
  updateIqUI();
}

function stopPlayback() {
  stopIqBus(true);
  clearPlaybackTimer();
  playbackPlaying = false;
  if (playback) playback.offsetBytes = 0;
  ui.status.textContent = playback ? "file ready" : "idle";
  updateIqUI();
}

function closePlayback() {
  if (!playback) return;
  stopIqBus(true);
  clearPlaybackTimer();
  playbackPlaying = false;
  playback = null;
  if (liveSnapshot) {
    sampleRate = liveSnapshot.sampleRate;
    centerHz = liveSnapshot.centerHz;
    vfoHz = liveSnapshot.vfoHz;
    sdrFormat = liveSnapshot.sdrFormat;
  }
  liveSnapshot = null;
  ui.frequency.value = (vfoHz / 1e6).toFixed(6);
  ui.sampleRate.value = String(sampleRate);
  ui.device.textContent = iqSource ? "IQ file source" : "no device";
  ui.grant.disabled = iqSource;
  ui.start.disabled = iqSource;
  ui.stop.disabled = true;
  ui.status.textContent = iqSource ? "IQ source" : "idle";
  ui.notice.textContent = iqSource
    ? "IQ file closed. Open another file or select an SDR source."
    : "IQ file closed. Connect an SDR to receive again.";
  worker?.postMessage({ type: "init", sampleRate, audioRate: 48000 });
  syncIqBusWorker();
  worker?.postMessage({ type: "format", format: sdrFormat });
  postVfo();
  clearDisplayData();
  updateReadouts();
  updateSourceControls();
  updateIqUI();
}

async function togglePlayback() {
  if (!playback) return;
  if (playbackPlaying) {
    pausePlayback();
    return;
  }
  await playPlayback();
}

async function pumpPlayback() {
  const current = playback;
  if (!current || !playbackPlaying) return;
  const bytesPerSecond = playbackBytesPerSecond();
  const blockTarget = Math.max(
    current.frameBytes * 4096,
    Math.round(bytesPerSecond * 0.05),
  );
  const blockBytes = Math.min(
    4 * 1024 * 1024,
    Math.max(
      current.frameBytes,
      Math.floor(blockTarget / current.frameBytes) * current.frameBytes,
    ),
  );
  const start = current.dataOffset + current.offsetBytes;
  const end = Math.min(
    current.dataOffset + current.dataBytes,
    start + blockBytes,
  );
  if (end <= start) {
    current.offsetBytes = current.dataBytes;
    playbackPlaying = false;
    ui.status.textContent = "file complete";
    ui.notice.textContent = `${current.name} finished.`;
    updateIqUI();
    return;
  }
  let buffer;
  try {
    buffer = await current.file.slice(start, end).arrayBuffer();
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
    pausePlayback();
    return;
  }
  if (!playbackPlaying || playback !== current) return;
  if (!buffer.byteLength) {
    current.offsetBytes = current.dataBytes;
    playbackPlaying = false;
    ui.status.textContent = "file complete";
    updateIqUI();
    return;
  }
  current.offsetBytes += buffer.byteLength;
  worker?.postMessage({ type: "iq", data: buffer }, [buffer]);
  updateIqUI();
  const target =
    playbackStartWall +
    (current.offsetBytes / Math.max(1, bytesPerSecond)) * 1000;
  const delay = Math.max(0, Math.min(500, target - performance.now()));
  clearPlaybackTimer();
  playbackTimer = setTimeout(() => void pumpPlayback(), delay);
}

function seekPlayback(value) {
  if (!playback) return;
  const fraction = Math.max(0, Math.min(1, Number(value) / 1000));
  updatePlaybackPosition(playback.dataBytes * fraction);
  if (playback.offsetBytes >= playback.dataBytes) {
    clearPlaybackTimer();
    playbackPlaying = false;
    ui.status.textContent = "file complete";
  } else if (playbackPlaying) {
    clearPlaybackTimer();
    initPlaybackWorker();
    clearDisplayData();
    playbackStartWall =
      performance.now() -
      (playback.offsetBytes / playbackBytesPerSecond()) * 1000;
    ui.status.textContent = "playing file";
    void pumpPlayback();
  } else {
    ui.status.textContent = "file ready";
  }
  updateIqUI();
}

function changePlaybackFormat() {
  if (!playback || playbackPlaying) return;
  const format = ui.iqFormat.value;
  playback.format = format;
  playback.frameBytes = bytesPerFrame(format);
  playback.dataBytes =
    Math.floor(
      (playback.file.size - playback.dataOffset) / playback.frameBytes,
    ) * playback.frameBytes;
  playback.offsetBytes = 0;
  updateIqUI();
  updateReadouts();
}

function changePlaybackRate() {
  if (!playback || playbackPlaying) return;
  const rate = Number(ui.iqRate.value) * 1e6;
  if (!Number.isFinite(rate) || rate <= 0) return;
  playback.sampleRateHz = Math.round(rate);
  sampleRate = playback.sampleRateHz;
  playback.offsetBytes = 0;
  updateIqUI();
  updateReadouts();
}

function changePlaybackCenter() {
  if (!playback || playbackPlaying) return;
  const hz = Number(ui.iqCenter.value) * 1e6;
  if (!Number.isFinite(hz) || hz <= 0) return;
  centerHz = hz;
  vfoHz = hz;
  ui.frequency.value = (vfoHz / 1e6).toFixed(6);
  updateIqUI();
  updateReadouts();
}

function newId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `rec-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

function iqBusDescriptor() {
  const requested = Math.max(1000, Number(iqBusRate) || 50000);
  const rate = iqBusEnabled && iqBusActualRate > 0 ? iqBusActualRate : requested;
  return {
    vfoId: "vfo-1",
    label: `VFO ${(vfoHz / 1e6).toFixed(6)} MHz`,
    centerHz: Math.round(vfoHz),
    bandwidthHz: Math.round(rate * 0.9),
    sampleRateHz: rate,
    state: running || playbackPlaying ? "live" : "starting",
  };
}

function iqBusWorkerConfig() {
  if (!iqBusEnabled) return;
  worker?.postMessage({
    type: "iqbus",
    enabled: true,
    sampleRateHz: iqBusRate,
    bandwidthHz: Math.round(iqBusRate * 0.9),
    offsetHz: vfoOffset(),
  });
}

function updateIqBusUI() {
  if (!ui.iqbusSection) return;
  if (iqBusRole !== "publish") {
    ui.iqbusSection.hidden = true;
    return;
  }
  ui.iqbusSection.hidden = false;
  ui.iqbusState.textContent = iqBusState === "publishing" ? "publishing" : iqBusEnabled ? iqBusState : "off";
  ui.iqbusToggle.textContent = iqBusEnabled ? "stop sharing" : "share VFO";
  ui.iqbusToggle.classList.toggle("active", iqBusEnabled);
  ui.iqbusToggle.disabled = !bridgePort || (!iqBusEnabled && !running && !playback);
  ui.iqbusRate.disabled = iqBusEnabled;
  ui.iqbusMeta.hidden = !iqBusEnabled;
  if (!iqBusEnabled) return;
  ui.iqbusName.textContent = iqBusChannelId || "publishing…";
  const actual = iqBusActualRate > 0 ? iqBusActualRate : iqBusRate;
  ui.iqbusDetail.textContent = `${(actual / 1000).toFixed(1)} kS/s · ${iqBusSubscribers} subscriber${iqBusSubscribers === 1 ? "" : "s"}`;
}

function startIqBus() {
  if (!bridgePort) {
    showError("the shell bridge is not ready yet");
    return;
  }
  if (!running && !playback) {
    showError("start the receiver or load and play an IQ file before sharing the VFO");
    return;
  }
  if (iqBusEnabled) return;
  iqBusRate = Number(ui.iqbusRate.value) || iqBusRate;
  iqBusRequestId = newId();
  iqBusState = "publishing";
  updateIqBusUI();
  send("forge:iqbus:publish", {
    requestId: iqBusRequestId,
    descriptor: iqBusDescriptor(),
  });
  ui.notice.textContent = "Requesting an IQ Bus channel from the shell.";
}

function stopIqBus(silent = false) {
  if (!iqBusEnabled && !iqBusChannelId) return;
  if (iqBusChannelId) {
    send("forge:iqbus:stop", {
      requestId: newId(),
      channelId: iqBusChannelId,
    });
  }
  iqBusEnabled = false;
  iqBusChannelId = "";
  iqBusPort = null;
  iqBusSubscribers = 0;
  iqBusState = "off";
  worker?.postMessage({ type: "iqbus", enabled: false });
  updateIqBusUI();
  if (!silent) ui.notice.textContent = "IQ Bus sharing stopped.";
}

function resetIqBus() {
  iqBusEnabled = false;
  iqBusChannelId = "";
  iqBusPort = null;
  iqBusSubscribers = 0;
  iqBusState = "off";
  worker?.postMessage({ type: "iqbus", enabled: false });
  updateIqBusUI();
}

function scheduleIqBusUpdate() {
  if (!iqBusEnabled || !iqBusChannelId) return;
  if (iqBusUpdateTimer) clearTimeout(iqBusUpdateTimer);
  iqBusUpdateTimer = window.setTimeout(() => {
    iqBusUpdateTimer = 0;
    if (!iqBusEnabled || !iqBusChannelId) return;
    send("forge:iqbus:update", {
      requestId: newId(),
      channelId: iqBusChannelId,
      descriptor: iqBusDescriptor(),
    });
  }, 140);
}

function syncIqBusWorker() {
  if (!iqBusEnabled) return;
  if (iqBusPort && worker) {
    const port = iqBusPort;
    iqBusPort = null;
    worker.postMessage({ type: "iqbus-port", port }, [port]);
  }
  iqBusWorkerConfig();
}

function requestRecording() {
  if (iqSource || !running || playback || recording || recordRequestId) return;
  if (!bridgePort) {
    showError("the shell bridge is not ready yet");
    return;
  }
  clearError();
  const meta = {
    app: "spectrum-sdr",
    appVersion,
    source: sourceConfig().label,
    kind: sdrKind,
    format: sdrFormat,
    sampleRateHz: sampleRate,
    centerHz,
    ppm: sdrKind === "rtl" ? ppm : 0,
    createdAt: new Date().toISOString(),
  };
  const header = buildWavHeader(meta);
  const id = newId();
  pendingRecording = {
    id,
    meta,
    header,
    headerBytes: header.byteLength,
    blockAlign: bytesPerFrame(sdrFormat),
  };
  recordRequestId = id;
  send("forge:file:save", {
    id,
    suggestedName: suggestedRecordingName({
      centerHz,
      sampleRateHz: sampleRate,
    }),
    description: "Spectrum SDR IQ WAV",
    mime: "application/octet-stream",
    extensions: [".wav"],
  });
  updateRecordUI();
}

function beginRecording(name) {
  const pending = pendingRecording;
  if (!pending || !recordRequestId || !running) return false;
  const header = pending.header;
  const headerBytes = header.byteLength;
  recordRequestId = null;
  pendingRecording = null;
  lastRecording = null;
  recordOutstanding = headerBytes;
  recording = {
    id: pending.id,
    name,
    format: pending.meta.format,
    sampleRateHz: pending.meta.sampleRateHz,
    centerHz: pending.meta.centerHz,
    blockAlign: pending.blockAlign,
    headerBytes,
    dataBytes: 0,
    closing: false,
  };
  send("forge:file:write", { id: recording.id, data: header.buffer }, [
    header.buffer,
  ]);
  ui.notice.textContent = `Recording ${name} to local disk.`;
  updateRecordUI();
  return true;
}

function appendRecording(data) {
  if (!recording || recording.closing) return;
  const copy = data.slice(0);
  recordBuffers.push(copy);
  recordBufferBytes += copy.byteLength;
  if (recordBufferBytes >= RECORD_CHUNK_BYTES) {
    flushRecordingBuffer();
    return;
  }
  if (!recordFlushTimer) {
    recordFlushTimer = window.setTimeout(() => {
      recordFlushTimer = 0;
      flushRecordingBuffer();
    }, 100);
  }
}

function flushRecordingBuffer() {
  if (recordFlushTimer) {
    clearTimeout(recordFlushTimer);
    recordFlushTimer = 0;
  }
  if (!recording || !recordBufferBytes) return;
  const total = recordBufferBytes;
  if (recordOutstanding + total > RECORD_MAX_AHEAD) {
    recordBuffers = [];
    recordBufferBytes = 0;
    showError("local disk writes fell behind; recording stopped");
    finishRecording();
    return;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const buffer of recordBuffers) {
    merged.set(new Uint8Array(buffer), offset);
    offset += buffer.byteLength;
  }
  recordBuffers = [];
  recordBufferBytes = 0;
  recording.dataBytes += total;
  recordOutstanding += total;
  send("forge:file:write", { id: recording.id, data: merged.buffer }, [
    merged.buffer,
  ]);
  updateRecordUI();
}

function finishRecording() {
  if (recordRequestId) {
    send("forge:file:cancel", { id: recordRequestId });
    recordRequestId = null;
    pendingRecording = null;
    updateRecordUI();
    return;
  }
  if (!recording || recording.closing) return;
  flushRecordingBuffer();
  if (!recording || recording.closing) return;
  const current = recording;
  current.closing = true;
  send("forge:file:finish", {
    id: current.id,
    patches: [
      buildWavSizePatch({
        headerBytes: current.headerBytes,
        dataBytes: current.dataBytes,
        blockAlign: current.blockAlign,
      }),
    ],
  });
  updateRecordUI();
}

function resetRecordingState() {
  recording = null;
  pendingRecording = null;
  recordRequestId = null;
  recordBuffers = [];
  recordBufferBytes = 0;
  recordOutstanding = 0;
  if (recordFlushTimer) {
    clearTimeout(recordFlushTimer);
    recordFlushTimer = 0;
  }
  updateRecordUI();
}

function saveDiscovery() {
  const requestId =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `library-${Date.now()}`;
  send("forge:library:save", {
    requestId,
    candidate: {
      observedAt: new Date().toISOString(),
      frequencyHz: Math.round(vfoHz),
      centerHz: Math.round(centerHz),
      signalType: "Unknown",
      modulation: MODES[mode],
      bandwidthHz: mode === 2 ? 200000 : bandwidth,
      title: "",
      notes: "",
      tags: [],
      metadata: {
        source: sourceConfig().label,
        sampleRate,
        mode: MODES[mode],
      },
    },
  });
  ui.libraryState.textContent = "waiting for shell";
  ui.notice.textContent = "Complete the save in the Signal Library dialog.";
}

async function start() {
  if (starting || running) return;
  if (playback || iqSource) {
    showError("select an SDR source before starting a live receiver");
    return;
  }
  clearError();
  starting = true;
  ui.start.disabled = true;
  try {
    await ensureAudio();
    ensureWorker();
    postVfo();
    applyDspConfig();
    send("forge:sdr:start", {
      options: {
        kind: sdrKind,
        frequencyHz: centerHz,
        sampleRateHz: sampleRate,
        gainMode: sdrKind === "airspy" ? airspyGainMode() : undefined,
        ppm: sdrKind === "rtl" ? ppm : 0,
        biasTee: sdrKind === "hackrf" ? false : biasTeeOn,
        gainDb:
          sourceConfig().kind === "pluto"
            ? Number(ui.plutoGain.value)
            : Number(ui.airspyGain.value),
        lnaGain:
          sdrKind === "airspy" && airspyGainMode() === "free"
            ? Number(ui.airspyLna.value)
            : Number(ui.hackrfLna.value),
        mixerGain:
          sdrKind === "airspy" && airspyGainMode() === "free"
            ? Number(ui.airspyMixer.value)
            : undefined,
        vgaGain:
          sdrKind === "airspy" && airspyGainMode() === "free"
            ? Number(ui.airspyVga.value)
            : Number(ui.hackrfVga.value),
        lnaGain: Number(ui.hackrfLna.value),
        vgaGain: Number(ui.hackrfVga.value),
        amp: ui.hackrfAmp.checked,
        antenna: ui.hackrfAntenna.checked,
        blockBytes: sdrKind === "rtl" ? 8192 : 262144,
      },
    });
    ui.notice.textContent = `Opening ${sourceConfig().label}…`;
  } catch (error) {
    starting = false;
    ui.start.disabled = false;
    showError(error instanceof Error ? error.message : String(error));
  }
}

function stop() {
  if (!running && !starting && !recording && !recordRequestId) return;
  if (recording || recordRequestId) finishRecording();
  stopIqBus(true);
  if (running || starting) send("forge:sdr:stop");
  setRunning(false);
  ui.notice.textContent = "Receiver stopped.";
}

function requestDevice() {
  if (iqSource) {
    showError("select an SDR source before connecting hardware");
    return;
  }
  clearError();
  send("forge:sdr:request-device", { kind: sdrKind });
  ui.notice.textContent = `Approve ${sourceConfig().label} access in the shell prompt.`;
}

function fmtDevice(info) {
  if (!info) return "no device";
  const label = info?.model
    ? `${info.name || "Airspy"} ${info.model}`
    : info?.name || sourceConfig().label;
  return `${label} · ${info?.serialNumber || "no serial"}`;
}

function handleBridge(event) {
  const data = event.data ?? {};
  cloudSettings.handle(data);
  if (data.type === "forge:iqbus:published") {
    if (data.requestId !== iqBusRequestId || !data.port) return;
    iqBusEnabled = true;
    iqBusChannelId = String(data.channelId || "");
    iqBusSubscribers = Number(data.channel?.subscribers) || 0;
    iqBusState = "live";
    iqBusPort = data.port;
    if (data.channel?.sampleRateHz) iqBusActualRate = Number(data.channel.sampleRateHz);
    syncIqBusWorker();
    updateIqBusUI();
    ui.notice.textContent = "VFO is shared on the IQ Bus.";
    return;
  }
  if (data.type === "forge:iqbus:updated") {
    if (data.channelId !== iqBusChannelId) return;
    if (data.channel) {
      iqBusSubscribers = Number(data.channel.subscribers) || 0;
      iqBusState = data.channel.state || iqBusState;
    }
    updateIqBusUI();
    return;
  }
  if (data.type === "forge:iqbus:channel" && data.channel) {
    if (data.channel.id !== iqBusChannelId) return;
    iqBusSubscribers = Number(data.channel.subscribers) || 0;
    iqBusState = data.channel.state || iqBusState;
    updateIqBusUI();
    return;
  }
  if (data.type === "forge:iqbus:closed") {
    if (data.channelId && data.channelId !== iqBusChannelId) return;
    resetIqBus();
    ui.notice.textContent = "IQ Bus channel closed.";
    return;
  }
  if (data.type === "forge:iqbus:stopped") {
    resetIqBus();
    return;
  }
  if (data.type === "forge:iqbus:error") {
    iqBusState = "error";
    updateIqBusUI();
    showError(data.message || "IQ Bus request failed.");
    return;
  }
  if (data.type === "forge:library:record") {
    applyLibraryRecord(data.entry);
    return;
  }
  if (data.type === "forge:library:saved") {
    ui.libraryState.textContent = "saved";
    ui.notice.textContent = "Discovery saved to Signal Library.";
    return;
  }
  if (data.type === "forge:library:error") {
    ui.libraryState.textContent = "error";
    showError(data.message || "Signal Library save failed.");
    return;
  }
  if (data.type === "forge:library:cancelled") {
    ui.libraryState.textContent = "cancelled";
    ui.notice.textContent = "Signal Library save cancelled.";
    return;
  }
  if (data.type === "forge:sdr:started") {
    granted = true;
    if (data.kind === "rtl" || data.kind === "hackrf") {
      sdrKind = data.kind;
    } else if (data.kind === "airspy") {
      sdrKind = "airspy";
      if (data.model === "Mini") sdrSource = "airspy-mini";
      else if (data.model === "R2") sdrSource = "airspy-r2";
      if (Array.isArray(data.sampleRates) && data.sampleRates.length) {
        populateSampleRates(
          data.sampleRates.filter(
            (rate) => Number.isFinite(rate) && rate >= 1000000,
          ),
          data.sampleRateHz,
        );
      }
    }
    ui.sdrKind.value = sdrSource;
    sdrFormat =
      data.sampleFormat === "i8"
        ? "i8"
        : data.sampleFormat === "u16le12"
          ? "u16le12"
          : data.sampleFormat === "i16le12"
            ? "i16le12"
            : "u8";
    worker?.postMessage({ type: "format", format: sdrFormat });
    if (typeof data.biasTee === "boolean") biasTeeOn = data.biasTee;
    ui.biasTee.checked = biasTeeOn;
    setRunning(true);
    ui.device.textContent = fmtDevice(data.info);
    ui.notice.textContent = `${sourceConfig().label} · ${sdrFormat} IQ · ${(data.sampleRateHz ?? sampleRate) / 1e6} MS/s`;
    return;
  }
  if (data.type === "forge:sdr:iq" && data.data) {
    if (playback) return;
    if (recording) appendRecording(data.data);
    worker?.postMessage({ type: "iq", data: data.data }, [data.data]);
    return;
  }
  if (data.type === "forge:sdr:stopped") {
    if (recording || recordRequestId) finishRecording();
    stopIqBus(true);
    setRunning(false);
    ui.notice.textContent = "Receiver stopped. Bias tee is off.";
    return;
  }
  if (data.type === "forge:file:opened" && typeof data.id === "string") {
    if (
      data.id !== recordRequestId ||
      !beginRecording(data.name || "recording.wav")
    ) {
      send("forge:file:cancel", { id: data.id });
      resetRecordingState();
    }
    return;
  }
  if (
    data.type === "forge:file:written" &&
    typeof data.bytes === "number" &&
    recording &&
    data.id === recording.id
  ) {
    recordOutstanding = Math.max(0, recordOutstanding - data.bytes);
    return;
  }
  if (
    data.type === "forge:file:closed" &&
    recording &&
    data.id === recording.id
  ) {
    const duration = recordingDuration();
    lastRecording = {
      name: recording.name,
      bytes: Number(data.bytes) || recording.dataBytes,
      duration,
      detail: `${formatLabel(recording.format)} · ${(recording.sampleRateHz / 1e6).toFixed(3)} MS/s · ${formatBytes(Number(data.bytes) || recording.dataBytes)}`,
    };
    const name = recording.name;
    resetRecordingState();
    ui.notice.textContent = `Saved ${name} to local disk.`;
    updateRecordUI();
    return;
  }
  if (data.type === "forge:file:error") {
    if (
      (recording && data.id === recording.id) ||
      (recordRequestId && data.id === recordRequestId) ||
      !data.id
    ) {
      resetRecordingState();
    }
    showError(data.message || "local file save failed");
    return;
  }
  if (data.type === "forge:file:cancelled") {
    if (
      (recording && data.id === recording.id) ||
      (recordRequestId && data.id === recordRequestId) ||
      !data.id
    ) {
      resetRecordingState();
      ui.notice.textContent = "Recording cancelled.";
    }
    return;
  }
  if (data.type === "forge:sdr:bias-tee") {
    if (data.error) {
      biasTeeOn = false;
      ui.biasTee.checked = false;
      updateBiasReadout();
      showError(`Bias tee: ${data.error}`);
      ui.notice.textContent = "Bias tee control failed; receiver is unchanged.";
      return;
    }
    biasTeeOn = data.enabled === true;
    ui.biasTee.checked = biasTeeOn;
    updateBiasReadout();
    clearError();
    ui.notice.textContent = biasTeeOn
      ? "Bias tee enabled."
      : "Bias tee disabled.";
    return;
  }
  if (data.type === "forge:sdr:error") {
    if (recording || recordRequestId) finishRecording();
    setRunning(false);
    showError(data.message || "SDR error");
    if (/granted|device|SDR/i.test(data.message || "")) {
      ui.notice.textContent = `Select the ${sourceConfig().label} from the shell device prompt.`;
    }
    return;
  }
  if (data.type === "forge:sdr:device-granted") {
    granted = true;
    if (data.kind === "rtl" || data.kind === "hackrf") {
      sdrKind = data.kind;
    } else if (data.kind === "airspy") {
      sdrKind = "airspy";
    }
    updateSourceControls();
    ui.device.textContent = fmtDevice(data.info);
    ui.notice.textContent = `${sourceConfig().label} connected. Press Start.`;
    clearError();
  }
}

window.addEventListener("message", (event) => {
  const data = event.data ?? {};
  if (data.type === "forge:init") {
    if (typeof data.app?.version === "string") appVersion = data.app.version;
    if (typeof data.session?.id === "string") userId = data.session.id;
    cloudEnabled = Boolean(data.features?.appSettingsSync);
    iqBusRole = data.features?.iqBusRole ?? null;
    loadLocalSettings();
    if (data.libraryRecord) applyLibraryRecord(data.libraryRecord);
    ui.notice.textContent = `Signed in as ${data.session?.name ?? "operator"}. Select and connect an SDR.`;
    updateIqBusUI();
    return;
  }
  if (data.type === "forge:port") {
    bridgePort = event.ports[0];
    bridgePort.onmessage = handleBridge;
    cloudSettings.attach(bridgePort, cloudEnabled);
    ui.start.disabled = false;
    updateIqBusUI();
    return;
  }
});

function clampFrequency(value) {
  if (!Number.isFinite(value)) return centerHz;
  if (playback || iqSource) return Math.max(1, value);
  const source = sourceConfig();
  return Math.max(source.minHz, Math.min(source.maxHz, value));
}

function vfoOffset() {
  const half = sampleRate * 0.49;
  return Math.max(-half, Math.min(half, vfoHz - centerHz));
}

function postVfo() {
  worker?.postMessage({ type: "vfo", offsetHz: vfoOffset() });
  if (iqBusEnabled) {
    worker?.postMessage({ type: "iqbus-offset", offsetHz: vfoOffset() });
    scheduleIqBusUpdate();
  }
}

function clearDisplayData() {
  smoothedBins = null;
  fftFloor = -120;
  if (waterfallFront && waterfallBack) {
    for (const canvas of [waterfallFront, waterfallBack]) {
      const ctx = canvas.getContext("2d", { alpha: false });
      ctx.fillStyle = "#050a0e";
      ctx.fillRect(0, 0, WATERFALL_BINS, WATERFALL_ROWS);
    }
    waterfallDirty = true;
  }
  drawEmpty();
}

function setVfoValue(value, retuneIfOutside = true) {
  let next = clampFrequency(value);
  const half = sampleRate * 0.49;
  if (
    !playback &&
    !iqSource &&
    !recording &&
    retuneIfOutside &&
    Math.abs(next - centerHz) > half
  ) {
    centerHz = next;
    next = centerHz;
    clearDisplayData();
    if (running) send("forge:sdr:tune", { frequencyHz: centerHz });
  }
  vfoHz = Math.max(centerHz - half, Math.min(centerHz + half, next));
  ui.frequency.value = (vfoHz / 1e6).toFixed(6);
  postVfo();
  updateReadouts();
  scheduleDraw();
  saveSettings();
}

function frequencyAtPointer(event) {
  const canvas =
    event.currentTarget instanceof HTMLCanvasElement
      ? event.currentTarget
      : ui.spectrum;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return vfoHz;
  const fraction = Math.min(
    1,
    Math.max(0, (event.clientX - rect.left) / rect.width),
  );
  const view = spectrumView();
  return view.left + fraction * view.span;
}

function beginVfoDrag(event) {
  if (event.button !== 0) return;
  event.preventDefault();
  vfoDragging = true;
  vfoDragTarget = event.currentTarget;
  vfoDragTarget?.classList.add("dragging-vfo");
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
  vfoDragTarget?.classList.remove("dragging-vfo");
  vfoDragTarget?.releasePointerCapture?.(event.pointerId);
  vfoDragTarget = null;
}

function wireVfoSurface(surface) {
  surface.addEventListener("pointerdown", beginVfoDrag);
  surface.addEventListener("pointermove", moveVfoDrag);
  surface.addEventListener("pointerup", endVfoDrag);
  surface.addEventListener("pointercancel", endVfoDrag);
  surface.addEventListener("dblclick", recenterOnVfo);
}

function queueCenterTune() {
  if (!running || centerTuneTimer) return;
  centerTuneTimer = window.setTimeout(() => {
    centerTuneTimer = 0;
    if (running) send("forge:sdr:tune", { frequencyHz: centerHz });
  }, 50);
}

function flushCenterTune() {
  if (centerTuneTimer) {
    clearTimeout(centerTuneTimer);
    centerTuneTimer = 0;
  }
  if (running) send("forge:sdr:tune", { frequencyHz: centerHz });
}

function beginCenterDrag(event) {
  if (event.button !== 0 || playback || iqSource || recording) {
    if (recording)
      ui.notice.textContent = "Stop recording to pan the center frequency.";
    return;
  }
  event.preventDefault();
  centerDragging = true;
  centerDragTarget = event.currentTarget;
  centerStartX = event.clientX;
  centerStartHz = centerHz;
  centerStartOffset = vfoHz - centerHz;
  centerDragTarget?.classList.add("dragging-center");
  centerDragTarget?.setPointerCapture?.(event.pointerId);
}

function moveCenterDrag(event) {
  if (!centerDragging) return;
  const rect = centerDragTarget?.getBoundingClientRect();
  if (!rect?.width) return;
  const deltaHz = ((event.clientX - centerStartX) / rect.width) * spectrumView().span;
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
  centerDragTarget?.classList.remove("dragging-center");
  centerDragTarget?.releasePointerCapture?.(event.pointerId);
  centerDragTarget = null;
  flushCenterTune();
  saveSettings();
}

function wireCenterSurface(surface) {
  surface.addEventListener("pointerdown", beginCenterDrag);
  surface.addEventListener("pointermove", moveCenterDrag);
  surface.addEventListener("pointerup", endCenterDrag);
  surface.addEventListener("pointercancel", endCenterDrag);
}

function recenterOnVfo() {
  if (playback || iqSource || recording) return;
  centerHz = clampFrequency(vfoHz);
  vfoHz = centerHz;
  viewOffsetHz = 0;
  if (running) send("forge:sdr:tune", { frequencyHz: centerHz });
  clearDisplayData();
  updateReadouts();
  postVfo();
  saveSettings();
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

function spectrumView() {
  const span = sampleRate / spectrumZoom;
  const maxOffset = Math.max(0, (sampleRate - span) / 2);
  viewOffsetHz = Math.max(-maxOffset, Math.min(maxOffset, viewOffsetHz || 0));
  const center = centerHz + viewOffsetHz;
  return { span, center, left: center - span / 2 };
}

function resetWaterfallImage() {
  if (!waterfallFront || !waterfallBack) return;
  for (const canvas of [waterfallFront, waterfallBack]) {
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#050a0e";
    ctx.fillRect(0, 0, WATERFALL_BINS, WATERFALL_ROWS);
  }
  waterfallDirty = true;
}

function zoomSpectrum(event) {
  event.preventDefault();
  if (!event.deltaY) return;
  const rect = ui.spectrum.getBoundingClientRect();
  if (!rect.width) return;
  const fraction = Math.min(
    1,
    Math.max(0, (event.clientX - rect.left) / rect.width),
  );
  const before = spectrumView();
  const anchor = before.left + fraction * before.span;
  const factor = event.deltaY < 0 ? 1.25 : 0.8;
  const nextZoom = Math.max(
    1,
    Math.min(MAX_SPECTRUM_ZOOM, spectrumZoom * factor),
  );
  if (Math.abs(nextZoom - spectrumZoom) < 0.001) return;
  const nextSpan = sampleRate / nextZoom;
  const maxOffset = Math.max(0, (sampleRate - nextSpan) / 2);
  const nextCenter = anchor - (fraction - 0.5) * nextSpan;
  spectrumZoom = nextZoom;
  viewOffsetHz = Math.max(
    -maxOffset,
    Math.min(maxOffset, nextCenter - centerHz),
  );
  resetWaterfallImage();
  updateReadouts();
  scheduleDraw(true);
  saveSettings();
}

function wireControls() {
  wireVfoSurface(ui.spectrum);
  wireCenterSurface(ui.waterfall);
  ui.spectrum.addEventListener("wheel", zoomSpectrum, { passive: false });
  ui.frequencyEntry.addEventListener("click", onFrequencyClick);
  ui.frequencyEntry.addEventListener("contextmenu", onFrequencyContextMenu);
  ui.frequencyEntry.addEventListener("wheel", onFrequencyWheel, {
    passive: false,
  });
  ui.frequencyEntry.addEventListener("keydown", onFrequencyKeydown);
  ui.splitter.addEventListener("pointerdown", beginSplitDrag);
  ui.splitter.addEventListener("pointermove", moveSplitDrag);
  ui.splitter.addEventListener("pointerup", endSplitDrag);
  ui.splitter.addEventListener("pointercancel", endSplitDrag);
  ui.grant.addEventListener("click", requestDevice);
  ui.start.addEventListener("click", () => void start());
  ui.stop.addEventListener("click", stop);
  ui.record.addEventListener("click", () => {
    if (recording) finishRecording();
    else requestRecording();
  });
  ui.iqOpen.addEventListener("click", () => ui.iqFile.click());
  ui.iqFile.addEventListener("change", () => {
    const file = ui.iqFile.files?.[0];
    if (file) void openIqFile(file);
    else ui.iqFile.value = "";
  });
  ui.iqPlay.addEventListener("click", () => void togglePlayback());
  ui.iqStop.addEventListener("click", stopPlayback);
  ui.iqClose.addEventListener("click", closePlayback);
  ui.iqProgress.addEventListener("input", () =>
    seekPlayback(ui.iqProgress.value),
  );
  ui.iqFormat.addEventListener("change", changePlaybackFormat);
  ui.iqRate.addEventListener("change", changePlaybackRate);
  ui.iqCenter.addEventListener("change", changePlaybackCenter);
  ui.sdrKind.addEventListener("change", () => {
    if (ui.sdrKind.value === "iq") {
      if (running || starting) stop();
      if (recording || recordRequestId) finishRecording();
      iqSource = true;
      ui.sdrKind.value = "iq";
      ui.device.textContent = playback?.name ?? "IQ file source";
      ui.grant.disabled = true;
      ui.start.disabled = true;
      ui.stop.disabled = true;
      ui.status.textContent = playback
        ? playbackPlaying
          ? "playing file"
          : "file ready"
        : "IQ source";
      ui.notice.textContent = playback
        ? `Using local IQ file ${playback.name}.`
        : "Open a local IQ file to play it through the receiver.";
      updateSourceControls();
      updateReadouts();
      updateIqUI();
      return;
    }
    iqSource = false;
    if (playback) closePlayback();
    sdrSource = SDR_SOURCES[ui.sdrKind.value] ? ui.sdrKind.value : "rtl";
    sdrKind = sourceConfig().kind;
    granted = false;
    populateSampleRates();
    centerHz = clampFrequency(centerHz);
    vfoHz = clampFrequency(vfoHz);
    ui.frequency.value = (vfoHz / 1e6).toFixed(6);
    ui.device.textContent = "no device";
    ui.grant.disabled = false;
    ui.start.disabled = false;
    ui.stop.disabled = true;
    ui.status.textContent = "idle";
    ui.notice.textContent = `Select a ${sourceConfig().label} source and press Connect.`;
    updateSourceControls();
    updateReadouts();
    updateIqUI();
    postVfo();
    scheduleDraw();
    saveSettings();
  });
  ui.hackrfLna.addEventListener("input", () => {
    updateSourceControls();
    saveSettings();
  });
  ui.hackrfVga.addEventListener("input", () => {
    updateSourceControls();
    saveSettings();
  });
  ui.airspyGain.addEventListener("input", () => {
    updateSourceControls();
    saveSettings();
  });
  ui.airspyLna.addEventListener("input", () => {
    updateSourceControls();
    saveSettings();
  });
  ui.airspyMixer.addEventListener("input", () => {
    updateSourceControls();
    saveSettings();
  });
  ui.airspyVga.addEventListener("input", () => {
    updateSourceControls();
    saveSettings();
  });
  for (const input of document.querySelectorAll(
    'input[name="airspy-gain-mode"]',
  )) {
    input.addEventListener("change", () => {
      updateSourceControls();
      saveSettings();
    });
  }
  ui.plutoGain.addEventListener("input", () => {
    updateSourceControls();
    saveSettings();
  });
  ui.biasTee.addEventListener("change", () => {
    biasTeeOn = ui.biasTee.checked;
    updateBiasReadout();
    if (running) {
      send("forge:sdr:bias-tee", { enabled: biasTeeOn });
      ui.notice.textContent = biasTeeOn
        ? "Enabling bias tee…"
        : "Disabling bias tee…";
    } else {
      ui.notice.textContent = biasTeeOn
        ? "Bias tee will be enabled when the receiver starts."
        : "Bias tee is off.";
    }
    saveSettings();
  });
  ui.frequency.addEventListener("change", () => {
    const next = Number(ui.frequency.value) * 1e6;
    if (Number.isFinite(next)) setVfoValue(next, true);
    saveSettings();
  });
  ui.sampleRate.addEventListener("change", () => {
    sampleRate = Number(ui.sampleRate.value);
    worker?.postMessage({ type: "init", sampleRate, audioRate: 48000 });
    syncIqBusWorker();
    postVfo();
    updateReadouts();
    clearDisplayData();
    saveSettings();
  });
  for (const input of ui.modes) {
    input.addEventListener("change", () => {
      if (input.checked) setMode(Number(input.value));
      saveSettings();
    });
  }
  ui.librarySave.addEventListener("click", saveDiscovery);
  ui.iqbusToggle.addEventListener("click", () => {
    if (iqBusEnabled) stopIqBus();
    else startIqBus();
  });
  ui.iqbusRate.addEventListener("change", () => {
    iqBusRate = Number(ui.iqbusRate.value) || 50000;
    if (iqBusEnabled) {
      iqBusWorkerConfig();
      scheduleIqBusUpdate();
    }
    updateIqBusUI();
    saveSettings();
  });
  ui.bandwidth.addEventListener("change", () => {
    bandwidth = Number(ui.bandwidth.value);
    applyDspConfig();
    updateReadouts();
    scheduleDraw();
    saveSettings();
  });
  ui.ppm.addEventListener("change", () => {
    ppm = Number(ui.ppm.value) || 0;
    if (running)
      ui.notice.textContent = "Stop and restart to apply PPM/gain changes.";
    saveSettings();
  });
  for (const button of document.querySelectorAll("[data-decode-app]")) {
    button.addEventListener("click", () => {
      const appId = button.getAttribute("data-decode-app");
      if (appId) send("forge:open-app", { appId });
    });
  }
  ui.squelch.addEventListener("input", () => {
    squelchOn = Number(ui.squelch.value) > -119;
    applyDspConfig();
    updateReadouts();
    saveSettings();
  });
  ui.volume.addEventListener("input", () => {
    volume = Number(ui.volume.value) / 100;
    applyDspConfig();
    updateReadouts();
    saveSettings();
  });
  window.addEventListener("resize", () => {
    if (fftHeightPx)
      applyFftHeight(ui.display.getBoundingClientRect().top + 24 + fftHeightPx);
    waterfallDirty = true;
    drawEmpty();
  });
}

function init() {
  makeContexts();
  const checkedMode = [...ui.modes].find((input) => input.checked);
  if (checkedMode) mode = Number(checkedMode.value);
  ui.iqFormat.replaceChildren(
    ...IQ_FORMATS.map((format) => new Option(formatLabel(format), format)),
  );
  populateSampleRates();
  wireControls();
  setMode(mode);
  updateReadouts();
  updateSourceControls();
  updateIqUI();
  updateIqBusUI();
  setRunning(false);
  window.parent.postMessage({ type: "forge:ready" }, "*");
}

try {
  init();
} catch (error) {
  showError(error instanceof Error ? error.message : String(error));
}
