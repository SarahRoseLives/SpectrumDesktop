const PROMPT = "ch> ";
const EPOCH = { re: 1, im: 0 };

const add = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
const sub = (a, b) => ({ re: a.re - b.re, im: a.im - b.im });
const mul = (a, b) => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re,
});
const div = (a, b) => {
  const scale = b.re * b.re + b.im * b.im;
  if (scale < 1e-18) return { re: 0, im: 0 };
  return {
    re: (a.re * b.re + a.im * b.im) / scale,
    im: (a.im * b.re - a.re * b.im) / scale,
  };
};
const magnitude = (a) => Math.hypot(a.re, a.im);

export class VnaError extends Error {
  constructor(message) {
    super(message);
    this.name = "VnaError";
  }
}

export class NanoVnaSession {
  constructor(write) {
    this.write = write;
    this.decoder = new TextDecoder();
    this.buffer = "";
    this.pending = null;
    this.chain = Promise.resolve();
    this.closed = false;
  }

  push(bytes) {
    if (this.closed) return;
    this.buffer += this.decoder.decode(bytes, { stream: true });
    this.drain();
  }

  drain() {
    const pending = this.pending;
    if (!pending) return;
    const index = this.buffer.indexOf(PROMPT);
    if (index < 0) return;
    const response = this.buffer.slice(0, index);
    this.buffer = this.buffer.slice(index + PROMPT.length);
    this.pending = null;
    clearTimeout(pending.timer);
    pending.resolve(response);
  }

  command(text, timeout = 8000) {
    if (this.closed)
      return Promise.reject(new VnaError("serial device is closed"));
    const run = async () => {
      if (this.pending)
        throw new VnaError("another VNA command is still running");
      const response = new Promise((resolve, reject) => {
        const pending = { resolve, reject, timer: 0 };
        pending.timer = setTimeout(() => {
          if (this.pending === pending) this.pending = null;
          reject(new VnaError(`timed out waiting for "${text.split(" ")[0]}"`));
        }, timeout);
        this.pending = pending;
      });
      try {
        await this.write(new TextEncoder().encode(`${text}\r`));
      } catch (error) {
        if (this.pending) {
          clearTimeout(this.pending.timer);
          this.pending = null;
        }
        throw error;
      }
      return response;
    };
    const result = this.chain.then(run, run);
    this.chain = result.catch(() => undefined);
    return result;
  }

  close() {
    this.closed = true;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new VnaError("serial device disconnected"));
      this.pending = null;
    }
  }

  async info() {
    const text = await this.command("info");
    return parseInfo(text);
  }

  async disableCalibration() {
    await this.command("cal off");
  }

  async scan(startHz, stopHz, points) {
    const text = await this.command(
      `scan ${startHz} ${stopHz} ${points} 3`,
      12000,
    );
    const parsed = parseScan(text, points);
    if (!parsed.length) throw new VnaError("the VNA returned no sweep points");
    return parsed;
  }
}

export function parseInfo(text) {
  const board = text.match(/^Board:\s*(.+)$/im)?.[1]?.trim() ?? "NanoVNA";
  const version = text.match(/^Version:\s*(.+)$/im)?.[1]?.trim() ?? "unknown";
  const points = Number(text.match(/\[p:(\d+)/i)?.[1] ?? 101);
  const h4 = /H4/i.test(board);
  const v2 = /V2|Plus4|S-A-A-2/i.test(board);
  const maxHz = v2 ? 4_000_000_000 : h4 ? 1_500_000_000 : 900_000_000;
  return {
    board,
    version,
    points: Number.isFinite(points) && points > 0 ? points : 101,
    minHz: 50_000,
    maxHz,
    protocol: v2 ? "v2" : "h",
  };
}

export function parseScan(text, points) {
  const parsed = [];
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 3) continue;
    const frequencyHz = Number(parts[0]);
    const re = Number(parts[1]);
    const im = Number(parts[2]);
    if (
      !Number.isFinite(frequencyHz) ||
      !Number.isFinite(re) ||
      !Number.isFinite(im)
    )
      continue;
    if (frequencyHz < 1_000) continue;
    parsed.push({ frequencyHz, raw: { re, im } });
    if (parsed.length >= points) break;
  }
  return parsed;
}

export function buildCalibration(open, short, load) {
  if (
    open.length !== short.length ||
    open.length !== load.length ||
    open.length === 0
  ) {
    throw new VnaError("calibration standards must cover the same sweep");
  }
  const terms = [];
  for (let index = 0; index < open.length; index += 1) {
    const openPoint = open[index].raw;
    const shortPoint = short[index].raw;
    const loadPoint = load[index].raw;
    const a = sub(openPoint, loadPoint);
    const b = sub(shortPoint, loadPoint);
    const denominator = sub(a, b);
    if (magnitude(denominator) < 1e-9) {
      throw new VnaError("open and short responses are too close to calibrate");
    }
    const e11 = div(add(a, b), denominator);
    const e10e01 = mul(a, sub(EPOCH, e11));
    terms.push({ e00: loadPoint, e11, e10e01 });
  }
  return terms;
}

export function correctGamma(raw, term) {
  const reflected = sub(raw, term.e00);
  return div(reflected, add(term.e10e01, mul(term.e11, reflected)));
}

export function analyzeSweep(points, calibration) {
  return points.map((point, index) => {
    const gamma = calibration?.[index]
      ? correctGamma(point.raw, calibration[index])
      : point.raw;
    const mag = magnitude(gamma);
    const swr = mag >= 1 ? 999 : (1 + mag) / (1 - mag);
    const returnLoss = mag < 1e-12 ? 999 : -20 * Math.log10(mag);
    const denominator = sub(EPOCH, gamma);
    const z =
      magnitude(denominator) < 1e-12
        ? { re: 0, im: 0 }
        : mul({ re: 50, im: 0 }, div(add(EPOCH, gamma), denominator));
    return {
      frequencyHz: point.frequencyHz,
      raw: point.raw,
      gamma,
      mag,
      swr,
      returnLoss,
      z,
      phaseDeg: (Math.atan2(gamma.im, gamma.re) * 180) / Math.PI,
    };
  });
}

export function calibrationMatches(calibration, startHz, stopHz, points) {
  return Boolean(
    calibration &&
    calibration.startHz === startHz &&
    calibration.stopHz === stopHz &&
    calibration.points === points,
  );
}

export function summarize(points) {
  if (!points.length) return null;
  let minIndex = 0;
  for (let index = 1; index < points.length; index += 1) {
    if (points[index].swr < points[minIndex].swr) minIndex = index;
  }
  const min = points[minIndex];
  let first = minIndex;
  let last = minIndex;
  while (first > 0 && points[first - 1].swr <= 2) first -= 1;
  while (last < points.length - 1 && points[last + 1].swr <= 2) last += 1;
  const hasBandwidth = first !== minIndex || last !== minIndex;
  const bandwidthHz = hasBandwidth
    ? points[last].frequencyHz - points[first].frequencyHz
    : 0;
  return {
    min,
    minIndex,
    first,
    last,
    bandwidthHz,
    atRangeEdge: minIndex === 0 || minIndex === points.length - 1,
  };
}

export function formatHz(hz) {
  if (!Number.isFinite(hz)) return "—";
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(3)} GHz`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(3)} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(1)} kHz`;
  return `${Math.round(hz)} Hz`;
}

export function formatImpedance(z) {
  const sign = z.im >= 0 ? "+" : "−";
  return `${z.re.toFixed(1)} ${sign} j${Math.abs(z.im).toFixed(1)} Ω`;
}
