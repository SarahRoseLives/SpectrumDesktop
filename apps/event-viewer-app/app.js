const $ = (id) => document.getElementById(id);
const ui = {
  status: $("viewer-status"),
  retention: $("retention"),
  retentionUpgrade: $("retention-upgrade"),
  error: $("viewer-error"),
  message: $("viewer-message"),
  form: $("filter-form"),
  text: $("filter-text"),
  level: $("filter-level"),
  time: $("filter-time"),
  clearFilters: $("clear-filters"),
  live: $("live-toggle"),
  clearLog: $("clear-log"),
  allSources: $("all-sources"),
  allCount: $("all-count"),
  sourceList: $("source-list"),
  sourceEmpty: $("source-empty"),
  sourceTotal: $("source-total"),
  eventCount: $("event-count"),
  eventList: $("event-list"),
  eventEmpty: $("event-empty"),
  loadOlder: $("load-older"),
  detail: $("detail-panel"),
};

const PAGE_SIZE = 200;
let port = null;
let requestSeq = 0;
const pending = new Map();
let events = [];
let sources = [];
let total = 0;
let retentionDays = 30;
let cap = 100_000;
let selectedId = null;
let selectedSource = "";
let loading = false;
let liveTimer = 0;
let messageTimer = 0;
let clearArmed = false;
let clearTimer = 0;

function setStatus(value, error = false) {
  ui.status.textContent = `[${value}]`;
  ui.status.className = `state mono ${error ? "error" : "ready"}`;
}

function setError(message = "") {
  ui.error.textContent = message;
  ui.error.hidden = !message;
}

function setMessage(message = "") {
  ui.message.textContent = message;
  ui.message.hidden = !message;
  clearTimeout(messageTimer);
  if (message) messageTimer = setTimeout(() => setMessage(""), 3500);
}

function send(payload) {
  if (!port) return Promise.reject(new Error("the shell bridge is not ready"));
  const requestId = `event-viewer-${++requestSeq}`;
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject });
    port.postMessage({ ...payload, requestId });
  });
}

function handle(payload) {
  if (!payload) return;
  if (payload.requestId && pending.has(payload.requestId)) {
    const request = pending.get(payload.requestId);
    pending.delete(payload.requestId);
    if (payload.type === "forge:library:cancelled") {
      request.resolve({ cancelled: true });
    } else if (
      payload.type === "forge:eventlog:error" ||
      payload.type === "forge:library:error"
    ) {
      request.reject(new Error(payload.message || "Event Viewer request failed"));
    } else {
      request.resolve(payload);
    }
    return;
  }
  if (payload.type === "forge:eventlog:error") {
    setError(payload.message || "Event Viewer request failed");
  }
}

function timeFrom() {
  const value = ui.time.value;
  const now = Date.now();
  const spans = { "1h": 3600_000, "24h": 86_400_000, "7d": 604_800_000, "30d": 2_592_000_000 };
  return spans[value] ? new Date(now - spans[value]).toISOString() : undefined;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString([], { hour12: false });
}

function formatHz(hz) {
  if (!Number.isFinite(hz)) return "—";
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(4)} GHz`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(4)} MHz`;
  return `${(hz / 1e3).toFixed(1)} kHz`;
}

function formatCount(value) {
  return new Intl.NumberFormat().format(value || 0);
}

function retentionLabel(days) {
  return `${days}-day history`;
}

function buildQuery(before) {
  const query = {
    text: ui.text.value.trim(),
    appId: selectedSource,
    level: ui.level.value,
    limit: PAGE_SIZE
  };
  const from = timeFrom();
  if (from) query.from = from;
  if (before) query.before = before;
  return query;
}

async function refresh({ older = false } = {}) {
  if (loading) return;
  loading = true;
  setError("");
  setStatus(older ? "loading older" : "loading");
  const before = older && events.length ? events[events.length - 1].receivedAt : undefined;
  try {
    const result = await send({ type: "forge:eventlog:list", eventLogQuery: buildQuery(before) });
    const next = Array.isArray(result.events) ? result.events : [];
    events = older ? events.concat(next) : next;
    sources = Array.isArray(result.sources) ? result.sources : [];
    total = Number(result.total) || 0;
    retentionDays = Number(result.retentionDays) || 30;
    cap = Number(result.cap) || 100_000;
    if (selectedId && !events.some((entry) => entry.id === selectedId)) selectedId = null;
    if (selectedSource && !sources.some((source) => source.appId === selectedSource)) {
      selectedSource = "";
    }
    renderSources();
    renderEvents();
    renderDetail();
    setStatus("ready");
  } catch (error) {
    setStatus("error", true);
    setError(error instanceof Error ? error.message : String(error));
  } finally {
    loading = false;
  }
}

function renderSources() {
  ui.sourceTotal.textContent = `${formatCount(total)} events`;
  ui.allCount.textContent = formatCount(total);
  ui.allSources.classList.toggle("selected", !selectedSource);
  ui.retention.textContent = `${retentionLabel(retentionDays)} · ${formatCount(total)} / ${formatCount(cap)} events`;
  ui.retentionUpgrade.hidden = retentionDays >= 90;
  ui.sourceList.replaceChildren();
  ui.sourceEmpty.hidden = sources.length > 0;
  const fragment = document.createDocumentFragment();
  for (const source of sources) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `tree-source${selectedSource === source.appId ? " selected" : ""}`;
    button.dataset.appId = source.appId;
    const name = document.createElement("span");
    name.textContent = source.name || source.appId;
    const count = document.createElement("strong");
    count.textContent = formatCount(source.count);
    button.append(name, count);
    button.addEventListener("click", () => {
      selectedSource = source.appId;
      selectedId = null;
      void refresh();
    });
    fragment.append(button);
  }
  ui.sourceList.append(fragment);
}

function levelClass(level) {
  return level === "error" ? "level error" : level === "warning" ? "level warning" : "level info";
}

function renderEvents() {
  ui.eventCount.textContent = `${formatCount(events.length)} shown`;
  ui.eventList.replaceChildren();
  ui.eventEmpty.hidden = events.length > 0;
  ui.loadOlder.hidden = events.length < PAGE_SIZE;
  const fragment = document.createDocumentFragment();
  for (const entry of events) {
    const row = document.createElement("tr");
    row.className = entry.id === selectedId ? "selected" : "";
    row.addEventListener("click", () => {
      selectedId = entry.id;
      renderEvents();
      renderDetail();
    });
    const time = document.createElement("td");
    time.className = "mono time";
    time.textContent = formatTime(entry.receivedAt);
    time.title = formatDate(entry.receivedAt);
    const source = document.createElement("td");
    source.textContent = entry.sourceAppName || entry.sourceAppId;
    const level = document.createElement("td");
    const levelBadge = document.createElement("span");
    levelBadge.className = levelClass(entry.level);
    levelBadge.textContent = entry.level || "info";
    level.append(levelBadge);
    const type = document.createElement("td");
    type.className = "mono type";
    type.textContent = entry.eventType;
    const frequency = document.createElement("td");
    frequency.className = "mono frequency";
    frequency.textContent = formatHz(entry.frequencyHz);
    const summary = document.createElement("td");
    summary.className = "summary";
    summary.textContent = entry.summary || entry.eventType;
    summary.title = entry.summary || "";
    row.append(time, source, level, type, frequency, summary);
    fragment.append(row);
  }
  ui.eventList.append(fragment);
}

function field(label, value) {
  const row = document.createElement("div");
  row.className = "detail-field";
  const key = document.createElement("span");
  key.textContent = label;
  const valueNode = document.createElement("strong");
  valueNode.textContent = value ?? "—";
  row.append(key, valueNode);
  return row;
}

function codeBlock(label, text) {
  const wrap = document.createElement("div");
  wrap.className = "detail-block";
  const key = document.createElement("span");
  key.textContent = label;
  const pre = document.createElement("pre");
  pre.textContent = text || "—";
  wrap.append(key, pre);
  return wrap;
}

function renderDetail() {
  ui.detail.replaceChildren();
  const entry = events.find((item) => item.id === selectedId);
  if (!entry) {
    const empty = document.createElement("p");
    empty.className = "empty mono";
    empty.textContent = events.length
      ? "Select an event to inspect its fields."
      : "No events in this view.";
    ui.detail.append(empty);
    return;
  }
  const head = document.createElement("div");
  head.className = "detail-head";
  const titleWrap = document.createElement("div");
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow mono";
  eyebrow.textContent = `[ ${entry.sourceAppId} · ${entry.level} ]`;
  const title = document.createElement("h3");
  title.textContent = entry.summary || entry.eventType;
  titleWrap.append(eyebrow, title);
  const actions = document.createElement("div");
  actions.className = "detail-actions";
  const save = document.createElement("button");
  save.type = "button";
  save.id = "save-event";
  save.className = "action primary";
  save.textContent = "[ save to signal library ]";
  save.disabled = !Number.isFinite(entry.frequencyHz) && !Number.isFinite(entry.centerHz);
  if (save.disabled) save.title = "This event has no frequency to save.";
  save.addEventListener("click", () => void saveEvent(entry, false));
  const quickSave = document.createElement("button");
  quickSave.type = "button";
  quickSave.id = "quick-save-event";
  quickSave.className = "action";
  quickSave.textContent = "[ quick save ]";
  quickSave.disabled = save.disabled;
  quickSave.addEventListener("click", () => void saveEvent(entry, true));
  actions.append(save, quickSave);
  head.append(titleWrap, actions);
  ui.detail.append(head);

  const meta = document.createElement("div");
  meta.className = "detail-grid";
  meta.append(
    field("received", formatDate(entry.receivedAt)),
    field("observed", formatDate(entry.observedAt)),
    field("source", `${entry.sourceAppName || entry.sourceAppId} ${entry.sourceAppVersion || ""}`),
    field("type", entry.eventType),
    field("level", entry.level),
    field("frequency", formatHz(entry.frequencyHz)),
    field("channel", entry.channel || "—"),
    field("protocol", entry.protocol || "—")
  );
  ui.detail.append(meta);

  let dataText = "{}";
  try {
    dataText = JSON.stringify(entry.data ?? {}, null, 2);
  } catch {
    dataText = String(entry.data ?? "");
  }
  ui.detail.append(codeBlock("data", dataText));
  if (entry.raw) ui.detail.append(codeBlock("raw", entry.raw));
}

async function saveEvent(entry, quick = false) {
  try {
    setError("");
    if (quick) {
      await send({ type: "forge:eventlog:quick-save", eventLogId: entry.id });
      setMessage("Quick-saved to Signal Library.");
      return;
    }
    const result = await send({
      type: "forge:eventlog:save",
      eventLogId: entry.id,
      title: entry.summary || entry.eventType,
      notes: `${entry.eventType} from ${entry.sourceAppName || entry.sourceAppId}`,
      tags: [entry.protocol].filter(Boolean)
    });
    if (!result.cancelled) setMessage("Saved to Signal Library.");
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

function requestClear() {
  if (!clearArmed) {
    clearArmed = true;
    ui.clearLog.textContent = "[ confirm clear ]";
    setMessage("Click confirm clear to delete this account's event history.");
    clearTimer = window.setTimeout(() => {
      clearArmed = false;
      ui.clearLog.textContent = "[ clear log ]";
    }, 5000);
    return;
  }
  clearTimeout(clearTimer);
  clearArmed = false;
  ui.clearLog.textContent = "[ clear log ]";
  void clearLog();
}

async function clearLog() {
  try {
    setError("");
    const result = await send({ type: "forge:eventlog:clear" });
    events = [];
    sources = [];
    total = 0;
    selectedId = null;
    selectedSource = "";
    renderSources();
    renderEvents();
    renderDetail();
    setMessage(`Cleared ${formatCount(result.deleted)} events.`);
    await refresh();
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

function startLive() {
  stopLive();
  if (!ui.live.checked) return;
  liveTimer = window.setInterval(() => {
    if (document.visibilityState === "visible" && !loading) void refresh();
  }, 5000);
}

function stopLive() {
  if (liveTimer) window.clearInterval(liveTimer);
  liveTimer = 0;
}

ui.form.addEventListener("submit", (event) => {
  event.preventDefault();
  selectedId = null;
  void refresh();
});
ui.clearFilters.addEventListener("click", () => {
  ui.text.value = "";
  ui.level.value = "";
  ui.time.value = "all";
  selectedSource = "";
  selectedId = null;
  void refresh();
});
ui.allSources.addEventListener("click", () => {
  selectedSource = "";
  selectedId = null;
  void refresh();
});
ui.loadOlder.addEventListener("click", () => void refresh({ older: true }));
ui.clearLog.addEventListener("click", requestClear);
ui.live.addEventListener("change", startLive);
ui.retentionUpgrade.addEventListener("click", () => {
  port?.postMessage({ type: "forge:open-premium" });
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && ui.live.checked && !loading) void refresh();
});

window.addEventListener("message", (event) => {
  const data = event.data;
  if (data?.type === "forge:init") return;
  if (data?.type === "forge:port") {
    port = event.ports[0] ?? null;
    if (!port) return;
    port.onmessage = (message) => handle(message.data);
    port.start?.();
    void refresh();
  }
});

setStatus("loading");
startLive();
window.parent.postMessage({ type: "forge:ready" }, "*");
