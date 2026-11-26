<script lang="ts">
	import { onMount } from 'svelte';
	import type { CatalogApp, Session } from '../api';

	interface Props {
		app: CatalogApp;
		session: Session;
	}

	let { app, session }: Props = $props();
	let frame = $state<HTMLIFrameElement | null>(null);
	let ready = $state(false);

	let appOrigin = $derived(new URL(app.assetBase).origin);

	function sendInit() {
		frame?.contentWindow?.postMessage(
			{
				type: 'forge:init',
				app: { id: app.id, version: app.version },
				session: {
					id: session.user.id,
					name: session.user.name,
					role: session.user.role,
					email: session.user.email,
					mode: session.mode,
					expiresAt: session.expiresAt
				}
			},
			appOrigin
		);
	}

	onMount(() => {
		const onMessage = (event: MessageEvent) => {
			if (event.origin !== appOrigin) return;
			const data = event.data as { type?: unknown } | null;
			if (data?.type === 'forge:ready') {
				ready = true;
				sendInit();
			}
		};
		window.addEventListener('message', onMessage);
		return () => window.removeEventListener('message', onMessage);
	});
</script>

<div class="dynamic-app">
	{#if !ready}
		<div class="loading mono">[ loading {app.name} ]</div>
	{/if}
	<iframe
		bind:this={frame}
		src={`${app.assetBase}${app.entry}`}
		title={app.name}
		sandbox="allow-scripts allow-same-origin allow-forms"
		onload={sendInit}
	></iframe>
</div>

<style>
	.dynamic-app {
		position: relative;
		height: 100%;
		min-height: 0;
		background: #0a0c0f;
	}

	iframe {
		display: block;
		width: 100%;
		height: 100%;
		border: 0;
		background: #0a0c0f;
	}

	.loading {
		position: absolute;
		top: 8px;
		left: 10px;
		z-index: 1;
		padding: 3px 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 9px;
		pointer-events: none;
	}
</style>
