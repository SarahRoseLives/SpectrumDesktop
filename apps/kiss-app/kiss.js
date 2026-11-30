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
function addressControlType(control) {
  if ((control & 1) === 0) return "I";
  if ((control & 3) === 1) {
    if ((control & 15) === 1) return "RR";
    if ((control & 15) === 5) return "RNR";
    if ((control & 15) === 9) return "REJ";
    return "S";
  }
  if ((control & 3) === 3) {
    const base = control & 0xef;
    if (base === 0x2f) return "SABM";
    if (base === 0x6f) return "SABME";
    if (base === 0x43) return "DISC";
    if (base === 0x63) return "UA";
    if (base === 0x0f) return "DM";
    if (base === 0x03) return "UI";
    if (base === 0x87) return "FRMR";
    return "U";
  }
  return "unknown";
}
function encodeAx25Frame(input) {
  const destination = parseAddress(input.destination);
  const source = parseAddress(input.source);
  const path = (input.path ?? []).filter(Boolean).map(parseAddress);
  const addresses = [];
  addresses.push(addressBytes(destination, false));
  addresses.push(addressBytes(source, path.length === 0));
  path.forEach(
    (address, index) => addresses.push(addressBytes(address, index === path.length - 1))
  );
  const control = input.control ?? 3;
  const hasPid = (control & 1) === 0 || (control & 0xef) === 3;
  const info = input.info == null
    ? new Uint8Array(0)
    : typeof input.info === "string"
      ? new TextEncoder().encode(input.info)
      : input.info;
  const frame = new Uint8Array(addresses.length * 7 + (hasPid ? 2 : 1) + info.length);
  let offset = 0;
  for (const address of addresses) {
    frame.set(address, offset);
    offset += address.length;
  }
  frame[offset++] = control;
  if (hasPid) frame[offset++] = input.pid ?? 0xf0;
  frame.set(info, offset);
  return frame;
}
function encodeIFrameControl(ns, nr, poll = false) {
  return ((ns & 7) << 1) | ((nr & 7) << 5) | (poll ? 0x10 : 0);
}
function encodeSFrameControl(type, nr, poll = false) {
  const base = type === "RR" ? 1 : type === "RNR" ? 5 : type === "REJ" ? 9 : 0;
  if (!base) throw new Error(`unknown AX.25 supervisory frame: ${type}`);
  return base | ((nr & 7) << 5) | (poll ? 0x10 : 0);
}
function encodeUFrameControl(type, poll = false) {
  const base = {
    SABM: 0x2f,
    SABME: 0x6f,
    DISC: 0x43,
    UA: 0x63,
    DM: 0x0f,
    FRMR: 0x87,
    UI: 0x03
  }[type];
  if (base === undefined) throw new Error(`unknown AX.25 U frame: ${type}`);
  return base | (poll ? 0x10 : 0);
}
function encodeAx25UiFrame(input) {
  return encodeAx25Frame({ ...input, control: 3, pid: 0xf0 });
}
function parseAx25(data) {
  if (data.length < 15) return null;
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
  if (((control & 1) === 0 || (control & 0xef) === 3) && offset < data.length) {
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
  addressControlType,
  decodeAx25Info,
  encodeAx25Frame,
  encodeAx25UiFrame,
  encodeIFrameControl,
  encodeKissFrame,
  encodeSFrameControl,
  encodeUFrameControl,
  formatAddress,
  formatAx25Path,
  kissTypeName,
  parseAddress,
  parseAx25,
  toHex
};
