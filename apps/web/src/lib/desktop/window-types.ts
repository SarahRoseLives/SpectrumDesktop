import type { LayoutNode, WindowModel } from '@forge/wm';

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export interface PersistedWorkspace {
	id: number;
	mode: 'tiling' | 'windowed';
	tree: LayoutNode | null;
	windows: WindowModel[];
	activeWindowId: string | null;
	windowedLayout: boolean;
}

export interface DesktopLayoutPayload {
	version: 1;
	activeWorkspace: number;
	workspaces: PersistedWorkspace[];
}
