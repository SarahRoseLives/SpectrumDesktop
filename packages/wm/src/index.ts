export type Orientation = 'horizontal' | 'vertical';
export type DropEdge = 'left' | 'right' | 'top' | 'bottom' | 'center';

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface WindowModel {
	id: string;
	appId: string;
	title: string;
	icon: string;
	float: boolean;
	floating: Rect;
	minimized: boolean;
	maximized: boolean;
	z: number;
}

export interface SplitNode {
	type: 'split';
	id: string;
	orientation: Orientation;
	ratio: number;
	first: LayoutNode;
	second: LayoutNode;
}

export interface LeafNode {
	type: 'leaf';
	id: string;
	windowId: string;
}

export type LayoutNode = SplitNode | LeafNode;

export interface Divider {
	nodeId: string;
	orientation: Orientation;
	container: Rect;
	ratio: number;
}

let idCounter = 0;

export function nextId(prefix: string): string {
	idCounter += 1;
	return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export function makeLeaf(windowId: string): LeafNode {
	return { type: 'leaf', id: nextId('leaf'), windowId };
}

export function makeSplit(
	orientation: Orientation,
	ratio: number,
	first: LayoutNode,
	second: LayoutNode
): SplitNode {
	return {
		type: 'split',
		id: nextId('split'),
		orientation,
		ratio: clampRatio(ratio),
		first,
		second
	};
}

export function clampRatio(ratio: number): number {
	return Math.min(0.88, Math.max(0.12, ratio));
}

export function findLeaf(node: LayoutNode | null, windowId: string): LeafNode | null {
	if (!node) return null;
	if (node.type === 'leaf') return node.windowId === windowId ? node : null;
	return findLeaf(node.first, windowId) ?? findLeaf(node.second, windowId);
}

export function listWindowIds(node: LayoutNode | null): string[] {
	if (!node) return [];
	if (node.type === 'leaf') return [node.windowId];
	return [...listWindowIds(node.first), ...listWindowIds(node.second)];
}

export function replaceNode(
	node: LayoutNode,
	targetId: string,
	replacement: LayoutNode | null
): LayoutNode | null {
	if (node.id === targetId) return replacement;
	if (node.type === 'leaf') return node;
	const first = replaceNode(node.first, targetId, replacement);
	const second = replaceNode(node.second, targetId, replacement);
	if (!first && !second) return null;
	if (!first) return second;
	if (!second) return first;
	return { ...node, first, second };
}

export function insertMasterStack(
	tree: LayoutNode | null,
	newWindowId: string,
	activeWindowId?: string | null
): LayoutNode {
	if (!tree) return makeLeaf(newWindowId);

	if (activeWindowId && findLeaf(tree, activeWindowId)) {
		return insertAtLeaf(tree, activeWindowId, newWindowId, 'horizontal', 'second');
	}

	if (tree.type === 'leaf') {
		return makeSplit('horizontal', 0.62, tree, makeLeaf(newWindowId));
	}

	const stack = getRightmostLeaf(tree.second);
	if (stack) {
		return replaceNode(tree, stack.id, makeSplit('vertical', 0.5, stack, makeLeaf(newWindowId))) ?? tree;
	}

	return makeSplit('horizontal', 0.5, tree, makeLeaf(newWindowId));
}

function getRightmostLeaf(node: LayoutNode): LeafNode | null {
	if (node.type === 'leaf') return node;
	return getRightmostLeaf(node.second) ?? getRightmostLeaf(node.first);
}

export function insertAtLeaf(
	tree: LayoutNode,
	targetWindowId: string,
	newWindowId: string,
	orientation: Orientation,
	position: 'first' | 'second'
): LayoutNode {
	const target = findLeaf(tree, targetWindowId);
	if (!target) return insertMasterStack(tree, newWindowId);
	const newLeaf = makeLeaf(newWindowId);
	const split =
		position === 'first'
			? makeSplit(orientation, 0.5, newLeaf, target)
			: makeSplit(orientation, 0.5, target, newLeaf);
	return replaceNode(tree, target.id, split) ?? tree;
}

export function removeWindow(tree: LayoutNode | null, windowId: string): LayoutNode | null {
	if (!tree) return null;
	const leaf = findLeaf(tree, windowId);
	if (!leaf) return tree;
	return replaceNode(tree, leaf.id, null);
}

export function swapWindows(tree: LayoutNode | null, a: string, b: string): LayoutNode | null {
	if (!tree || a === b) return tree;
	const leafA = findLeaf(tree, a);
	const leafB = findLeaf(tree, b);
	if (!leafA || !leafB) return tree;
	const swapped = replaceNode(tree, leafA.id, { ...leafA, windowId: b });
	return swapped ? replaceNode(swapped, leafB.id, { ...leafB, windowId: a }) : tree;
}

export function updateRatio(tree: LayoutNode, nodeId: string, ratio: number): LayoutNode {
	if (tree.type === 'leaf') return tree;
	if (tree.id === nodeId) return { ...tree, ratio: clampRatio(ratio) };
	return {
		...tree,
		first: updateRatio(tree.first, nodeId, ratio),
		second: updateRatio(tree.second, nodeId, ratio)
	};
}

export function collectRects(
	tree: LayoutNode | null,
	bounds: Rect,
	gap = 8,
	result: Map<string, Rect> = new Map()
): Map<string, Rect> {
	if (!tree) return result;
	if (tree.type === 'leaf') {
		result.set(tree.windowId, bounds);
		return result;
	}

	if (tree.orientation === 'horizontal') {
		const usable = Math.max(0, bounds.w - gap);
		const firstWidth = Math.round(usable * tree.ratio);
		collectRects(
			tree.first,
			{ x: bounds.x, y: bounds.y, w: firstWidth, h: bounds.h },
			gap,
			result
		);
		collectRects(
			tree.second,
			{ x: bounds.x + firstWidth + gap, y: bounds.y, w: usable - firstWidth, h: bounds.h },
			gap,
			result
		);
	} else {
		const usable = Math.max(0, bounds.h - gap);
		const firstHeight = Math.round(usable * tree.ratio);
		collectRects(
			tree.first,
			{ x: bounds.x, y: bounds.y, w: bounds.w, h: firstHeight },
			gap,
			result
		);
		collectRects(
			tree.second,
			{ x: bounds.x, y: bounds.y + firstHeight + gap, w: bounds.w, h: usable - firstHeight },
			gap,
			result
		);
	}

	return result;
}

export function collectDividers(
	tree: LayoutNode | null,
	bounds: Rect,
	gap = 8,
	result: Divider[] = []
): Divider[] {
	if (!tree || tree.type === 'leaf') return result;

	if (tree.orientation === 'horizontal') {
		const usable = Math.max(0, bounds.w - gap);
		const firstWidth = Math.round(usable * tree.ratio);
		const first = { x: bounds.x, y: bounds.y, w: firstWidth, h: bounds.h };
		const second = {
			x: bounds.x + firstWidth + gap,
			y: bounds.y,
			w: usable - firstWidth,
			h: bounds.h
		};
		result.push({
			nodeId: tree.id,
			orientation: 'horizontal',
			container: { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h },
			ratio: tree.ratio
		});
		collectDividers(tree.first, first, gap, result);
		collectDividers(tree.second, second, gap, result);
	} else {
		const usable = Math.max(0, bounds.h - gap);
		const firstHeight = Math.round(usable * tree.ratio);
		const first = { x: bounds.x, y: bounds.y, w: bounds.w, h: firstHeight };
		const second = {
			x: bounds.x,
			y: bounds.y + firstHeight + gap,
			w: bounds.w,
			h: usable - firstHeight
		};
		result.push({
			nodeId: tree.id,
			orientation: 'vertical',
			container: { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h },
			ratio: tree.ratio
		});
		collectDividers(tree.first, first, gap, result);
		collectDividers(tree.second, second, gap, result);
	}

	return result;
}

export function resizeRatioFromPointer(
	divider: Divider,
	clientX: number,
	clientY: number,
	boundsOriginX: number,
	boundsOriginY: number,
	gap = 8
): number {
	const x = clientX - boundsOriginX;
	const y = clientY - boundsOriginY;
	const container = divider.container;
	if (divider.orientation === 'horizontal') {
		const usable = Math.max(1, container.w - gap);
		return clampRatio((x - container.x) / usable);
	}
	const usable = Math.max(1, container.h - gap);
	return clampRatio((y - container.y) / usable);
}

export function dropEdge(rect: Rect, x: number, y: number): DropEdge {
	const thresholdX = Math.max(18, rect.w * 0.22);
	const thresholdY = Math.max(18, rect.h * 0.22);
	const nearLeft = x - rect.x < thresholdX;
	const nearRight = rect.x + rect.w - x < thresholdX;
	const nearTop = y - rect.y < thresholdY;
	const nearBottom = rect.y + rect.h - y < thresholdY;

	if (nearLeft && !nearRight) return 'left';
	if (nearRight && !nearLeft) return 'right';
	if (nearTop && !nearBottom) return 'top';
	if (nearBottom && !nearTop) return 'bottom';
	return 'center';
}

export function cascadeRect(index: number, bounds: Rect, width = 760, height = 520): Rect {
	const w = Math.min(width, Math.max(360, Math.round(bounds.w * 0.64)));
	const h = Math.min(height, Math.max(260, Math.round(bounds.h * 0.64)));
	const offset = (index % 6) * 38;
	return {
		x: Math.min(Math.max(0, 56 + offset), Math.max(0, bounds.w - w)),
		y: Math.min(Math.max(0, 42 + offset), Math.max(0, bounds.h - h)),
		w,
		h
	};
}
