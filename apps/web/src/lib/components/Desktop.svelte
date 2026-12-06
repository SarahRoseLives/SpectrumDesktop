<script lang="ts">
	import { onDestroy, onMount, setContext } from 'svelte';
	import { resolve } from '$app/paths';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import type { Session } from '../api';
	import {
		getAccountPreferences,
		getAppUsage,
		getCatalog,
		getDesktopLayout,
		getSystemVersion,
		markPremiumTrialNoticeSeen,
		recordAppUsage,
		saveAccountPreferences,
		saveDesktopLayout,
		type AppUsage,
		type CatalogApp
	} from '../api';
	import { DesktopStore } from '../desktop/desktop.svelte';
	import type { AppDefinition } from '../desktop/apps';
	import { openAppWindow } from '../desktop/app-window';
	import { creditsTarget } from '../desktop/credits.svelte';
	import { DeviceBroker, DEVICE_BROKER_CONTEXT } from '../devices/device-broker';
	import { IqBusBroker, IQ_BUS_CONTEXT } from '../devices/iq-bus-broker';
	import { startJitteredPolling } from '../polling';
	import type { DesktopLayoutPayload, ResizeDirection } from '../desktop/window-types';
	import {
		collectRects,
		dropEdge,
		resizeRatioFromPointer,
		type Divider,
		type DropEdge,
		type Rect,
		type WindowModel
	} from '@forge/wm';
	import TopBar from './TopBar.svelte';
	import AppContextMenu from './AppContextMenu.svelte';
	import WindowFrame from './WindowFrame.svelte';
	import AppSurface from '../apps/AppSurface.svelte';
	import OnboardingWizard from './OnboardingWizard.svelte';
	import PremiumTrialDialog from './PremiumTrialDialog.svelte';
	import { applyThemeVars, themeById } from '../desktop/themes';
	import RestartScreen from './RestartScreen.svelte';
	import LockScreen from './LockScreen.svelte';
	import Icon from './Icon.svelte';
	import { applyUiScale } from '../accessibility';
	import { startActivityTracker } from '../activity/tracker';

	interface Props {
		session: Session;
		apiOnline: boolean;
		onLogout: () => void;
	}

	let { session, apiOnline, onLogout }: Props = $props();

	const store = new DesktopStore();
	const deviceBroker = new DeviceBroker();
	const iqBusBroker = new IqBusBroker();
	setContext(DEVICE_BROKER_CONTEXT, deviceBroker);
	setContext(IQ_BUS_CONTEXT, iqBusBroker);
	let width = $state(0);
	let height = $state(0);
	let contentEl = $state<HTMLDivElement | null>(null);
	let showHint = $state(true);
	let bootStarted = false;
	let layoutReady = $state(false);
	let layoutSync = $state(false);
	let layoutStatus = $state<'loading' | 'saving' | 'saved' | 'error' | 'guest'>('loading');
	let wallpaperUrl = $state('');
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	let pendingLayout: string | null = null;
	let lastSavedLayout = '';
	let lastHiddenFlush = '';
	let updateAvailable = $state(false);
	let restarting = $state(false);
	let releaseVersion = $state('dev');
	let initialVersion = '';
	let catalogUpdate = $state<{ name: string; version: string } | null>(null);
	let previousCatalog = new Map<string, CatalogApp>();
	let catalogLoaded = $state(false);
	let catalogAttempted = $state(false);
	let appUsage = $state<AppUsage[]>([]);
	let onboarding = $state(false);
	let locked = $state(false);
	let premiumTrialEndsAt = $state('');
	let premiumTrialNoticeSeen = $state(false);
	let premiumTrialOpen = $state(false);
	let standaloneUsageTracked = false;
	const initialParams = new URLSearchParams(
		typeof window === 'undefined' ? '' : window.location.search
	);
	const requestedStandaloneApp = initialParams.get('app');
	let standaloneAppId = $state(
		initialParams.get('standalone') === '1' && requestedStandaloneApp
			? requestedStandaloneApp
			: null
	);
	let standalone = $derived(standaloneAppId !== null);
	let standaloneApp = $derived(standaloneAppId ? store.getApp(standaloneAppId) : null);

	$effect(() => {
		if (
			!onboarding &&
			session.mode === 'account' &&
			premiumTrialEndsAt &&
			!premiumTrialNoticeSeen &&
			new Date(premiumTrialEndsAt).getTime() > Date.now()
		) {
			premiumTrialOpen = true;
		}
	});

	type DragState =
		| {
				kind: 'tile';
				id: string;
				startX: number;
				startY: number;
				x: number;
				y: number;
				moved: boolean;
		  }
		| {
				kind: 'float';
				id: string;
				startX: number;
				startY: number;
				orig: Rect;
		  }
		| {
				kind: 'resize';
				id: string;
				dir: ResizeDirection;
				startX: number;
				startY: number;
				orig: Rect;
		  }
		| {
				kind: 'divider';
				divider: Divider;
		  };

	type Ghost = {
		rect: Rect;
		edge: DropEdge;
		targetId: string;
	};

	let drag = $state<DragState | null>(null);
	let ghost = $state<Ghost | null>(null);
	let dragWorkspaceTarget = $state<number | null>(null);
	let appMenu = $state<{ app: AppDefinition; x: number; y: number } | null>(null);

	let emptyWorkspaceApps = $derived.by(() => {
		const visible = store.allApps.filter(
			(app) => !app.adminOnly || session.user.role === 'admin' || store.hasCatalogApp(app.id)
		);
		const byId = new Map(visible.map((app) => [app.id, app]));
		const selected: typeof visible = [];
		const seen = new SvelteSet<string>();
		for (const item of appUsage) {
			const app = byId.get(item.appId);
			if (!app || seen.has(app.id)) continue;
			selected.push(app);
			seen.add(app.id);
			if (selected.length === 10) return selected;
		}
		for (const app of visible) {
			if (selected.length === 10) break;
			if (seen.has(app.id)) continue;
			selected.push(app);
			seen.add(app.id);
		}
		return selected;
	});

	let allWindowItems = $derived.by(() => {
		const items: Array<{
			workspace: (typeof store.workspaces)[number];
			win: (typeof store.windows)[number];
		}> = [];
		for (const workspace of store.workspaces) {
			for (const win of workspace.windows) items.push({ workspace, win });
		}
		return items;
	});

	let windowRects = $derived.by(() => {
		const map = new SvelteMap<string, Rect>();
		for (const workspace of store.workspaces) {
			const tiled =
				workspace.mode === 'windowed'
					? new Map<string, Rect>()
					: new SvelteMap(collectRects(workspace.tree, store.layoutBounds, store.gap));
			for (const win of workspace.windows) {
				let rect: Rect | undefined;
				if (win.maximized) {
					rect = { x: 0, y: 0, w: width, h: height };
				} else if (workspace.mode === 'windowed' || win.float) {
					rect = win.floating;
				} else {
					rect = tiled.get(win.id) ?? win.floating;
				}
				if (rect) map.set(win.id, rect);
			}
		}
		return map;
	});

	let draggingId = $derived(
		drag && (drag.kind === 'tile' || drag.kind === 'float') ? drag.id : null
	);

	$effect(() => {
		if (width > 0 && height > 0) {
			store.setBounds(width, height);
			if (!bootStarted) {
				bootStarted = true;
				if (standalone) {
					layoutReady = true;
				} else {
					void initializeLayout();
				}
			}
		}
	});

	$effect(() => {
		if (!layoutReady || !layoutSync) return;
		const snapshot = JSON.stringify(store.serialize());
		if (snapshot === lastSavedLayout) return;
		queueLayoutSave(snapshot);
	});

	function initialApps(): string[] {
		const apps = ['welcome'];
		apps.push(session.user.role === 'admin' ? 'admin' : 'settings');
		return apps;
	}

	async function closePremiumTrial() {
		premiumTrialOpen = false;
		premiumTrialNoticeSeen = true;
		session.premiumTrialNoticeSeen = true;
		window.dispatchEvent(new CustomEvent('forge:trial-seen'));
		try {
			await markPremiumTrialNoticeSeen();
		} catch {
			// Keep the local dismissal; the next session can retry.
		}
	}

	function customizeFromTrial() {
		void closePremiumTrial();
		sessionStorage.setItem('forge.settings.section', 'customize');
		openApp('settings');
		window.dispatchEvent(new CustomEvent('forge:settings-section', { detail: 'customize' }));
	}

	async function applyTrialTheme(themeId: string) {
		const theme = themeById(themeId);
		try {
			const preferences = await getAccountPreferences();
			await saveAccountPreferences({
				...preferences,
				accent: theme.accent,
				desktopTheme: theme.id
			});
			applyThemeVars(theme);
			document.documentElement.style.setProperty('--forge-cyan', theme.accent);
			window.dispatchEvent(new CustomEvent('forge:appearance-changed'));
		} catch {
			applyThemeVars(theme);
			document.documentElement.style.setProperty('--forge-cyan', theme.accent);
		}
	}

	async function initializeLayout() {
		if (session.mode === 'guest') {
			store.openInitialApps(initialApps());
			layoutStatus = 'guest';
			layoutReady = true;
			return;
		}
		try {
			const layout = await getDesktopLayout();
			if (layout) {
				store.restoreLayout(layout, store.bounds);
				lastSavedLayout = JSON.stringify(store.serialize());
				layoutStatus = 'saved';
			} else {
				if (session.desktopMode === 'windowed') store.setAllModes('windowed');
				store.openInitialApps(initialApps());
				lastSavedLayout = '';
				layoutStatus = 'saved';
			}
			layoutSync = true;
			layoutReady = true;
		} catch {
			store.openInitialApps(initialApps());
			layoutStatus = 'error';
			layoutReady = true;
		}
	}

	function applyWindowOpacity(value: number) {
		const opacity = session.premium ? Math.min(100, Math.max(70, value)) : 100;
		document.documentElement.style.setProperty('--forge-window-opacity', String(opacity / 100));
	}

	async function loadAdvancedAppearance() {
		if (session.mode !== 'account') return;
		try {
			const preferences = await getAccountPreferences();
			wallpaperUrl = session.premium ? (preferences.backgroundUrl ?? '') : '';
			applyWindowOpacity(session.premium ? (preferences.windowOpacity ?? 100) : 100);
			applyThemeVars(themeById(session.premium ? preferences.desktopTheme : 'spectrum'));
			if (preferences.accent) {
				document.documentElement.style.setProperty('--forge-cyan', preferences.accent);
			}
		} catch {
			wallpaperUrl = '';
			applyWindowOpacity(100);
			applyThemeVars(themeById('spectrum'));
		}
	}

	function applyAppearance() {
		applyUiScale(session.uiScale ?? 100);
		store.setGap(session.desktopGap ?? 10);
		if (session.accent) document.documentElement.style.setProperty('--forge-cyan', session.accent);
	}

	function completeOnboarding(preferences: {
		desktopMode: 'tiling' | 'windowed';
		desktopGap: number;
		accent: string;
		uiScale?: number;
		onboardingCompleted: boolean;
	}) {
		onboarding = false;
		if (preferences.uiScale) applyUiScale(preferences.uiScale);
		store.setAllModes(preferences.desktopMode);
		store.setGap(preferences.desktopGap);
		document.documentElement.style.setProperty('--forge-cyan', preferences.accent);
	}

	function queueLayoutSave(snapshot: string) {
		pendingLayout = snapshot;
		layoutStatus = 'saving';
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(() => void flushLayout(), 600);
	}

	async function flushLayout(keepalive = false) {
		if (saveTimer) {
			clearTimeout(saveTimer);
			saveTimer = undefined;
		}
		const snapshot = pendingLayout;
		if (!snapshot || !layoutSync) return;
		pendingLayout = null;
		try {
			await saveDesktopLayout(JSON.parse(snapshot) as DesktopLayoutPayload, keepalive);
			lastSavedLayout = snapshot;
			if (!pendingLayout) layoutStatus = 'saved';
		} catch {
			layoutStatus = 'error';
			pendingLayout = snapshot;
		}
	}

	function flushLatestLayout() {
		if (!layoutSync) return;
		const snapshot = JSON.stringify(store.serialize());
		if ((snapshot === lastSavedLayout && !pendingLayout) || snapshot === lastHiddenFlush) return;
		lastHiddenFlush = snapshot;
		pendingLayout = null;
		if (saveTimer) {
			clearTimeout(saveTimer);
			saveTimer = undefined;
		}
		void saveDesktopLayout(JSON.parse(snapshot) as DesktopLayoutPayload, true).catch(
			() => undefined
		);
	}

	onMount(() => {
		premiumTrialEndsAt = session.premiumTrialEndsAt ?? '';
		premiumTrialNoticeSeen = session.premiumTrialNoticeSeen;
		onboarding = !standalone && session.mode === 'account' && !session.onboardingCompleted;
		const openTrial = () => {
			if (premiumTrialEndsAt && new Date(premiumTrialEndsAt).getTime() > Date.now()) {
				premiumTrialOpen = true;
			}
		};
		const openAppFromApp = (event: Event) => {
			const appId = (event as CustomEvent<{ appId?: string }>).detail?.appId;
			if (appId) openApp(appId);
		};
		window.addEventListener('forge:open-premium-trial', openTrial);
		window.addEventListener('forge:open-app', openAppFromApp);
		deviceBroker.start();
		applyAppearance();
		if (!standalone) void loadAdvancedAppearance();
		const hintTimer = standalone ? undefined : setTimeout(() => (showHint = false), 9000);
		if (!standalone) void loadAppUsage();

		const checkVersion = async () => {
			try {
				const current = await getSystemVersion();
				releaseVersion = current.version;
				if (!initialVersion) {
					initialVersion = current.version;
				} else {
					updateAvailable = current.version !== initialVersion;
				}
			} catch {
				return;
			}
		};

		const loadCatalog = async () => {
			try {
				const apps = await getCatalog();
				if (catalogLoaded) {
					const current = new Map(apps.map((app) => [app.id, app]));
					const changed = apps.find((app) => {
						const previous = previousCatalog.get(app.id);
						return (
							!previous ||
							previous.version !== app.version ||
							previous.visibility !== app.visibility ||
							previous.rolloutPercent !== app.rolloutPercent
						);
					});
					previousCatalog = current;
					if (changed) {
						catalogUpdate = { name: changed.name, version: changed.version };
					}
				} else {
					previousCatalog = new Map(apps.map((app) => [app.id, app]));
					catalogLoaded = true;
				}
				store.setCatalogApps(apps);
			} catch {
				return;
			} finally {
				catalogAttempted = true;
			}
		};

		void loadCatalog();
		const stopActivityTracker = startActivityTracker(store, session);
		const stopVersionPolling = standalone
			? undefined
			: startJitteredPolling(checkVersion, 30_000, { hiddenPause: true });
		const stopCatalogPolling = standalone
			? undefined
			: startJitteredPolling(loadCatalog, 15_000, { hiddenPause: true });
		if (!standalone) void checkVersion();
		const onVisibility = () => {
			if (document.visibilityState !== 'visible') {
				flushLatestLayout();
			}
		};
		const onRelease = () => void checkVersion();
		const onCatalog = () => void loadCatalog();
		const onHide = () => flushLatestLayout();
		const onAppearance = () => void loadAdvancedAppearance();
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('forge:release-published', onRelease);
		window.addEventListener('forge:catalog-updated', onCatalog);
		window.addEventListener('pagehide', onHide);
		window.addEventListener('forge:appearance-changed', onAppearance);

		return () => {
			stopActivityTracker();
			if (hintTimer) clearTimeout(hintTimer);
			stopVersionPolling?.();
			stopCatalogPolling?.();
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('forge:release-published', onRelease);
			window.removeEventListener('forge:catalog-updated', onCatalog);
			window.removeEventListener('pagehide', onHide);
			window.removeEventListener('forge:appearance-changed', onAppearance);
		};
	});

	function restart() {
		if (restarting) return;
		restarting = true;
		setTimeout(() => location.reload(), 2000);
	}

	function stageScale() {
		const element = contentEl;
		const rect = element?.getBoundingClientRect();
		if (!element || !rect || element.clientWidth <= 0) return 1;
		return rect.width / element.clientWidth;
	}

	function localPoint(event: PointerEvent | MouseEvent) {
		const rect = contentEl?.getBoundingClientRect();
		if (!rect) return { x: 0, y: 0 };
		const scale = stageScale();
		return { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale };
	}

	function startTitleDrag(event: PointerEvent, id: string) {
		const win = store.windows.find((item) => item.id === id);
		if (!win || win.maximized) return;
		event.preventDefault();
		store.focusWindow(id);
		dragWorkspaceTarget = null;
		if (store.mode === 'windowed' || win.float) {
			drag = {
				kind: 'float',
				id,
				startX: event.clientX,
				startY: event.clientY,
				orig: { ...win.floating }
			};
		} else {
			drag = {
				kind: 'tile',
				id,
				startX: event.clientX,
				startY: event.clientY,
				x: event.clientX,
				y: event.clientY,
				moved: false
			};
		}
	}

	function startResize(event: PointerEvent, id: string, dir: ResizeDirection) {
		const win = store.windows.find((item) => item.id === id);
		if (!win) return;
		event.preventDefault();
		store.focusWindow(id);
		drag = {
			kind: 'resize',
			id,
			dir,
			startX: event.clientX,
			startY: event.clientY,
			orig: { ...win.floating }
		};
	}

	function startDivider(event: PointerEvent, divider: Divider) {
		event.preventDefault();
		event.stopPropagation();
		drag = { kind: 'divider', divider };
	}

	function workspaceFromPoint(clientX: number, clientY: number): number | null {
		const element = document.elementFromPoint(clientX, clientY);
		const button = element?.closest<HTMLElement>('[data-workspace-id]');
		const id = Number(button?.dataset.workspaceId);
		return Number.isInteger(id) && id >= 1 && id <= 9 ? id : null;
	}

	function dividerBox(divider: Divider) {
		const gap = store.gap;
		if (divider.orientation === 'horizontal') {
			const x = divider.container.x + (divider.container.w - gap) * divider.ratio;
			return `left:${x}px;top:${divider.container.y}px;width:${gap}px;height:${divider.container.h}px`;
		}
		const y = divider.container.y + (divider.container.h - gap) * divider.ratio;
		return `left:${divider.container.x}px;top:${y}px;width:${divider.container.w}px;height:${gap}px`;
	}

	function findDropTarget(clientX: number, clientY: number, draggedId: string) {
		if (store.mode !== 'tiling') return null;
		const point = localPoint({ clientX, clientY } as MouseEvent);
		if (point.x < 0 || point.y < 0 || point.x > width || point.y > height) return null;
		for (const win of store.windows) {
			if (win.id === draggedId || win.float || win.maximized) continue;
			const rect = store.tiledRects.get(win.id);
			if (!rect) continue;
			if (
				point.x >= rect.x &&
				point.x <= rect.x + rect.w &&
				point.y >= rect.y &&
				point.y <= rect.y + rect.h
			) {
				return { id: win.id, rect, edge: dropEdge(rect, point.x, point.y) };
			}
		}
		return null;
	}

	function ghostRect(rect: Rect, edge: DropEdge): Rect {
		if (edge === 'left') return { x: rect.x, y: rect.y, w: rect.w / 2, h: rect.h };
		if (edge === 'right') return { x: rect.x + rect.w / 2, y: rect.y, w: rect.w / 2, h: rect.h };
		if (edge === 'top') return { x: rect.x, y: rect.y, w: rect.w, h: rect.h / 2 };
		if (edge === 'bottom') return { x: rect.x, y: rect.y + rect.h / 2, w: rect.w, h: rect.h / 2 };
		return rect;
	}

	function onPointerMove(event: PointerEvent) {
		if (!drag) return;
		if (drag.kind === 'tile' || drag.kind === 'float') {
			dragWorkspaceTarget = workspaceFromPoint(event.clientX, event.clientY);
		}
		if (drag.kind === 'float') {
			const scale = stageScale();
			const dx = (event.clientX - drag.startX) / scale;
			const dy = (event.clientY - drag.startY) / scale;
			store.setFloatingRect(drag.id, {
				x: drag.orig.x + dx,
				y: drag.orig.y + dy,
				w: drag.orig.w,
				h: drag.orig.h
			});
			return;
		}

		if (drag.kind === 'resize') {
			const scale = stageScale();
			const dx = (event.clientX - drag.startX) / scale;
			const dy = (event.clientY - drag.startY) / scale;
			let { x, y, w, h } = drag.orig;
			if (drag.dir.includes('e')) w = drag.orig.w + dx;
			if (drag.dir.includes('s')) h = drag.orig.h + dy;
			if (drag.dir.includes('w')) {
				w = drag.orig.w - dx;
				x = drag.orig.x + dx;
			}
			if (drag.dir.includes('n')) {
				h = drag.orig.h - dy;
				y = drag.orig.y + dy;
			}
			w = Math.max(280, w);
			h = Math.max(180, h);
			if (drag.dir.includes('w')) x = drag.orig.x + drag.orig.w - w;
			if (drag.dir.includes('n')) y = drag.orig.y + drag.orig.h - h;
			store.setFloatingRect(drag.id, { x, y, w, h });
			return;
		}

		if (drag.kind === 'divider') {
			const bounds = contentEl?.getBoundingClientRect();
			const scale = stageScale();
			const ratio = resizeRatioFromPointer(
				drag.divider,
				(event.clientX - (bounds?.left ?? 0)) / scale,
				(event.clientY - (bounds?.top ?? 0)) / scale,
				0,
				0,
				store.gap
			);
			store.resizeDivider(drag.divider.nodeId, ratio);
			return;
		}

		if (drag.kind === 'tile') {
			const dx = event.clientX - drag.startX;
			const dy = event.clientY - drag.startY;
			drag.x = event.clientX;
			drag.y = event.clientY;
			if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
			if (!drag.moved) {
				ghost = null;
				return;
			}
			const target = findDropTarget(event.clientX, event.clientY, drag.id);
			ghost = target
				? { rect: ghostRect(target.rect, target.edge), edge: target.edge, targetId: target.id }
				: null;
		}
	}

	function onPointerUp(event: PointerEvent) {
		if (!drag) return;
		const current = drag;
		const targetWorkspace = workspaceFromPoint(event.clientX, event.clientY);
		if ((current.kind === 'tile' || current.kind === 'float') && targetWorkspace !== null) {
			if (targetWorkspace !== store.activeWorkspace) {
				store.moveToWorkspace(current.id, targetWorkspace);
			}
			drag = null;
			ghost = null;
			dragWorkspaceTarget = null;
			return;
		}
		if (current.kind === 'tile' && current.moved) {
			if (ghost) {
				store.moveToEdge(current.id, ghost.targetId, ghost.edge);
			} else {
				const point = localPoint({ clientX: current.x, clientY: current.y } as MouseEvent);
				store.floatWindow(current.id, point);
			}
		}
		drag = null;
		ghost = null;
		dragWorkspaceTarget = null;
	}

	function cancelDrag() {
		drag = null;
		ghost = null;
		dragWorkspaceTarget = null;
	}

	async function loadAppUsage() {
		if (session.mode !== 'account') return;
		try {
			appUsage = await getAppUsage(10);
		} catch {
			// Fall back to catalog order when usage is temporarily unavailable.
		}
	}

	function trackAppUsage(appId: string) {
		const now = new Date().toISOString();
		const current = appUsage.find((item) => item.appId === appId);
		appUsage = [
			...(current
				? appUsage.map((item) =>
						item.appId === appId
							? { ...item, launchCount: item.launchCount + 1, lastUsedAt: now }
							: item
					)
				: [...appUsage, { appId, launchCount: 1, lastUsedAt: now }])
		].sort(
			(a, b) => b.launchCount - a.launchCount || Date.parse(b.lastUsedAt) - Date.parse(a.lastUsedAt)
		);
		void recordAppUsage(appId).catch(() => undefined);
	}

	function navigateStandalone(appId: string) {
		const url = new URL('/', window.location.origin);
		url.searchParams.set('app', appId);
		url.searchParams.set('standalone', '1');
		window.location.assign(url.toString());
	}

	$effect(() => {
		if (!standalone) return;
		document.title = standaloneApp ? `${standaloneApp.name} · SpectrumDesktop` : 'SpectrumDesktop';
		if (standaloneApp && !standaloneUsageTracked && session.mode === 'account') {
			standaloneUsageTracked = true;
			void recordAppUsage(standaloneApp.id).catch(() => undefined);
		}
	});

	function openApp(appId: string) {
		if (appId === 'credits') creditsTarget.set(null);
		const opened = store.openApp(appId);
		if (opened) trackAppUsage(appId);
		appMenu = null;
	}

	function openAppMenu(event: MouseEvent, app: AppDefinition) {
		event.preventDefault();
		event.stopPropagation();
		appMenu = { app, x: event.clientX, y: event.clientY };
	}

	function openWindowMenu(event: MouseEvent, window: WindowModel) {
		const app = store.getApp(window.appId);
		if (!app) return;
		openAppMenu(event, app);
	}

	function openCredits(appId?: string) {
		openApp('credits');
		creditsTarget.set(appId ?? null);
	}

	function openFromMenu(app: AppDefinition, newWindow: boolean) {
		appMenu = null;
		if (newWindow) {
			openAppWindow(app.id);
			return;
		}
		openApp(app.id);
	}

	function openCurrentMenu(newWindow: boolean) {
		const menu = appMenu;
		if (!menu) return;
		openFromMenu(menu.app, newWindow);
	}

	onDestroy(() => {
		iqBusBroker.dispose();
	});
</script>

<svelte:window
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={cancelDrag}
/>

{#if restarting}
	<RestartScreen {releaseVersion} />
{/if}

<div class="desktop" class:dragging={drag !== null} data-layout-status={layoutStatus}>
	{#if standalone}
		<div class="standalone-shell">
			<header class="standalone-bar mono">
				<span class="standalone-brand">[ SpectrumDesktop ]</span>
				<strong>
					{standaloneApp?.shortName ?? (catalogLoaded ? 'app unavailable' : 'loading app')}
				</strong>
				<a href={resolve('/')}>[ open desktop ]</a>
			</header>
			<div class="standalone-content">
				{#if standaloneApp}
					<AppSurface appId={standaloneApp.id} {store} {session} onOpen={navigateStandalone} />
				{:else if catalogAttempted}
					<div class="standalone-missing">
						<p class="mono">[ app unavailable ]</p>
						<span>This app is no longer visible to this account.</span>
						<a class="mono" href={resolve('/')}>[ open desktop ]</a>
					</div>
				{:else}
					<div class="standalone-loading mono">[ loading app ]</div>
				{/if}
			</div>
			{#if premiumTrialOpen}
				<PremiumTrialDialog
					endsAt={premiumTrialEndsAt}
					onClose={closePremiumTrial}
					onCustomize={customizeFromTrial}
					onTheme={applyTrialTheme}
					onOpenApp={navigateStandalone}
				/>
			{/if}
		</div>
	{:else}
		<TopBar
			{store}
			{session}
			{apiOnline}
			{updateAvailable}
			{releaseVersion}
			{catalogUpdate}
			{layoutStatus}
			{dragWorkspaceTarget}
			onAppUsed={trackAppUsage}
			onLock={() => (locked = true)}
			onRestart={restart}
			{onLogout}
		/>

		<div
			class="desktop-stage"
			bind:this={contentEl}
			bind:clientWidth={width}
			bind:clientHeight={height}
		>
			<div class="wallpaper" class:custom={Boolean(wallpaperUrl)} aria-hidden="true">
				<div
					class="wallpaper-image"
					style:background-image={wallpaperUrl ? `url("${wallpaperUrl}")` : 'none'}
				></div>
				<div class="wallpaper-grid"></div>
				<div class="wallpaper-glow"></div>
				<div class="wallpaper-word">SPECTRUM</div>
			</div>

			{#if store.windows.length === 0}
				<div class="empty-workspace">
					<div class="empty-mark"><Icon name="wave" size={28} /></div>
					<p class="mono empty-eyebrow">[ workspace {store.activeWorkspace} ]</p>
					<h2>Nothing mounted here yet.</h2>
					<p>
						Open an application, or press the SPECTRUM menu in the top bar. Right-click an app to
						open another window.
					</p>
					<div class="empty-grid">
						{#each emptyWorkspaceApps as app (app.id)}
							<button
								class="empty-app"
								style={`--accent:${app.accent}`}
								onclick={() => openApp(app.id)}
								oncontextmenu={(event) => openAppMenu(event, app)}
							>
								<span>
									<Icon name={app.icon} size={17} />
									{#if app.premium || app.dev}
										<span class="app-badges">
											{#if app.premium}<span class="premium-badge mono">premium</span>{/if}
											{#if app.dev}<span class="dev-badge mono">dev</span>{/if}
										</span>
									{/if}
								</span>
								<strong>{app.shortName}</strong>
							</button>
						{/each}
					</div>
				</div>
			{/if}

			<div class="windows-layer">
				{#each allWindowItems as item (item.win.id)}
					{@const rect = windowRects.get(item.win.id)}
					{#if rect}
						<WindowFrame
							window={item.win}
							{rect}
							active={item.workspace.id === store.activeWorkspace &&
								store.activeWindowId === item.win.id}
							dragging={draggingId === item.win.id}
							hidden={item.workspace.id !== store.activeWorkspace}
							mode={item.workspace.mode}
							onFocus={(id: string) => store.focusWindow(id)}
							onContextMenu={openWindowMenu}
							onClose={(id: string) => store.closeWindow(id)}
							onHistory={store.getApp(item.win.appId)?.capabilities.includes('eventlog.write')
								? () => openApp('event-viewer')
								: undefined}
							onMaximize={(id: string) => store.toggleMaximize(id)}
							onFloat={(id: string) => store.toggleFloat(id)}
							onTitlePointerDown={startTitleDrag}
							onResizePointerDown={startResize}
						>
							<AppSurface appId={item.win.appId} {store} {session} onOpen={openApp} />
						</WindowFrame>
					{/if}
				{/each}
			</div>

			{#if store.mode === 'tiling'}
				{#each store.dividers as divider (divider.nodeId)}
					<button
						class={`divider ${divider.orientation}`}
						style={dividerBox(divider)}
						aria-label="Resize adjacent tiles"
						onpointerdown={(event) => startDivider(event, divider)}
					></button>
				{/each}
			{/if}

			{#if ghost}
				<div
					class="drop-ghost"
					class:swap={ghost.edge === 'center'}
					style:left={`${ghost.rect.x}px`}
					style:top={`${ghost.rect.y}px`}
					style:width={`${ghost.rect.w}px`}
					style:height={`${ghost.rect.h}px`}
				>
					<span class="mono">{ghost.edge === 'center' ? 'swap' : `split ${ghost.edge}`}</span>
				</div>
			{/if}

			{#if drag}
				<div class="drag-shield"></div>
			{/if}

			{#if showHint && store.windows.length > 0}
				<div class="hint mono">
					{#if store.mode === 'tiling'}
						<span>drag titlebar</span>
						<span class="sep">/</span>
						<span>center = swap</span>
						<span class="sep">/</span>
						<span>edge = split</span>
						<span class="sep">/</span>
						<span>drag out = float</span>
						<span class="sep">/</span>
						<span>divider = resize</span>
					{:else}
						<span>drag titlebar = move</span>
						<span class="sep">/</span>
						<span>handles = resize</span>
						<span class="sep">/</span>
						<span>toggle tiling = restore tree</span>
					{/if}
				</div>
			{/if}

			{#if premiumTrialOpen}
				<PremiumTrialDialog
					endsAt={premiumTrialEndsAt}
					onClose={closePremiumTrial}
					onCustomize={customizeFromTrial}
					onTheme={applyTrialTheme}
					onOpenApp={openApp}
				/>
			{/if}

			{#if onboarding}
				<OnboardingWizard {store} {session} onComplete={completeOnboarding} />
			{/if}
			{#if locked}
				<LockScreen {session} onUnlock={() => (locked = false)} {onLogout} />
			{/if}

			{#if updateAvailable}
				<div class="update-toast" role="status">
					<div>
						<span class="mono">[ update ready ]</span>
						<strong>Release {releaseVersion} is available</strong>
					</div>
					<button class="mono" onclick={restart}>[ restart ]</button>
				</div>
			{:else if catalogUpdate}
				<div class="update-toast" role="status">
					<div>
						<span class="mono">[ app update ready ]</span>
						<strong>{catalogUpdate.name} {catalogUpdate.version} is live</strong>
					</div>
					<button class="mono" onclick={restart}>[ restart ]</button>
				</div>
			{/if}
		</div>
	{/if}

	{#if appMenu}
		<AppContextMenu
			app={appMenu.app}
			x={appMenu.x}
			y={appMenu.y}
			onOpen={() => openCurrentMenu(false)}
			onOpenNew={() => openCurrentMenu(true)}
			onCredits={() => openCredits(appMenu?.app.id)}
			onClose={() => (appMenu = null)}
		/>
	{/if}
</div>

<style>
	.desktop {
		position: fixed;
		inset: 0;
		display: flex;
		flex-direction: column;
		background: var(--forge-bg);
	}

	.desktop.dragging {
		cursor: grabbing;
	}

	.standalone-shell {
		display: grid;
		grid-template-rows: 26px minmax(0, 1fr);
		height: 100%;
		min-height: 0;
		background: var(--forge-bg);
	}

	.standalone-bar {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
		padding: 0 10px;
		border-bottom: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.standalone-brand {
		color: var(--forge-cyan);
	}

	.standalone-bar strong {
		overflow: hidden;
		color: var(--forge-white);
		font-size: 9px;
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.standalone-bar a {
		margin-left: auto;
		color: var(--forge-cyan);
		text-decoration: none;
		white-space: nowrap;
	}

	.standalone-bar a:hover {
		color: var(--forge-white);
	}

	.standalone-content {
		min-height: 0;
		overflow: hidden;
	}

	.standalone-missing,
	.standalone-loading {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 100%;
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.standalone-missing p {
		color: var(--forge-amber);
	}

	.standalone-missing a {
		color: var(--forge-cyan);
		text-decoration: none;
	}

	.desktop-stage {
		position: relative;
		flex: 1;
		min-height: 0;
		overflow: hidden;
		background: var(--forge-bg);
	}

	.wallpaper-image {
		position: absolute;
		inset: 0;
		background-position: center;
		background-size: cover;
		opacity: 0.72;
	}

	.wallpaper {
		position: absolute;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
		background: var(
			--forge-theme-wallpaper,
			radial-gradient(circle at 18% 12%, rgba(34, 211, 238, 0.08), transparent 29%),
			radial-gradient(circle at 82% 80%, rgba(52, 211, 153, 0.055), transparent 33%),
			linear-gradient(145deg, #060c11, var(--forge-bg) 48%, #071018)
		);
	}

	.wallpaper.custom .wallpaper-grid,
	.wallpaper.custom::after,
	.wallpaper.custom .wallpaper-glow,
	.wallpaper.custom .wallpaper-word {
		display: none;
	}

	.wallpaper-grid {
		position: absolute;
		inset: 0;
		background-image:
			linear-gradient(rgba(44, 49, 60, 0.17) 1px, transparent 1px),
			linear-gradient(90deg, rgba(44, 49, 60, 0.17) 1px, transparent 1px);
		background-size: 56px 56px;
		mask-image: radial-gradient(circle at 50% 45%, black, transparent 78%);
	}

	.wallpaper::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 42%;
		background:
			linear-gradient(to top, rgba(34, 211, 238, 0.045), transparent 72%),
			repeating-linear-gradient(90deg, transparent 0 12px, rgba(34, 211, 238, 0.055) 12px 13px);
		mask-image: linear-gradient(to top, black, transparent 82%);
	}

	.wallpaper-glow {
		position: absolute;
		right: 6%;
		bottom: 5%;
		width: 260px;
		height: 260px;
		border-radius: 50%;
		background: var(--forge-theme-glow, rgba(34, 211, 238, 0.05));
		filter: blur(80px);
		animation: forge-flicker 8s ease-in-out infinite;
	}

	.wallpaper-word {
		position: absolute;
		right: 3%;
		bottom: 1%;
		font-family: var(--forge-font-mono);
		font-size: clamp(56px, 10vw, 164px);
		font-weight: 700;
		letter-spacing: 0.04em;
		color: var(--forge-theme-word, rgba(103, 232, 249, 0.03));
		user-select: none;
	}

	.empty-workspace {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 24px;
		text-align: center;
	}

	.empty-mark {
		display: grid;
		place-items: center;
		width: 62px;
		height: 62px;
		margin-bottom: 16px;
		border: 1px solid rgba(34, 211, 238, 0.32);
		background: rgba(34, 211, 238, 0.05);
		color: var(--forge-cyan);
	}

	.empty-eyebrow {
		margin-bottom: 8px;
		font-size: 9px;
		letter-spacing: 0.14em;
		color: var(--forge-cyan);
		text-transform: uppercase;
	}

	.empty-workspace h2 {
		font-size: 24px;
		font-weight: 600;
		color: var(--forge-white);
	}

	.empty-workspace p {
		max-width: 420px;
		margin-top: 8px;
		font-size: 12px;
		color: var(--forge-text-dim);
	}

	.empty-grid {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 8px;
		margin-top: 22px;
	}

	.empty-app {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		width: 86px;
		padding: 12px 8px;
		border: 1px solid var(--forge-border-soft);
		background: rgba(22, 25, 31, 0.55);
		color: var(--accent);
	}

	.empty-app:hover {
		border-color: var(--accent);
		background: var(--forge-pane-raised);
	}

	.empty-app > span {
		position: relative;
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
	}

	.empty-app .app-badges {
		position: absolute;
		top: -7px;
		left: -9px;
		display: flex;
		gap: 2px;
	}

	.empty-app .premium-badge,
	.empty-app .dev-badge {
		padding: 1px 4px;
		font-size: 6px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.empty-app .premium-badge {
		border: 1px solid rgba(129, 140, 248, 0.75);
		background: #3f3c99;
		color: #eef2ff;
	}

	.empty-app .dev-badge {
		border: 1px solid rgba(251, 191, 36, 0.75);
		background: #713f12;
		color: #fef3c7;
	}

	.empty-app strong {
		font-family: var(--forge-font-mono);
		font-size: 9px;
		font-weight: 500;
		color: var(--forge-text);
	}

	.windows-layer {
		position: absolute;
		inset: 0;
		z-index: 10;
		pointer-events: none;
	}

	.windows-layer :global(.window) {
		pointer-events: auto;
	}

	.divider {
		position: absolute;
		z-index: 25;
		display: block;
		padding: 0;
		border: 0;
		background: transparent;
		touch-action: none;
	}

	.divider.horizontal {
		cursor: ew-resize;
	}

	.divider.vertical {
		cursor: ns-resize;
	}

	.divider::after {
		content: '';
		position: absolute;
		inset: 2px;
		background: transparent;
		transition: background 120ms;
	}

	.divider:hover::after {
		background: var(--forge-cyan);
		box-shadow: 0 0 12px rgba(34, 211, 238, 0.35);
	}

	.drop-ghost {
		position: absolute;
		z-index: 26;
		display: grid;
		place-items: center;
		border: 1px solid var(--forge-cyan);
		background: rgba(6, 182, 212, 0.12);
		box-shadow: inset 0 0 24px rgba(6, 182, 212, 0.1);
		pointer-events: none;
	}

	.drop-ghost.swap {
		border-color: var(--forge-cyan);
		background: rgba(34, 211, 238, 0.12);
		box-shadow: inset 0 0 24px rgba(34, 211, 238, 0.1);
	}

	.drop-ghost span {
		padding: 3px 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		font-size: 9px;
		color: var(--forge-cyan);
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}

	.drag-shield {
		position: absolute;
		inset: 0;
		z-index: 24;
	}

	.hint {
		position: absolute;
		left: 50%;
		bottom: 10px;
		z-index: 28;
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 5px 10px;
		border: 1px solid var(--forge-border-soft);
		background: rgba(10, 12, 15, 0.84);
		color: var(--forge-text-dim);
		font-size: 9px;
		transform: translateX(-50%);
		pointer-events: none;
		animation: hint-in 240ms ease-out both;
	}

	.hint .sep {
		color: var(--forge-border);
	}

	@keyframes hint-in {
		from {
			opacity: 0;
			transform: translate(-50%, 4px);
		}
		to {
			opacity: 1;
			transform: translate(-50%, 0);
		}
	}

	.update-toast {
		position: absolute;
		right: 12px;
		bottom: 12px;
		z-index: 29;
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 9px 10px;
		border: 1px solid rgba(251, 191, 36, 0.4);
		background: rgba(5, 12, 16, 0.94);
		box-shadow: var(--forge-shadow);
	}

	.update-toast div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.update-toast span {
		font-size: 8px;
		letter-spacing: 0.1em;
		color: var(--forge-amber);
		text-transform: uppercase;
	}

	.update-toast strong {
		font-size: 10px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.update-toast button {
		padding: 5px 7px;
		border: 1px solid rgba(251, 191, 36, 0.4);
		background: rgba(251, 191, 36, 0.08);
		color: var(--forge-amber);
		font-size: 9px;
	}

	.update-toast button:hover {
		color: var(--forge-white);
		border-color: var(--forge-amber);
	}

	@media (max-width: 760px) {
		.empty-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.hint {
			display: none;
		}
	}
</style>
