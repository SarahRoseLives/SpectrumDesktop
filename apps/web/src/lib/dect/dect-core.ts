/* DeDECTive core is GPLv3; see DeDECTive THIRD_PARTY_NOTICES.md. */
export interface DectStats {
	packets: number;
	active: number;
	voice: number;
	voiceFrames: number;
	pcm: number;
}

export interface DectModule {
	HEAP8: Int8Array;
	HEAP16: Int16Array;
	_malloc(size: number): number;
	_free(ptr: number): void;
	_nb_reset(): void;
	_nb_feed(ptr: number, bytes: number): void;
	_nb_stats(): number;
	_nb_pcm_ptr(): number;
	_nb_pcm_count(): number;
	UTF8ToString(ptr: number): string;
}

let modulePromise: Promise<DectModule> | null = null;

export function loadDectCore(): Promise<DectModule> {
	if (!modulePromise) {
		const moduleUrl = '/dect/dect_core.mjs';
		modulePromise = import(/* @vite-ignore */ moduleUrl).then(
			(mod: { default: () => Promise<DectModule> }) => mod.default()
		);
	}
	return modulePromise;
}

export function readDectStats(module: DectModule): DectStats {
	return JSON.parse(module.UTF8ToString(module._nb_stats())) as DectStats;
}
