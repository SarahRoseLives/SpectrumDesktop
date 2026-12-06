<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Rect, WindowModel } from '@forge/wm';
	import { APPS, type AppId } from '../desktop/apps';
	import type { LayoutMode } from '../desktop/desktop.svelte';
	import type { ResizeDirection } from '../desktop/window-types';
	import Icon from './Icon.svelte';

	interface Props {
		window: WindowModel;
		rect: Rect;
		active: boolean;
		dragging: boolean;
		hidden?: boolean;
		mode: LayoutMode;
		onFocus: (id: string) => void;
		onContextMenu: (event: MouseEvent, window: WindowModel) => void;
		onClose: (id: string) => void;
		onHistory?: () => void;
		onMaximize: (id: string) => void;
		onFloat: (id: string) => void;
		onTitlePointerDown: (event: PointerEvent, id: string) => void;
		onResizePointerDown: (event: PointerEvent, id: string, direction: ResizeDirection) => void;
		children: Snippet;
	}

	let {
		window,
		rect,
		active,
		dragging,
		hidden = false,
		mode,
		onFocus,
		onContextMenu,
		onClose,
		onHistory,
		onMaximize,
		onFloat,
		onTitlePointerDown,
		onResizePointerDown,
		children
	}: Props = $props();

	let accent = $derived(APPS[window.appId as AppId]?.accent ?? 'var(--forge-pink)');
	let floating = $derived(mode === 'windowed' || window.float || window.maximized);
</script>

<article
	class:active
	class:dragging
	class:hidden
	class:floating
	class:maximized={window.maximized}
	class="window"
	style:left={`${rect.x}px`}
	style:top={`${rect.y}px`}
	style:width={`${rect.w}px`}
	style:height={`${rect.h}px`}
	style:z-index={window.z}
	style:--accent={accent}
	aria-label={window.title}
	aria-hidden={hidden}
	inert={hidden}
	onpointerdown={() => onFocus(window.id)}
>
	<header
		class="titlebar"
		role="toolbar"
		tabindex="-1"
		aria-label={`${window.title} window controls`}
		onpointerdown={(event) => {
			if (event.button !== 0) return;
			event.stopPropagation();
			onTitlePointerDown(event, window.id);
		}}
		oncontextmenu={(event) => {
			event.preventDefault();
			event.stopPropagation();
			onContextMenu(event, window);
		}}
	>
		<div class="title-left">
			<span class="app-mark"><Icon name={window.icon} size={12} /></span>
			<span class="title">{window.title}</span>
			<span class="title-mode mono">
				{window.maximized ? 'MAX' : window.float || mode === 'windowed' ? 'FLOAT' : 'TILE'}
			</span>
		</div>
		<div class="window-actions">
			{#if onHistory}
				<button
					class="window-action history"
					title="Open decoder history"
					onpointerdown={(event) => event.stopPropagation()}
					onclick={(event) => {
						event.stopPropagation();
						onHistory?.();
					}}
				>
					<Icon name="history" size={12} />
				</button>
			{/if}
			{#if mode === 'tiling' && !window.maximized}
				<button
					class="window-action"
					title={window.float ? 'Tile window' : 'Float window'}
					onpointerdown={(event) => event.stopPropagation()}
					onclick={(event) => {
						event.stopPropagation();
						onFloat(window.id);
					}}
				>
					<Icon name="float" size={12} />
				</button>
			{/if}
			<button
				class="window-action"
				title={window.maximized ? 'Restore window' : 'Maximize window'}
				onpointerdown={(event) => event.stopPropagation()}
				onclick={(event) => {
					event.stopPropagation();
					onMaximize(window.id);
				}}
			>
				<Icon name="maximize" size={11} />
			</button>
			<button
				class="window-action close"
				title="Close window"
				onpointerdown={(event) => event.stopPropagation()}
				onclick={(event) => {
					event.stopPropagation();
					onClose(window.id);
				}}
			>
				<Icon name="x" size={11} />
			</button>
		</div>
	</header>

	<div class="content">
		{@render children()}
	</div>

	{#if floating && !window.maximized}
		{#each ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as direction (direction)}
			<button
				class={`resize-handle ${direction}`}
				aria-label={`Resize ${direction}`}
				tabindex="-1"
				onpointerdown={(event) => {
					event.preventDefault();
					event.stopPropagation();
					onResizePointerDown(event, window.id, direction as ResizeDirection);
				}}
			></button>
		{/each}
	{/if}
</article>

<style>
	.window {
		position: absolute;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
		box-shadow: 0 12px 34px rgba(0, 0, 0, 0.28);
		opacity: var(--forge-window-opacity, 1);
		overflow: hidden;
		transition:
			left 150ms ease,
			top 150ms ease,
			width 150ms ease,
			height 150ms ease,
			border-color 120ms ease,
			box-shadow 120ms ease;
	}

	.window.active {
		border-color: color-mix(in srgb, var(--accent) 62%, var(--forge-border));
		box-shadow:
			0 0 0 1px color-mix(in srgb, var(--accent) 24%, transparent),
			0 18px 48px rgba(0, 0, 0, 0.42);
	}

	.window.dragging {
		transition: none;
	}

	.window.floating {
		box-shadow: var(--forge-shadow);
	}

	.window.maximized {
		transition: none;
	}

	.window.hidden {
		visibility: hidden;
		pointer-events: none;
	}

	.titlebar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: var(--forge-titlebar);
		flex: 0 0 var(--forge-titlebar);
		padding: 0 5px 0 9px;
		border-bottom: 1px solid var(--forge-border);
		background:
			linear-gradient(90deg, color-mix(in srgb, var(--accent) 7%, transparent), transparent 46%),
			var(--forge-header);
		cursor: grab;
		user-select: none;
		touch-action: none;
	}

	.titlebar:active {
		cursor: grabbing;
	}

	.title-left {
		display: flex;
		align-items: center;
		gap: 7px;
		min-width: 0;
	}

	.app-mark {
		display: grid;
		place-items: center;
		color: var(--accent);
	}

	.title {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--forge-font-mono);
		font-size: 11px;
		color: var(--forge-text);
	}

	.title-mode {
		padding: 1px 4px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.08em;
		opacity: 0;
	}

	.window:hover .title-mode,
	.window.active .title-mode {
		opacity: 1;
	}

	.window-actions {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	.window-action {
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--forge-text-dim);
	}

	.window-action:hover {
		border-color: var(--forge-border);
		background: var(--forge-pane-raised);
		color: var(--forge-white);
	}

	.window-action.close:hover {
		border-color: rgba(239, 68, 68, 0.45);
		background: rgba(239, 68, 68, 0.12);
		color: var(--forge-red);
	}

	.content {
		position: relative;
		flex: 1;
		min-height: 0;
		overflow: hidden;
		background: var(--forge-pane);
	}

	.resize-handle {
		position: absolute;
		z-index: 5;
		border: 0;
		background: transparent;
	}

	.resize-handle.n,
	.resize-handle.s {
		left: 6px;
		right: 6px;
		height: 5px;
		cursor: ns-resize;
	}

	.resize-handle.n {
		top: 0;
	}

	.resize-handle.s {
		bottom: 0;
	}

	.resize-handle.e,
	.resize-handle.w {
		top: 6px;
		bottom: 6px;
		width: 5px;
		cursor: ew-resize;
	}

	.resize-handle.e {
		right: 0;
	}

	.resize-handle.w {
		left: 0;
	}

	.resize-handle.ne,
	.resize-handle.nw,
	.resize-handle.se,
	.resize-handle.sw {
		width: 10px;
		height: 10px;
	}

	.resize-handle.ne {
		top: 0;
		right: 0;
		cursor: nesw-resize;
	}

	.resize-handle.nw {
		top: 0;
		left: 0;
		cursor: nwse-resize;
	}

	.resize-handle.se {
		right: 0;
		bottom: 0;
		cursor: nwse-resize;
	}

	.resize-handle.sw {
		left: 0;
		bottom: 0;
		cursor: nesw-resize;
	}

	@media (max-width: 700px) {
		.title-mode {
			display: none;
		}
	}
</style>
