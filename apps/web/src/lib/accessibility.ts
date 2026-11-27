const UI_SCALE_STORAGE_KEY = 'forge.ui-scale';
const MIN_UI_SCALE = 75;
const MAX_UI_SCALE = 200;
const DEFAULT_UI_SCALE = 100;

export const UI_SCALE_OPTIONS = [90, 100, 110, 125, 150] as const;

export function normalizeUiScale(value: number): number {
	const numeric = Math.round(Number(value));
	if (!Number.isFinite(numeric)) return DEFAULT_UI_SCALE;
	return Math.min(MAX_UI_SCALE, Math.max(MIN_UI_SCALE, numeric));
}

export function applyUiScale(value: number): number {
	const scale = normalizeUiScale(value);
	if (typeof document !== 'undefined') {
		document.documentElement.style.setProperty('zoom', String(scale / 100));
	}
	try {
		localStorage.setItem(UI_SCALE_STORAGE_KEY, String(scale));
	} catch {
		// Storage can be unavailable in private or locked-down contexts.
	}
	return scale;
}

export function cachedUiScale(): number {
	try {
		const value = Number(localStorage.getItem(UI_SCALE_STORAGE_KEY));
		return Number.isFinite(value) && value > 0 ? normalizeUiScale(value) : DEFAULT_UI_SCALE;
	} catch {
		return DEFAULT_UI_SCALE;
	}
}
