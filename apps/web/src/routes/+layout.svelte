<script lang="ts">
	import '../app.css';
	import favicon from '../lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<meta name="theme-color" content="#070b10" />
	<meta
		name="description"
		content="SpectrumDesktop is a browser-native desktop for radio, satellites, and the tools that decode them."
	/>
	<title>SpectrumDesktop</title>
</svelte:head>

{@render children()}
