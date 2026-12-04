import { createCloudSettings } from "./cloud-settings.js";
import { createEventLog } from "./event-log.js";

const CHANNELS = [
  101, 102, 107, 108, 113, 114, 125, 126, 127, 128, 131, 132, 134, 141, 142,
  147, 148, 153, 154, 165, 166, 167, 168, 171, 172, 174, 176,
];
const CHANNEL_SPAN = CHANNELS[CHANNELS.length - 1] - CHANNELS[0];
const CENTER_HZ = 221050000;
const SAMPLE_RATE = 2304000;
const BLOCK_BYTES = 262144;
const SCAN_WIDTH = 7;
const LOG_LIMIT = 600;
const TYPE_NAMES = {
  0x01: "QSTAT",
  0x02: "beacon",
  0x03: "ACK",
  0x04: "ACQ",
  0x05: "CNTL",
  0x06: "TIME",
  0x07: "T07",
  0x31: "31",
  0x33: "WIU",
  0x34: "WIU",
  0x70: "unicast",
};
const TYPE_CLASSES = {
  0x02: "type-beacon",
  0x05: "type-cntl",
  0x06: "type-time",
  0x33: "type-wiu",
  0x34: "type-wiu",
  0x70: "type-unicast",
};
const $ = (id) => document.getElementById(id);

const ui = {
  led: $("led"),
  deviceChip: $("device-chip"),
  gainChip: $("gain-chip"),
  biasChip: $("bias-chip"),
  scanChip: $("scan-chip"),
  localClock: $("local-clock"),
  itcClock: $("itc-clock"),
  itcDrift: $("itc-drift"),
  gain: $("gain"),
  bias: $("bias"),
  source: $("source"),
  rateChip: $("rate-chip"),
  start: $("start"),
  stop: $("stop"),
  status: $("status-line"),
  error: $("error"),
  packets: $("packets"),
  syncHits: $("sync-hits"),
  ppm: $("ppm"),
  sweep: $("sweep"),
  sessionState: $("session-state"),
  beaconCount: $("beacon-count"),
  beaconCard: $("beacon-card"),
  wiuCount: $("wiu-count"),
  wiuList: $("wiu-list"),
  log: $("log"),
  logCount: $("log-count"),
  typeFilter: $("type-filter"),
  textFilter: $("text-filter"),
  pause: $("pause"),
  clear: $("clear"),
  export: $("export"),
  map: $("map"),
  tiles: $("tiles"),
  markers: $("markers"),
  mapState: $("map-state"),
  mapEmpty: $("map-empty"),
};

const state = {
  worker: null,
  coreReady: false,
  port: null,
  running: false,
  waiting: false,
  failed: false,
  paused: false,
  version: "0.2.0",
  source: "rtl",
  userId: "anonymous",
  cloudEnabled: false,
  eventLogWrite: false,
  readyForFeed: false,
  frames: [],
  beacons: new Map(),
  wius: new Map(),
  times: new Map(),
  seen: new Map(),
  recent: [],
  selectedBeacon: 0,
  chunks: 0,
  syncHits: 0,
  packets: 0,
  scanStart: 0,
  scanWidth: SCAN_WIDTH,
  lastLogRender: 0,
  logTimer: 0,
  fitTimer: 0,
  mapDirty: true,
  mapAutoFit: true,
  tileSignature: "",
  drag: null,
};

const eventLog = createEventLog({ onError: (message) => setError(message) });

const mapView = {
  lat: 39.8283,
  lon: -98.5795,
  zoom: 4,
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setStatus(text, tone = "") {
  ui.status.textContent = `[ ${text} ]`;
  ui.status.className = `status-line mono ${tone}`;
}

function setError(message) {
  if (!message) {
    ui.error.hidden = true;
    ui.error.textContent = "";
    return;
  }
  ui.error.textContent = message;
  ui.error.hidden = false;
}

function storageKey() {
  return `openitc:settings:${state.userId}`;
}

function settingsSnapshot() {
  return {
    source: state.source,
    gain: ui.gain.value,
    bias: ui.bias.checked,
  };
}

function applySettings(saved = {}) {
  state.source = saved.source === "airspy" ? "airspy" : "rtl";
  ui.source.value = state.source;
  if (saved.gain !== undefined) ui.gain.value = String(saved.gain);
  ui.bias.checked = saved.bias === true;
  ui.gainChip.textContent =
    Number(ui.gain.value) > 0
      ? `${Number(ui.gain.value).toFixed(1)} dB`
      : "AGC";
}

function loadLocalSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey()) || "null");
    if (saved && typeof saved === "object") applySettings(saved);
  } catch {
    // Defaults remain when storage is unavailable.
  }
}

function saveLocalSettings() {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(settingsSnapshot()));
  } catch {
    // Local settings are optional.
  }
}

const cloudSettings = createCloudSettings({
  schemaVersion: 1,
  snapshot: settingsSnapshot,
  saveLocal: saveLocalSettings,
  applyRemote: (data) => {
    applySettings(data);
    saveLocalSettings();
  },
});

function saveSettings() {
  cloudSettings.scheduleSave();
}

function updateControls() {
  ui.start.disabled = !state.coreReady || !state.port || state.running;
  ui.stop.disabled = !state.running;
  ui.gain.disabled = state.running;
  ui.bias.disabled = state.running;
  ui.source.disabled = state.running;
  ui.led.className = `led${state.failed ? " error" : state.running ? " running" : ""}`;
  ui.sessionState.textContent = state.running ? "scanning" : "stopped";
}

function typeName(type) {
  return TYPE_NAMES[type] ?? `t${type.toString(16).padStart(2, "0")}`;
}

function modeName(mode) {
  return mode === 1 ? "HR" : "FR";
}

function hex(data, start = 0, end = data.length) {
  let out = "";
  for (let i = start; i < Math.min(end, data.length); i += 1) {
    out += data[i].toString(16).padStart(2, "0");
  }
  return out;
}

function hexBytes(value) {
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i += 1)
    out[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function tid(data, offset = 0) {
  return ((data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2])
    .toString(16)
    .padStart(6, "0");
}

function readI32(data, offset) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getInt32(offset, false);
}

function readBits(data, bitStart, count) {
  let value = 0;
  for (let i = 0; i < count; i += 1) {
    const bit = bitStart + i;
    const byte = bit >> 3;
    const next = byte < data.length ? (data[byte] >> (7 - (bit & 7))) & 1 : 0;
    value = (value << 1) | next;
  }
  return value;
}

function reverseBits(value, count) {
  let out = 0;
  for (let i = 0; i < count; i += 1) {
    out = (out << 1) | (value & 1);
    value >>= 1;
  }
  return out;
}

function parsePacket(packet) {
  const data = hexBytes(packet.payload ?? "");
  const type = Number(packet.type);
  const parsed = { valid: false };
  if (type === 0x02 && data.length >= 22) {
    const lat = readI32(data, 4) / 600000;
    const lon = readI32(data, 8) / 600000;
    const list = [];
    for (let i = 0; i < 6; i += 1) list.push(data[16 + i]);
    parsed.valid = lat >= 21 && lat <= 70 && lon >= -170 && lon <= -50;
    parsed.beacon = {
      flags: data[0],
      id: (data[1] << 16) | (data[2] << 8) | data[3],
      lat,
      lon,
      channel: data[12],
      rate: data[13],
      util: data[14],
      flag1: data[15],
      list,
    };
  } else if (type === 0x06 && data.length >= 9) {
    const year = 2000 + data[3];
    const month = data[4];
    const day = data[5];
    const hour = data[6];
    const minute = data[7];
    const second = data[8];
    const unix = Date.UTC(year, month - 1, day, hour, minute, second) / 1000;
    parsed.valid =
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31 &&
      Number.isFinite(unix);
    parsed.time = {
      tid: tid(data),
      year,
      month,
      day,
      hour,
      minute,
      second,
      unix,
    };
  } else if (type === 0x05 && data.length >= 4) {
    parsed.valid = true;
    parsed.cntl = { tid: tid(data), seq: data[3], data: data.slice(4) };
  } else if ((type === 0x33 || type === 0x34) && data.length >= 3) {
    const indicators = data.slice(3);
    parsed.valid = true;
    parsed.wiu = {
      id: tid(data),
      indicators,
      typical: false,
      sw: 0,
      sig: [0, 0, 0],
    };
    if (indicators.length * 8 >= 17) {
      let bit = 0;
      const read = (count) => {
        const value = readBits(indicators, bit, count);
        bit += count;
        return value;
      };
      parsed.wiu.typical = true;
      parsed.wiu.sw = read(2) & 3;
      parsed.wiu.sig = [
        reverseBits(read(5), 5),
        reverseBits(read(5), 5),
        reverseBits(read(5), 5),
      ];
    }
  } else if (data.length >= 3) {
    parsed.valid = true;
    parsed.tid = tid(data);
  }
  return { data, type, parsed };
}

function summarize(type, data, parsed) {
  if (type === 0x02 && parsed.beacon) {
    const b = parsed.beacon;
    return `id=${b.id.toString(16).padStart(6, "0")} lat=${b.lat.toFixed(5)} lon=${b.lon.toFixed(5)} ch=${b.channel} util=${b.util} list=${b.list.join(",")}`;
  }
  if (type === 0x06 && parsed.time) {
    const t = parsed.time;
    return `TID=${t.tid} ${String(t.year).padStart(4, "0")}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")} ${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}:${String(t.second).padStart(2, "0")} UTC`;
  }
  if (type === 0x05 && parsed.cntl) {
    return `TID=${parsed.cntl.tid} seq=${parsed.cntl.seq} data=${hex(parsed.cntl.data, 0, 16)}`;
  }
  if ((type === 0x33 || type === 0x34) && parsed.wiu) {
    const w = parsed.wiu;
    let text = `WIU=${w.id} data=${hex(w.indicators, 0, 16)}`;
    if (w.typical) {
      const sw = "INRX"[w.sw & 3];
      text += ` [sw=${sw} sig=${w.sig.join(",")}]`;
    }
    return text;
  }
  if (parsed.tid) return `TID=${parsed.tid} ${hex(data, 3, 32)}`;
  return hex(data, 0, 32);
}

function observe(packet, now) {
  const { data, type, parsed } = parsePacket(packet);
  const entry = {
    t: now,
    channel: Number(packet.channel),
    mode: Number(packet.mode),
    type,
    errors: Number(packet.errors) || 0,
    payload: data,
    parsed,
    summary: summarize(type, data, parsed),
  };
  if (type === 0x02 && parsed.valid && parsed.beacon) {
    const b = parsed.beacon;
    const previous = state.beacons.get(b.id);
    state.beacons.set(b.id, {
      ...b,
      firstSeen: previous?.firstSeen ?? now,
      lastSeen: now,
      count: (previous?.count ?? 0) + 1,
      heardChannel: entry.channel,
      heardMode: entry.mode,
    });
    if (!state.selectedBeacon) state.selectedBeacon = b.id;
    if (state.mapAutoFit) scheduleFit();
  } else if ((type === 0x33 || type === 0x34) && parsed.valid && parsed.wiu) {
    const w = parsed.wiu;
    const previous = state.wius.get(w.id);
    state.wius.set(w.id, {
      ...w,
      firstSeen: previous?.firstSeen ?? now,
      lastSeen: now,
      count: (previous?.count ?? 0) + 1,
      heardChannel: entry.channel,
      heardMode: entry.mode,
    });
  } else if (type === 0x06 && parsed.valid && parsed.time) {
    const t = parsed.time;
    const previous = state.times.get(t.tid);
    state.times.set(t.tid, {
      ...t,
      lastSeen: now,
      count: (previous?.count ?? 0) + 1,
      drift: t.unix - now,
      heardChannel: entry.channel,
      heardMode: entry.mode,
    });
  }

  const key = `${entry.channel}:${entry.mode}:${type}:${packet.payload}`;
  const last = state.seen.get(key) ?? 0;
  state.seen.set(key, now);
  state.recent.push(now);
  if (state.recent.length > 3000)
    state.recent.splice(0, state.recent.length - 3000);
  if (now - last >= 8) {
    state.frames.push(entry);
    if (state.frames.length > LOG_LIMIT)
      state.frames.splice(0, state.frames.length - LOG_LIMIT);
    eventLog.emit({
      eventType: "itc.frame",
      level: entry.errors ? "warning" : "info",
      observedAt: new Date(now).toISOString(),
      frequencyHz: CENTER_HZ,
      channel: `ch ${entry.channel}`,
      protocol: "PTC/ITC",
      summary: entry.summary,
      data: {
        channel: entry.channel,
        mode: entry.mode,
        type: entry.type,
        errors: entry.errors
      },
      raw: hex(entry.payload)
    });
    scheduleLog();
  }
  state.mapDirty = true;
}

function result(message) {
  state.coreReady = true;
  state.chunks = message.chunks ?? state.chunks;
  state.syncHits = message.syncHits ?? state.syncHits;
  state.packets = message.totalPackets ?? state.packets;
  if (message.scanWidth) state.scanWidth = message.scanWidth;
  if (message.scanStart !== undefined) state.scanStart = message.scanStart;
  const now = Date.now() / 1000;
  for (const packet of message.packets ?? []) observe(packet, now);
  renderStats();
  if (state.mapDirty) scheduleMap();
}

function renderStats() {
  ui.packets.textContent = String(state.packets);
  ui.syncHits.textContent = String(state.syncHits);
  ui.ppm.textContent = String(state.recent.length);
  const groups = Math.max(
    1,
    Math.ceil(CHANNELS.length / Math.max(1, state.scanWidth)),
  );
  const group = Math.floor(state.scanStart / Math.max(1, state.scanWidth)) + 1;
  ui.scanChip.textContent = `scan ${Math.min(group, groups)}/${groups}`;
  ui.sweep.textContent = `${(groups * 0.25).toFixed(1)} s`;
  ui.beaconCount.textContent = String(state.beacons.size);
  ui.wiuCount.textContent = String(state.wius.size);
  ui.logCount.textContent = `${state.frames.length} frames`;
}

function scheduleLog() {
  if (state.paused || state.logTimer) return;
  state.logTimer = window.setTimeout(() => {
    state.logTimer = 0;
    renderLog();
  }, 120);
}

function frameMatches(entry) {
  const typeFilter = ui.typeFilter.value;
  if (typeFilter !== "all" && entry.type !== Number(typeFilter)) return false;
  const text = ui.textFilter.value.trim().toLowerCase();
  if (!text) return true;
  const hay =
    `${typeName(entry.type)} ${entry.summary} ${entry.channel} ${modeName(entry.mode)} ${hex(entry.payload, 0, 64)}`.toLowerCase();
  return hay.includes(text);
}

function renderLog() {
  const rows = [];
  for (let i = state.frames.length - 1; i >= 0 && rows.length < 400; i -= 1) {
    const entry = state.frames[i];
    if (frameMatches(entry)) rows.push(entry);
  }
  if (!rows.length) {
    const empty = element(
      "p",
      "empty",
      state.frames.length
        ? "no frames match this filter"
        : "connect an RTL-SDR and start a scan",
    );
    ui.log.replaceChildren(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const entry of rows) {
    const row = element("div", `row ${TYPE_CLASSES[entry.type] ?? ""}`);
    const time = new Date(entry.t * 1000);
    row.append(
      element(
        "span",
        "time",
        time.toLocaleTimeString(undefined, { hour12: false }),
      ),
      element("span", "ch", String(entry.channel).padStart(3, "0")),
      element("span", "mode", modeName(entry.mode)),
      element(
        "span",
        "type",
        `type=${entry.type.toString(16).padStart(2, "0")} ${typeName(entry.type)}`,
      ),
      element("span", "sum", entry.summary),
    );
    row.title = `len=${entry.payload.length} err=${entry.errors} ${hex(entry.payload)}`;
    fragment.append(row);
  }
  ui.log.replaceChildren(fragment);
}

function renderBeaconCard() {
  let beacon = state.selectedBeacon
    ? state.beacons.get(state.selectedBeacon)
    : null;
  if (!beacon) {
    beacon = [...state.beacons.values()].sort(
      (a, b) => b.lastSeen - a.lastSeen,
    )[0];
    state.selectedBeacon = beacon?.id ?? 0;
  }
  if (!beacon) {
    ui.beaconCard.className = "beacon-card mono empty";
    ui.beaconCard.textContent = "waiting for beacon";
    return;
  }
  ui.beaconCard.className = "beacon-card mono";
  const id = element(
    "strong",
    "",
    beacon.id.toString(16).padStart(6, "0").toUpperCase(),
  );
  const lat = element("div", "line");
  lat.append(
    element("span", "", "lat"),
    element("b", "", beacon.lat.toFixed(6)),
  );
  const lon = element("div", "line");
  lon.append(
    element("span", "", "lon"),
    element("b", "", beacon.lon.toFixed(6)),
  );
  const local = element("div", "line");
  local.append(
    element("span", "", "local ch"),
    element(
      "b",
      "",
      `${beacon.channel} · ${beacon.rate ? "rate" : "rate 0"} · util ${beacon.util}`,
    ),
  );
  const heard = element("div", "line");
  heard.append(
    element("span", "", "heard"),
    element(
      "b",
      "",
      `ch${beacon.heardChannel} ${modeName(beacon.heardMode)} · ${beacon.count}×`,
    ),
  );
  const channels = element("div", "channels", `list ${beacon.list.join(", ")}`);
  ui.beaconCard.replaceChildren(id, lat, lon, local, heard, channels);
}

function ageText(seconds) {
  if (seconds < 1) return "now";
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h`;
}

function renderWius() {
  const now = Date.now() / 1000;
  const rows = [...state.wius.values()].sort((a, b) => b.lastSeen - a.lastSeen);
  if (!rows.length) {
    ui.wiuList.replaceChildren(
      element("p", "empty", "waiting for wayside status (0x33/0x34)"),
    );
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const wiu of rows) {
    const stale = now - wiu.lastSeen > 60;
    const row = element("div", `wiu-row${stale ? " stale" : ""}`);
    const sw = wiu.typical ? "INRX"[wiu.sw & 3] : "-";
    const swClass = `sw${sw === "R" ? " reverse" : ""}`;
    row.append(
      element("span", "id", wiu.id.toString(16).padStart(6, "0")),
      element("span", swClass, sw),
      element(
        "span",
        "sig",
        wiu.typical ? wiu.sig.join(",") : hex(wiu.indicators, 0, 3),
      ),
      element("span", "age", ageText(now - wiu.lastSeen)),
    );
    row.title = `heard ch${wiu.heardChannel} ${modeName(wiu.heardMode)} · ${wiu.count} packets · raw ${hex(wiu.indicators)}`;
    fragment.append(row);
  }
  ui.wiuList.replaceChildren(fragment);
}

function renderClocks() {
  const now = new Date();
  ui.localClock.textContent = now.toLocaleTimeString(undefined, {
    hour12: false,
  });
  let latest = null;
  for (const time of state.times.values()) {
    if (!latest || time.lastSeen > latest.lastSeen) latest = time;
  }
  if (!latest) {
    ui.itcClock.textContent = "--:--:--";
    ui.itcDrift.textContent = "waiting for TIME";
    return;
  }
  const projected = latest.unix + (Date.now() / 1000 - latest.lastSeen);
  const date = new Date(projected * 1000);
  ui.itcClock.textContent = `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}:${String(date.getUTCSeconds()).padStart(2, "0")}`;
  ui.itcDrift.textContent = `drift ${latest.drift >= 0 ? "+" : ""}${latest.drift.toFixed(1)} s`;
}

function project(lat, lon, zoom) {
  const scale = 256 * 2 ** zoom;
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

function unproject(x, y, zoom) {
  const scale = 256 * 2 ** zoom;
  const lon = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
  return { lat, lon };
}

function scheduleFit() {
  if (state.fitTimer) return;
  state.fitTimer = window.setTimeout(() => {
    state.fitTimer = 0;
    if (state.mapAutoFit) fitBeacons();
  }, 300);
}

function fitBeacons() {
  const beacons = [...state.beacons.values()];
  if (!beacons.length) return;
  if (beacons.length === 1) {
    mapView.lat = beacons[0].lat;
    mapView.lon = beacons[0].lon;
    mapView.zoom = 10;
    scheduleMap();
    return;
  }
  const rect = ui.map.getBoundingClientRect();
  const width = rect.width || 800;
  const height = rect.height || 400;
  let minLat = 90;
  let maxLat = -90;
  let minLon = 180;
  let maxLon = -180;
  for (const beacon of beacons) {
    minLat = Math.min(minLat, beacon.lat);
    maxLat = Math.max(maxLat, beacon.lat);
    minLon = Math.min(minLon, beacon.lon);
    maxLon = Math.max(maxLon, beacon.lon);
  }
  mapView.lat = (minLat + maxLat) / 2;
  mapView.lon = (minLon + maxLon) / 2;
  for (let zoom = 12; zoom >= 3; zoom -= 1) {
    const sw = project(maxLat, minLon, zoom);
    const ne = project(minLat, maxLon, zoom);
    if (
      Math.abs(ne.x - sw.x) <= width - 90 &&
      Math.abs(sw.y - ne.y) <= height - 90
    ) {
      mapView.zoom = zoom;
      break;
    }
  }
  scheduleMap();
}

function scheduleMap() {
  state.mapDirty = false;
  window.requestAnimationFrame(renderMap);
}

function renderMap() {
  const rect = ui.map.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  if (!width || !height) return;
  const scale = 256 * 2 ** mapView.zoom;
  const center = project(mapView.lat, mapView.lon, mapView.zoom);
  const left = center.x - width / 2;
  const top = center.y - height / 2;
  const minX = Math.floor(left / 256);
  const maxX = Math.floor((left + width) / 256);
  const minY = Math.max(0, Math.floor(top / 256));
  const maxY = Math.min(
    2 ** mapView.zoom - 1,
    Math.floor((top + height) / 256),
  );
  const signature = `${mapView.zoom}:${minX}:${maxX}:${minY}:${maxY}:${Math.round(left)}:${Math.round(top)}`;
  if (signature !== state.tileSignature) {
    state.tileSignature = signature;
    const fragment = document.createDocumentFragment();
    const tiles = 2 ** mapView.zoom;
    for (let x = minX; x <= maxX; x += 1) {
      const wrapped = ((x % tiles) + tiles) % tiles;
      for (let y = minY; y <= maxY; y += 1) {
        const img = element("img");
        img.alt = "";
        img.crossOrigin = "anonymous";
        img.referrerPolicy = "no-referrer";
        img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${mapView.zoom}/${y}/${wrapped}`;
        img.style.left = `${x * 256 - left}px`;
        img.style.top = `${y * 256 - top}px`;
        fragment.append(img);
      }
    }
    ui.tiles.replaceChildren(fragment);
  }
  renderMarkers(left, top);
  ui.mapEmpty.hidden = state.beacons.size > 0;
  ui.mapState.textContent = state.beacons.size
    ? `${state.beacons.size} beacon${state.beacons.size === 1 ? "" : "s"}`
    : "no beacons";
}

function renderMarkers(left, top) {
  const fragment = document.createDocumentFragment();
  const now = Date.now() / 1000;
  for (const beacon of state.beacons.values()) {
    const p = project(beacon.lat, beacon.lon, mapView.zoom);
    const x = p.x - left;
    const y = p.y - top;
    if (
      x < -100 ||
      y < -40 ||
      x > ui.map.clientWidth + 100 ||
      y > ui.map.clientHeight + 40
    )
      continue;
    const marker = element(
      "button",
      `marker${now - beacon.lastSeen > 120 ? " stale" : ""}${beacon.id === state.selectedBeacon ? " selected" : ""}`,
    );
    marker.type = "button";
    marker.style.left = `${x}px`;
    marker.style.top = `${y}px`;
    marker.append(
      element("i"),
      element("span", "", beacon.id.toString(16).padStart(6, "0")),
    );
    marker.title = `lat ${beacon.lat.toFixed(5)} lon ${beacon.lon.toFixed(5)} ch ${beacon.channel}`;
    marker.addEventListener("click", () => {
      state.selectedBeacon = beacon.id;
      renderBeaconCard();
      scheduleMap();
    });
    fragment.append(marker);
  }
  ui.markers.replaceChildren(fragment);
}

function start() {
  clearTimeout(state.fitTimer);
  setError("");
  if (!state.coreReady) {
    setError("The ITC decoder is still loading.");
    return;
  }
  if (!state.port) {
    setError(
      "The device bridge is not ready. Reopen the app from the catalog.",
    );
    return;
  }
  state.frames = [];
  state.beacons.clear();
  state.wius.clear();
  state.times.clear();
  state.seen.clear();
  state.recent = [];
  state.selectedBeacon = 0;
  state.packets = 0;
  state.syncHits = 0;
  state.chunks = 0;
  state.scanStart = 0;
  state.mapAutoFit = true;
  state.mapDirty = true;
  state.running = true;
  state.waiting = true;
  state.failed = false;
  ui.pause.textContent = "pause";
  state.paused = false;
  const gain = Number(ui.gain.value);
  const biasTee = ui.bias.checked;
  state.source = ui.source.value === "airspy" ? "airspy" : "rtl";
  state.readyForFeed = false;
  ui.gainChip.textContent = gain > 0 ? `${gain.toFixed(1)} dB` : "AGC";
  ui.biasChip.textContent = biasTee ? "bias T on" : "bias T off";
  state.port.postMessage({
    type: "forge:sdr:start",
    options: {
      kind: state.source,
      frequencyHz: CENTER_HZ,
      sampleRateHz: state.source === "airspy" ? 3_000_000 : SAMPLE_RATE,
      autoGain: state.source === "rtl" && gain <= 0,
      gainMode: state.source === "airspy" ? "sensitive" : undefined,
      gainDb: state.source === "airspy" ? 17 : gain > 0 ? gain : 20,
      biasTee,
      blockBytes: state.source === "airspy" ? 262144 : BLOCK_BYTES,
    },
  });
  setStatus(
    `requesting ${state.source === "airspy" ? "Airspy" : "RTL-SDR"}; select your device`,
    "warn",
  );
  renderStats();
  renderBeaconCard();
  renderWius();
  renderLog();
  renderMap();
  updateControls();
}

function stop() {
  state.running = false;
  state.waiting = false;
  state.failed = false;
  state.readyForFeed = false;
  state.port?.postMessage({ type: "forge:sdr:stop" });
  state.worker?.postMessage({ type: "flush" });
  setStatus("stopped");
  setError("");
  updateControls();
}

function feed(data) {
  if (!state.running || !state.readyForFeed || !state.worker) return;
  const bytes = new Uint8Array(data);
  state.worker.postMessage({ type: "feed", buffer: bytes.buffer }, [
    bytes.buffer,
  ]);
}

function boot() {
  state.worker = new Worker("./core-worker.js", { type: "module" });
  state.worker.onmessage = (event) => {
    const message = event.data;
    if (message?.type === "ready") {
      state.coreReady = true;
      updateControls();
      if (state.port) setStatus("decoder ready");
      return;
    }
    if (message?.type === "result") {
      result(message);
      return;
    }
    if (message?.type === "error") {
      setError(`Decoder error: ${message.message}`);
      state.running = false;
      state.failed = true;
      updateControls();
    }
  };
  state.worker.onerror = (event) => {
    setError(`Decoder worker failed: ${event.message}`);
    state.coreReady = false;
    state.running = false;
    state.failed = true;
    updateControls();
  };

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (data?.type === "forge:init") {
      state.version = data.app?.version ?? state.version;
      state.eventLogWrite = Boolean(data.features?.eventLogWrite);
      if (state.port) eventLog.attach(state.port, state.eventLogWrite);
      if (typeof data.session?.id === "string") state.userId = data.session.id;
      state.cloudEnabled = Boolean(data.features?.appSettingsSync);
      loadLocalSettings();
      return;
    }
    if (data?.type === "forge:port") {
      state.port = event.ports[0] ?? null;
      if (!state.port) return;
      state.port.onmessage = (message) => {
        const payload = message.data;
        cloudSettings.handle(payload);
        eventLog.handle(payload);
        if (
          payload?.type === "forge:sdr:iq" &&
          payload.data instanceof ArrayBuffer
        ) {
          feed(payload.data);
        } else if (payload?.type === "forge:sdr:started") {
          const rate = Number(payload.sampleRateHz) || SAMPLE_RATE;
          state.worker?.postMessage({
            type: "reset",
            centerHz: CENTER_HZ,
            sampleRateHz: rate,
            maxErrors: 8,
            scanWidth: SCAN_WIDTH,
            format: payload.sampleFormat ?? "u8",
          });
          state.readyForFeed = true;
          state.waiting = false;
          ui.rateChip.textContent = `${(rate / 1e6).toFixed(3)} MS/s`;
          setStatus(
            `live · ${payload.info?.name ?? (state.source === "airspy" ? "Airspy" : "RTL-SDR")} · 221.050 MHz`,
            "live",
          );
          ui.deviceChip.textContent =
            payload.info?.name ??
            (state.source === "airspy" ? "Airspy" : "RTL-SDR");
          ui.deviceChip.classList.add("live");
          setError("");
        } else if (payload?.type === "forge:sdr:error") {
          state.running = false;
          state.waiting = false;
          state.failed = true;
          setError(payload.message ?? "device error");
          updateControls();
        } else if (payload?.type === "forge:sdr:device-granted") {
          setStatus("device granted; starting stream", "warn");
        } else if (payload?.type === "forge:sdr:stopped") {
          if (state.running) {
            state.running = false;
            state.failed = false;
            setStatus("stopped");
            updateControls();
          }
        }
      };
      cloudSettings.attach(state.port, state.cloudEnabled);
      eventLog.attach(state.port, state.eventLogWrite);
      updateControls();
      if (state.coreReady) setStatus("device bridge ready");
      return;
    }
  });

  ui.start.addEventListener("click", start);
  ui.source.addEventListener("change", () => {
    state.source = ui.source.value === "airspy" ? "airspy" : "rtl";
    saveSettings();
  });
  ui.gain.addEventListener("change", saveSettings);
  ui.bias.addEventListener("change", saveSettings);
  ui.stop.addEventListener("click", stop);
  ui.pause.addEventListener("click", () => {
    state.paused = !state.paused;
    ui.pause.textContent = state.paused ? "resume" : "pause";
    if (!state.paused) renderLog();
  });
  ui.clear.addEventListener("click", () => {
    state.frames = [];
    renderLog();
    renderStats();
  });
  ui.export.addEventListener("click", () => {
    const lines = state.frames.map((entry) => {
      const stamp = new Date(entry.t * 1000).toISOString();
      return `${stamp} ch${String(entry.channel).padStart(3, "0")} ${modeName(entry.mode)} type=${entry.type.toString(16).padStart(2, "0")} ${typeName(entry.type)} len=${entry.payload.length} ${entry.summary} ${hex(entry.payload)}`;
    });
    const blob = new Blob([`${lines.join("\n")}\n`], { type: "text/plain" });
    const link = element("a");
    link.href = URL.createObjectURL(blob);
    link.download = `openitc-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  ui.typeFilter.addEventListener("change", renderLog);
  ui.textFilter.addEventListener("input", () => {
    window.clearTimeout(state.logTimer);
    state.logTimer = 0;
    renderLog();
  });

  mapView.lat = 39.8283;
  mapView.lon = -98.5795;
  ui.map.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    state.mapAutoFit = false;
    state.drag = {
      x: event.clientX,
      y: event.clientY,
      lat: mapView.lat,
      lon: mapView.lon,
    };
    ui.map.setPointerCapture(event.pointerId);
    ui.map.classList.add("dragging");
  });
  ui.map.addEventListener("pointermove", (event) => {
    if (!state.drag) return;
    const center = project(state.drag.lat, state.drag.lon, mapView.zoom);
    const next = unproject(
      center.x - (event.clientX - state.drag.x),
      center.y - (event.clientY - state.drag.y),
      mapView.zoom,
    );
    mapView.lat = Math.max(-80, Math.min(80, next.lat));
    mapView.lon = next.lon;
    scheduleMap();
  });
  const endDrag = (event) => {
    if (!state.drag) return;
    state.drag = null;
    ui.map.classList.remove("dragging");
    if (ui.map.hasPointerCapture(event.pointerId))
      ui.map.releasePointerCapture(event.pointerId);
  };
  ui.map.addEventListener("pointerup", endDrag);
  ui.map.addEventListener("pointercancel", endDrag);
  ui.map.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      state.mapAutoFit = false;
      mapView.zoom = Math.max(
        3,
        Math.min(15, mapView.zoom + (event.deltaY < 0 ? 1 : -1)),
      );
      scheduleMap();
    },
    { passive: false },
  );
  $("map-fit").addEventListener("click", () => {
    state.mapAutoFit = true;
    fitBeacons();
  });
  $("map-in").addEventListener("click", () => {
    state.mapAutoFit = false;
    mapView.zoom = Math.min(15, mapView.zoom + 1);
    scheduleMap();
  });
  $("map-out").addEventListener("click", () => {
    state.mapAutoFit = false;
    mapView.zoom = Math.max(3, mapView.zoom - 1);
    scheduleMap();
  });
  new ResizeObserver(() => {
    state.tileSignature = "";
    scheduleMap();
  }).observe(ui.map);

  window.setInterval(() => {
    const cutoff = Date.now() / 1000 - 60;
    while (state.recent.length && state.recent[0] < cutoff)
      state.recent.shift();
    renderClocks();
    renderStats();
    renderWiuTick();
    renderBeaconCard();
    if (!state.drag) {
      const rect = ui.map.getBoundingClientRect();
      if (rect.width && rect.height) {
        const center = project(mapView.lat, mapView.lon, mapView.zoom);
        renderMarkers(center.x - rect.width / 2, center.y - rect.height / 2);
      }
    }
  }, 1000);

  updateControls();
  renderClocks();
  renderStats();
  renderBeaconCard();
  renderWius();
  renderLog();
  renderMap();
  setStatus("loading decoder");
  window.parent.postMessage({ type: "forge:ready" }, "*");
}

function renderWiuTick() {
  if (state.wius.size) renderWius();
}

boot();
