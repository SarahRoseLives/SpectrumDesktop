import { AcarsBank } from './acars.js';

let bank = null;

self.onmessage = (event) => {
	const message = event.data || {};
	if (message.type === 'init') {
		bank = new AcarsBank({
			channelsMHz: message.channels,
			inputRate: 2_400_000,
			onMessage: (decoded) => self.postMessage({ type: 'message', message: decoded })
		});
		return;
	}
	if (message.type === 'iq' && message.data instanceof ArrayBuffer) {
		bank?.feedIQ(new Uint8Array(message.data));
	}
};
