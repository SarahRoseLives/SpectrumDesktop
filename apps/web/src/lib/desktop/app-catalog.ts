export const APP_CATEGORY_ORDER = [
	'receive',
	'transmit',
	'decode',
	'control',
	'track',
	'social',
	'utilities',
	'diagnostics',
	'system'
] as const;

export type AppCategory = (typeof APP_CATEGORY_ORDER)[number];

export const APP_CATEGORY_META: Record<AppCategory, { label: string; description: string }> = {
	receive: { label: 'receive', description: 'Live receivers, spectrum, and audio' },
	transmit: { label: 'transmit', description: 'RF transmitters, modulators, and exciter tools' },
	decode: { label: 'decode', description: 'Protocol and signal decoders' },
	control: { label: 'control', description: 'Radio programming and control' },
	track: { label: 'track', description: 'Satellite and orbital tools' },
	social: { label: 'social', description: 'Groups, conversations, and community' },
	utilities: { label: 'utilities', description: 'Notes, settings, and general tools' },
	diagnostics: { label: 'diagnostics', description: 'Hardware checks and probes' },
	system: { label: 'system', description: 'Administration and system services' }
};

export type HardwareTone = 'cyan' | 'violet' | 'amber' | 'green' | 'slate';

export interface HardwareSupport {
	id: string;
	short: string;
	label: string;
	tone: HardwareTone;
}

const KNOWN_HARDWARE: Record<string, HardwareSupport> = {
	'sdr.rtl': { id: 'sdr.rtl', short: 'RTL', label: 'RTL-SDR', tone: 'cyan' },
	'sdr.hackrf': { id: 'sdr.hackrf', short: 'HACKRF', label: 'HackRF', tone: 'violet' },
	'sdr.airspy': { id: 'sdr.airspy', short: 'AIRSPY', label: 'Airspy', tone: 'green' },
	'sdr.pluto': { id: 'sdr.pluto', short: 'PLUTO', label: 'PlutoSDR', tone: 'amber' },
	'sdr.pluto.tx': { id: 'sdr.pluto.tx', short: 'PLUTO TX', label: 'PlutoSDR TX', tone: 'amber' },
	'sdr.hackrf.tx': { id: 'sdr.hackrf.tx', short: 'HACKRF TX', label: 'HackRF TX', tone: 'violet' },
	iqbus: { id: 'iqbus', short: 'IQ BUS', label: 'IQ Bus', tone: 'cyan' },
	'iqbus.publish': { id: 'iqbus', short: 'IQ BUS', label: 'IQ Bus', tone: 'cyan' },
	serial: { id: 'serial', short: 'SERIAL', label: 'Serial', tone: 'amber' },
	bluetooth: { id: 'bluetooth', short: 'BLE', label: 'Bluetooth LE', tone: 'green' }
};

function titleCase(value: string): string {
	return value
		.split(/[._-]+/)
		.filter(Boolean)
		.map((part) => part.slice(0, 1).toUpperCase() + part.slice(1))
		.join(' ');
}

export function hardwareForCapabilities(capabilities: string[]): HardwareSupport[] {
	const hardware: HardwareSupport[] = [];
	for (const capability of capabilities ?? []) {
		const known = KNOWN_HARDWARE[capability];
		if (known) {
			if (!hardware.some((item) => item.id === known.id)) hardware.push(known);
			continue;
		}
		if (capability.startsWith('sdr.')) {
			const name = capability.slice(4);
			hardware.push({
				id: capability,
				short: name.toUpperCase(),
				label: titleCase(name),
				tone: 'slate'
			});
		}
	}
	return hardware;
}

export function iqBusRoleForCapabilities(capabilities: string[]): 'source' | 'consumer' | null {
	if (capabilities.includes('iqbus.publish')) return 'source';
	if (capabilities.includes('iqbus')) return 'consumer';
	return null;
}

export type HardwareFilter = string;

export interface HardwareFilterOption {
	id: HardwareFilter;
	label: string;
}

export function hardwareFilterOptions(
	apps: Array<{ capabilities: string[] }>
): HardwareFilterOption[] {
	const found = new Map<string, HardwareSupport>();
	for (const app of apps) {
		for (const hardware of hardwareForCapabilities(app.capabilities)) {
			if (!found.has(hardware.id)) found.set(hardware.id, hardware);
		}
	}
	const knownOrder = Object.keys(KNOWN_HARDWARE);
	const options = [...found.values()].sort((a, b) => {
		const ai = knownOrder.indexOf(a.id);
		const bi = knownOrder.indexOf(b.id);
		if (ai !== -1 || bi !== -1) {
			if (ai === -1) return 1;
			if (bi === -1) return -1;
			return ai - bi;
		}
		return a.label.localeCompare(b.label);
	});
	return [
		{ id: 'all', label: 'all' },
		...options.map((item) => ({ id: item.id, label: item.label })),
		...(apps.some((app) => hardwareForCapabilities(app.capabilities).length === 0)
			? [{ id: 'none', label: 'no radio' }]
			: [])
	];
}

export function matchesHardwareFilter(capabilities: string[], filter: HardwareFilter): boolean {
	if (filter === 'all') return true;
	if (filter === 'none') return hardwareForCapabilities(capabilities).length === 0;
	return hardwareForCapabilities(capabilities).some((hardware) => hardware.id === filter);
}

export interface AppCategorySection<T> {
	category: AppCategory;
	label: string;
	description: string;
	apps: T[];
}

export function groupAppsByCategory<T extends { category: AppCategory }>(
	apps: T[]
): AppCategorySection<T>[] {
	return APP_CATEGORY_ORDER.map((category) => ({
		category,
		label: APP_CATEGORY_META[category].label,
		description: APP_CATEGORY_META[category].description,
		apps: apps.filter((app) => app.category === category)
	})).filter((section) => section.apps.length > 0);
}

export function categoryLabel(category: AppCategory): string {
	return APP_CATEGORY_META[category].label;
}
