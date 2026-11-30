export interface JitteredPollOptions {
	jitter?: number;
	hiddenPause?: boolean;
	backoffFactor?: number;
	immediate?: boolean;
}

export function startJitteredPolling(
	task: () => Promise<void> | void,
	baseMs: number,
	options: JitteredPollOptions = {}
): () => void {
	const jitter = Math.max(0, Math.min(0.5, options.jitter ?? 0.2));
	const backoffFactor = Math.max(1, options.backoffFactor ?? 2);
	let stopped = false;
	let inFlight = false;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const delay = (factor = 1) => {
		const scale = 1 - jitter + Math.random() * jitter * 2;
		return Math.max(1_000, Math.round(baseMs * factor * scale));
	};

	const schedule = (factor = 1) => {
		if (stopped) return;
		timer = setTimeout(() => void run(), delay(factor));
	};

	const run = async () => {
		if (stopped || inFlight) return;
		if (
			options.hiddenPause &&
			typeof document !== 'undefined' &&
			document.visibilityState === 'hidden'
		) {
			schedule();
			return;
		}
		inFlight = true;
		try {
			await task();
			schedule();
		} catch {
			schedule(backoffFactor);
		} finally {
			inFlight = false;
		}
	};

	const onVisibility = () => {
		if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
		if (timer) clearTimeout(timer);
		void run();
	};

	if (!options.immediate) schedule();
	else void run();
	if (options.hiddenPause && typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', onVisibility);
	}

	return () => {
		stopped = true;
		if (timer) clearTimeout(timer);
		if (options.hiddenPause && typeof document !== 'undefined') {
			document.removeEventListener('visibilitychange', onVisibility);
		}
	};
}
