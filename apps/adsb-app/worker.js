import { AdsbDemodulator } from './adsb.js';

let demod = null;

self.onmessage = (event) => {
	const message = event.data || {};
	if (message.type === 'init') {
		demod = new AdsbDemodulator({
			sourceRate: Number(message.sourceRate) || 2_400_000,
			format: message.format === 'u16le12' ? 'u16le12' : 'u8',
			onFrame: (frame) => self.postMessage({ type: 'frame', frame })
		});
		return;
	}
	if (message.type === 'iq' && message.data instanceof ArrayBuffer) {
		try {
			demod?.feed(message.data);
		} catch (error) {
			self.postMessage({
				type: 'error',
				message: error instanceof Error ? error.message : String(error)
			});
		}
	}
};
