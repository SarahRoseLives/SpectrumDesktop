export function createEventLog({ onError } = {}) {
	let port = null;
	let enabled = false;
	let requestId = 0;
	let timer = 0;
	let flushing = false;
	let queue = [];

	function attach(nextPort, writeEnabled) {
		port = nextPort;
		enabled = Boolean(writeEnabled);
		if (enabled) flush();
	}

	function emit(entry) {
		if (!enabled || !entry || typeof entry !== 'object') return;
		queue.push({
			schemaVersion: 1,
			level: 'info',
			observedAt: new Date().toISOString(),
			...entry
		});
		if (queue.length > 200) queue.splice(0, queue.length - 200);
		if (queue.length >= 20) {
			clearTimeout(timer);
			void flush();
		} else if (!timer) {
			timer = setTimeout(() => {
				timer = 0;
				void flush();
			}, 500);
		}
	}

	async function flush() {
		if (!port || !enabled || flushing || !queue.length) return;
		flushing = true;
		const batch = queue.splice(0, 20);
		try {
			port.postMessage({
				type: 'forge:eventlog:append',
				requestId: String(++requestId),
				events: batch
			});
		} catch (error) {
			onError?.(error instanceof Error ? error.message : 'event log append failed');
		} finally {
			flushing = false;
			if (queue.length) {
				clearTimeout(timer);
				timer = setTimeout(() => {
					timer = 0;
					void flush();
				}, 100);
			}
		}
	}

	function handle(message) {
		if (message?.type === 'forge:eventlog:error') {
			onError?.(message.message || 'event log append failed');
			queue = [];
		}
	}

	return { attach, emit, handle, flush };
}
