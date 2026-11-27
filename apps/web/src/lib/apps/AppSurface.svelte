<script lang="ts">
	import type { Session } from '../api';
	import type { DesktopStore } from '../desktop/desktop.svelte';
	import WelcomeApp from './WelcomeApp.svelte';
	import ConsoleApp from './ConsoleApp.svelte';
	import AdminApp from './AdminApp.svelte';
	import StripeApp from './StripeApp.svelte';
	import EmailApp from './EmailApp.svelte';
	import SettingsApp from './SettingsApp.svelte';
	import RtlTestApp from './RtlTestApp.svelte';
	import HackrfTestApp from './HackrfTestApp.svelte';
	import DynamicApp from './DynamicApp.svelte';

	interface Props {
		appId: string;
		store: DesktopStore;
		session: Session;
		onOpen: (appId: string) => void;
	}

	let { appId, store, session, onOpen }: Props = $props();
	let dynamicApp = $derived(store.catalogApps.find((app) => app.id === appId) ?? null);
</script>

{#if appId === 'welcome'}
	<WelcomeApp
		windowCount={store.windows.length}
		workspace={store.activeWorkspace}
		mode={store.mode}
		{session}
		{onOpen}
	/>
{:else if appId === 'console'}
	<ConsoleApp {session} {onOpen} />
{:else if appId === 'admin'}
	<AdminApp {session} />
{:else if appId === 'stripe'}
	<StripeApp {session} />
{:else if appId === 'email'}
	<EmailApp {session} />
{:else if appId === 'settings'}
	<SettingsApp {store} {session} {onOpen} />
{:else if appId === 'rtltest'}
	<RtlTestApp />
{:else if appId === 'hackrftest'}
	<HackrfTestApp />
{:else if dynamicApp}
	<DynamicApp app={dynamicApp} {session} />
{:else}
	<div class="missing">
		<p class="mono">[ app unavailable ]</p>
		<span>This catalog entry is no longer visible to this account.</span>
	</div>
{/if}

<style>
	.missing {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 100%;
		color: var(--forge-text-dim);
		font-size: 11px;
	}

	.mono {
		font-family: var(--forge-font-mono);
		color: var(--forge-amber);
		font-size: 10px;
	}
</style>
