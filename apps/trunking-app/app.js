import { DEFAULT_SETTINGS, TrunkingFollower, formatMHz } from "./follower.js";
import { createCloudSettings } from "./cloud-settings.js";
import { createEventLog } from "./event-log.js";

const $ = (id) => document.getElementById(id);
const ui = {
  start: $("start"),
  stop: $("stop"),
  home: $("home"),
  skip: $("skip"),
  holdRelease: $("hold-release"),
  control: $("control"),
  source: $("source"),
  controlLabel: $("control-label"),
  gain: $("gain"),
  ppm: $("ppm"),
  bias: $("bias"),
  nacFilter: $("nac-filter"),
  rxMode: $("rx-mode"),
  filterMode: $("filter-mode"),
  autoAcquire: $("auto-acquire"),
  includeAdjacent: $("include-adjacent"),
  unitCalls: $("unit-calls"),
  audio: $("audio"),
  volume: $("volume"),
  audioGain: $("audio-gain"),
  audioGainLabel: $("audio-gain-label"),
  mode: $("mode"),
  status: $("status"),
  notice: $("notice"),
  error: $("error"),
  controlOut: $("control-out"),
  nac: $("nac"),
  wacn: $("wacn"),
  sysid: $("sysid"),
  site: $("site"),
  sync: $("sync"),
  blocks: $("blocks"),
  grants: $("grants"),
  callValue: $("call"),
  callFrames: $("call-frames"),
  bad: $("bad"),
  frames: $("frames"),
  candidates: $("candidates"),
  audioState: $("audio-state"),
  tabGrants: $("tab-grants"),
  tabTalkgroups: $("tab-talkgroups"),
  grantCount: $("grant-count"),
  grantList: $("grants-list"),
  talkgroupsList: $("talkgroups-list"),
  log: $("log"),
  logCount: $("log-count"),
  syncNote: $("settings-sync-note"),
  syncUpgrade: $("settings-sync-upgrade"),
};

const STORAGE_PREFIX = "trunking:settings:";
const defaultSettings = {
  ...DEFAULT_SETTINGS,
  source: "rtl",
  controlMHz: 771.18125,
  gainDb: 47.2,
  biasTee: true,
  ppm: 0,
  audio: true,
  volume: 80,
  audioGain: 4,
  nac: "",
  rxMode: "trunked",
};

let settings = { ...defaultSettings };
let userId = "anonymous";
let cloudEnabled = false;
let eventLogWrite = false;
const eventLog = createEventLog({ onError: (message) => showError(message) });
let port = null;
let worker = null;
let running = false;
let readyForFeed = false;
let stats = {};
let logs = [];
let grantRows = [];
let seenTalkgroups = new Map();
let currentCall = null;
let saveTimer = 0;
let renderQueued = false;
let talkgroupsDirty = false;
let lastCrcLog = 0;
let audioContext = null;
let audioNode = null;
let audioReady = false;
let audioLoading = null;

const follower = new TrunkingFollower({
  settings,
  callbacks: {
    onTune(hz) {
      if (!port || !running) return;
      port.postMessage({ type: "forge:sdr:tune", frequencyHz: hz });
    },
    onWorkerMode(mode) {
      worker?.postMessage({ type: "mode", mode });
    },
    onResetAudio() {
      resetAudio();
    },
    onLog(text, tone) {
      log(text, tone);
    },
    onNotice(text) {
      ui.notice.textContent = text;
    },
    onStatus(value) {
      applyStatus(value);
    },
    onCall(call) {
      currentCall = call;
      scheduleRender();
      updateControls();
    },
  },
});

function log(text, tone = "normal") {
  logs = [
    ...logs.slice(-119),
    {
      text,
      tone,
      time: new Date().toLocaleTimeString(undefined, { hour12: false }),
    },
  ];
  ui.log.replaceChildren(
    ...logs.map((line) => {
      const row = document.createElement("div");
      if (line.tone !== "normal") row.className = line.tone;
      const time = document.createElement("span");
      time.className = "time";
      time.textContent = line.time;
      const body = document.createElement("span");
      body.textContent = line.text;
      row.append(time, body);
      return row;
    }),
  );
  ui.logCount.textContent = `${logs.length} lines`;
  ui.log.scrollTop = ui.log.scrollHeight;
}

function showError(message) {
  ui.error.textContent = message;
  ui.error.hidden = false;
}

function clearError() {
  ui.error.hidden = true;
  ui.error.textContent = "";
}

function applyStatus(value) {
  const modeKey =
    value === "monitoring"
      ? "monitor"
      : value === "searching"
        ? "searching"
        : value === "voice"
          ? "voice"
          : "control";
  const modeText =
    value === "monitoring"
      ? "monitor"
      : value === "searching"
        ? "search"
        : value === "voice"
          ? "voice"
          : "control";
  ui.mode.textContent = `[ ${modeText} ]`;
  ui.mode.className = `mode mono ${modeKey}`;
  ui.status.textContent = `[${value}]`;
  ui.status.className = `state mono ${value}`;
  if (
    value === "running" &&
    follower.mode === "trunked" &&
    follower.controlHz
  ) {
    const mhz = follower.controlHz / 1e6;
    if (Math.abs(mhz - settings.controlMHz) > 1e-6) {
      settings.controlMHz = mhz;
      ui.control.value = String(mhz);
      saveSettings();
    }
  }
  updateControls();
}

function updateControls() {
  ui.start.disabled = running || !port || !worker;
  ui.stop.disabled = !running;
  ui.home.disabled = !running || follower.phase !== "voice";
  ui.skip.disabled = !running || follower.phase !== "voice";
  ui.holdRelease.disabled = follower.heldTg === null;
  ui.holdRelease.textContent =
    follower.heldTg === null ? "release hold" : `release ${follower.heldTg}`;
  ui.source.disabled = running;
  ui.control.disabled = running && follower.mode !== "conventional";
  ui.rxMode.disabled = running;
  ui.gain.disabled = running;
  ui.ppm.disabled = running;
  ui.bias.disabled = running;
}

function formatHex(value, digits = 3) {
  return value
    ? `0x${value.toString(16).toUpperCase().padStart(digits, "0")}`
    : "—";
}

function parseNac() {
  const raw = (ui.nacFilter.value ?? "").trim();
  if (!raw || raw.toLowerCase() === "any") return 0xf7e;
  const value = Number.parseInt(raw.replace(/^0x/i, ""), 16);
  return Number.isFinite(value) && value >= 0 && value <= 0xfff ? value : 0xf7e;
}

function readSettingsFromUI() {
  settings.source = ui.source.value === "airspy" ? "airspy" : "rtl";
  const control = Number(ui.control.value);
  if (Number.isFinite(control)) settings.controlMHz = control;
  const gain = Number(ui.gain.value);
  if (Number.isFinite(gain)) settings.gainDb = gain;
  const ppm = Number(ui.ppm.value);
  if (Number.isFinite(ppm)) settings.ppm = ppm;
  settings.biasTee = ui.bias.checked;
  settings.nac = (ui.nacFilter.value ?? "").trim();
  settings.rxMode =
    ui.rxMode.value === "conventional" ? "conventional" : "trunked";
  settings.filterMode = ui.filterMode.value;
  settings.autoAcquire = ui.autoAcquire.checked;
  settings.includeAdjacent = ui.includeAdjacent.checked;
  settings.followUnitCalls = ui.unitCalls.checked;
  settings.audio = ui.audio.checked;
  settings.volume = Number(ui.volume.value);
  settings.audioGain = Number(ui.audioGain.value);
  follower.updateSettings(settings);
}

function applySettingsToUI() {
  ui.source.value = settings.source;
  ui.control.value = String(settings.controlMHz);
  ui.gain.value = String(settings.gainDb);
  ui.ppm.value = String(settings.ppm);
  ui.bias.checked = Boolean(settings.biasTee);
  ui.nacFilter.value = settings.nac ?? "";
  ui.rxMode.value =
    settings.rxMode === "conventional" ? "conventional" : "trunked";
  ui.filterMode.value = settings.filterMode;
  ui.autoAcquire.checked = Boolean(settings.autoAcquire);
  ui.includeAdjacent.checked = Boolean(settings.includeAdjacent);
  ui.unitCalls.checked = Boolean(settings.followUnitCalls);
  ui.audio.checked = Boolean(settings.audio);
  ui.volume.value = String(settings.volume);
  ui.audioGain.value = String(settings.audioGain);
  ui.audioGainLabel.textContent = `${settings.audioGain}×`;
  ui.controlLabel.firstChild.textContent =
    settings.rxMode === "conventional" ? "voice MHz " : "control MHz ";
  follower.updateSettings(settings);
}

function storageKey() {
  return `${STORAGE_PREFIX}${userId}`;
}

function sanitizeTalkgroups(value) {
  const next = {};
  if (!value || typeof value !== "object") return next;
  for (const [key, entry] of Object.entries(value)) {
    const tg = Number(key);
    if (!Number.isFinite(tg) || tg <= 0 || !entry || typeof entry !== "object")
      continue;
    const label =
      typeof entry.label === "string" ? entry.label.trim().slice(0, 24) : "";
    const policy =
      entry.policy === "allow" || entry.policy === "block" ? entry.policy : "";
    if (!label && !policy) continue;
    next[String(tg)] = {
      ...(label ? { label } : {}),
      ...(policy ? { policy } : {}),
    };
  }
  return next;
}

function loadSettings() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey()) ?? "null");
  } catch {
    saved = null;
  }
  if (!saved || typeof saved !== "object") return;
  const control = Number(saved.controlMHz);
  const gain = Number(saved.gainDb);
  const ppm = Number(saved.ppm);
  const volume = Number(saved.volume);
  const audioGain = Number(saved.audioGain);
  settings = {
    ...settings,
    source: saved.source === "airspy" ? "airspy" : "rtl",
    controlMHz:
      Number.isFinite(control) && control >= 100 && control <= 1000
        ? control
        : settings.controlMHz,
    gainDb:
      Number.isFinite(gain) && gain >= 0 && gain <= 49.6
        ? gain
        : settings.gainDb,
    ppm: Number.isFinite(ppm) && ppm >= -100 && ppm <= 100 ? ppm : settings.ppm,
    volume:
      Number.isFinite(volume) && volume >= 0 && volume <= 100
        ? volume
        : settings.volume,
    audioGain:
      Number.isFinite(audioGain) && audioGain >= 1 && audioGain <= 8
        ? audioGain
        : settings.audioGain,
    nac:
      typeof saved.nac === "string" &&
      /^(any|0x[0-9a-f]{1,3}|[0-9a-f]{1,3})$/i.test(saved.nac)
        ? saved.nac
        : "",
    rxMode: saved.rxMode === "conventional" ? "conventional" : "trunked",
    filterMode:
      saved.filterMode === "allow" || saved.filterMode === "block"
        ? saved.filterMode
        : "all",
    autoAcquire: saved.autoAcquire !== false,
    includeAdjacent: saved.includeAdjacent === true,
    followUnitCalls: saved.followUnitCalls !== false,
    audio: saved.audio !== false,
    biasTee: saved.biasTee !== false,
    talkgroups: sanitizeTalkgroups(saved.talkgroups),
  };
  applySettingsToUI();
  renderTalkgroups();
  scheduleRender();
}

function settingsSnapshot() {
  return {
    source: settings.source,
    controlMHz: settings.controlMHz,
    gainDb: settings.gainDb,
    biasTee: settings.biasTee,
    ppm: settings.ppm,
    audio: settings.audio,
    volume: settings.volume,
    audioGain: settings.audioGain,
    nac: settings.nac,
    rxMode: settings.rxMode,
    filterMode: settings.filterMode,
    autoAcquire: settings.autoAcquire,
    includeAdjacent: settings.includeAdjacent,
    followUnitCalls: settings.followUnitCalls,
    talkgroups: sanitizeTalkgroups(settings.talkgroups),
  };
}

function saveLocalSettings() {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(settingsSnapshot()));
  } catch {
    // Storage can be unavailable in private browsing; live decoding still works.
  }
}

function saveSettings() {
  cloudSettings.scheduleSave();
}

function applyCloudSettings(data) {
  if (!data || typeof data !== "object") return;
  try {
    localStorage.setItem(storageKey(), JSON.stringify(data));
  } catch {
    // Apply the remote copy in memory even if local storage is unavailable.
  }
  loadSettings();
}

const cloudSettings = createCloudSettings({
  schemaVersion: 1,
  snapshot: settingsSnapshot,
  saveLocal: saveLocalSettings,
  applyRemote: applyCloudSettings,
  onStatus: (enabled) => {
    if (ui.syncNote) ui.syncNote.hidden = enabled;
  },
});
if (ui.syncUpgrade)
  ui.syncUpgrade.addEventListener("click", () => cloudSettings.openPremium());

function ensureWorker() {
  if (worker) return;
  worker = new Worker("./core-worker.js", { type: "module" });
  worker.onerror = (event) => {
    showError(`decoder worker error: ${event.message || "failed to load"}`);
  };
  worker.onmessage = (event) => {
    const message = event.data;
    if (message.type === "ready") {
      log("P25 decoder ready", "ok");
      updateControls();
    } else if (message.type === "worker-error") {
      showError(`decoder error: ${message.message}`);
    } else if (message.type === "mode-set") {
      // The worker has cleared its P25 state for the new tuning.
    } else if (message.type === "result") {
      handleResult(message);
    }
  };
}

function handleResult(message) {
  if (!running) return;
  stats = message.stats ?? {};
  const now = performance.now();
  for (const event of message.events ?? []) handleEvent(event, now);
  if (message.pcm) pushPcm(message.pcm);
  follower.tick(now, stats);
  scheduleRender();
}

function handleEvent(event, now) {
  switch (event.type) {
    case "network":
      log(
        `network WACN ${formatHex(event.wacn, 5)} system ${formatHex(event.sysid)} primary ${event.channel ?? "—"}`,
        "ok",
      );
      follower.handleSignaling(event);
      break;
    case "site":
      log(
        `RFSS ${event.rfss} site ${event.site} channel ${event.channel ?? "—"}`,
        "ok",
      );
      follower.handleSignaling(event);
      break;
    case "adjacent":
      log(
        `adjacent RFSS ${event.rfss} site ${event.site} channel ${event.channel ?? "—"}`,
      );
      follower.handleSignaling(event);
      break;
    case "identifier":
      log(
        `identifier ${event.id}: base ${formatMHz(event.base)} spacing ${event.spacing * 5} Hz`,
      );
      follower.handleSignaling(event);
      break;
    case "control":
      log(
        `secondary control ${event.channel}${event.channel2 ? ` / ${event.channel2}` : ""}`,
      );
      follower.handleSignaling(event);
      break;
    case "grant":
      addGrant(event, now);
      touchTalkgroup(Number(event.group), Boolean(event.unit));
      eventLog.emit({
        eventType: "trunking.grant",
        level: event.emergency ? "warning" : "info",
        frequencyHz: Number(event.freq) || follower.controlHz,
        channel: event.channel ? `channel ${event.channel}` : "",
        protocol: "P25 Phase 1",
        summary: `grant ${event.unit ? "unit" : "group"} ${event.group}${event.emergency ? " emergency" : ""}`,
        data: event
      });
      follower.handleGrant(event, now);
      break;
    case "grant-unknown":
      addGrant({ ...event, freq: 0 }, now);
      touchTalkgroup(Number(event.group), false);
      log(
        `grant on channel ${event.channel}; identifier not learned yet`,
        "warn",
      );
      break;
    case "call":
      touchTalkgroup(Number(event.group), Boolean(event.unit));
      log(
        `call ${event.unit ? `unit ${event.group}` : `group ${event.group}`} source ${event.source}${event.emergency ? " emergency" : ""}`,
        event.emergency ? "warn" : "ok",
      );
      eventLog.emit({
        eventType: "trunking.call",
        level: event.emergency ? "warning" : "info",
        frequencyHz: Number(event.freq) || follower.controlHz,
        channel: event.channel ? `channel ${event.channel}` : "",
        protocol: "P25 Phase 1",
        summary: `call ${event.unit ? "unit" : "group"} ${event.group}${event.emergency ? " emergency" : ""}`,
        data: event
      });
      follower.handleCall(event, now);
      break;
    case "voice-start":
      log(`P25 voice active (${event.frames} frames, ${event.bad} bad)`, "ok");
      eventLog.emit({
        eventType: "trunking.voice",
        level: "info",
        frequencyHz: follower.controlHz,
        protocol: "P25 Phase 1",
        summary: `voice active · ${event.frames} frames · ${event.bad} bad`,
        data: event
      });
      break;
    case "encrypted":
      eventLog.emit({
        eventType: "trunking.encrypted",
        level: "warning",
        frequencyHz: Number(event.freq) || follower.controlHz,
        channel: event.channel ? `channel ${event.channel}` : "",
        protocol: "P25 Phase 1",
        summary: `encrypted grant${event.group ? ` for ${event.group}` : ""}`,
        data: event
      });
      follower.handleEncrypted(event, now);
      break;
    case "call-end":
      follower.handleCallEnd(event, now);
      break;
    case "crc-fail": {
      const nowMs = Date.now();
      if (nowMs - lastCrcLog > 1000) {
        lastCrcLog = nowMs;
        log(`control block ${event.block} failed CRC`, "warn");
      }
      break;
    }
  }
}

function addGrant(event, now) {
  const row = {
    ...event,
    at: new Date().toLocaleTimeString(undefined, { hour12: false }),
    atMs: now,
    group: Number(event.group),
    unit: Boolean(event.unit),
    freq: Number(event.freq),
  };
  grantRows = [row, ...grantRows].slice(0, 40);
  scheduleRender();
}

function touchTalkgroup(tg, unit) {
  if (!Number.isFinite(tg) || tg <= 0) return;
  const entry = seenTalkgroups.get(tg) ?? { count: 0, lastAt: 0, unit: false };
  entry.count += 1;
  entry.lastAt = Date.now();
  entry.unit = Boolean(unit);
  seenTalkgroups.set(tg, entry);
  scheduleTalkgroups();
}

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderStats();
    renderGrants();
  });
}

function scheduleTalkgroups() {
  talkgroupsDirty = true;
  if (
    !ui.talkgroupsList.hidden &&
    !ui.talkgroupsList.contains(document.activeElement)
  )
    renderTalkgroups();
}

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function renderStats() {
  const displayHz =
    follower.phase === "voice"
      ? follower.voiceHz
      : follower.phase === "search"
        ? (follower.searchCandidate?.hz ?? follower.controlHz)
        : follower.controlHz;
  ui.controlOut.textContent = formatMHz(displayHz);
  ui.nac.textContent =
    stats.nac && stats.nac !== 0xf7e ? formatHex(stats.nac) : "—";
  ui.wacn.textContent = stats.wacn ? formatHex(stats.wacn, 5) : "—";
  ui.sysid.textContent = stats.sysid ? formatHex(stats.sysid) : "—";
  ui.site.textContent =
    stats.rfss || stats.site ? `${stats.rfss ?? 0} / ${stats.site ?? 0}` : "—";
  ui.sync.textContent =
    follower.phase === "idle"
      ? "idle"
      : follower.phase === "voice"
        ? "voice"
        : follower.phase === "search"
          ? "searching"
          : follower.phase === "monitor"
            ? "monitor"
            : "ok";
  ui.blocks.textContent = String(stats.packets ?? 0);
  ui.grants.textContent = String(stats.grants ?? 0);
  ui.callValue.textContent = follower.call
    ? `${follower.labelFor(follower.call)} ${formatDuration(performance.now() - follower.call.startedAt)}`
    : "—";
  ui.callFrames.textContent = String(stats.callFrames ?? 0);
  ui.bad.textContent = String(stats.callBad ?? 0);
  ui.frames.textContent = String(stats.voiceFrames ?? 0);
  ui.candidates.textContent = String(
    follower.candidates.filter((candidate) => candidate.hz).length,
  );
  ui.audioState.textContent = settings.audio
    ? (audioContext?.state ?? "off")
    : "off";
}

function renderGrants() {
  ui.grantCount.textContent = String(grantRows.length);
  ui.grantList.replaceChildren(
    ...grantRows.map((row) => {
      const element = document.createElement("div");
      const active =
        Boolean(row.freq) &&
        follower.phase === "voice" &&
        row.freq === follower.voiceHz;
      element.className = `grant${row.encrypted ? " encrypted" : ""}${row.emergency ? " emergency" : ""}${active ? " voice" : ""}`;
      const time = document.createElement("time");
      time.textContent = row.at;
      const freq = document.createElement("b");
      freq.textContent = row.freq
        ? formatMHz(row.freq)
        : `ch ${row.channel ?? "?"}`;
      const detail = document.createElement("span");
      const label = follower.talkgroup(row.group)?.label;
      detail.textContent = `${label ? `${label} · ` : ""}${row.unit ? "unit" : "tg"} ${row.group} · src ${row.source}${row.encrypted ? " · enc" : ""}${row.emergency ? " · emergency" : ""}`;
      element.append(time, freq, detail);
      return element;
    }),
  );
}

function renderTalkgroups() {
  if (ui.talkgroupsList.contains(document.activeElement)) return;
  talkgroupsDirty = false;
  const ids = new Set();
  for (const tg of seenTalkgroups.keys()) ids.add(tg);
  for (const key of Object.keys(settings.talkgroups)) ids.add(Number(key));
  const rows = [...ids]
    .filter((tg) => Number.isFinite(tg) && tg > 0)
    .sort((a, b) => {
      const atA = seenTalkgroups.get(a)?.lastAt ?? 0;
      const atB = seenTalkgroups.get(b)?.lastAt ?? 0;
      return atB - atA || a - b;
    });
  if (!rows.length) {
    const empty = document.createElement("div");
    empty.className = "tg-empty";
    empty.textContent =
      "Talkgroups appear here after a grant or call. Label, filter, or hold one.";
    ui.talkgroupsList.replaceChildren(empty);
    return;
  }
  ui.talkgroupsList.replaceChildren(
    ...rows.map((tg) => {
      const entry = settings.talkgroups[String(tg)] ?? {};
      const seen = seenTalkgroups.get(tg);
      const row = document.createElement("div");
      row.className = "tg-row";

      const label = document.createElement("input");
      label.type = "text";
      label.maxLength = 24;
      label.placeholder = "label";
      label.value = entry.label ?? "";
      label.addEventListener("change", () =>
        setTalkgroup(tg, { label: label.value }),
      );

      const id = document.createElement("span");
      id.textContent = `${seen?.unit ? "unit" : "tg"} ${tg}`;

      const count = document.createElement("span");
      count.textContent = String(seen?.count ?? 0);

      const policy = document.createElement("select");
      for (const value of ["default", "allow", "block"]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = value;
        policy.append(option);
      }
      policy.value = entry.policy ?? "default";
      policy.addEventListener("change", () =>
        setTalkgroup(tg, {
          policy: policy.value === "default" ? "" : policy.value,
        }),
      );

      const hold = document.createElement("button");
      hold.type = "button";
      hold.className = `mini${follower.heldTg === tg ? " held" : ""}`;
      hold.textContent = follower.heldTg === tg ? "held" : "hold";
      hold.addEventListener("click", () => {
        if (follower.heldTg === tg) follower.release();
        else follower.hold(tg, performance.now());
        updateControls();
        renderTalkgroups();
        renderGrants();
      });

      row.append(label, id, count, policy, hold);
      return row;
    }),
  );
}

function setTalkgroup(tg, patch) {
  const key = String(tg);
  const next = { ...(settings.talkgroups[key] ?? {}), ...patch };
  const label =
    typeof next.label === "string" ? next.label.trim().slice(0, 24) : "";
  const policy =
    next.policy === "allow" || next.policy === "block" ? next.policy : "";
  const cleaned = {
    ...(label ? { label } : {}),
    ...(policy ? { policy } : {}),
  };
  if (Object.keys(cleaned).length) settings.talkgroups[key] = cleaned;
  else delete settings.talkgroups[key];
  follower.updateSettings({ talkgroups: settings.talkgroups });
  saveSettings();
  renderGrants();
  renderTalkgroups();
}

function showTab(name) {
  const talkgroups = name === "talkgroups";
  ui.grantList.hidden = talkgroups;
  ui.talkgroupsList.hidden = !talkgroups;
  ui.tabGrants.classList.toggle("active", !talkgroups);
  ui.tabTalkgroups.classList.toggle("active", talkgroups);
  if (talkgroups) renderTalkgroups();
}

async function ensureAudio() {
  if (audioReady) {
    if (audioContext?.state !== "running") await audioContext.resume();
    sendAudioGain();
    ui.audioState.textContent = audioContext?.state ?? "off";
    return;
  }
  if (audioLoading) return audioLoading;
  audioLoading = (async () => {
    const context = new AudioContext({ sampleRate: 8000 });
    await context.audioWorklet.addModule("./audio-worklet.js");
    const node = new AudioWorkletNode(context, "trunking-audio");
    node.connect(context.destination);
    context.onstatechange = () => {
      ui.audioState.textContent = context.state;
    };
    audioContext = context;
    audioNode = node;
    audioReady = true;
    sendAudioGain();
    if (context.state !== "running") await context.resume();
    ui.audioState.textContent = context.state;
  })().catch((error) => {
    audioContext = null;
    audioNode = null;
    audioReady = false;
    throw error;
  });
  try {
    await audioLoading;
  } finally {
    audioLoading = null;
  }
}

function sendAudioGain() {
  audioNode?.port.postMessage({
    type: "gain",
    volume: settings.volume / 100,
    gain: settings.audioGain,
  });
}

function pushPcm(samples) {
  if (!running || !settings.audio || !audioNode) return;
  audioNode.port.postMessage({ type: "pcm", samples }, [samples.buffer]);
}

function resetAudio() {
  audioNode?.port.postMessage({ type: "reset" });
}

async function start() {
  clearError();
  readSettingsFromUI();
  const hz = Math.round(Number(ui.control.value) * 1e6);
  const source = settings.source === "airspy" ? "airspy" : "rtl";
  const requestedRate = source === "airspy" ? 3_000_000 : 2_400_000;
  if (!Number.isFinite(hz) || hz < 100e6 || hz > 1000e6) {
    showError(
      settings.rxMode === "conventional"
        ? "Enter a voice channel between 100 and 1000 MHz."
        : "Enter a control channel between 100 and 1000 MHz.",
    );
    return;
  }
  if (!port) {
    showError("Device bridge is not ready. Reopen the app.");
    return;
  }
  ensureWorker();
  if (settings.audio) {
    try {
      await ensureAudio();
    } catch (error) {
      showError(`audio output failed: ${error}`);
      return;
    }
  }
  running = true;
  readyForFeed = false;
  grantRows = [];
  seenTalkgroups.clear();
  stats = {};
  currentCall = null;
  ui.grantList.replaceChildren();
  ui.talkgroupsList.replaceChildren();
  ui.grantCount.textContent = "0";
  follower.updateSettings(settings);
  follower.start({
    mode: settings.rxMode,
    controlHz: hz,
    now: performance.now(),
  });
  settings.controlMHz = hz / 1e6;
  port.postMessage({
    type: "forge:sdr:start",
    options: {
      kind: source,
      frequencyHz: hz,
      sampleRateHz: requestedRate,
      gainMode: source === "airspy" ? "sensitive" : undefined,
      gainDb: source === "airspy" ? 17 : Number(settings.gainDb),
      ppm: Number(settings.ppm),
      biasTee: settings.biasTee,
      blockBytes: source === "airspy" ? 262144 : 131072,
    },
  });
  resetAudio();
  ui.notice.textContent =
    settings.rxMode === "conventional"
      ? `Monitoring conventional channel ${formatMHz(hz)} on ${source === "airspy" ? "Airspy" : "RTL-SDR"} with bias tee ${settings.biasTee ? "on" : "off"}.`
      : `Opening ${source === "airspy" ? "Airspy" : "RTL-SDR"} on ${formatMHz(hz)} with bias tee ${settings.biasTee ? "on" : "off"}, gain ${source === "airspy" ? 17 : settings.gainDb} dB.`;
  log(
    `${settings.rxMode === "conventional" ? "monitor" : "start control"} ${formatMHz(hz)} gain ${settings.gainDb} dB ppm ${settings.ppm}${settings.rxMode === "trunked" ? "" : " conventional"}`,
  );
  saveSettings();
  renderTalkgroups();
  updateControls();
  scheduleRender();
}

function stop() {
  if (!running) return;
  running = false;
  readyForFeed = false;
  port?.postMessage({ type: "forge:sdr:stop" });
  follower.stop();
  applyStatus("idle");
  resetAudio();
  log("stopped");
  updateControls();
  scheduleRender();
}

function onSettingChange(event) {
  readSettingsFromUI();
  if (event.target === ui.rxMode) {
    ui.controlLabel.firstChild.textContent =
      settings.rxMode === "conventional" ? "voice MHz " : "control MHz ";
    ui.notice.textContent =
      settings.rxMode === "conventional"
        ? "Conventional mode monitors one P25 voice channel. NAC lock and PPM apply."
        : "Start on the control channel. Voice follows a clear channel grant and returns to control when the call ends.";
  }
  if (event.target === ui.nacFilter) {
    worker?.postMessage({ type: "nac", nac: parseNac() });
  }
  if (
    event.target === ui.control &&
    running &&
    follower.mode === "conventional"
  ) {
    const hz = Math.round(Number(ui.control.value) * 1e6);
    if (Number.isFinite(hz) && hz >= 100e6 && hz <= 1000e6) {
      settings.controlMHz = hz / 1e6;
      follower.retuneConventional(hz, performance.now());
    }
  }
  saveSettings();
  updateControls();
  scheduleRender();
}

ui.start.addEventListener("click", () => {
  void start();
});
ui.stop.addEventListener("click", stop);
ui.home.addEventListener("click", () =>
  follower.returnToControl("manual", performance.now()),
);
ui.skip.addEventListener("click", () => follower.skip(performance.now()));
ui.holdRelease.addEventListener("click", () => {
  follower.release();
  updateControls();
  renderTalkgroups();
  renderGrants();
});
ui.tabGrants.addEventListener("click", () => showTab("grants"));
ui.tabTalkgroups.addEventListener("click", () => showTab("talkgroups"));
ui.talkgroupsList.addEventListener("focusout", () => {
  setTimeout(() => {
    if (talkgroupsDirty && !ui.talkgroupsList.contains(document.activeElement))
      renderTalkgroups();
  }, 0);
});

for (const element of [
  ui.source,
  ui.control,
  ui.gain,
  ui.ppm,
  ui.bias,
  ui.nacFilter,
  ui.rxMode,
  ui.filterMode,
  ui.autoAcquire,
  ui.includeAdjacent,
  ui.unitCalls,
]) {
  element.addEventListener("change", onSettingChange);
}
ui.volume.addEventListener("input", () => {
  settings.volume = Number(ui.volume.value);
  sendAudioGain();
  saveSettings();
});
ui.audioGain.addEventListener("input", () => {
  settings.audioGain = Number(ui.audioGain.value);
  ui.audioGainLabel.textContent = `${settings.audioGain}×`;
  sendAudioGain();
  saveSettings();
});
ui.audio.addEventListener("change", () => {
  settings.audio = ui.audio.checked;
  saveSettings();
  if (settings.audio) {
    void ensureAudio()
      .then(sendAudioGain)
      .catch((error) => showError(`audio output failed: ${error}`));
  } else {
    void audioContext?.suspend();
    ui.audioState.textContent = "off";
  }
});

window.addEventListener("message", (event) => {
  const data = event.data;
  if (data?.type === "forge:init") {
    userId =
      typeof data.session?.id === "string" && data.session.id
        ? data.session.id
        : userId;
    cloudEnabled = Boolean(data.features?.appSettingsSync);
    eventLogWrite = Boolean(data.features?.eventLogWrite);
    if (port) eventLog.attach(port, eventLogWrite);
    loadSettings();
    log(`Spectrum Trunking ${data.app?.version ?? "0.2.0"} mounted`);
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
        if (!running || !readyForFeed || !worker) return;
        worker.postMessage({ type: "feed", buffer: payload.data }, [
          payload.data,
        ]);
      } else if (payload?.type === "forge:sdr:started") {
        const actualRate = Number(payload.sampleRateHz) || 2_400_000;
        worker?.postMessage({
          type: "start",
          mode: settings.rxMode === "conventional" ? 1 : 0,
          nac: parseNac(),
          sampleRateHz: actualRate,
          format: payload.sampleFormat ?? "u8",
        });
        readyForFeed = true;
        log(
          `${payload.info?.name ?? (settings.source === "airspy" ? "Airspy" : "RTL-SDR")} stream started at ${(actualRate / 1e6).toFixed(3)} MS/s (${payload.sampleFormat ?? "u8"})`,
          "ok",
        );
        ui.notice.textContent =
          follower.mode === "conventional"
            ? `Monitoring conventional channel ${formatMHz(follower.controlHz)}.`
            : "Listening for P25 control channel.";
      } else if (payload?.type === "forge:sdr:error") {
        showError(payload.message ?? "device error");
        log(`device error: ${payload.message ?? "unknown"}`, "error");
        if (running) stop();
      } else if (payload?.type === "forge:sdr:stopped") {
        if (running) {
          running = false;
          follower.stop();
          applyStatus("idle");
          log("RTL-SDR stream stopped");
          updateControls();
        }
      }
    };
    cloudSettings.attach(port, cloudEnabled);
    eventLog.attach(port, eventLogWrite);
    updateControls();
    log("device bridge ready", "ok");
  }
});

ensureWorker();
applySettingsToUI();
renderStats();
renderGrants();
renderTalkgroups();
updateControls();
window.parent.postMessage({ type: "forge:ready" }, "*");
