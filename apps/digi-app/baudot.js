export const LTRS = 31;
export const FIGS = 27;
export const SPACE = 4;
export const CR = 8;
export const LF = 2;

export const LETTER_CODES = {
	A: 3,
	B: 25,
	C: 14,
	D: 9,
	E: 1,
	F: 13,
	G: 26,
	H: 20,
	I: 6,
	J: 11,
	K: 15,
	L: 18,
	M: 28,
	N: 12,
	O: 24,
	P: 22,
	Q: 23,
	R: 10,
	S: 5,
	T: 16,
	U: 7,
	V: 30,
	W: 19,
	X: 29,
	Y: 21,
	Z: 17,
	" ": SPACE,
	"\r": CR,
	"\n": LF
};

export const FIGURE_CODES = {
	"1": 23,
	"2": 19,
	"3": 1,
	"4": 10,
	"5": 16,
	"6": 21,
	"7": 7,
	"8": 6,
	"9": 24,
	"0": 22,
	"-": 3,
	"?": 25,
	":": 14,
	"$": 9,
	"!": 13,
	"&": 26,
	"#": 20,
	"'": 5,
	"(": 15,
	")": 18,
	".": 28,
	",": 12,
	"/": 29,
	";": 30,
	'"': 17,
	" ": SPACE,
	"\r": CR,
	"\n": LF
};

const LETTER_BY_CODE = new Array(32).fill("");
const FIGURE_BY_CODE = new Array(32).fill("");
for (const [letter, code] of Object.entries(LETTER_CODES)) {
	if (letter.length === 1) LETTER_BY_CODE[code] = letter;
}
for (const [figure, code] of Object.entries(FIGURE_CODES)) {
	if (figure.length === 1) FIGURE_BY_CODE[code] = figure;
}

const SHIFT_FREE = new Set([SPACE, CR, LF]);

export function encodeBaudot(text) {
	const codes = [];
	let shift = "L";
	for (const raw of String(text).toUpperCase().replace(/\r\n?/g, "\n")) {
		if (raw === "\n") {
			codes.push(CR, LF);
			continue;
		}
		if (raw === "\t") {
			codes.push(SPACE, SPACE, SPACE, SPACE);
			continue;
		}
		if (SHIFT_FREE.has(LETTER_CODES[raw])) {
			codes.push(LETTER_CODES[raw]);
			continue;
		}
		if (LETTER_CODES[raw] !== undefined) {
			if (shift !== "L") codes.push(LTRS);
			shift = "L";
			codes.push(LETTER_CODES[raw]);
			continue;
		}
		const figure = FIGURE_CODES[raw] !== undefined ? raw : "?";
		if (shift !== "F") codes.push(FIGS);
		shift = "F";
		codes.push(FIGURE_CODES[figure]);
	}
	return codes;
}

export function decodeBaudotCode(code, shift = "L") {
	if (code === LTRS) return { text: "", shift: "L" };
	if (code === FIGS) return { text: "", shift: "F" };
	if (code === 0) return { text: "", shift };
	if (code === SPACE) return { text: " ", shift };
	if (code === CR) return { text: "\r", shift };
	if (code === LF) return { text: "\n", shift };
	const text = (shift === "F" ? FIGURE_BY_CODE : LETTER_BY_CODE)[code] || "";
	return { text, shift };
}

export function decodeBaudotCodes(codes, initialShift = "L") {
	let shift = initialShift;
	let text = "";
	for (const code of codes) {
		const result = decodeBaudotCode(code, shift);
		shift = result.shift;
		text += result.text;
	}
	return { text, shift };
}

export function codeLabel(code) {
	const letters = LETTER_BY_CODE[code] || "·";
	const figures = FIGURE_BY_CODE[code] || "·";
	return `${code.toString().padStart(2, "0")} ${letters}/${figures}`;
}
