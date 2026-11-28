import { untrack } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import {
	cascadeRect,
	clampRatio,
	collectDividers,
	collectRects,
	insertAtLeaf,
	insertMasterStack,
	listWindowIds,
	nextId,
	removeWindow,
	swapWindows,
	updateRatio,
	type DropEdge,
	type LayoutNode,
	type Rect,
	type WindowModel
} from '@forge/wm';
import { APPS, APP_LIST, type AppDefinition } from './apps';
import type { CatalogApp } from '../api';
import type { DesktopLayoutPayload, PersistedWorkspace } from './window-types';

export type LayoutMode = 'tiling' | 'windowed';

export interface WorkspaceState {
	id: number;
	mode: LayoutMode;
	tree: LayoutNode | null;
	windows: WindowModel[];
	activeWindowId: string | null;
	windowedLayout: boolean;
}

const DEFAULT_GAP = 10;
const REMOVED_APP_IDS = new Set(['console']);

function createWorkspaces(): WorkspaceState[] {
	return Array.from({ length: 9 }, (_, index) => ({
		id: index + 1,
		mode: 'tiling' as const,
		tree: null,
		windows: [],
		activeWindowId: null,
		windowedLayout: false
	}));
}

function catalogDefinition(app: CatalogApp): AppDefinition {
	return {
		id: app.id,
		name: app.name,
		shortName: app.name,
		icon: app.icon as AppDefinition['icon'],
		accent: app.accent,
		defaultWidth: app.window?.defaultWidth || 760,
		defaultHeight: app.window?.defaultHeight || 520,
		minWidth: app.window?.minWidth || 420,
		minHeight: app.window?.minHeight || 280,
		singleInstance: app.window?.singleInstance ?? true,
		preferredMode: app.window?.preferredMode === 'float' ? 'float' : 'tile',
		category: app.category,
		capabilities: app.capabilities,
		premium: app.premium,
		dev: app.visibility === 'admin'
	};
}

function clampRect(rect: Rect, bounds: Rect): Rect {
	const w = Math.min(Math.max(280, rect.w), Math.max(280, bounds.w));
	const h = Math.min(Math.max(180, rect.h), Math.max(180, bounds.h));
	return {
		x: Math.min(Math.max(0, rect.x), Math.max(0, bounds.w - w)),
		y: Math.min(Math.max(0, rect.y), Math.max(0, bounds.h - h)),
		w,
		h
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRect(value: unknown): Rect | null {
	if (!isRecord(value)) return null;
	const x = Number(value.x);
	const y = Number(value.y);
	const w = Number(value.w);
	const h = Number(value.h);
	if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
	return { x, y, w, h };
}

function cloneTree(node: LayoutNode | null): LayoutNode | null {
	if (!node) return null;
	if (node.type === 'leaf') return { ...node };
	return {
		...node,
		first: cloneTree(node.first) as LayoutNode,
		second: cloneTree(node.second) as LayoutNode
	};
}

function restoreTree(
	value: unknown,
	windows: Map<string, WindowModel>,
	usedWindows: Set<string>,
	usedNodes: Set<string>,
	depth = 0
): LayoutNode | null {
	if (depth > 64 || !isRecord(value)) return null;

	if (value.type === 'leaf') {
		const windowId = typeof value.windowId === 'string' ? value.windowId : '';
		const win = windows.get(windowId);
		if (!win || win.float || win.maximized || usedWindows.has(windowId)) {
			return null;
		}
		let id = typeof value.id === 'string' && value.id !== '' ? value.id : nextId('leaf');
		if (usedNodes.has(id)) id = nextId('leaf');
		usedNodes.add(id);
		usedWindows.add(windowId);
		return { type: 'leaf', id, windowId };
	}

	if (value.type !== 'split') return null;
	const orientation = value.orientation === 'vertical' ? 'vertical' : 'horizontal';
	let id = typeof value.id === 'string' && value.id !== '' ? value.id : nextId('split');
	if (usedNodes.has(id)) id = nextId('split');
	usedNodes.add(id);
	const first = restoreTree(value.first, windows, usedWindows, usedNodes, depth + 1);
	const second = restoreTree(value.second, windows, usedWindows, usedNodes, depth + 1);
	if (!first) return second;
	if (!second) return first;
	const ratio = Number(value.ratio);
	return {
		type: 'split',
		id,
		orientation,
		ratio: clampRatio(Number.isFinite(ratio) ? ratio : 0.5),
		first,
		second
	};
}

function restoreWindow(
	value: unknown,
	bounds: Rect,
	index: number,
	used: Set<string>
): WindowModel | null {
	if (!isRecord(value)) return null;
	const id = typeof value.id === 'string' ? value.id.slice(0, 200) : '';
	const appId = typeof value.appId === 'string' ? value.appId.slice(0, 200) : '';
	if (!id || !appId || REMOVED_APP_IDS.has(appId) || used.has(id)) return null;
	used.add(id);
	const title =
		typeof value.title === 'string' && value.title !== '' ? value.title.slice(0, 200) : appId;
	const icon = typeof value.icon === 'string' && value.icon !== '' ? value.icon : 'package';
	const z = Number(value.z);
	const floating = readRect(value.floating);
	return {
		id,
		appId,
		title,
		icon,
		float: value.float === true,
		floating: clampRect(floating ?? cascadeRect(index, bounds, 760, 520), bounds),
		minimized: false,
		maximized: value.maximized === true,
		z: Number.isFinite(z) ? Math.max(1, Math.trunc(z)) : 1
	};
}

function restoreWorkspace(rawWorkspaces: unknown[], index: number, bounds: Rect): WorkspaceState {
	const id = index + 1;
	const raw = rawWorkspaces.find((item) => isRecord(item) && Number(item.id) === id);
	if (!isRecord(raw)) {
		return {
			id,
			mode: 'tiling',
			tree: null,
			windows: [],
			activeWindowId: null,
			windowedLayout: false
		};
	}

	const rawWindows = Array.isArray(raw.windows) ? raw.windows.slice(0, 64) : [];
	const used = new Set<string>();
	const windows = rawWindows
		.map((value, windowIndex) => restoreWindow(value, bounds, windowIndex, used))
		.filter((win): win is WindowModel => win !== null);
	const windowMap = new Map(windows.map((win) => [win.id, win]));
	const activeWindowId =
		typeof raw.activeWindowId === 'string' && windowMap.has(raw.activeWindowId)
			? raw.activeWindowId
			: (windows[0]?.id ?? null);
	const mode = raw.mode === 'windowed' ? 'windowed' : 'tiling';
	const windowedLayout = raw.windowedLayout === true;
	const usedWindows = new Set<string>();
	const usedNodes = new Set<string>();
	let tree = restoreTree(raw.tree, windowMap, usedWindows, usedNodes);
	const inTree = new Set(listWindowIds(tree));
	for (const win of windows) {
		if (win.float || win.maximized || inTree.has(win.id)) continue;
		tree = insertMasterStack(tree, win.id, activeWindowId);
	}

	return {
		id,
		mode,
		tree,
		windows,
		activeWindowId,
		windowedLayout
	};
}

export class DesktopStore {
	workspaces = $state<WorkspaceState[]>(createWorkspaces());
	activeWorkspace = $state(1);
	bounds = $state<Rect>({ x: 0, y: 0, w: 1280, h: 800 });
	catalogApps = $state<CatalogApp[]>([]);
	gap = $state(DEFAULT_GAP);
	private zCounter = 10;
	private staticWindowZLimit = 500;

	allApps = $derived<AppDefinition[]>([
		...APP_LIST,
		...this.catalogApps.filter((app) => !(app.id in APPS)).map(catalogDefinition)
	]);

	get workspace(): WorkspaceState {
		return this.workspaces[this.activeWorkspace - 1];
	}

	get layoutBounds(): Rect {
		const inset = this.gap;
		if (this.bounds.w <= inset * 2 + 1 || this.bounds.h <= inset * 2 + 1) {
			return { x: 0, y: 0, w: this.bounds.w, h: this.bounds.h };
		}
		return {
			x: this.bounds.x + inset,
			y: this.bounds.y + inset,
			w: this.bounds.w - inset * 2,
			h: this.bounds.h - inset * 2
		};
	}

	get mode(): LayoutMode {
		return this.workspace.mode;
	}

	get windows(): WindowModel[] {
		return this.workspace.windows;
	}

	get activeWindowId(): string | null {
		return this.workspace.activeWindowId;
	}

	get activeWindow(): WindowModel | null {
		return this.workspace.windows.find((win) => win.id === this.workspace.activeWindowId) ?? null;
	}

	tiledRects = $derived.by(() => {
		if (this.workspace.mode === 'windowed') return new SvelteMap<string, Rect>();
		return new SvelteMap(collectRects(this.workspace.tree, this.layoutBounds, this.gap));
	});

	dividers = $derived.by(() => {
		if (this.workspace.mode === 'windowed') return [];
		return collectDividers(this.workspace.tree, this.layoutBounds, this.gap);
	});

	setBounds(w: number, h: number) {
		this.bounds = { x: 0, y: 0, w: Math.max(1, w), h: Math.max(1, h) };
		untrack(() => {
			for (const workspace of this.workspaces) {
				for (const window of workspace.windows) {
					window.floating = clampRect(window.floating, this.bounds);
				}
			}
		});
	}

	setWorkspace(id: number) {
		if (id >= 1 && id <= 9) this.activeWorkspace = id;
	}

	setGap(value: number) {
		this.gap = Math.max(0, Math.min(48, Math.round(value)));
	}

	setAllModes(mode: LayoutMode) {
		for (const workspace of this.workspaces) {
			workspace.mode = mode;
			if (mode === 'windowed') {
				if (!workspace.windowedLayout) {
					workspace.windows.forEach((win, index) => {
						const app = this.getApp(win.appId);
						win.floating = cascadeRect(
							index,
							this.bounds,
							app?.defaultWidth ?? 760,
							app?.defaultHeight ?? 520
						);
					});
					workspace.windowedLayout = true;
				}
			}
		}
	}

	setCatalogApps(apps: CatalogApp[]) {
		this.catalogApps = apps;
	}

	hasCatalogApp(id: string): boolean {
		return this.catalogApps.some((app) => app.id === id);
	}

	getApp(appId: string): AppDefinition | null {
		const builtIn = APPS[appId as keyof typeof APPS];
		if (builtIn) return builtIn;
		const dynamic = this.catalogApps.find((app) => app.id === appId);
		return dynamic ? catalogDefinition(dynamic) : null;
	}

	toggleWorkspaceMode() {
		const ws = this.workspace;
		ws.mode = ws.mode === 'tiling' ? 'windowed' : 'tiling';
		if (ws.mode === 'windowed' && !ws.windowedLayout) {
			ws.windows.forEach((win, index) => {
				const app = this.getApp(win.appId);
				win.floating = cascadeRect(
					index,
					this.bounds,
					app?.defaultWidth ?? 760,
					app?.defaultHeight ?? 520
				);
			});
			ws.windowedLayout = true;
		}
	}

	openApp(appId: string): WindowModel | null {
		const ws = this.workspace;
		const app = this.getApp(appId);
		if (!app) return null;
		if (app.singleInstance) {
			const existing = ws.windows.find((win) => win.appId === appId);
			if (existing) {
				this.focusWindow(existing.id);
				return existing;
			}
		}

		const window: WindowModel = {
			id: nextId('win'),
			appId,
			title: app.name,
			icon: app.icon,
			float: app.preferredMode === 'float',
			floating: cascadeRect(ws.windows.length, this.bounds, app.defaultWidth, app.defaultHeight),
			minimized: false,
			maximized: false,
			z: ++this.zCounter
		};

		ws.windows.push(window);
		if (window.float) {
			window.floating = clampRect(window.floating, this.bounds);
		} else {
			ws.tree = insertMasterStack(ws.tree, window.id, null);
			if (ws.mode === 'tiling') ws.windowedLayout = false;
		}
		ws.activeWindowId = window.id;
		return window;
	}

	openInitialApps(appIds: string[]) {
		if (this.workspace.windows.length > 0) return;
		for (const appId of appIds) {
			this.openApp(appId);
		}
		this.focusWindow(this.workspace.windows.at(-1)?.id ?? this.workspace.activeWindowId ?? '');
	}

	focusWindow(id: string) {
		const ws = this.workspace;
		const window = ws.windows.find((win) => win.id === id);
		if (!window) return;
		if (this.zCounter >= this.staticWindowZLimit) this.normalizeZOrder();
		ws.activeWindowId = id;
		window.z = ++this.zCounter;
	}

	private normalizeZOrder() {
		const windows = this.workspaces
			.flatMap((workspace) => workspace.windows)
			.sort((a, b) => a.z - b.z);
		windows.forEach((window, index) => {
			window.z = index + 1;
		});
		this.zCounter = windows.length;
	}

	closeWindow(id: string) {
		const ws = this.workspace;
		const index = ws.windows.findIndex((win) => win.id === id);
		if (index < 0) return;
		ws.tree = removeWindow(ws.tree, id);
		ws.windows.splice(index, 1);
		if (ws.activeWindowId === id) {
			ws.activeWindowId = ws.windows[index]?.id ?? ws.windows[index - 1]?.id ?? null;
		}
	}

	toggleMaximize(id: string) {
		const ws = this.workspace;
		const window = ws.windows.find((win) => win.id === id);
		if (!window) return;
		window.maximized = !window.maximized;
		if (window.maximized) {
			ws.tree = removeWindow(ws.tree, id);
		} else if (!window.float) {
			ws.tree = insertMasterStack(ws.tree, id, ws.activeWindowId);
		}
		this.focusWindow(id);
	}

	toggleFloat(id: string) {
		const ws = this.workspace;
		if (ws.mode !== 'tiling') return;
		const window = ws.windows.find((win) => win.id === id);
		if (!window) return;
		if (window.float) {
			window.float = false;
			window.maximized = false;
			ws.tree = insertMasterStack(ws.tree, id, ws.activeWindowId);
		} else {
			const rect = this.tiledRects.get(id) ?? window.floating;
			window.float = true;
			window.floating = clampRect(rect, this.bounds);
			ws.tree = removeWindow(ws.tree, id);
		}
		this.focusWindow(id);
	}

	setFloatingRect(id: string, rect: Rect) {
		const window = this.workspace.windows.find((win) => win.id === id);
		if (!window) return;
		window.floating = clampRect(rect, this.bounds);
	}

	floatWindow(id: string, at?: { x: number; y: number }) {
		const ws = this.workspace;
		const window = ws.windows.find((win) => win.id === id);
		if (!window) return;
		window.float = true;
		window.maximized = false;
		const current = this.tiledRects.get(id) ?? window.floating;
		window.floating = clampRect(
			at ? { ...current, x: at.x - current.w / 2, y: at.y - 16 } : current,
			this.bounds
		);
		ws.tree = removeWindow(ws.tree, id);
		this.focusWindow(id);
	}

	swapWindowOrder(a: string, b: string) {
		if (a === b) return;
		this.workspace.tree = swapWindows(this.workspace.tree, a, b);
		this.focusWindow(a);
	}

	moveToEdge(draggedId: string, targetId: string, edge: DropEdge) {
		const ws = this.workspace;
		if (draggedId === targetId) return;
		if (edge === 'center') {
			this.swapWindowOrder(draggedId, targetId);
			return;
		}
		const window = ws.windows.find((win) => win.id === draggedId);
		if (!window) return;
		window.float = false;
		window.maximized = false;
		let tree = removeWindow(ws.tree, draggedId);
		if (!tree) tree = insertMasterStack(null, draggedId, null);
		const orientation = edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical';
		const position = edge === 'left' || edge === 'top' ? 'first' : 'second';
		ws.tree = insertAtLeaf(tree, targetId, draggedId, orientation, position);
		this.focusWindow(draggedId);
	}

	tileFloating(id: string) {
		const ws = this.workspace;
		const window = ws.windows.find((win) => win.id === id);
		if (!window) return;
		window.float = false;
		window.maximized = false;
		ws.tree = insertMasterStack(ws.tree, id, ws.activeWindowId);
		this.focusWindow(id);
	}

	moveToWorkspace(windowId: string, workspaceId: number) {
		if (workspaceId === this.activeWorkspace) return;
		const source = this.workspace;
		const target = this.workspaces[workspaceId - 1];
		const index = source.windows.findIndex((win) => win.id === windowId);
		if (index < 0 || !target) return;
		const [window] = source.windows.splice(index, 1);
		source.tree = removeWindow(source.tree, windowId);
		if (source.activeWindowId === windowId) {
			source.activeWindowId = source.windows[0]?.id ?? null;
		}
		target.windows.push(window);
		if (target.mode === 'tiling' && !window.float && !window.maximized) {
			target.tree = insertMasterStack(target.tree, windowId, target.activeWindowId);
		} else if (target.mode === 'windowed') {
			window.float = true;
			window.floating = clampRect(window.floating, this.bounds);
		}
		target.activeWindowId = windowId;
		this.activeWorkspace = workspaceId;
		this.focusWindow(windowId);
	}

	resizeDivider(nodeId: string, ratio: number) {
		if (!this.workspace.tree) return;
		this.workspace.tree = updateRatio(this.workspace.tree, nodeId, ratio);
	}

	resetLayout() {
		const ws = this.workspace;
		ws.mode = 'tiling';
		ws.tree = null;
		ws.activeWindowId = null;
		ws.windowedLayout = false;
		for (const window of ws.windows) {
			window.float = false;
			window.maximized = false;
			ws.tree = insertMasterStack(ws.tree, window.id, ws.activeWindowId);
			ws.activeWindowId = window.id;
		}
	}

	serialize(): DesktopLayoutPayload {
		return {
			version: 1,
			activeWorkspace: this.activeWorkspace,
			workspaces: this.workspaces.map((ws): PersistedWorkspace => ({
				id: ws.id,
				mode: ws.mode,
				tree: cloneTree(ws.tree),
				windows: ws.windows.map((win) => ({ ...win, floating: { ...win.floating } })),
				activeWindowId: ws.activeWindowId,
				windowedLayout: ws.windowedLayout
			}))
		};
	}

	restoreLayout(layout: DesktopLayoutPayload, bounds: Rect) {
		const rawWorkspaces = Array.isArray(layout.workspaces) ? layout.workspaces : [];
		const workspaces = Array.from({ length: 9 }, (_, index) =>
			restoreWorkspace(rawWorkspaces, index, bounds)
		);
		this.workspaces = workspaces;
		const requestedWorkspace = Number(layout.activeWorkspace);
		this.activeWorkspace =
			Number.isInteger(requestedWorkspace) && requestedWorkspace >= 1 && requestedWorkspace <= 9
				? requestedWorkspace
				: 1;
		let highestZ = 10;
		for (const workspace of workspaces) {
			for (const win of workspace.windows) highestZ = Math.max(highestZ, win.z);
		}
		this.zCounter = highestZ;
	}

	workspaceWindowCount(id: number): number {
		return this.workspaces[id - 1]?.windows.length ?? 0;
	}
}
