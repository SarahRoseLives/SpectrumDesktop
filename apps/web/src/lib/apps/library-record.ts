import type { SignalLibraryEntry } from '../api';

const pending = new Map<string, SignalLibraryEntry>();

export function rememberLibraryRecord(entry: SignalLibraryEntry) {
	pending.set(entry.sourceAppId, entry);
}

export function takeLibraryRecord(appId: string): SignalLibraryEntry | null {
	const entry = pending.get(appId) ?? null;
	pending.delete(appId);
	return entry;
}
