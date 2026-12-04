import { PocsagDecoder, POCSAG_BAUDS } from "./pocsag.js";

import { createEventLog } from "./event-log.js";

const $ = (id) => document.getElementById(id);
const ui = {
  status: $("status"),
  sourceCount: $("source-count"),
  channel: $("channel"),
  refresh: $("refresh"),
  toggle: $("toggle"),
  sourceDetail: $("source-detail"),
  baud: $("baud"),
  polarity: $("polarity"),
  addressFilter: $("address-filter"),
  decoderState: $("decoder-state"),
  clear: $("clear"),
  messageCount: $("message-count"),
  messages: $("messages"),
  empty: $("empty"),
  notice: $("notice"),
  error: $("error"),
};

let bridgePort = null;
let eventLogWrite = false;
const eventLog = createEventLog({ onError: (message) => showError(message) });
let channels = [];
let subscribedChannel = null;
let dataPort = null;
let decoders = [];
let messageRows = 0;
let frameCount = 0;
const recentRows = new Map();
const pendingMessages = new Map();

function newId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `pocsag-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

function send(type, payload = {}) {
  if (!bridgePort) {
    showError("the shell bridge is not ready yet");
    return;
  }
  bridgePort.postMessage({ type, ...payload });
}

function showError(message) {
  ui.error.hidden = false;
  ui.error.textContent = message;
  ui.status.textContent = "error";
  ui.status.classList.add("error");
}

function clearError() {
  ui.error.hidden = true;
  ui.error.textContent = "";
  ui.status.classList.remove("error");
}

function setNotice(message) {
  ui.notice.textContent = message;
}

function formatFrequency(hz) {
  if (!Number.isFinite(Number(hz)) || Number(hz) <= 0)
    return "unknown frequency";
  const value = Number(hz);
  if (value >= 1e9) return `${(value / 1e9).toFixed(4)} GHz`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(6)} MHz`;
  return `${(value / 1e3).toFixed(1)} kHz`;
}

function updateSourceUI() {
  const active = Boolean(subscribedChannel);
  ui.sourceCount.textContent = String(channels.length);
  ui.channel.disabled = active;
  ui.baud.disabled = active;
  ui.polarity.disabled = active;
  ui.refresh.disabled = active;
  ui.toggle.disabled = !active && channels.length === 0;
  ui.toggle.textContent = active ? "unsubscribe" : "subscribe";
  ui.toggle.classList.toggle("primary", !active);
  ui.decoderState.textContent = active
    ? `decoding · ${frameCount} frames`
    : "idle";
  if (!channels.length) {
    ui.sourceDetail.textContent =
      "Open Spectrum SDR, play or receive a signal, then share its VFO on the IQ Bus.";
    return;
  }
  const selected =
    channels.find((channel) => channel.id === ui.channel.value) ?? channels[0];
  if (selected) {
    ui.sourceDetail.textContent = `${selected.sourceAppId} · ${formatFrequency(selected.centerHz)} · ${(Number(selected.sampleRateHz) / 1000).toFixed(1)} kS/s · ${selected.subscribers} subscriber${selected.subscribers === 1 ? "" : "s"}`;
  }
}

function replaceChannels(next) {
  channels = Array.isArray(next) ? next : [];
  const selected = subscribedChannel?.id ?? ui.channel.value;
  ui.channel.replaceChildren(
    ...channels.map((channel) => {
      const label = `${formatFrequency(channel.centerHz)} · ${channel.label || channel.vfoId}`;
      return new Option(label, channel.id);
    }),
  );
  if (!channels.length) {
    ui.channel.append(new Option("no source", ""));
  } else if (channels.some((channel) => channel.id === selected)) {
    ui.channel.value = selected;
  } else {
    ui.channel.value = channels[0].id;
  }
  updateSourceUI();
}

function requestChannels() {
  if (!bridgePort) return;
  clearError();
  ui.status.textContent = "scanning IQ Bus";
  send("forge:iqbus:list", { requestId: newId() });
}

function buildDecoders() {
  decoders = [];
  if (!subscribedChannel) return;
  const selectedBaud = ui.baud.value;
  const bauds =
    selectedBaud === "auto"
      ? POCSAG_BAUDS
      : [Number(selectedBaud)].filter((value) => value > 0);
  const sampleRate = Number(subscribedChannel.sampleRateHz);
  const polarity = ui.polarity.value;
  const inversions =
    polarity === "auto" ? [false, true] : [polarity === "inverted"];
  for (const baud of bauds) {
    for (const invert of inversions) {
      decoders.push(
        new PocsagDecoder({
          sampleRate,
          baud,
          invert,
          onMessage: (message) => addMessage(message, baud),
        }),
      );
    }
  }
}

function subscribe() {
  const channelId = ui.channel.value;
  if (!channelId) {
    showError("no IQ Bus channel is available");
    return;
  }
  clearError();
  ui.status.textContent = "subscribing";
  send("forge:iqbus:subscribe", { requestId: newId(), channelId });
}

function unsubscribe() {
  if (subscribedChannel) {
    send("forge:iqbus:unsubscribe", {
      requestId: newId(),
      channelId: subscribedChannel.id,
    });
  }
  closeDataPort();
  subscribedChannel = null;
  decoders = [];
  frameCount = 0;
  ui.status.textContent = "waiting for IQ Bus";
  setNotice("Subscription closed. Choose a channel to start decoding.");
  updateSourceUI();
}

function closeDataPort() {
  if (!dataPort) return;
  dataPort.onmessage = null;
  dataPort.close();
  dataPort = null;
}

function handleData(event) {
  const frame = event.data ?? {};
  if (frame.type !== "iq" || !(frame.data instanceof ArrayBuffer)) return;
  frameCount += 1;
  if (frameCount === 1 || frameCount % 25 === 0)
    ui.decoderState.textContent = `decoding · ${frameCount} frames`;
  try {
    for (const decoder of decoders) decoder.push(frame.data);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
  dataPort?.postMessage({ type: "ack", seq: frame.seq });
}

function addMessage(message, baud) {
  const filter = (ui.addressFilter?.value ?? "").trim();
  if (filter && !String(message.address).startsWith(filter)) return;
  const key = `${message.address}:${message.functionBits}:${message.kind}:${message.text}`;
  const pending = pendingMessages.get(key);
  if (pending) {
    pending.count += 1;
    pending.baud = baud;
    return;
  }
  const entry = { message, baud, count: 1, timer: 0 };
  entry.timer = window.setTimeout(() => commitPending(key), 450);
  pendingMessages.set(key, entry);
}

function commitPending(key) {
  const pending = pendingMessages.get(key);
  if (!pending) return;
  pendingMessages.delete(key);
  if (pending.count < 2) return;
  commitMessage(pending.message, pending.baud);
}

function clearPending() {
  for (const pending of pendingMessages.values()) clearTimeout(pending.timer);
  pendingMessages.clear();
}

function commitMessage(message, baud) {
  const now = Date.now();
  const key =
    message.address === "unknown"
      ? `${message.address}:${message.functionBits}:${message.kind}:${message.text}`
      : `${message.address}:${message.functionBits}`;
  const previous = recentRows.get(key);
  if (previous && now - previous.time < 3000) {
    if (message.text.length <= previous.text.length) return;
    previous.text = message.text;
    previous.time = now;
    previous.textNode.textContent = message.text || "[empty]";
    previous.kindNode.textContent = `${message.kind} · ${baud} baud`;
    return;
  }
  for (const [entry, record] of recentRows) {
    if (now - record.time > 30000) recentRows.delete(entry);
  }
  ui.empty.hidden = true;
  const row = document.createElement("li");
  row.className = "message";
  const time = document.createElement("time");
  time.textContent = new Date(now).toLocaleTimeString();
  const address = document.createElement("span");
  address.className = "address";
  address.textContent = String(message.address);
  const fn = document.createElement("span");
  fn.className = "function";
  fn.textContent = String(message.functionBits);
  const payload = document.createElement("span");
  payload.className = "payload";
  const text = document.createElement("span");
  text.textContent = message.text || "[empty]";
  const kind = document.createElement("span");
  kind.className = "kind";
  kind.textContent = `${message.kind} · ${baud} baud`;
  payload.append(text, kind);
  row.append(time, address, fn, payload);
  recentRows.set(key, {
    text: message.text,
    time: now,
    textNode: text,
    kindNode: kind,
  });
  ui.messages.prepend(row);
  messageRows += 1;
  ui.messageCount.textContent = String(messageRows);
  eventLog.emit({
    eventType: "pocsag.page",
    level: "info",
    observedAt: new Date(now).toISOString(),
    frequencyHz: subscribedChannel?.centerHz,
    centerHz: subscribedChannel?.centerHz,
    channel: subscribedChannel?.label ?? "",
    protocol: "POCSAG",
    summary: `${message.address} · ${message.text || "[empty]"}`,
    data: {
      address: message.address,
      functionBits: message.functionBits,
      kind: message.kind,
      baud,
      text: message.text,
    },
  });
  ui.status.textContent = "message decoded";
  ui.status.classList.remove("error");
}

function handleBridge(event) {
  const data = event.data ?? {};
  eventLog.handle(data);
  if (data.type === "forge:iqbus:state") {
    replaceChannels(data.channels);
    ui.status.textContent = channels.length
      ? "channel available"
      : "waiting for IQ Bus";
    setNotice(
      channels.length
        ? "Select an IQ Bus channel and subscribe."
        : "No IQ Bus source. Share a VFO from Spectrum SDR first.",
    );
    return;
  }
  if (data.type === "forge:iqbus:subscribed") {
    closeDataPort();
    subscribedChannel =
      data.channel ?? channels.find((channel) => channel.id === data.channelId);
    if (!subscribedChannel || !data.port) {
      showError("the IQ Bus channel did not provide a data port");
      return;
    }
    dataPort = data.port;
    dataPort.onmessage = handleData;
    buildDecoders();
    ui.status.textContent = "decoding";
    setNotice(
      `Subscribed to ${formatFrequency(subscribedChannel.centerHz)} at ${(Number(subscribedChannel.sampleRateHz) / 1000).toFixed(1)} kS/s. Center the SDR VFO on the pager carrier if no frames decode.`,
    );
    updateSourceUI();
    return;
  }
  if (data.type === "forge:iqbus:unsubscribed") {
    closeDataPort();
    subscribedChannel = null;
    decoders = [];
    frameCount = 0;
    ui.status.textContent = "waiting for IQ Bus";
    updateSourceUI();
    return;
  }
  if (data.type === "forge:iqbus:channel" && data.channel) {
    const index = channels.findIndex(
      (channel) => channel.id === data.channel.id,
    );
    if (index >= 0) channels[index] = data.channel;
    if (subscribedChannel?.id === data.channel.id) {
      const changed =
        Math.abs(
          Number(subscribedChannel.sampleRateHz) -
            Number(data.channel.sampleRateHz),
        ) > 0.5;
      subscribedChannel = data.channel;
      if (changed) buildDecoders();
    }
    updateSourceUI();
    return;
  }
  if (data.type === "forge:iqbus:closed") {
    if (subscribedChannel && data.channelId !== subscribedChannel.id) return;
    closeDataPort();
    subscribedChannel = null;
    decoders = [];
    frameCount = 0;
    ui.status.textContent = "source closed";
    setNotice("The IQ Bus source stopped. Waiting for another channel.");
    updateSourceUI();
    requestChannels();
    return;
  }
  if (data.type === "forge:iqbus:error") {
    showError(data.message || "IQ Bus request failed");
    ui.decoderState.textContent = "error";
    return;
  }
}

function init() {
  ui.refresh.addEventListener("click", requestChannels);
  ui.toggle.addEventListener("click", () => {
    if (subscribedChannel) unsubscribe();
    else subscribe();
  });
  ui.channel.addEventListener("change", updateSourceUI);
  ui.baud.addEventListener("change", () => {
    if (subscribedChannel) buildDecoders();
  });
  ui.polarity.addEventListener("change", () => {
    if (subscribedChannel) buildDecoders();
  });
  ui.addressFilter.addEventListener("input", () => {
    ui.messages.replaceChildren();
    messageRows = 0;
    ui.messageCount.textContent = "0";
    ui.empty.hidden = false;
    recentRows.clear();
    clearPending();
  });
  ui.clear.addEventListener("click", () => {
    ui.messages.replaceChildren();
    messageRows = 0;
    ui.messageCount.textContent = "0";
    ui.empty.hidden = false;
    recentRows.clear();
    clearPending();
  });
  window.addEventListener("message", (event) => {
    const data = event.data ?? {};
    if (data.type === "forge:init") {
      eventLogWrite = Boolean(data.features?.eventLogWrite);
      if (bridgePort) eventLog.attach(bridgePort, eventLogWrite);
      return;
    }
    if (data.type === "forge:port") {
      bridgePort = event.ports[0];
      bridgePort.onmessage = handleBridge;
      eventLog.attach(bridgePort, eventLogWrite);
      ui.refresh.disabled = false;
      requestChannels();
    }
  });
  window.addEventListener("pagehide", () => {
    if (subscribedChannel) unsubscribe();
    closeDataPort();
    bridgePort?.close();
  });
  updateSourceUI();
  window.parent.postMessage({ type: "forge:ready" }, "*");
}

try {
  init();
} catch (error) {
  showError(error instanceof Error ? error.message : String(error));
}
