import { beaconActivity, heartbeatActivity, type ActivityAppWindow } from '../api';
import type { DesktopStore } from '../desktop/desktop.svelte';
import type { Session } from '../api';

const CLIENT_KEY = 'forge.activity.client';
const INTERVAL_MS = 30_000;

function clientID(): string {
	try {
		const existing = sessionStorage.getItem(CLIENT_KEY);
		if (existing) return existing;
		const generated =
			typeof crypto !== 'undefined' && 'randomUUID' in crypto
				? crypto.randomUUID()
				: `client-${Date.now()}-${Math.random().toString(36).slice(2)}`;
		sessionStorage.setItem(CLIENT_KEY, generated);
		return generated;
	} catch {
		return `client-${Date.now()}`;
	}
}

function snapshot(store: DesktopStore): {
	workspace: number;
	activeAppId?: string;
	activeWindowId?: string;
	apps: ActivityAppWindow[];
} {
	const apps: ActivityAppWindow[] = [];
	for (const workspace of store.workspaces) {
		for (const win of workspace.windows) {
			apps.push({ windowId: win.id, appId: win.appId, workspace: workspace.id });
		}
	}
	const active = store.activeWindow;
	return {
		workspace: store.activeWorkspace,
		activeAppId: active?.appId,
		activeWindowId: active?.id,
		apps
	};
}

export function startActivityTracker(store: DesktopStore, session: Session): () => void {
	if (session.mode !== 'account') return () => undefined;
	const id = clientID();
	const send = (visibility: 'visible' | 'hidden', beacon = false) => {
		const state = snapshot(store);
		const payload = {
			clientId: id,
			visibility,
			workspace: state.workspace,
			activeAppId: state.activeAppId,
			activeWindowId: state.activeWindowId,
			apps: state.apps
		};
		if (beacon) {
			beaconActivity(payload);
		} else {
			void heartbeatActivity(payload).catch(() => undefined);
		}
	};
	const onVisibility = () => {
		send(document.visibilityState === 'visible' ? 'visible' : 'hidden');
	};
	const onHide = () => send('hidden', true);
	const timer = setInterval(() => {
		send(document.visibilityState === 'visible' ? 'visible' : 'hidden');
	}, INTERVAL_MS);
	document.addEventListener('visibilitychange', onVisibility);
	window.addEventListener('pagehide', onHide);
	send(document.visibilityState === 'visible' ? 'visible' : 'hidden');
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', onVisibility);
		window.removeEventListener('pagehide', onHide);
		send('hidden', true);
	};
}
