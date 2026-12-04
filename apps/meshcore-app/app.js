import { createCloudSettings } from "./cloud-settings.js";
import { createEventLog } from "./event-log.js";

const PUBLIC_KEY = {
  id: "public",
  label: "Public",
  bytes: [
    0x8b, 0x33, 0x87, 0xe9, 0xc5, 0xcd, 0xea, 0x6a, 0xc9, 0xe5, 0xed, 0xba,
    0xa1, 0x15, 0xcd, 0x72,
  ],
  hash: 0x11,
  enabled: true,
  builtin: true,
};
const PRESETS = { us: 910.525, eu: 869.525 };
const BLOCK_BYTES = 131072;
const MAX_PACKETS = 5000;
const MAX_CHAT = 500;
const MAX_NODES = 500;
const MAX_RENDER = 600;
const DEFAULTS = {
  preset: "us",
  source: "rtl",
  frequencyMHz: 910.525,
  sampleRate: 250000,
  sf: 7,
  bw: 62500,
  gainMode: "auto",
  gainDb: 32,
  ppm: 0,
  threshold: 3,
  bias: false,
};
const NODE_COLORS = { 1: "#34d399", 2: "#22d3ee", 3: "#fbbf24", 4: "#a78bfa" };
const $ = (id) => document.getElementById(id);

const ui = {
  led: $("led"),
  deviceChip: $("device-chip"),
  freqChip: $("freq-chip"),
  rateChip: $("rate-chip"),
  packetChip: $("packet-chip"),
  nodeChip: $("node-chip"),
  start: $("start"),
  stop: $("stop"),
  clear: $("clear"),
  status: $("status-line"),
  error: $("error"),
  preset: $("preset"),
  frequency: $("frequency"),
  source: $("source"),
  sampleRate: $("sample-rate"),
  sf: $("sf"),
  bandwidth: $("bandwidth"),
  gainMode: $("gain-mode"),
  gain: $("gain"),
  ppm: $("ppm"),
  threshold: $("threshold"),
  bias: $("bias"),
  rateHint: $("rate-hint"),
  radioState: $("radio-state"),
  keyCount: $("key-count"),
  keyList: $("key-list"),
  keyLabel: $("key-label"),
  keyValue: $("key-value"),
  keyAdd: $("key-add"),
  keyError: $("key-error"),
  decodeState: $("decode-state"),
  statFloor: $("stat-floor"),
  statTriggers: $("stat-triggers"),
  statCaptures: $("stat-captures"),
  statDecode: $("stat-decode"),
  statPackets: $("stat-packets"),
  statMessages: $("stat-messages"),
  tabChat: $("tab-chat"),
  tabNodes: $("tab-nodes"),
  tabPackets: $("tab-packets"),
  tabMap: $("tab-map"),
  export: $("export"),
  viewChat: $("view-chat"),
  viewNodes: $("view-nodes"),
  viewPackets: $("view-packets"),
  viewMap: $("view-map"),
  chatChannel: $("chat-channel"),
  chatCount: $("chat-count"),
  chatList: $("chat-list"),
  nodeCount: $("node-count"),
  nodeList: $("node-list"),
  nodeEmpty: $("node-empty"),
  typeFilter: $("type-filter"),
  packetSearch: $("packet-search"),
  packetCount: $("packet-count"),
  packetList: $("packet-list"),
  packetEmpty: $("packet-empty"),
  inspector: $("inspector"),
  mapCount: $("map-count"),
  mapFit: $("map-fit"),
  map: $("map"),
  mapEmpty: $("map-empty"),
  syncNote: $("settings-sync-note"),
  syncUpgrade: $("settings-sync-upgrade"),
};

let userId = "anonymous";
let cloudEnabled = false;
let eventLogWrite = false;
const eventLog = createEventLog({ onError: (message) => setError(message) });
let settings = { ...DEFAULTS };
let keys = [structuredClone(PUBLIC_KEY)];
let port = null;
let worker = null;
let workerReady = false;
let running = false;
let starting = false;
let startingStatus = "";
let packets = [];
let messages = [];
let nodes = new Map();
let selectedPacket = null;
let activeTab = "chat";
let map = null;
let mapReady = false;
let mapMarkers = new Map();
let mapHasFit = false;
let nextPacketId = 1;
let nextKeyId = 1;
let renderQueued = false;
let lastStats = {
  floor: 0,
  triggers: 0,
  captures: 0,
  packets: 0,
  lastDecodeMs: 0,
};
let requestedRate = DEFAULTS.sampleRate;
let coreRate = DEFAULTS.sampleRate;

function setStatus(text, tone = "") {
  ui.status.textContent = `[ ${text} ]`;
  ui.status.className = `status-line mono${tone ? ` ${tone}` : ""}`;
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

function updateControls() {
  ui.start.disabled = !workerReady || !port || running;
  ui.stop.disabled = !running && !starting;
  ui.preset.disabled = starting;
  ui.frequency.disabled = starting;
  ui.source.disabled = running || starting;
  ui.sampleRate.disabled = running || starting;
  ui.sf.disabled = running || starting;
  ui.bandwidth.disabled = running || starting;
  ui.gainMode.disabled = running || starting;
  ui.gain.disabled = running || starting || settings.gainMode !== "manual";
  ui.ppm.disabled = running || starting;
  ui.threshold.disabled = running || starting;
  ui.bias.disabled = running || starting;
  ui.keyAdd.disabled = starting;
  ui.keyValue.disabled = starting;
  ui.keyLabel.disabled = starting;
  ui.radioState.textContent = running
    ? "receiving"
    : starting
      ? "starting"
      : "idle";
  ui.decodeState.textContent = running
    ? "live"
    : starting
      ? "starting"
      : "idle";
  ui.led.className = `led${running ? " running" : ui.error.hidden ? "" : " error"}`;
  ui.deviceChip.classList.toggle("live", running);
}

function setRunning(value) {
  running = value;
  starting = false;
  setStatus(value ? "receiving" : "idle", value ? "live" : "");
  updateControls();
}

function saveLocalState() {
  try {
    localStorage.setItem(
      `meshcore:state:${userId}`,
      JSON.stringify({
        settings,
        keys: keys
          .filter((key) => !key.builtin)
          .map((key) => ({
            id: key.id,
            label: key.label,
            bytes: key.bytes,
            hash: key.hash,
            enabled: key.enabled,
          })),
      }),
    );
  } catch {
    // Local storage can be unavailable in private browsing; live decoding still works.
  }
}

function saveState() {
  cloudSettings.scheduleSave();
}

function applySettings(savedSettings) {
  settings = { ...DEFAULTS, ...(savedSettings ?? {}) };
  settings.sampleRate = Number(settings.sampleRate) || DEFAULTS.sampleRate;
  settings.sf = Number(settings.sf) || DEFAULTS.sf;
  settings.bw = Number(settings.bw) || DEFAULTS.bw;
  settings.frequencyMHz =
    Number(settings.frequencyMHz) || DEFAULTS.frequencyMHz;
  settings.gainDb = Number(settings.gainDb) || DEFAULTS.gainDb;
  settings.ppm = Number(settings.ppm) || 0;
  settings.threshold = Number(settings.threshold) || DEFAULTS.threshold;
  syncRadioControls();
}

function applyCloudSettings(data) {
  if (
    !data ||
    typeof data !== "object" ||
    !data.settings ||
    typeof data.settings !== "object"
  )
    return;
  applySettings(data.settings);
  saveLocalState();
}

const cloudSettings = createCloudSettings({
  schemaVersion: 1,
  snapshot: () => ({ settings: { ...settings } }),
  saveLocal: saveLocalState,
  applyRemote: applyCloudSettings,
  onStatus: (enabled) => {
    if (ui.syncNote) ui.syncNote.hidden = enabled;
  },
});
if (ui.syncUpgrade)
  ui.syncUpgrade.addEventListener("click", () => cloudSettings.openPremium());

function loadState() {
  let saved = null;
  try {
    saved = JSON.parse(
      localStorage.getItem(`meshcore:state:${userId}`) ?? "null",
    );
  } catch {
    saved = null;
  }
  applySettings(saved?.settings);
  const restored = [];
  for (const key of saved?.keys ?? []) {
    if (
      !Array.isArray(key.bytes) ||
      (key.bytes.length !== 16 && key.bytes.length !== 32)
    )
      continue;
    restored.push({
      id: key.id || `key-${nextKeyId++}`,
      label: String(key.label || "Private").slice(0, 32),
      bytes: key.bytes.map((value) => Number(value) & 0xff),
      hash: Number.isInteger(key.hash) ? key.hash : null,
      enabled: key.enabled !== false,
      builtin: false,
    });
  }
  keys = [structuredClone(PUBLIC_KEY), ...restored];
  syncRadioControls();
  renderKeys();
  updateChatChannels();
  void ensureKeyHashes();
}

function syncRadioControls() {
  ui.preset.value = settings.preset;
  ui.frequency.value = settings.frequencyMHz.toFixed(6);
  ui.source.value = settings.source;
  ui.sampleRate.value = String(settings.sampleRate);
  ui.sf.value = String(settings.sf);
  ui.bandwidth.value = String(settings.bw);
  ui.gainMode.value = settings.gainMode;
  ui.gain.value = String(settings.gainDb);
  ui.ppm.value = String(settings.ppm);
  ui.threshold.value = String(settings.threshold);
  ui.bias.checked = Boolean(settings.bias);
  updateRateHint();
  updateControls();
}

function readRadioSettings() {
  const previousPreset = settings.preset;
  settings.preset = ui.preset.value;
  settings.frequencyMHz = Number(ui.frequency.value);
  if (!Number.isFinite(settings.frequencyMHz))
    settings.frequencyMHz = DEFAULTS.frequencyMHz;
  settings.source = ui.source.value === "airspy" ? "airspy" : "rtl";
  settings.sampleRate = Number(ui.sampleRate.value);
  settings.sf = Number(ui.sf.value);
  settings.bw = Number(ui.bandwidth.value);
  settings.gainMode = ui.gainMode.value === "manual" ? "manual" : "auto";
  settings.gainDb = Number(ui.gain.value);
  settings.ppm = Number(ui.ppm.value) || 0;
  settings.threshold = Number(ui.threshold.value) || DEFAULTS.threshold;
  settings.bias = ui.bias.checked;
  if (settings.preset !== "custom" && settings.preset !== previousPreset) {
    settings.frequencyMHz = PRESETS[settings.preset] ?? settings.frequencyMHz;
    ui.frequency.value = settings.frequencyMHz.toFixed(6);
  }
  saveState();
  updateRateHint();
  updateControls();
}

function updateRateHint() {
  const rate = Number(ui.sampleRate.value);
  const bw = Number(ui.bandwidth.value);
  const hint = document.querySelector("#rate-hint");
  if (!hint) return;
  const os = rate / bw;
  if (Number.isInteger(os)) {
    hint.textContent = `${(rate / 1000).toFixed(0)} kS/s = ${os}× oversampling`;
    hint.style.color = "";
  } else {
    hint.textContent = "sample rate must be an integer multiple of bandwidth";
    hint.style.color = "var(--red)";
  }
}

function activeChannels() {
  const rows = [];
  for (const key of keys) {
    if (key.builtin || key.enabled) {
      rows.push({ hash: key.hash, label: key.label });
    }
  }
  return rows.filter((row) => Number.isInteger(row.hash));
}

function updateChatChannels() {
  const current = ui.chatChannel.value;
  const rows = activeChannels();
  const fragment = document.createDocumentFragment();
  const all = document.createElement("option");
  all.value = "all";
  all.textContent = "all";
  fragment.append(all);
  for (const row of rows) {
    const option = document.createElement("option");
    option.value = String(row.hash);
    option.textContent = `${row.label} · 0x${row.hash.toString(16).padStart(2, "0")}`;
    fragment.append(option);
  }
  ui.chatChannel.replaceChildren(fragment);
  ui.chatChannel.value = [...ui.chatChannel.options].some(
    (option) => option.value === current,
  )
    ? current
    : "all";
}

function renderKeys() {
  ui.keyCount.textContent = String(keys.length);
  const fragment = document.createDocumentFragment();
  for (const key of keys) {
    const row = document.createElement("li");
    row.className = `key-row${key.builtin ? " public" : ""}`;
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = key.enabled;
    toggle.disabled = key.builtin;
    toggle.setAttribute("aria-label", `enable ${key.label}`);
    toggle.addEventListener("change", () => {
      key.enabled = toggle.checked;
      saveState();
      renderKeys();
      updateChatChannels();
      syncWorkerKeys();
    });
    const label = document.createElement("span");
    label.textContent = key.label;
    label.title = key.label;
    const hash = document.createElement("span");
    hash.className = "hash";
    hash.textContent = Number.isInteger(key.hash)
      ? `0x${key.hash.toString(16).padStart(2, "0")}`
      : "...";
    const remove = document.createElement("button");
    remove.className = "remove";
    remove.textContent = "del";
    remove.disabled = key.builtin;
    remove.setAttribute("aria-label", `remove ${key.label}`);
    remove.addEventListener("click", () => {
      keys = keys.filter((item) => item.id !== key.id);
      saveState();
      renderKeys();
      updateChatChannels();
      syncWorkerKeys();
    });
    row.append(toggle, label, hash, remove);
    fragment.append(row);
  }
  ui.keyList.replaceChildren(fragment);
}

function parseKeyText(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  const compact = raw.replace(/[\s:_-]+/g, "");
  if (/^[0-9a-f]+$/i.test(compact) && compact.length % 2 === 0) {
    const bytes = [];
    for (let i = 0; i < compact.length; i += 2) {
      bytes.push(Number.parseInt(compact.slice(i, i + 2), 16));
    }
    if (bytes.length === 16 || bytes.length === 32) return bytes;
  }
  try {
    const binary = atob(compact.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Array.from(binary, (char) => char.charCodeAt(0));
    if (bytes.length === 16 || bytes.length === 32) return bytes;
  } catch {
    return null;
  }
  return null;
}

async function hashFor(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes));
  return new Uint8Array(digest)[0];
}

async function ensureKeyHashes() {
  let changed = false;
  for (const key of keys) {
    if (!key.builtin && !Number.isInteger(key.hash)) {
      try {
        key.hash = await hashFor(key.bytes);
        changed = true;
      } catch {
        // WebCrypto is available on secure origins; leave the hash unknown otherwise.
      }
    }
  }
  if (changed) {
    saveState();
    renderKeys();
    updateChatChannels();
  }
}

function addKey() {
  ui.keyError.hidden = true;
  const bytes = parseKeyText(ui.keyValue.value);
  if (!bytes) {
    ui.keyError.textContent = "Key must be 16 or 32 bytes as hex or base64.";
    ui.keyError.hidden = false;
    return;
  }
  const duplicate = keys.some(
    (key) =>
      key.bytes.length === bytes.length &&
      key.bytes.every((value, index) => value === bytes[index]),
  );
  if (duplicate) {
    ui.keyError.textContent = "That key is already configured.";
    ui.keyError.hidden = false;
    return;
  }
  const key = {
    id: `key-${nextKeyId++}-${Date.now()}`,
    label: (ui.keyLabel.value.trim() || `Private ${keys.length}`).slice(0, 32),
    bytes,
    hash: null,
    enabled: true,
    builtin: false,
  };
  keys.push(key);
  saveState();
  renderKeys();
  updateChatChannels();
  syncWorkerKeys();
  void ensureKeyHashes();
  ui.keyLabel.value = "";
  ui.keyValue.value = "";
}

function syncWorkerKeys() {
  if (!worker || !workerReady) return;
  worker.postMessage({
    type: "keys",
    keys: keys
      .filter((key) => !key.builtin)
      .map((key) => ({
        id: key.id,
        label: key.label,
        bytes: key.bytes,
        enabled: key.enabled,
      })),
  });
}

function handleWorkerMessage(event) {
  const data = event.data ?? {};
  if (data.type === "core-ready") {
    workerReady = true;
    setStatus("decoder ready", "");
    updateControls();
    syncWorkerKeys();
  } else if (data.type === "started") {
    startingStatus = "decoder ready";
    updateControls();
  } else if (data.type === "stopped") {
    if (!running) updateControls();
  } else if (data.type === "stats") {
    lastStats = data.stats ?? lastStats;
    ui.statFloor.textContent = formatFloor(lastStats.floor);
    ui.statTriggers.textContent = String(lastStats.triggers ?? 0);
    ui.statCaptures.textContent = String(lastStats.captures ?? 0);
    ui.statDecode.textContent = Number.isFinite(lastStats.lastDecodeMs)
      ? `${lastStats.lastDecodeMs.toFixed(1)} ms`
      : "--";
    ui.statPackets.textContent = String(lastStats.packets ?? 0);
  } else if (data.type === "packet") {
    acceptPacket(data.packet);
  } else if (data.type === "key-hash") {
    const key = keys.find((item) => item.id === data.id);
    if (key && Number.isInteger(data.hash) && data.hash >= 0) {
      key.hash = data.hash;
      saveState();
      renderKeys();
      updateChatChannels();
    }
  } else if (data.type === "error") {
    setError(data.message ?? "decoder error");
    if (starting) {
      port?.postMessage({ type: "forge:sdr:stop" });
      worker?.postMessage({ type: "stop" });
      running = false;
      starting = false;
      setStatus("failed", "error");
    }
    updateControls();
  }
}

function formatFloor(value) {
  if (!Number.isFinite(value) || value <= 0) return "--";
  return value.toFixed(5);
}

function acceptPacket(packet) {
  if (!packet || typeof packet !== "object") return;
  packet.id = nextPacketId++;
  packets.push(packet);
  if (packets.length > MAX_PACKETS)
    packets.splice(0, packets.length - MAX_PACKETS);
  if (packet.text) {
    messages.push(packet);
    if (messages.length > MAX_CHAT)
      messages.splice(0, messages.length - MAX_CHAT);
  }
  if (packet.advert) {
    const advert = packet.advert;
    const previous = nodes.get(advert.pubkey);
    nodes.set(advert.pubkey, {
      ...advert,
      count: (previous?.count ?? 0) + 1,
      firstSeen: previous?.firstSeen ?? packet.receivedAt,
      lastSeen: packet.receivedAt,
      frequencyHz: packet.frequencyHz,
    });
    if (nodes.size > MAX_NODES) nodes.delete(nodes.keys().next().value);
  }
  eventLog.emit({
    eventType: "meshcore.packet",
    level: "info",
    observedAt: packet.receivedAt ? new Date(packet.receivedAt).toISOString() : new Date().toISOString(),
    frequencyHz: packet.frequencyHz,
    channel: packet.channelLabel || "",
    protocol: "MeshCore",
    summary: packetSummary(packet),
    data: {
      type: packet.type,
      typeName: packet.typeName,
      routeName: packet.routeName,
      hops: packet.hops,
      channelHash: packet.channelHash,
      channelLabel: packet.channelLabel,
      text: packet.text,
      advert: packet.advert,
      filtered: packet.filtered,
      decrypted: packet.decrypted,
      macOk: packet.macOk,
      payload: packet.payload
    },
    raw: packet.raw || ""
  });
  updateCounts();
  scheduleRender();
}

function updateCounts() {
  ui.packetChip.textContent = `${packets.length} packets`;
  ui.nodeChip.textContent = `${nodes.size} nodes`;
  ui.chatCount.textContent = `${messages.length} messages`;
  ui.nodeCount.textContent = `${nodes.size} nodes`;
  ui.mapCount.textContent = `${[...nodes.values()].filter((node) => node.hasLocation).length} located nodes`;
  ui.statPackets.textContent = String(lastStats.packets ?? packets.length);
  ui.statMessages.textContent = String(messages.length);
  ui.packetCount.textContent = `${filteredPackets().length} packets`;
}

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (activeTab === "chat") renderChat();
    else if (activeTab === "nodes") renderNodes();
    else if (activeTab === "packets") renderPackets();
    else if (activeTab === "map") renderMap();
  });
}

function renderChat() {
  const filter = ui.chatChannel.value;
  const visible = messages.filter(
    (packet) => filter === "all" || String(packet.channelHash) === filter,
  );
  if (!visible.length) {
    ui.chatList.replaceChildren(
      empty(
        `Waiting for MeshCore group text${filter === "all" ? "" : " on this channel"}.`,
      ),
    );
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const packet of visible.slice(-MAX_RENDER).reverse()) {
    const row = document.createElement("article");
    row.className = "chat-message";
    const time = document.createElement("span");
    time.className = "time";
    time.textContent = formatTime(
      packet.text?.timestamp ? packet.text.timestamp * 1000 : packet.receivedAt,
    );
    const sender = document.createElement("span");
    sender.className = "sender";
    sender.textContent = packet.text?.sender || "anonymous";
    const body = document.createElement("div");
    body.className = "body";
    const text = document.createElement("div");
    text.className = "text";
    text.textContent = packet.text?.message ?? "";
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = `${packet.channelLabel || "Unknown"} · 0x${(packet.channelHash ?? 0).toString(16).padStart(2, "0")} · ${packet.hops} hop${packet.hops === 1 ? "" : "s"} · ${packet.frequencyHz ? (packet.frequencyHz / 1e6).toFixed(3) : "--"} MHz`;
    body.append(text, meta);
    row.append(time, sender, body);
    fragment.append(row);
  }
  ui.chatList.replaceChildren(fragment);
}

function renderNodes() {
  const rows = [...nodes.values()].sort((a, b) => b.lastSeen - a.lastSeen);
  if (!rows.length) {
    ui.nodeList.replaceChildren();
    ui.nodeEmpty.hidden = false;
    return;
  }
  ui.nodeEmpty.hidden = true;
  const fragment = document.createDocumentFragment();
  for (const node of rows) {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    name.textContent = node.name || node.pubkey.slice(0, 12);
    name.title = node.pubkey;
    const type = document.createElement("td");
    type.textContent = node.nodeTypeName || "node";
    const location = document.createElement("td");
    location.textContent = node.hasLocation
      ? `${node.lat.toFixed(5)}, ${node.lon.toFixed(5)}`
      : "--";
    const seen = document.createElement("td");
    seen.textContent = formatTime(node.lastSeen);
    const count = document.createElement("td");
    count.textContent = String(node.count);
    const sig = document.createElement("td");
    sig.className = node.signatureValid ? "sig-valid" : "sig-invalid";
    sig.textContent = node.signatureValid ? "valid" : "invalid";
    row.append(name, type, location, seen, count, sig);
    row.addEventListener("click", () => {
      switchTab("map");
      focusNode(node);
    });
    fragment.append(row);
  }
  ui.nodeList.replaceChildren(fragment);
}

function filteredPackets() {
  const type = ui.typeFilter.value;
  const search = ui.packetSearch.value.trim().toLowerCase();
  return packets.filter((packet) => {
    if (type !== "all" && String(packet.type) !== type) return false;
    if (!search) return true;
    const text = [
      packet.typeName,
      packet.routeName,
      packet.channelLabel,
      packet.text?.sender,
      packet.text?.message,
      packet.advert?.name,
      packet.raw,
      packet.payload,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return text.includes(search);
  });
}

function renderPackets() {
  const visible = filteredPackets();
  ui.packetCount.textContent = `${visible.length} packets`;
  if (!visible.length) {
    ui.packetList.replaceChildren();
    ui.packetEmpty.hidden = false;
    return;
  }
  ui.packetEmpty.hidden = true;
  const fragment = document.createDocumentFragment();
  for (const packet of visible.slice(-MAX_RENDER).reverse()) {
    const row = document.createElement("tr");
    if (selectedPacket?.id === packet.id) row.className = "selected";
    const time = document.createElement("td");
    time.textContent = formatTime(packet.receivedAt);
    const type = document.createElement("td");
    type.className = "type";
    type.textContent = packet.typeName || `0x${packet.type.toString(16)}`;
    const route = document.createElement("td");
    route.textContent = packet.routeName || "--";
    const hops = document.createElement("td");
    hops.textContent = String(packet.hops ?? 0);
    const channel = document.createElement("td");
    channel.textContent =
      packet.channelHash === null || packet.channelHash === undefined
        ? "--"
        : `${packet.channelLabel || "Unknown"} 0x${packet.channelHash.toString(16).padStart(2, "0")}`;
    const summary = document.createElement("td");
    summary.className = "summary";
    summary.textContent = packetSummary(packet);
    row.append(time, type, route, hops, channel, summary);
    row.addEventListener("click", () => {
      selectedPacket = packet;
      renderPackets();
      renderInspector();
    });
    fragment.append(row);
  }
  ui.packetList.replaceChildren(fragment);
}

function packetSummary(packet) {
  if (packet.text)
    return `${packet.text.sender ? `${packet.text.sender}: ` : ""}${packet.text.message}`;
  if (packet.advert) {
    const suffix = packet.advert.hasLocation
      ? ` · ${packet.advert.lat.toFixed(4)}, ${packet.advert.lon.toFixed(4)}`
      : "";
    return `${packet.advert.name || packet.advert.pubkey.slice(0, 10)} · ${packet.advert.nodeTypeName || "node"}${suffix}`;
  }
  if (packet.data)
    return `group data 0x${packet.data.type.toString(16)} · ${packet.data.hex.length / 2} bytes`;
  return `${packet.payload.length / 2} byte payload`;
}

function renderInspector() {
  if (!selectedPacket) {
    ui.inspector.replaceChildren(
      empty("Select a packet to inspect its fields."),
    );
    return;
  }
  const packet = selectedPacket;
  const fragment = document.createDocumentFragment();
  const title = document.createElement("h2");
  title.textContent = packet.typeName || `type 0x${packet.type.toString(16)}`;
  fragment.append(title);
  fragment.append(
    definitionList([
      [
        "received",
        `${formatTime(packet.receivedAt)} · ${new Date(packet.receivedAt).toLocaleDateString()}`,
      ],
      [
        "frequency",
        packet.frequencyHz
          ? `${(packet.frequencyHz / 1e6).toFixed(6)} MHz`
          : "--",
      ],
      ["route", packet.routeName ?? "--"],
      ["hops", String(packet.hops ?? 0)],
      ["path", packet.path || "direct"],
      [
        "channel",
        packet.channelHash === null || packet.channelHash === undefined
          ? "--"
          : `${packet.channelLabel || "Unknown"} · 0x${packet.channelHash.toString(16).padStart(2, "0")}`,
      ],
      ["mac", packet.decrypted ? (packet.macOk ? "valid" : "invalid") : "--"],
      [
        "quality",
        Number.isFinite(packet.quality) ? packet.quality.toFixed(4) : "--",
      ],
      [
        "header",
        `0x${packet.header.toString(16).padStart(2, "0")} · v${packet.version}`,
      ],
    ]),
  );
  if (packet.advert) {
    fragment.append(heading("advert"));
    fragment.append(
      definitionList([
        ["name", packet.advert.name || "--"],
        ["type", packet.advert.nodeTypeName || "--"],
        ["pubkey", packet.advert.pubkey],
        [
          "location",
          packet.advert.hasLocation
            ? `${packet.advert.lat.toFixed(6)}, ${packet.advert.lon.toFixed(6)}`
            : "--",
        ],
        [
          "timestamp",
          packet.advert.timestamp
            ? new Date(packet.advert.timestamp * 1000).toISOString()
            : "--",
        ],
        ["signature", packet.advert.signatureValid ? "valid" : "invalid"],
      ]),
    );
  }
  if (packet.text) {
    fragment.append(heading("group text"));
    fragment.append(
      definitionList([
        ["sender", packet.text.sender || "anonymous"],
        ["message", packet.text.message],
        [
          "timestamp",
          packet.text.timestamp
            ? new Date(packet.text.timestamp * 1000).toISOString()
            : "--",
        ],
        ["flags", `0x${packet.text.flags.toString(16).padStart(2, "0")}`],
      ]),
    );
  }
  if (packet.data) {
    fragment.append(heading("group data"));
    fragment.append(
      definitionList([
        ["type", `0x${packet.data.type.toString(16)}`],
        ["bytes", String(packet.data.hex.length / 2)],
      ]),
    );
  }
  fragment.append(heading("mesh payload"));
  fragment.append(code(packet.payload));
  fragment.append(heading("raw frame"));
  fragment.append(code(packet.raw));
  ui.inspector.replaceChildren(fragment);
}

function definitionList(rows) {
  const dl = document.createElement("dl");
  for (const [key, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = key;
    const dd = document.createElement("dd");
    dd.textContent = value;
    dl.append(dt, dd);
  }
  return dl;
}

function heading(text) {
  const node = document.createElement("h3");
  node.textContent = text;
  return node;
}

function code(text) {
  const pre = document.createElement("pre");
  pre.textContent = text;
  return pre;
}

function empty(text) {
  const node = document.createElement("p");
  node.className = "empty";
  node.textContent = text;
  return node;
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  return date.toLocaleTimeString(undefined, { hour12: false });
}

function ensureMap() {
  if (mapReady || typeof L === "undefined") return;
  map = L.map("map", {
    crs: L.CRS.EPSG4326,
    zoomControl: true,
    attributionControl: true,
    minZoom: 1,
    maxZoom: 6,
    maxBounds: [
      [-90, -180],
      [90, 180],
    ],
  }).setView([38, -96], 3);
  L.imageOverlay(
    "https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/Whole_world_-_land_and_oceans_12000.jpg/3840px-Whole_world_-_land_and_oceans_12000.jpg",
    [
      [-90, -180],
      [90, 180],
    ],
    {
      attribution:
        'Map: <a href="https://commons.wikimedia.org/wiki/File:Whole_world_-_land_and_oceans_12000.jpg">Whole world</a> / Wikimedia Commons / CC BY-SA 4.0',
      opacity: 0.7,
      interactive: false,
      crossOrigin: "anonymous",
    },
  ).addTo(map);
  mapReady = true;
}

function renderMap() {
  ensureMap();
  if (!mapReady) return;
  const located = [...nodes.values()].filter(
    (node) =>
      node.hasLocation &&
      Number.isFinite(node.lat) &&
      Number.isFinite(node.lon),
  );
  ui.mapEmpty.hidden = located.length > 0;
  const keep = new Set(located.map((node) => node.pubkey));
  for (const [id, marker] of mapMarkers) {
    if (!keep.has(id)) {
      map.removeLayer(marker);
      mapMarkers.delete(id);
    }
  }
  for (const node of located) {
    let marker = mapMarkers.get(node.pubkey);
    if (!marker) {
      marker = L.circleMarker([node.lat, node.lon], {
        radius: 5,
        color: NODE_COLORS[node.nodeType] ?? "#34d399",
        fillColor: NODE_COLORS[node.nodeType] ?? "#34d399",
        fillOpacity: 0.82,
        weight: 1,
      }).addTo(map);
      marker.on("click", () => {
        marker.bindPopup(popupForNode(node)).openPopup();
      });
      mapMarkers.set(node.pubkey, marker);
    }
    marker.setLatLng([node.lat, node.lon]);
    marker.setStyle({
      color: NODE_COLORS[node.nodeType] ?? "#34d399",
      fillColor: NODE_COLORS[node.nodeType] ?? "#34d399",
    });
    marker.unbindTooltip();
    marker.bindTooltip(node.name || node.pubkey.slice(0, 8), {
      direction: "right",
      className: "meshcore-tooltip",
      offset: [4, 0],
    });
  }
  if (located.length && !mapHasFit) {
    fitNodes();
    mapHasFit = true;
  }
  map.invalidateSize();
  ui.mapCount.textContent = `${located.length} located nodes`;
}

function popupForNode(node) {
  const wrapper = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = node.name || node.pubkey.slice(0, 12);
  const meta = document.createElement("div");
  meta.textContent = `${node.nodeTypeName || "node"} · ${node.lat.toFixed(5)}, ${node.lon.toFixed(5)}`;
  const sig = document.createElement("div");
  sig.textContent = `signature ${node.signatureValid ? "valid" : "invalid"} · ${node.count} advert${node.count === 1 ? "" : "s"}`;
  wrapper.append(title, meta, sig);
  return wrapper;
}

function fitNodes() {
  if (!mapReady) return;
  const located = [...nodes.values()].filter((node) => node.hasLocation);
  if (!located.length) {
    map.setView([38, -96], 3);
    return;
  }
  const bounds = L.latLngBounds(located.map((node) => [node.lat, node.lon]));
  map.fitBounds(bounds.pad(0.35), { maxZoom: 7 });
}

function focusNode(node) {
  ensureMap();
  if (!mapReady || !node.hasLocation) return;
  map.setView([node.lat, node.lon], 7);
  const marker = mapMarkers.get(node.pubkey);
  if (marker) {
    marker.bindPopup(popupForNode(node)).openPopup();
  }
}

function switchTab(tab) {
  activeTab = tab;
  for (const [name, button, view] of [
    ["chat", ui.tabChat, ui.viewChat],
    ["nodes", ui.tabNodes, ui.viewNodes],
    ["packets", ui.tabPackets, ui.viewPackets],
    ["map", ui.tabMap, ui.viewMap],
  ]) {
    const active = name === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    view.classList.toggle("active", active);
    view.hidden = !active;
  }
  if (tab === "map") {
    ensureMap();
    renderMap();
  } else if (tab === "chat") {
    renderChat();
  } else if (tab === "nodes") {
    renderNodes();
  } else if (tab === "packets") {
    renderPackets();
  }
}

function retune() {
  const frequencyMHz = Number(ui.frequency.value);
  if (!Number.isFinite(frequencyMHz) || frequencyMHz <= 0) {
    setError("Enter a valid center frequency.");
    return;
  }
  settings.frequencyMHz = frequencyMHz;
  if (
    ui.preset.value !== "custom" &&
    Math.abs(frequencyMHz - (PRESETS[ui.preset.value] ?? frequencyMHz)) > 1e-6
  ) {
    settings.preset = "custom";
    ui.preset.value = "custom";
  } else if (ui.preset.value !== "custom") {
    settings.preset = ui.preset.value;
  }
  saveState();
  ui.freqChip.textContent = `${frequencyMHz.toFixed(3)} MHz`;
  if (!running) return;
  port?.postMessage({
    type: "forge:sdr:tune",
    frequencyHz: Math.round(frequencyMHz * 1e6),
  });
  worker?.postMessage({
    type: "retune",
    frequencyHz: Math.round(frequencyMHz * 1e6),
  });
  setStatus(`retuning ${frequencyMHz.toFixed(3)} MHz`);
}

function start() {
  if (running || starting) return;
  setError("");
  readRadioSettings();
  requestedRate =
    settings.source === "airspy" ? 3_000_000 : Number(settings.sampleRate);
  coreRate = Number(settings.sampleRate) || DEFAULTS.sampleRate;
  const rate = requestedRate;
  const bw = Number(settings.bw);
  if (!Number.isInteger(rate / bw)) {
    setError("Sample rate must be an integer multiple of LoRa bandwidth.");
    return;
  }
  if (!worker || !workerReady || !port) {
    setError("Decoder or device bridge is not ready.");
    return;
  }
  starting = true;
  startingStatus = "requesting device";
  setStatus("requesting device", "");
  updateControls();
  worker.postMessage({
    type: "start",
    config: {
      frequencyHz: Math.round(settings.frequencyMHz * 1e6),
      sf: settings.sf,
      bw: settings.bw,
      fs: coreRate,
      sourceRate: requestedRate,
      format: "u8",
      thresholdDb: settings.threshold,
      keys: keys
        .filter((key) => !key.builtin)
        .map((key) => ({
          id: key.id,
          label: key.label,
          bytes: key.bytes,
          enabled: key.enabled,
        })),
    },
  });
  port.postMessage({
    type: "forge:sdr:start",
    options: {
      kind: settings.source,
      frequencyHz: Math.round(settings.frequencyMHz * 1e6),
      sampleRateHz: rate,
      ppm: settings.ppm,
      biasTee: settings.bias,
      autoGain: settings.gainMode === "auto",
      gainMode: settings.source === "airspy" ? "sensitive" : undefined,
      gainDb: settings.source === "airspy" ? 17 : settings.gainDb,
      blockBytes: settings.source === "airspy" ? 262144 : BLOCK_BYTES,
    },
  });
  ui.freqChip.textContent = `${settings.frequencyMHz.toFixed(3)} MHz`;
  ui.rateChip.textContent = `${(settings.sampleRate / 1000).toFixed(0)} kS/s`;
  ui.deviceChip.textContent =
    settings.source === "airspy" ? "Airspy" : "RTL-SDR";
}

function stop() {
  port?.postMessage({ type: "forge:sdr:stop" });
  worker?.postMessage({ type: "stop" });
  setRunning(false);
  setStatus("idle");
}

function clearAll() {
  packets = [];
  messages = [];
  nodes.clear();
  selectedPacket = null;
  mapHasFit = false;
  for (const marker of mapMarkers.values()) map?.removeLayer(marker);
  mapMarkers.clear();
  worker?.postMessage({ type: "reset" });
  renderInspector();
  updateCounts();
  scheduleRender();
  renderMap();
  setStatus(running ? "receiving" : "idle", running ? "live" : "");
}

function exportJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    frequencyHz: settings.frequencyMHz * 1e6,
    sampleRate: settings.sampleRate,
    sf: settings.sf,
    bandwidth: settings.bw,
    nodes: [...nodes.values()].map((node) => ({ ...node })),
    packets: packets.map((packet) => ({ ...packet })),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `meshcore-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

ui.start.addEventListener("click", start);
ui.stop.addEventListener("click", stop);
ui.clear.addEventListener("click", clearAll);
ui.export.addEventListener("click", exportJson);
ui.tabChat.addEventListener("click", () => switchTab("chat"));
ui.tabNodes.addEventListener("click", () => switchTab("nodes"));
ui.tabPackets.addEventListener("click", () => switchTab("packets"));
ui.tabMap.addEventListener("click", () => switchTab("map"));
ui.mapFit.addEventListener("click", fitNodes);
ui.keyAdd.addEventListener("click", addKey);
ui.keyValue.addEventListener("keydown", (event) => {
  if (event.key === "Enter") addKey();
});
ui.chatChannel.addEventListener("change", renderChat);
ui.typeFilter.addEventListener("change", renderPackets);
ui.packetSearch.addEventListener("input", renderPackets);
ui.gainMode.addEventListener("change", () => {
  readRadioSettings();
});
for (const element of [
  ui.source,
  ui.sampleRate,
  ui.sf,
  ui.bandwidth,
  ui.gain,
  ui.ppm,
  ui.threshold,
  ui.bias,
]) {
  element.addEventListener("change", readRadioSettings);
}
ui.source.addEventListener("change", () => {
  if (ui.source.value === "airspy") {
    ui.sampleRate.value = "3000000";
  } else if (ui.sampleRate.value === "3000000") {
    ui.sampleRate.value = "250000";
  }
  readRadioSettings();
  updateRateHint();
});
ui.preset.addEventListener("change", () => {
  settings.preset = ui.preset.value;
  if (settings.preset !== "custom") {
    settings.frequencyMHz = PRESETS[settings.preset] ?? settings.frequencyMHz;
    ui.frequency.value = settings.frequencyMHz.toFixed(6);
  }
  readRadioSettings();
  if (running) retune();
});
ui.frequency.addEventListener("change", retune);

window.addEventListener("message", (event) => {
  const data = event.data;
  if (data?.type === "forge:init") {
    const nextUser = data.session?.id;
    eventLogWrite = Boolean(data.features?.eventLogWrite);
    if (port) eventLog.attach(port, eventLogWrite);
    if (typeof nextUser === "string" && nextUser) {
      userId = nextUser;
      cloudEnabled = Boolean(data.features?.appSettingsSync);
      loadState();
    }
  } else if (data?.type === "forge:port") {
    port = event.ports[0] ?? null;
    if (!port) return;
    port.onmessage = (message) => {
      const payload = message.data;
      cloudSettings.handle(payload);
      eventLog.handle(payload);
      if (
        payload?.type === "forge:sdr:iq" &&
        payload.data instanceof ArrayBuffer
      ) {
        if (worker)
          worker.postMessage({ type: "iq", data: payload.data }, [
            payload.data,
          ]);
      } else if (payload?.type === "forge:sdr:started") {
        const rate =
          Number(payload.sampleRateHz) || Number(settings.sampleRate);
        worker?.postMessage({
          type: "start",
          config: {
            frequencyHz: Math.round(settings.frequencyMHz * 1e6),
            sf: settings.sf,
            bw: settings.bw,
            fs: coreRate,
            sourceRate: rate,
            format: payload.sampleFormat ?? "u8",
            thresholdDb: settings.threshold,
            keys: keys
              .filter((key) => !key.builtin)
              .map((key) => ({
                id: key.id,
                label: key.label,
                bytes: key.bytes,
                enabled: key.enabled,
              })),
          },
        });
        running = true;
        starting = false;
        ui.rateChip.textContent = `${(rate / 1000).toFixed(0)} kS/s`;
        ui.deviceChip.textContent = payload.info?.model
          ? `${payload.info.name || "SDR"} ${payload.info.model}`
          : payload.info?.name ||
            (settings.source === "airspy" ? "Airspy" : "RTL-SDR");
        setRunning(true);
      } else if (payload?.type === "forge:sdr:error") {
        starting = false;
        running = false;
        setError(payload.message ?? "device error");
        worker?.postMessage({ type: "stop" });
        setStatus("failed", "error");
        updateControls();
      } else if (payload?.type === "forge:sdr:stopped") {
        running = false;
        starting = false;
        worker?.postMessage({ type: "stop" });
        setStatus("idle");
        updateControls();
      }
    };
    cloudSettings.attach(port, cloudEnabled);
    eventLog.attach(port, eventLogWrite);
    updateControls();
  }
});

function bootWorker() {
  worker = new Worker("./worker.js", { type: "module" });
  worker.onmessage = handleWorkerMessage;
  worker.onerror = (event) => {
    setError(`decoder worker failed: ${event.message || "unknown error"}`);
    workerReady = false;
    updateControls();
  };
  worker.postMessage({ type: "load" });
}

syncRadioControls();
renderKeys();
updateChatChannels();
renderInspector();
bootWorker();
window.parent.postMessage({ type: "forge:ready" }, "*");
