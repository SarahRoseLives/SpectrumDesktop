export function toTouchstone(points, info = {}) {
  const lines = [
    "! Spectrum VNA one-port export",
    `! ${info.board ?? "NanoVNA"} ${info.version ?? ""}`.trim(),
    `! ${new Date().toISOString()}`,
    "# HZ S RI R 50",
  ];
  for (const point of points) {
    const value = point.gamma ?? point.raw;
    lines.push(
      `${point.frequencyHz} ${value.re.toExponential(9)} ${value.im.toExponential(9)}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

export function fromTouchstone(text) {
  const lines = text.split(/\r?\n/);
  let format = "RI";
  let unit = "HZ";
  let z0 = 50;
  const points = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("!")) continue;
    if (line.startsWith("#")) {
      const tokens = line.slice(1).trim().toUpperCase().split(/\s+/);
      unit = tokens[0] === "MHZ" ? "MHZ" : tokens[0] === "KHZ" ? "KHZ" : "HZ";
      format = tokens.includes("MA")
        ? "MA"
        : tokens.includes("DB")
          ? "DB"
          : "RI";
      const rIndex = tokens.indexOf("R");
      if (rIndex >= 0) z0 = Number(tokens[rIndex + 1]) || 50;
      continue;
    }
    const parts = line.split(/\s+/).map(Number);
    if (parts.length < 3 || parts.some((value) => !Number.isFinite(value)))
      continue;
    const scale = unit === "MHZ" ? 1e6 : unit === "KHZ" ? 1e3 : 1;
    let re = parts[1];
    let im = parts[2];
    if (format === "MA") {
      const mag = parts[1];
      const angle = (parts[2] * Math.PI) / 180;
      re = mag * Math.cos(angle);
      im = mag * Math.sin(angle);
    } else if (format === "DB") {
      const mag = 10 ** (parts[1] / 20);
      const angle = (parts[2] * Math.PI) / 180;
      re = mag * Math.cos(angle);
      im = mag * Math.sin(angle);
    }
    points.push({ frequencyHz: parts[0] * scale, raw: { re, im } });
  }
  return { points, z0, format, unit };
}
