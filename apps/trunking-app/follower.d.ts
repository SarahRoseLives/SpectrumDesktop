export declare const DEFAULT_SETTINGS: Record<string, unknown>;
export declare function resolveChannel(
	channel: number,
	idens: Record<number, { base: number; spacing: number; slots: number }>
): number;
export declare function formatMHz(hz: number): string;
export declare function defaultCallbacks(): Record<string, (...args: any[]) => void>;
export declare class TrunkingFollower {
	constructor(options?: {
		settings?: Record<string, unknown>;
		callbacks?: Record<string, (...args: any[]) => void>;
	});
	settings: Record<string, any>;
	callbacks: Record<string, (...args: any[]) => void>;
	idens: Record<number, { base: number; spacing: number; slots: number }>;
	candidates: Array<{ ch: number; source: string; hz: number }>;
	running: boolean;
	mode: 'trunked' | 'conventional';
	phase: 'idle' | 'control' | 'voice' | 'search' | 'monitor';
	controlHz: number;
	voiceHz: number;
	call: null | {
		tg: number;
		src: number;
		unit: boolean;
		dst: number;
		emergency: boolean;
		freq: number;
		startedAt: number;
		frames: number;
		encrypted: boolean;
	};
	heldTg: number | null;
	lastPackets: number;
	lastBlockAt: number;
	lastSearchAt: number;
	searchCandidate: { ch: number; source: string; hz: number } | null;
	searchQueue: Array<{ ch: number; source: string; hz: number }>;
	updateSettings(settings: Record<string, unknown>): void;
	start(options?: { mode?: string; controlHz?: number; now?: number }): void;
	stop(): void;
	updateControlHz(hz: number): void;
	retuneConventional(hz: number, now: number): void;
	handleGrant(event: Record<string, any>, now: number): void;
	handleCall(event: Record<string, any>, now: number): void;
	handleCallEnd(event: Record<string, any>, now: number): void;
	handleEncrypted(event: Record<string, any>, now: number): void;
	handleSignaling(event: Record<string, any>): void;
	tick(now: number, stats?: Record<string, any>): void;
	hold(tg: number, now: number): void;
	release(): void;
	skip(now: number): void;
	labelFor(call: Record<string, any> | null): string;
	filterReason(tg: number, unit: boolean, now: number): string | null;
	talkgroup(tg: number): Record<string, any> | null;
	startVoice(event: Record<string, any>, now: number): void;
	returnToControl(reason: string, now: number): void;
	emitStatus(): void;
	addCandidate(channel: number, source: string): void;
	refreshCandidates(): void;
	buildSearchQueue(): Array<{ ch: number; source: string; hz: number }>;
	startSearch(now: number): void;
	tuneCandidate(now: number): void;
	advanceSearch(now: number): void;
	lockCandidate(now: number): void;
	clearSearch(): void;
	log(text: string, tone?: string): void;
}
