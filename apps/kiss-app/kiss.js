const FEND = 192;
const FESC = 219;
const TFEND = 220;
const TFESC = 221;
const KISS_TYPES = [
  "data",
  "txdelay",
  "p",
  "slottime",
  "txtail",
  "fullduplex",
  "sethardware",
  "unknown"
];
function kissTypeName(command) {
  return KISS_TYPES[command & 15] ?? `type-${command & 15}`;
}
function encodeKissFrame(command, data) {
  const escaped = [];
  const push = (byte) => {
    if (byte === FEND) escaped.push(FESC, TFEND);
    else if (byte === FESC) escaped.push(FESC, TFESC);
    else escaped.push(byte);
  };
  push(command & 255);
  for (const byte of data) push(byte);
  return Uint8Array.from([FEND, ...escaped, FEND]);
}
class KissDecoder {
  buffer = [];
  escaping = false;
  onFrame;
  constructor(onFrame) {
    this.onFrame = onFrame;
  }
  push(bytes) {
    for (const byte of bytes) {
      if (byte === FEND) {
        if (this.buffer.length > 0) {
          const command = this.buffer[0];
          this.onFrame({
            port: command >> 4 & 15,
            command: command & 15,
            data: Uint8Array.from(this.buffer.slice(1))
          });
        }
        this.buffer = [];
        this.escaping = false;
        continue;
      }
      if (this.escaping) {
        if (byte === TFEND) this.buffer.push(FEND);
        else if (byte === TFESC) this.buffer.push(FESC);
        else this.buffer.push(byte);
        this.escaping = false;
        continue;
      }
      if (byte === FESC) {
        this.escaping = true;
        continue;
      }
      this.buffer.push(byte);
    }
  }
}
function parseAddress(value) {
  const match = value.trim().toUpperCase().match(/^([A-Z0-9]{1,6})(?:-(\d{1,2}))?$/);
  if (!match) throw new Error(`invalid AX.25 callsign: ${value}`);
  const ssid = match[2] === void 0 ? 0 : Number(match[2]);
  if (ssid < 0 || ssid > 15) throw new Error(`invalid AX.25 SSID: ${value}`);
  return { call: match[1], ssid };
}
function addressBytes(address, last) {
  const call = address.call.toUpperCase().padEnd(6, " ").slice(0, 6);
  const bytes = new Uint8Array(7);
  for (let index = 0; index < 6; index += 1) bytes[index] = call.charCodeAt(index) << 1;
  bytes[6] = 96 | (address.ssid & 15) << 1 | (address.repeated ? 128 : 0) | (last ? 1 : 0);
  return bytes;
}
function readAddress(data, offset) {
  if (offset + 7 > data.length) throw new Error("truncated AX.25 address");
  let call = "";
  for (let index = 0; index < 6; index += 1) call += String.fromCharCode(data[offset + index] >> 1);
  const ssidByte = data[offset + 6];
  return {
    address: {
      call: call.trim(),
      ssid: ssidByte >> 1 & 15,
      repeated: (ssidByte & 128) !== 0
    },
    last: (ssidByte & 1) !== 0
  };
}
function formatAddress(address) {
  return address.ssid > 0 ? `${address.call}-${address.ssid}` : address.call;
}
function encodeAx25UiFrame(input) {
  const destination = parseAddress(input.destination);
  const source = parseAddress(input.source);
  const path = (input.path ?? []).filter(Boolean).map(parseAddress);
  const addresses = [];
  addresses.push(addressBytes(destination, false));
  addresses.push(addressBytes(source, path.length === 0));
  path.forEach(
    (address, index) => addresses.push(addressBytes(address, index === path.length - 1))
  );
  const info = typeof input.info === "string" ? new TextEncoder().encode(input.info) : input.info;
  const frame = new Uint8Array(addresses.length * 7 + 2 + info.length);
  let offset = 0;
  for (const address of addresses) {
    frame.set(address, offset);
    offset += address.length;
  }
  frame[offset++] = 3;
  frame[offset++] = 240;
  frame.set(info, offset);
  return frame;
}
function parseAx25(data) {
  if (data.length < 16) return null;
  const addresses = [];
  let offset = 0;
  let last = false;
  while (!last && offset + 7 <= data.length && addresses.length < 10) {
    const parsed = readAddress(data, offset);
    addresses.push(parsed.address);
    last = parsed.last;
    offset += 7;
  }
  if (addresses.length < 2 || offset >= data.length) return null;
  const control = data[offset];
  offset += 1;
  let pid;
  if (control === 3 && offset < data.length) {
    pid = data[offset];
    offset += 1;
  }
  return {
    destination: addresses[0],
    source: addresses[1],
    path: addresses.slice(2),
    control,
    pid,
    info: data.slice(offset)
  };
}
function formatAx25Path(frame) {
  return frame.path.map((address) => `${formatAddress(address)}${address.repeated ? "*" : ""}`).join(",");
}
function decodeAx25Info(frame) {
  const text = new TextDecoder().decode(frame.info);
  return [...text].map((character) => {
    const code = character.charCodeAt(0);
    return code < 32 && code !== 9 && code !== 10 && code !== 13 ? "\xB7" : character;
  }).join("");
}
function toHex(data, max = 64) {
  const view = data.subarray(0, max);
  return [...view].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
export {
  FEND,
  FESC,
  KissDecoder,
  TFEND,
  TFESC,
  decodeAx25Info,
  encodeAx25UiFrame,
  encodeKissFrame,
  formatAddress,
  formatAx25Path,
  kissTypeName,
  parseAddress,
  parseAx25,
  toHex
};
