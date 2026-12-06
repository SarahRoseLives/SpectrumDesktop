<script lang="ts">
	import { onMount } from 'svelte';
	import type { AppDefinition } from '../desktop/apps';
	import Icon from './Icon.svelte';

	interface Props {
		app: AppDefinition;
		x: number;
		y: number;
		onOpen: () => void;
		onOpenNew: () => void;
		onCredits: () => void;
		onClose: () => void;
	}

	let { app, x, y, onOpen, onOpenNew, onCredits, onClose }: Props = $props();
	let menuEl = $state<HTMLDivElement | null>(null);
	let openButton = $state<HTMLButtonElement | null>(null);
	let left = $state(0);
	let top = $state(0);
	let placed = $state(false);

	$effect(() => {
		const element = menuEl;
		if (!element) return;
		// The shell applies CSS zoom to <html>. clientX/clientY are viewport
		// pixels, while fixed-position left/top inside the zoomed document are
		// layout pixels. Convert both the pointer and viewport before clamping.
		const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
		const layoutX = x / zoom;
		const layoutY = y / zoom;
		const viewportWidth = window.innerWidth / zoom;
		const viewportHeight = window.innerHeight / zoom;
		left = Math.max(8, Math.min(layoutX, viewportWidth - element.offsetWidth - 8));
		top = Math.max(8, Math.min(layoutY, viewportHeight - element.offsetHeight - 8));
		placed = true;
	});

	function onPointerDown(event: PointerEvent) {
		if (menuEl && !menuEl.contains(event.target as Node)) onClose();
	}

	function onKeyDown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		onClose();
	}

	onMount(() => {
		openButton?.focus();
	});
</script>

<svelte:window onpointerdown={onPointerDown} onkeydown={onKeyDown} onresize={onClose} />

<div
	bind:this={menuEl}
	class="app-context-menu"
	style:left={`${left}px`}
	style:top={`${top}px`}
	style:visibility={placed ? 'visible' : 'hidden'}
	role="menu"
	tabindex="-1"
	aria-label={`${app.shortName} actions`}
	oncontextmenu={(event) => event.preventDefault()}
>
	<div class="menu-head">
		<span class="menu-icon" style:color={app.accent}><Icon name={app.icon} size={14} /></span>
		<strong>{app.shortName}</strong>
	</div>
	<button bind:this={openButton} type="button" role="menuitem" onclick={onOpen}>
		<span>open</span>
		<kbd>focus</kbd>
	</button>
	<button type="button" role="menuitem" onclick={onOpenNew}>
		<span>open in new window</span>
		<kbd>new</kbd>
	</button>
	<button type="button" role="menuitem" onclick={onCredits}>
		<span>credits &amp; licenses</span>
		<kbd>info</kbd>
	</button>
</div>

<style>
	.app-context-menu {
		position: fixed;
		z-index: 80;
		min-width: 218px;
		border: 1px solid var(--forge-border);
		background: rgba(16, 19, 24, 0.99);
		box-shadow: var(--forge-shadow);
		font-family: var(--forge-font-mono);
	}

	.menu-head {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-bottom: 1px solid var(--forge-border);
		color: var(--forge-white);
	}

	.menu-head strong {
		overflow: hidden;
		font-size: 10px;
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.menu-icon {
		display: grid;
		place-items: center;
		width: 20px;
		height: 20px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
	}

	button {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		width: 100%;
		padding: 8px 10px;
		border: 0;
		border-bottom: 1px solid var(--forge-border-soft);
		background: transparent;
		color: var(--forge-text);
		font-family: var(--forge-font-mono);
		font-size: 10px;
		text-align: left;
	}

	button:last-child {
		border-bottom: 0;
	}

	button:hover,
	button:focus-visible {
		outline: none;
		background: var(--forge-pane-raised);
		color: var(--forge-cyan);
	}

	kbd {
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 8px;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}
</style>
