<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import SpectrumEmblem from './SpectrumEmblem.svelte';

	interface Props {
		title: string;
		updated?: string;
		children: Snippet;
	}

	let { title, updated = 'November 27, 2026', children }: Props = $props();
</script>

<main class="legal-page">
	<header class="legal-top mono">
		<a href={resolve('/')}>[ back to SpectrumDesktop ]</a>
		<nav>
			<a href={resolve('/terms')}>terms</a>
			<a href={resolve('/privacy')}>privacy</a>
			<a href={resolve('/acceptable-use')}>acceptable use</a>
			<a href={resolve('/refunds')}>refunds</a>
		</nav>
	</header>
	<article class="legal-card">
		<div class="legal-mark"><SpectrumEmblem size={62} /></div>
		<p class="eyebrow mono">[ spectrumdesktop / policy ]</p>
		<h1>{title}</h1>
		<p class="updated mono">last updated {updated}</p>
		<div class="legal-body">
			{@render children()}
		</div>
	</article>
</main>

<style>
	.legal-page {
		min-height: 100vh;
		padding: 20px clamp(18px, 4vw, 48px) 60px;
		background:
			radial-gradient(circle at 20% 10%, rgba(34, 211, 238, 0.08), transparent 32%), var(--forge-bg);
	}

	.legal-top {
		display: flex;
		justify-content: space-between;
		gap: 16px;
		width: min(880px, 100%);
		margin: 0 auto 18px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.legal-top nav {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
	}

	.legal-top a {
		color: var(--forge-text-dim);
	}

	.legal-top a:hover {
		color: var(--forge-cyan);
	}

	.legal-card {
		width: min(880px, 100%);
		margin: 0 auto;
		padding: clamp(24px, 4vw, 44px);
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
		box-shadow: var(--forge-shadow);
	}

	.legal-mark {
		margin-bottom: 4px;
	}

	.eyebrow {
		color: var(--forge-cyan);
		font-size: 10px;
		letter-spacing: 0.14em;
		text-transform: uppercase;
	}

	h1 {
		margin-top: 8px;
		color: var(--forge-white);
		font-size: clamp(30px, 4vw, 46px);
		letter-spacing: -0.035em;
	}

	.updated {
		margin-top: 8px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.legal-body {
		max-width: 720px;
		margin-top: 26px;
		color: var(--forge-text);
		font-size: 13px;
		line-height: 1.72;
	}

	.legal-body :global(h2) {
		margin: 26px 0 8px;
		color: var(--forge-white);
		font-size: 16px;
		font-weight: 500;
	}

	.legal-body :global(p) {
		margin: 10px 0;
	}

	.legal-body :global(ul) {
		margin: 10px 0;
		padding-left: 20px;
	}

	.legal-body :global(li) {
		margin: 5px 0;
	}

	.legal-body :global(a) {
		color: var(--forge-cyan);
	}
</style>
