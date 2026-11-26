<script lang="ts">
	import '../app.css';
	import favicon from '../lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<meta name="theme-color" content="#0f1115" />
	<meta
		name="description"
		content="ForgeDesktop is a browser-native desktop for radio, satellites, and the tools that decode them."
	/>
	<title>ForgeDesktop</title>
</svelte:head>

{@render children()}
