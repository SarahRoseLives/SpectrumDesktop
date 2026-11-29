import { IsmDecoder, ISM_SAMPLE_RATE } from './decoder.js';

let decoder = new IsmDecoder({
	sampleRate: ISM_SAMPLE_RATE,
	onPulse: (pulse) => self.postMessage({ type: 'pulse', pulse }),
	onMessage: (message) => self.postMessage({ type: 'message', message })
});
let sinceStats = 0;

self.onmessage = (event) => {
	const message = event.data || {};
	if (message.type === 'reset') {
		decoder = new IsmDecoder({
			sampleRate: Number(message.sampleRate) || ISM_SAMPLE_RATE,
			onPulse: (pulse) => self.postMessage({ type: 'pulse', pulse }),
			onMessage: (decoded) => self.postMessage({ type: 'message', message: decoded })
		});
		return;
	}
	if (message.type === 'iq' && message.data instanceof ArrayBuffer) {
		const data = new Uint8Array(message.data);
		decoder.feedIQ(data);
		sinceStats += data.length / 2;
		if (sinceStats >= 24576) {
			sinceStats = 0;
			self.postMessage({ type: 'stats', stats: decoder.stats() });
		}
	}
};
