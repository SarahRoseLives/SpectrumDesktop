export const POCSAG_SYNC = 0x7cd215d8;
export const POCSAG_IDLE = 0x7a89c197;
export const POCSAG_BAUDS = [512, 1200, 2400];

const NUMERIC = "0123456789*U -)(";

function wrapPhase(value) {
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

function printableScore(text) {
  if (!text) return -100;
  let score = 0;
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code >= 32 && code <= 126) score += 1;
    else score -= 4;
  }
  return score / text.length;
}

function bitsToAlpha(bits, lsbFirst) {
  let text = "";
  for (let i = 0; i + 7 <= bits.length; i += 7) {
    let value = 0;
    if (lsbFirst) {
      for (let bit = 0; bit < 7; bit += 1) value |= bits[i + bit] << bit;
    } else {
      for (let bit = 0; bit < 7; bit += 1) value = (value << 1) | bits[i + bit];
    }
    text += String.fromCharCode(value & 0x7f);
  }
  return text.replace(/[^\x20-\x7e]/g, "").trim();
}

function bitsToNumeric(bits) {
  let text = "";
  for (let i = 0; i + 4 <= bits.length; i += 4) {
    let value = 0;
    for (let bit = 0; bit < 4; bit += 1) value = (value << 1) | bits[i + bit];
    text += NUMERIC[value] ?? "";
  }
  return text.trim();
}

function decodePayload(bits) {
  const numeric = bitsToNumeric(bits);
  const alphaCandidates = [bitsToAlpha(bits, true), bitsToAlpha(bits, false)];
  const alpha =
    alphaCandidates.sort((a, b) => printableScore(b) - printableScore(a))[0] ??
    "";
  const numericLooksValid =
    numeric.length > 0 && /^[0-9*U ()-]+$/.test(numeric);
  const alphaLooksValid = alpha.length > 0 && printableScore(alpha) >= 0.78;
  const alphaLetters = (alpha.match(/[A-Za-z]/g) ?? []).length;
  const numericPlain = /^[0-9 ]+$/.test(numeric);
  if (numericPlain && numeric.length >= alpha.length)
    return { kind: "numeric", text: numeric };
  if (alphaLooksValid && alphaLetters >= 2)
    return { kind: "alpha", text: alpha };
  if (numericLooksValid) return { kind: "numeric", text: numeric };
  if (alphaLooksValid) return { kind: "alpha", text: alpha };
  return { kind: "alpha", text: alpha || numeric };
}

const POCSAG_POLY = 0x769;

function parity32(value) {
  let parity = 0;
  let v = value >>> 0;
  while (v) {
    parity ^= v & 1;
    v >>>= 1;
  }
  return parity;
}

function validCodeword(codeword) {
  if (parity32(codeword) !== 0) return false;
  let remainder = (codeword >>> 1) >>> 0;
  for (let bit = 30; bit >= 10; bit -= 1) {
    if ((remainder >>> bit) & 1) remainder ^= POCSAG_POLY << (bit - 10);
  }
  return (remainder & 0x3ff) === 0;
}

function bitCount(value) {
  let count = 0;
  let v = value >>> 0;
  while (v) {
    v &= v - 1;
    count += 1;
  }
  return count;
}

function correctCodeword(codeword) {
  if (validCodeword(codeword)) return codeword;
  const bits = [];
  for (let bit = 0; bit < 32; bit += 1) bits.push(bit);
  for (const bit of bits) {
    const candidate = (codeword ^ (1 << bit)) >>> 0;
    if (validCodeword(candidate)) return candidate;
  }
  for (let first = 0; first < bits.length; first += 1) {
    for (let second = first + 1; second < bits.length; second += 1) {
      const candidate =
        (codeword ^ (1 << bits[first]) ^ (1 << bits[second])) >>> 0;
      if (validCodeword(candidate)) return candidate;
    }
  }
  return null;
}

class BitStream {
  constructor(sampleRate, baud, offset, invert, onMessage) {
    this.spb = sampleRate / baud;
    this.acc = offset;
    this.sum = 0;
    this.invert = invert;
    this.onMessage = onMessage;
    this.scanning = true;
    this.shift = 0;
    this.codeword = 0;
    this.bitCount = 0;
    this.codewordIndex = 0;
    this.active = null;
  }

  push(value) {
    this.acc += 1;
    this.sum += value;
    if (this.acc < this.spb) return;
    this.acc -= this.spb;
    const bit = this.sum > 0 !== this.invert ? 1 : 0;
    this.sum = 0;
    this.feed(bit);
  }

  feed(bit) {
    if (this.scanning) {
      this.shift = ((this.shift << 1) | bit) >>> 0;
      if (this.shift === POCSAG_SYNC) {
        this.scanning = false;
        this.codeword = 0;
        this.bitCount = 0;
        this.codewordIndex = 0;
      }
      return;
    }
    this.codeword = ((this.codeword << 1) | bit) >>> 0;
    this.bitCount += 1;
    if (this.bitCount < 32) return;
    const codeword = this.codeword;
    this.codeword = 0;
    this.bitCount = 0;
    this.process(codeword, this.codewordIndex);
    this.codewordIndex += 1;
    if (this.codewordIndex >= 16) {
      this.scanning = true;
      this.shift = 0;
    }
  }

  process(codeword, index) {
    const corrected = correctCodeword(codeword);
    if (corrected === null) return;
    codeword = corrected;
    if (codeword === POCSAG_IDLE || codeword === POCSAG_SYNC) {
      this.flush();
      this.active = null;
      return;
    }
    if ((codeword & 0x80000000) !== 0) {
      if (!this.active) {
        this.active = { address: null, functionBits: null, bits: [] };
      }
      const data = (codeword >>> 11) & 0xfffff;
      for (let bit = 19; bit >= 0; bit -= 1)
        this.active.bits.push((data >>> bit) & 1);
      return;
    }
    this.flush();
    const addressBits = (codeword >>> 13) & 0x3ffff;
    const frame = Math.floor(index / 2);
    this.active = {
      address: addressBits * 8 + frame,
      functionBits: (codeword >>> 11) & 3,
      bits: [],
    };
  }

  flush() {
    if (!this.active || this.active.bits.length === 0) return;
    const active = this.active;
    this.active = null;
    const payload = decodePayload(active.bits);
    if (active.address === null) {
      const text = payload.text;
      const letters = (text.match(/[A-Za-z]/g) ?? []).length;
      const symbols = (text.match(/[^A-Za-z0-9 ]/g) ?? []).length;
      const digits = (text.match(/[0-9]/g) ?? []).length;
      if (letters < 3 && digits < 4) return;
      if (symbols > 2) return;
    }
    this.onMessage({
      address: active.address ?? "unknown",
      functionBits: active.functionBits ?? "unknown",
      kind: payload.kind,
      text: payload.text,
      rawBits: active.bits.length,
    });
  }
}

export class PocsagDecoder {
  constructor({ sampleRate, baud, invert = false, onMessage }) {
    this.sampleRate = Number(sampleRate);
    this.baud = Number(baud);
    this.invert = invert;
    this.onMessage = onMessage;
    this.readers = [];
    this.lastPhase = 0;
    this.phaseReady = false;
    this.dc = 0;
    this.dcReady = false;
    this.reset();
  }

  reset() {
    const phases = Math.max(4, Math.ceil(this.sampleRate / this.baud));
    this.readers = Array.from(
      { length: phases },
      (_, index) =>
        new BitStream(
          this.sampleRate,
          this.baud,
          index,
          this.invert,
          this.onMessage,
        ),
    );
    this.phaseReady = false;
    this.dcReady = false;
  }

  push(buffer) {
    const samples = new Int16Array(buffer);
    for (let index = 0; index + 1 < samples.length; index += 2) {
      const i = samples[index];
      const q = samples[index + 1];
      const magnitude = i * i + q * q;
      const phase = Math.atan2(q, i);
      let frequency = 0;
      if (this.phaseReady && magnitude > 4096) {
        frequency =
          wrapPhase(phase - this.lastPhase) * (this.sampleRate / (Math.PI * 2));
      }
      this.lastPhase = phase;
      this.phaseReady = true;
      if (!this.dcReady) {
        this.dc = frequency;
        this.dcReady = true;
      } else {
        this.dc += (frequency - this.dc) * 0.002;
      }
      const value = frequency - this.dc;
      for (const reader of this.readers) reader.push(value);
    }
  }

  flush() {
    for (const reader of this.readers) reader.flush();
  }
}
