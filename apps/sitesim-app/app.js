const $ = (id) => document.getElementById(id);
const ui = {
  status: $("status"),
  rate: $("rate"),
  nac: $("nac"),
  wacn: $("wacn"),
  sysid: $("sysid"),
  rfss: $("rfss"),
  cc: $("cc-freq"),
  vc: $("vc-freq"),
  offset: $("offset"),
  deviation: $("deviation"),
  attenuation: $("attenuation"),
  minimal: $("minimal"),
  arm: $("arm"),
  armState: $("arm-state"),
  start: $("start"),
  stop: $("stop"),
  notice: $("notice"),
  frameState: $("frame-state"),
  log: $("log"),
  empty: $("empty"),
  error: $("error"),
};

let bridgePort = null;
let worker = null;
let configured = false;
let txRunning = false;
let frames = 0;
const recent = [];
const STORAGE_KEY = "sitesim:config:v1";

function setStatus(value, tx = false) {
  ui.status.textContent = value;
  ui.status.classList.toggle("tx", tx);
}

function showError(message) {
  ui.error.hidden = false;
  ui.error.textContent = message;
  setStatus("error");
}

function clearError() {
  ui.error.hidden = true;
  ui.error.textContent = "";
}

function log(message) {
  const now = new Date();
  const item = { time: now.toLocaleTimeString(), message };
  recent.unshift(item);
  if (recent.length > 250) recent.pop();
  renderLog();
}

function renderLog() {
  ui.empty.hidden = recent.length > 0;
  ui.log.replaceChildren(
    ...recent.map((entry) => {
      const row = document.createElement("li");
      row.className = "entry";
      const time = document.createElement("time");
      time.textContent = entry.time;
      const message = document.createElement("span");
      message.className = "message";
      message.textContent = entry.message;
      row.append(time, message);
      return row;
    })
  );
}

function parseHex(value, fallback) {
  const text = String(value ?? "").trim();
  if (!text) return fallback;
  const number = Number.parseInt(text.replace(/^0x/i, ""), 16);
  return Number.isFinite(number) ? number : fallback;
}

function parseDecimal(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function siteConfig() {
  const cc = parseDecimal(ui.cc.value, 438.8) * 1e6;
  const vc = parseDecimal(ui.vc.value, 438.3) * 1e6;
  const rfssParts = String(ui.rfss.value).split("/").map((part) => part.trim());
  return {
    nac: parseHex(ui.nac.value, 0x293),
    wacn: parseHex(ui.wacn.value, 0xbeef0),
    sysid: parseHex(ui.sysid.value, 0x123),
    rfssid: parseDecimal(rfssParts[0], 1),
    siteid: parseDecimal(rfssParts[1], 1),
    ccHz: Math.round(cc),
    vcHz: Math.round(vc),
    offsetMHz: parseDecimal(ui.offset.value, 0),
    deviationHz: parseDecimal(ui.deviation.value, 1800),
    attenuationDb: parseDecimal(ui.attenuation.value, 40),
    minimal: ui.minimal.checked,
    sampleRateHz: 3840000,
  };
}

function validConfig(config) {
  const inBand = (hz) => (hz >= 144e6 && hz <= 148e6) || (hz >= 420e6 && hz <= 450e6);
  if (!inBand(config.ccHz)) return "Control channel must be in 144-148 MHz or 420-450 MHz.";
  if (!inBand(config.vcHz)) return "Voice channel must be in 144-148 MHz or 420-450 MHz.";
  if (config.ccHz === config.vcHz) return "Control and voice channels must differ.";
  if (config.deviationHz < 600 || config.deviationHz > 5000) return "Deviation must be 600-5000 Hz.";
  if (config.attenuationDb < 0 || config.attenuationDb > 89) return "Attenuation must be 0-89 dB.";
  return "";
}

function updateControls() {
  const armed = ui.arm.checked;
  ui.armState.textContent = armed ? "armed" : "disarmed";
  ui.start.disabled = !armed || txRunning || !bridgePort;
  ui.stop.disabled = !txRunning;
  ui.start.classList.toggle("tx", txRunning);
  ui.nac.disabled = txRunning;
  ui.wacn.disabled = txRunning;
  ui.sysid.disabled = txRunning;
  ui.rfss.disabled = txRunning;
  ui.cc.disabled = txRunning;
  ui.vc.disabled = txRunning;
  ui.offset.disabled = txRunning;
  ui.deviation.disabled = txRunning;
  ui.attenuation.disabled = txRunning;
  ui.minimal.disabled = txRunning;
  ui.arm.disabled = txRunning;
}

function saveConfig() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...siteConfig(), cc: ui.cc.value, vc: ui.vc.value, rfss: ui.rfss.value, nacText: ui.nac.value, wacnText: ui.wacn.value, sysidText: ui.sysid.value }));
  } catch {
    // Local persistence is optional.
  }
}

function loadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved) return;
    ui.cc.value = saved.cc ?? ui.cc.value;
    ui.vc.value = saved.vc ?? ui.vc.value;
    ui.offset.value = saved.offsetMHz ?? ui.offset.value;
    ui.deviation.value = saved.deviationHz ?? ui.deviation.value;
    ui.attenuation.value = saved.attenuationDb ?? ui.attenuation.value;
    ui.minimal.checked = saved.minimal === true;
    ui.nac.value = saved.nacText ?? ui.nac.value;
    ui.wacn.value = saved.wacnText ?? ui.wacn.value;
    ui.sysid.value = saved.sysidText ?? ui.sysid.value;
    ui.rfss.value = saved.rfssText ?? ui.rfss.value;
  } catch {
    // Keep defaults.
  }
}

function send(type, payload = {}, transfer = []) {
  if (!bridgePort) {
    showError("The shell bridge is not ready.");
    return;
  }
  bridgePort.postMessage({ type, ...payload }, transfer);
}

function start() {
  if (!bridgePort) {
    showError("The shell bridge is not ready.");
    return;
  }
  if (!ui.arm.checked) {
    showError("Arm the transmitter before starting the site.");
    return;
  }
  const config = siteConfig();
  const error = validConfig(config);
  if (error) {
    showError(error);
    return;
  }
  clearError();
  saveConfig();
  setStatus("requesting PlutoSDR+");
  ui.notice.textContent = "Requesting the PlutoSDR+ transmit lease from the shell.";
  send("forge:sdr:tx:start", {
    options: {
      kind: "pluto",
      frequencyHz: config.ccHz,
      sampleRateHz: config.sampleRateHz,
      attenuationDb: config.attenuationDb,
      bandwidthHz: 200000,
    },
  });
}

function stop() {
  if (worker) worker.postMessage({ type: "stop" });
  if (bridgePort) send("forge:sdr:tx:stop");
  txRunning = false;
  configured = false;
  setStatus("idle");
  ui.notice.textContent = "Site stopped.";
  updateControls();
}

function configureWorker() {
  const config = siteConfig();
  worker?.postMessage({ type: "configure", config });
}

function handleWorker(message) {
  if (message.type === "ready") {
    configured = false;
    return;
  }
  if (message.type === "configured") {
    configured = true;
    setStatus("starting control channel", true);
    worker?.postMessage({ type: "start" });
    return;
  }
  if (message.type === "started") {
    txRunning = true;
    setStatus("transmitting control channel", true);
    ui.notice.textContent = "Control channel is transmitting. Uplink RX is not implemented in this build.";
    log("Control channel started.");
    updateControls();
    return;
  }
  if (message.type === "iq" && message.data) {
    if (txRunning) send("forge:sdr:tx:write", { data: message.data }, [message.data]);
    return;
  }
  if (message.type === "state") {
    frames = Number(message.frames) || 0;
    ui.frameState.textContent = `${frames.toLocaleString()} frames`;
    return;
  }
  if (message.type === "stopped") {
    txRunning = false;
    configured = false;
    setStatus("idle");
    updateControls();
    return;
  }
  if (message.type === "error") {
    showError(message.message || "SiteSim worker failed.");
    stop();
  }
}

function handleShell(message) {
  if (message.type === "forge:sdr:tx:started") {
    ui.rate.textContent = `${((message.sampleRateHz ?? 3840000) / 1e6).toFixed(3)} MS/s`;
    log(`PlutoSDR+ TX started at ${(message.frequencyHz / 1e6).toFixed(6)} MHz.`);
    configureWorker();
    return;
  }
  if (message.type === "forge:sdr:tx:written") return;
  if (message.type === "forge:sdr:tx:stopped") {
    if (worker) worker.postMessage({ type: "stop" });
    txRunning = false;
    setStatus("idle");
    ui.notice.textContent = "PlutoSDR+ transmitter stopped.";
    updateControls();
    return;
  }
  if (message.type === "forge:sdr:error") {
    showError(message.message || "PlutoSDR+ transmit failed.");
    if (worker) worker.postMessage({ type: "stop" });
    txRunning = false;
    setStatus("error");
    updateControls();
  }
}

function init() {
  loadConfig();
  renderLog();
  for (const element of [ui.nac, ui.wacn, ui.sysid, ui.rfss, ui.cc, ui.vc, ui.offset, ui.deviation, ui.attenuation, ui.minimal]) {
    element.addEventListener("change", saveConfig);
  }
  ui.arm.addEventListener("change", () => {
    clearError();
    updateControls();
  });
  ui.start.addEventListener("click", start);
  ui.stop.addEventListener("click", stop);
  worker = new Worker("./worker.js", { type: "module" });
  worker.onmessage = (event) => handleWorker(event.data ?? {});
  worker.onerror = (event) => showError(event.message || "SiteSim worker failed.");
  window.addEventListener("message", (event) => {
    const data = event.data ?? {};
    if (data.type === "forge:port") {
      bridgePort = event.ports[0];
      bridgePort.onmessage = (shellEvent) => handleShell(shellEvent.data ?? {});
      updateControls();
    } else if (data.type === "forge:sdr:error") {
      handleShell(data);
    }
  });
  window.addEventListener("pagehide", () => {
    if (worker) worker.postMessage({ type: "stop" });
    if (bridgePort) bridgePort.postMessage({ type: "forge:sdr:tx:stop" });
    bridgePort?.close();
  });
  updateControls();
  window.parent.postMessage({ type: "forge:ready" }, "*");
}

try {
  init();
} catch (error) {
  showError(error instanceof Error ? error.message : String(error));
}
