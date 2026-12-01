export type BootCheckStatus = 'pending' | 'ok' | 'warn' | 'error';

export interface BootCheck {
	id: string;
	label: string;
	status: BootCheckStatus;
	detail: string;
	durationMs?: number;
}

export const BOOT_STEPS = [
	{ id: 'shell', label: 'shell' },
	{ id: 'preferences', label: 'preferences' },
	{ id: 'service-worker', label: 'service worker' },
	{ id: 'api-health', label: 'API health' },
	{ id: 'release', label: 'release' },
	{ id: 'session', label: 'session' },
	{ id: 'browser', label: 'browser' },
	{ id: 'isolation', label: 'cross-origin isolation' },
	{ id: 'webusb', label: 'WebUSB' },
	{ id: 'webserial', label: 'WebSerial' },
	{ id: 'webassembly', label: 'WebAssembly' },
	{ id: 'sharedarraybuffer', label: 'SharedArrayBuffer' },
	{ id: 'viewport', label: 'viewport' },
	{ id: 'network', label: 'network' }
] as const;

export function initialBootChecks(): BootCheck[] {
	return BOOT_STEPS.map((step) => ({
		...step,
		status: 'pending',
		detail: 'waiting'
	}));
}

export function bootStatusLabel(status: BootCheckStatus): string {
	if (status === 'ok') return '[ ok ]';
	if (status === 'warn') return '[ warn ]';
	if (status === 'error') return '[ fail ]';
	return '[ .. ]';
}
