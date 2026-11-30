export function createCloudSettings({ schemaVersion = 1, snapshot, saveLocal, applyRemote, onError, onStatus }) {
	let port = null;
	let enabled = false;
	let requestId = 0;
	let saveTimer = null;
	let saveRequest = 0;
	let saving = false;
	let saveQueued = false;

	function send(message) {
		if (!port) return false;
		port.postMessage(message);
		return true;
	}

	function attach(nextPort, syncEnabled) {
		port = nextPort;
		enabled = Boolean(syncEnabled);
		onStatus?.(enabled);
		if (enabled) send({ type: 'forge:settings:get', requestId: String(++requestId) });
	}

	function requestSave() {
		if (!enabled || saving) {
			saveQueued = enabled;
			return;
		}
		saving = true;
		saveQueued = false;
		saveRequest = String(++requestId);
		send({
			type: 'forge:settings:put',
			requestId: saveRequest,
			schemaVersion,
			data: snapshot()
		});
	}

	function scheduleSave() {
		saveLocal();
		if (!enabled) return;
		clearTimeout(saveTimer);
		saveTimer = setTimeout(requestSave, 800);
	}

	function handle(message) {
		if (message?.type === 'forge:settings:state') {
			if (!message.sync || !enabled) return;
			const settings = message.settings;
			if (settings?.data && typeof settings.data === 'object') {
				applyRemote(settings.data);
				saveLocal();
			} else {
				requestSave();
			}
			return;
		}
		if (message?.type === 'forge:settings:saved') {
			saving = false;
			if (saveQueued) requestSave();
			return;
		}
		if (message?.type === 'forge:settings:error') {
			saving = false;
			saveQueued = false;
			onError?.(message.message || 'cloud settings unavailable');
		}
	}

	function openPremium() {
		send({ type: 'forge:open-premium' });
	}

	return { attach, scheduleSave, handle, openPremium };
}
