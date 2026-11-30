const $ = (id) => document.getElementById(id);
const ui = {
  status: $("library-status"),
  error: $("library-error"),
  message: $("library-message"),
  form: $("search-form"),
  text: $("search-text"),
  app: $("search-app"),
  tag: $("search-tag"),
  min: $("search-min"),
  max: $("search-max"),
  clear: $("clear-search"),
  list: $("library-list"),
  count: $("library-count"),
  detail: $("detail-panel"),
};

let port = null;
let requestSeq = 0;
const pending = new Map();
let entries = [];
let quota = 250;
let total = 0;
let selectedId = null;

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
  if (message) {
    clearTimeout(setMessage.timer);
    setMessage.timer = setTimeout(() => setMessage(""), 3500);
  }
}
setMessage.timer = 0;

function send(payload) {
  if (!port) return Promise.reject(new Error("the shell bridge is not ready"));
  const requestId = `library-${++requestSeq}`;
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
    if (payload.type === "forge:library:error") {
      request.reject(
        new Error(payload.message || "Signal Library request failed"),
      );
    } else {
      request.resolve(payload);
    }
    return;
  }
  if (payload.type === "forge:library:error") {
    setError(payload.message || "Signal Library request failed");
  }
}

async function refresh() {
  setError("");
  setStatus("loading");
  const query = {
    text: ui.text.value.trim(),
    appId: ui.app.value.trim(),
    tag: ui.tag.value.trim(),
    limit: 100,
  };
  const min = Number(ui.min.value);
  const max = Number(ui.max.value);
  if (Number.isFinite(min) && min > 0) query.minHz = Math.round(min * 1e6);
  if (Number.isFinite(max) && max > 0) query.maxHz = Math.round(max * 1e6);
  try {
    const result = await send({ type: "forge:library:list", query });
    entries = Array.isArray(result.entries) ? result.entries : [];
    quota = Number(result.quota) || 250;
    total = Number(result.total) || entries.length;
    if (selectedId && !entries.some((entry) => entry.id === selectedId))
      selectedId = null;
    renderList();
    renderDetail();
    setStatus("ready");
  } catch (error) {
    setStatus("error", true);
    setError(error instanceof Error ? error.message : String(error));
  }
}

function formatHz(hz) {
  if (!Number.isFinite(hz)) return "—";
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(4)} GHz`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(4)} MHz`;
  return `${(hz / 1e3).toFixed(1)} kHz`;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function tagText(tags) {
  return Array.isArray(tags) && tags.length ? tags.join(" · ") : "no tags";
}

function renderList() {
  ui.count.textContent = `${total} / ${quota}`;
  ui.list.replaceChildren();
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "empty mono";
    empty.textContent = "[ no saved discoveries ]";
    ui.list.append(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `record${entry.id === selectedId ? " selected" : ""}`;
    button.addEventListener("click", () => {
      selectedId = entry.id;
      renderList();
      renderDetail();
    });
    const title = document.createElement("strong");
    title.textContent = entry.title || "Signal discovery";
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = `${formatHz(entry.frequencyHz)} · ${entry.signalType || "unknown"} · ${entry.sourceAppId}`;
    const tags = document.createElement("span");
    tags.className = "tagline";
    tags.textContent = tagText(entry.tags);
    button.append(title, meta, tags);
    fragment.append(button);
  }
  ui.list.append(fragment);
}

function metric(label, value) {
  const box = document.createElement("div");
  box.className = "meta-card";
  const labelNode = document.createElement("span");
  labelNode.textContent = label;
  const valueNode = document.createElement("strong");
  valueNode.textContent = value;
  box.append(labelNode, valueNode);
  return box;
}

function field(label, input) {
  const wrapper = document.createElement("label");
  const labelNode = document.createElement("span");
  labelNode.textContent = label;
  wrapper.append(labelNode, input);
  return wrapper;
}

function renderDetail() {
  ui.detail.replaceChildren();
  const entry = entries.find((item) => item.id === selectedId) ?? null;
  if (!entry) {
    const empty = document.createElement("p");
    empty.className = "empty mono";
    empty.textContent = entries.length
      ? "Select a saved discovery."
      : "Save a discovery from an app to begin.";
    ui.detail.append(empty);
    return;
  }
  const head = document.createElement("div");
  head.className = "detail-head";
  const headingWrap = document.createElement("div");
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow mono";
  eyebrow.textContent = `[ ${entry.sourceAppId} ]`;
  const title = document.createElement("h3");
  title.textContent = entry.title || "Signal discovery";
  headingWrap.append(eyebrow, title);
  const actions = document.createElement("div");
  actions.className = "detail-actions";
  const open = document.createElement("button");
  open.type = "button";
  open.className = "action primary";
  open.textContent = "[ open app ]";
  open.addEventListener("click", () => {
    port?.postMessage({ type: "forge:library:open", entry });
    setMessage(
      `Opening ${entry.sourceAppId}. The record is still available here.`,
    );
  });
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "action";
  remove.textContent = "[ delete ]";
  remove.addEventListener("click", () => void deleteEntry(entry));
  actions.append(open, remove);
  head.append(headingWrap, actions);
  ui.detail.append(head);

  const meta = document.createElement("div");
  meta.className = "detail-meta";
  meta.append(
    metric("frequency", formatHz(entry.frequencyHz)),
    metric("signal type", entry.signalType || "unknown"),
    metric("modulation", entry.modulation || "—"),
    metric("bandwidth", entry.bandwidthHz ? formatHz(entry.bandwidthHz) : "—"),
    metric("observed", formatDate(entry.observedAt)),
    metric("saved", formatDate(entry.savedAt)),
  );
  ui.detail.append(meta);

  const tagsWrap = document.createElement("div");
  tagsWrap.className = "tags";
  if (Array.isArray(entry.tags) && entry.tags.length) {
    for (const tag of entry.tags) {
      const tagNode = document.createElement("span");
      tagNode.textContent = tag;
      tagsWrap.append(tagNode);
    }
  } else {
    const none = document.createElement("span");
    none.textContent = "no tags";
    tagsWrap.append(none);
  }
  ui.detail.append(tagsWrap);

  const titleInput = document.createElement("input");
  titleInput.maxLength = 160;
  titleInput.value = entry.title || "";
  ui.detail.append(field("title", titleInput));
  const notesInput = document.createElement("textarea");
  notesInput.rows = 5;
  notesInput.maxLength = 4000;
  notesInput.value = entry.notes || "";
  ui.detail.append(field("notes", notesInput));
  const tagsInput = document.createElement("input");
  tagsInput.value = Array.isArray(entry.tags) ? entry.tags.join(", ") : "";
  ui.detail.append(field("tags (comma separated)", tagsInput));

  const save = document.createElement("button");
  save.type = "button";
  save.className = "action primary";
  save.textContent = "[ save changes ]";
  save.addEventListener(
    "click",
    () =>
      void updateEntry(entry, {
        title: titleInput.value,
        notes: notesInput.value,
        tags: tagsInput.value
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
      }),
  );
  const actionRow = document.createElement("div");
  actionRow.className = "detail-actions";
  actionRow.style.marginTop = "10px";
  actionRow.append(save);
  ui.detail.append(actionRow);

  const sourceNote = document.createElement("p");
  sourceNote.className = "source-note";
  sourceNote.textContent = `source ${entry.sourceAppId} ${entry.sourceAppVersion || ""} · schema ${entry.schemaVersion}`;
  ui.detail.append(sourceNote);
}

async function updateEntry(entry, input) {
  try {
    setError("");
    const result = await send({
      type: "forge:library:update",
      id: entry.id,
      title: input.title,
      notes: input.notes,
      tags: input.tags,
    });
    const index = entries.findIndex((item) => item.id === entry.id);
    if (index >= 0) entries[index] = result.entry;
    renderList();
    renderDetail();
    setMessage("Discovery updated.");
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

async function deleteEntry(entry) {
  try {
    setError("");
    await send({ type: "forge:library:delete", id: entry.id });
    entries = entries.filter((item) => item.id !== entry.id);
    if (selectedId === entry.id) selectedId = null;
    renderList();
    renderDetail();
    setMessage("Discovery deleted.");
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

ui.form.addEventListener("submit", (event) => {
  event.preventDefault();
  void refresh();
});
ui.clear.addEventListener("click", () => {
  ui.text.value = "";
  ui.app.value = "";
  ui.tag.value = "";
  ui.min.value = "";
  ui.max.value = "";
  selectedId = null;
  void refresh();
});

window.addEventListener("message", (event) => {
  const data = event.data;
  if (data?.type === "forge:init") {
    return;
  }
  if (data?.type === "forge:port") {
    port = event.ports[0] ?? null;
    if (!port) return;
    port.onmessage = (message) => handle(message.data);
    port.start?.();
    void refresh();
  }
});

setStatus("loading");
window.parent.postMessage({ type: "forge:ready" }, "*");
