import createSiteSimModule from "./sitesim_core.mjs";

let module = null;
let initPromise = null;
let bufferPtr = 0;
let bufferCapacity = 0;
let rate = 3840000;
let running = false;
let timer = 0;
let lastFrame = -1;
let lastMessage = "";

function post(type, payload = {}, transfer = []) {
  self.postMessage({ type, ...payload }, transfer);
}

async function ensureModule() {
  if (!initPromise) {
    initPromise = createSiteSimModule().then((instance) => {
      module = instance;
      post("ready");
      return instance;
    });
  }
  return initPromise;
}

function ensureBuffer(complexSamples) {
  const bytes = complexSamples * 4;
  if (bytes <= bufferCapacity) return;
  if (bufferPtr) module._free(bufferPtr);
  bufferPtr = module._malloc(bytes);
  bufferCapacity = bytes;
}

function pullBlock() {
  if (!running || !module) return;
  const complex = Math.max(1024, Math.round(rate * 0.02));
  ensureBuffer(complex);
  const count = module._sitesim_pull(bufferPtr, complex);
  if (count > 0) {
    const data = new Int16Array(module.HEAP16.buffer, bufferPtr, count * 2).slice();
    post("iq", { data: data.buffer }, [data.buffer]);
  }
  const frames = Number(module._sitesim_frame_count());
  const message = module.UTF8ToString(module._sitesim_last_message());
  if (frames !== lastFrame || message !== lastMessage) {
    lastFrame = frames;
    lastMessage = message;
    post("state", { frames, message });
  }
}

async function handle(message) {
  if (message.type === "configure") {
    await ensureModule();
    if (running) stop();
    rate = Math.max(1000, Number(message.config.sampleRateHz) || 3840000);
    const ok = module._sitesim_configure(
      Number(message.config.nac) || 0x293,
      Number(message.config.wacn) || 0xBEEF0,
      Number(message.config.sysid) || 0x123,
      Number(message.config.rfssid) || 1,
      Number(message.config.siteid) || 1,
      Number(message.config.ccHz) || 438800000,
      Number(message.config.vcHz) || 438300000,
      Number(message.config.offsetMHz) || 0,
      Number(message.config.deviationHz) || 1800,
      rate,
      message.config.minimal ? 1 : 0
    );
    if (!ok) {
      post("error", { message: "SiteSim core rejected the sample rate" });
      return;
    }
    ensureBuffer(Math.max(1024, Math.round(rate * 0.02)));
    post("configured");
    return;
  }
  if (message.type === "start") {
    await ensureModule();
    if (running) return;
    module._sitesim_start();
    running = true;
    lastFrame = -1;
    lastMessage = "";
    pullBlock();
    timer = self.setInterval(pullBlock, 20);
    post("started");
    return;
  }
  if (message.type === "stop") {
    stop();
    return;
  }
}

function stop() {
  running = false;
  if (timer) self.clearInterval(timer);
  timer = 0;
  if (module) module._sitesim_stop();
  post("stopped");
}

self.onmessage = (event) => {
  void handle(event.data ?? {});
};
void ensureModule();
