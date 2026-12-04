import { AdsbTracker } from './adsb.js';
import { createEventLog } from './event-log.js';

const $ = (id) => document.getElementById(id);
const ui = {
  status: $('status'),
  source: $('source'),
  bias: $('bias'),
  start: $('start'),
  stop: $('stop'),
  reset: $('reset'),
  device: $('device'),
  error: $('error'),
  statMessages: $('stat-messages'),
  statAircraft: $('stat-aircraft'),
  statPositioned: $('stat-positioned'),
  statRate: $('stat-rate'),
  aircraftCount: $('aircraft-count'),
  aircraftList: $('aircraft-list'),
  empty: $('empty'),
  map: $('map'),
  mapState: $('map-state'),
};

const FREQUENCY_HZ = 1_090_000_000;
const RTL_RATE = 2_400_000;
const AIRSPY_RATE = 10_000_000;
const STORAGE_PREFIX = 'adsb:';

let port = null;
let worker = null;
let running = false;
let starting = false;
let source = 'rtl';
let requestedRate = RTL_RATE;
let userId = 'anonymous';
let eventLogWrite = false;
let frameTimes = [];
let selectedIcao = null;
let renderTimer = 0;
let map = null;
let mapHasFit = false;
let markerMap = new Map();
const lastEventAt = new Map();
const tracker = new AdsbTracker();
const eventLog = createEventLog({ onError: (message) => showError(message) });

function showError(message) {
  ui.error.textContent = message;
  ui.error.hidden = !message;
}

function clearError() {
  showError('');
}

function setStatus(value, extra = '') {
  ui.status.textContent = `[${value}]`;
  ui.status.className = `status mono ${extra}`;
}

function storageKey() {
  return `${STORAGE_PREFIX}settings:${userId}`;
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey()) || 'null');
    if (!saved || typeof saved !== 'object') return;
    source = saved.source === 'airspy' ? 'airspy' : 'rtl';
    ui.source.value = source;
    ui.bias.checked = Boolean(saved.bias);
  } catch {
    // Keep defaults when storage is unavailable.
  }
}

function saveSettings() {
  try {
    localStorage.setItem(
      storageKey(),
      JSON.stringify({ source, bias: ui.bias.checked })
    );
  } catch {
    // Local settings are optional.
  }
}

function send(type, payload = {}) {
  port?.postMessage({ type, ...payload });
}

function formatNumber(value, digits = 0) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function formatAge(timestamp) {
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m`;
}

function displayName(aircraft) {
  return aircraft.callsign || aircraft.icao;
}

function renderStats() {
  const list = tracker.list();
  const positioned = list.filter((aircraft) => aircraft.lat !== null).length;
  ui.statAircraft.textContent = String(list.length);
  ui.statPositioned.textContent = String(positioned);
  ui.statMessages.textContent = String(
    list.reduce((total, aircraft) => total + aircraft.messages, 0)
  );
  ui.aircraftCount.textContent = `${list.length} contacts`;
  ui.statRate.textContent = `${frameTimes.length} / s`;
}

function renderTable() {
  const list = tracker.list();
  ui.aircraftList.replaceChildren();
  ui.empty.hidden = list.length > 0;
  const fragment = document.createDocumentFragment();
  for (const aircraft of list) {
    const row = document.createElement('tr');
    if (aircraft.icao === selectedIcao) row.className = 'selected';
    row.addEventListener('click', () => {
      selectedIcao = aircraft.icao;
      renderTable();
      focusAircraft(aircraft);
    });
    const contact = document.createElement('td');
    contact.className = 'contact';
    contact.textContent = displayName(aircraft);
    contact.title = aircraft.icao;
    const altitude = document.createElement('td');
    altitude.textContent = aircraft.altitudeFt === null ? '—' : `${Math.round(aircraft.altitudeFt).toLocaleString()} ft`;
    const speed = document.createElement('td');
    speed.textContent = aircraft.groundSpeedKt === null ? '—' : `${Math.round(aircraft.groundSpeedKt)} kt`;
    const track = document.createElement('td');
    track.textContent = aircraft.trackDeg === null ? '—' : `${Math.round(aircraft.trackDeg)}°`;
    const vertical = document.createElement('td');
    vertical.textContent =
      aircraft.verticalRateFpm === null
        ? '—'
        : `${aircraft.verticalRateFpm > 0 ? '+' : ''}${Math.round(aircraft.verticalRateFpm)}`;
    const seen = document.createElement('td');
    seen.textContent = formatAge(aircraft.lastSeen);
    row.append(contact, altitude, speed, track, vertical, seen);
    fragment.append(row);
  }
  ui.aircraftList.append(fragment);
  renderStats();
}

function scheduleRender() {
  if (renderTimer) return;
  renderTimer = window.setTimeout(() => {
    renderTimer = 0;
    renderTable();
    updateMap();
  }, 180);
}

function ensureMap() {
  if (map || typeof L === 'undefined') return;
  map = L.map('map', {
    zoomControl: false,
    attributionControl: true,
    minZoom: 2,
    maxZoom: 19,
    maxBounds: [
      [-90, -180],
      [90, 180]
    ]
  }).setView([25, 0], 3);
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    crossOrigin: true,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
}

function markerIcon() {
  return L.divIcon({
    className: 'aircraft-marker',
    html: '✈',
    iconSize: [18, 18],
    iconAnchor: [9, 9]
  });
}

function focusAircraft(aircraft) {
  ensureMap();
  if (map && aircraft.lat !== null) map.panTo([aircraft.lat, aircraft.lon]);
}

function updateMap() {
  ensureMap();
  if (!map) return;
  const positioned = tracker.withPosition();
  ui.mapState.textContent = positioned.length
    ? `${positioned.length} positioned`
    : 'waiting for positions';
  const seen = new Set();
  for (const aircraft of positioned) {
    seen.add(aircraft.icao);
    let marker = markerMap.get(aircraft.icao);
    if (!marker) {
      marker = L.marker([aircraft.lat, aircraft.lon], {
        icon: markerIcon(),
        keyboard: false
      }).addTo(map);
      marker.bindTooltip(displayName(aircraft), {
        permanent: true,
        direction: 'top',
        offset: [0, -11],
        className: 'aircraft-label'
      });
      markerMap.set(aircraft.icao, marker);
    }
    marker.setLatLng([aircraft.lat, aircraft.lon]);
    marker.setTooltipContent(displayName(aircraft));
    marker.setOpacity(aircraft.icao === selectedIcao ? 1 : 0.85);
  }
  for (const [icao, marker] of markerMap) {
    if (!seen.has(icao)) {
      map.removeLayer(marker);
      markerMap.delete(icao);
    }
  }
  if (positioned.length && !mapHasFit) {
    mapHasFit = true;
    const bounds = L.latLngBounds(positioned.map((aircraft) => [aircraft.lat, aircraft.lon]));
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [34, 34], maxZoom: 9 });
  }
}

function emitAircraftEvent(aircraft, frame) {
  const now = Date.now();
  const previous = lastEventAt.get(aircraft.icao) ?? 0;
  if (now - previous < 10_000) return;
  lastEventAt.set(aircraft.icao, now);
  eventLog.emit({
    eventType: 'adsb.aircraft',
    level: 'info',
    observedAt: new Date(frame.receivedAt ?? now).toISOString(),
    frequencyHz: FREQUENCY_HZ,
    channel: '1090 MHz',
    protocol: 'ADS-B',
    summary: `${displayName(aircraft)} · ${aircraft.altitudeFt === null ? 'altitude unknown' : `${Math.round(aircraft.altitudeFt)} ft`} · ${aircraft.groundSpeedKt === null ? 'speed unknown' : `${Math.round(aircraft.groundSpeedKt)} kt`}`,
    data: {
      icao: aircraft.icao,
      callsign: aircraft.callsign,
      latitude: aircraft.lat,
      longitude: aircraft.lon,
      altitudeFt: aircraft.altitudeFt,
      groundSpeedKt: aircraft.groundSpeedKt,
      trackDeg: aircraft.trackDeg,
      verticalRateFpm: aircraft.verticalRateFpm,
      messages: aircraft.messages
    },
    raw: frame.hex || ''
  });
}

function handleFrame(frame) {
  if (!frame) return;
  const now = Date.now();
  frameTimes.push(now);
  const aircraft = tracker.update(frame);
  if (!aircraft) return;
  emitAircraftEvent(aircraft, frame);
  scheduleRender();
}

function startWorker(format, sourceRate) {
  worker?.terminate();
  worker = new Worker('./worker.js', { type: 'module' });
  worker.onmessage = (event) => {
    const message = event.data || {};
    if (message.type === 'frame') handleFrame(message.frame);
    else if (message.type === 'error') showError(message.message || 'ADS-B decoder error');
  };
  worker.onerror = (event) => {
    showError(event.message || 'ADS-B decoder worker failed');
    stop(true);
  };
  worker.postMessage({ type: 'init', format, sourceRate });
}

function start() {
  if (!port || running || starting) return;
  clearError();
  source = ui.source.value === 'airspy' ? 'airspy' : 'rtl';
  requestedRate = source === 'airspy' ? AIRSPY_RATE : RTL_RATE;
  starting = true;
  setStatus('arming');
  ui.start.disabled = true;
  ui.stop.disabled = false;
  ui.source.disabled = true;
  send('forge:sdr:start', {
    options: {
      kind: source,
      frequencyHz: FREQUENCY_HZ,
      sampleRateHz: requestedRate,
      autoGain: source === 'rtl',
      gainMode: source === 'airspy' ? 'sensitive' : undefined,
      gainDb: source === 'airspy' ? 21 : 10,
      biasTee: ui.bias.checked,
      blockBytes: source === 'airspy' ? 262144 : 8192
    }
  });
}

function stop(fromShell = false) {
  if (!fromShell) send('forge:sdr:stop');
  running = false;
  starting = false;
  ui.start.disabled = false;
  ui.stop.disabled = true;
  ui.source.disabled = false;
  setStatus('idle');
  frameTimes = [];
  renderStats();
}

function reset() {
  tracker.aircraft.clear();
  lastEventAt.clear();
  frameTimes = [];
  selectedIcao = null;
  mapHasFit = false;
  if (map) {
    for (const marker of markerMap.values()) map.removeLayer(marker);
  }
  markerMap.clear();
  ui.aircraftList.replaceChildren();
  ui.empty.hidden = false;
  ui.aircraftCount.textContent = '0 contacts';
  ui.mapState.textContent = 'local aircraft';
  renderStats();
}

setInterval(() => {
  const cutoff = Date.now() - 1000;
  frameTimes = frameTimes.filter((time) => time >= cutoff);
  renderStats();
}, 1000);

ui.start.addEventListener('click', start);
ui.stop.addEventListener('click', () => stop(false));
ui.reset.addEventListener('click', reset);
ui.source.addEventListener('change', () => {
  source = ui.source.value === 'airspy' ? 'airspy' : 'rtl';
  saveSettings();
});
ui.bias.addEventListener('change', () => {
  if (running || starting) send('forge:sdr:bias-tee', { enabled: ui.bias.checked });
  saveSettings();
});

window.addEventListener('pagehide', () => {
  if (running || starting) send('forge:sdr:stop');
});

window.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'forge:init') {
    userId = typeof data.session?.id === 'string' ? data.session.id : userId;
    eventLogWrite = Boolean(data.features?.eventLogWrite);
    if (port) eventLog.attach(port, eventLogWrite);
    loadSettings();
    ui.device.textContent = data.session?.name ? `signed in · ${data.session.name}` : 'signed in';
    return;
  }
  if (data.type === 'forge:port') {
    port = event.ports[0] ?? null;
    if (!port) return;
    port.onmessage = (message) => {
      const payload = message.data || {};
      eventLog.handle(payload);
      if (payload.type === 'forge:sdr:iq' && payload.data instanceof ArrayBuffer) {
        worker?.postMessage({ type: 'iq', data: payload.data }, [payload.data]);
      } else if (payload.type === 'forge:sdr:started') {
        startWorker(payload.sampleFormat, Number(payload.sampleRateHz) || requestedRate);
        starting = false;
        running = true;
        ui.start.disabled = true;
        ui.stop.disabled = false;
        ui.source.disabled = true;
        ui.device.textContent = payload.info?.name
          ? `${payload.info.name} · ${(Number(payload.sampleRateHz) / 1e6).toFixed(1)} MS/s · ${payload.sampleFormat ?? 'u8'}`
          : source === 'airspy'
            ? 'Airspy · 1090 MHz · 10 MS/s'
            : 'RTL-SDR · 1090 MHz';
        setStatus('receiving', 'running');
        clearError();
      } else if (payload.type === 'forge:sdr:stopped') {
        if (running || starting) stop(true);
      } else if (payload.type === 'forge:sdr:bias-tee') {
        ui.bias.checked = Boolean(payload.enabled);
        if (payload.error) showError(payload.error);
      } else if (payload.type === 'forge:sdr:error') {
        showError(payload.message || 'SDR error');
        stop(true);
        setStatus('failed', 'error');
      }
    };
    eventLog.attach(port, eventLogWrite);
    loadSettings();
    return;
  }
});

setStatus('idle');
renderTable();
updateMap();
window.parent.postMessage({ type: 'forge:ready' }, '*');
