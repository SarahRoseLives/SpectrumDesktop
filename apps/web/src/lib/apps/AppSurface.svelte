<script lang="ts">
	import type { Session } from '../api';
	import type { DesktopStore } from '../desktop/desktop.svelte';
	import WelcomeApp from './WelcomeApp.svelte';
	import AdminApp from './AdminApp.svelte';
	import StripeApp from './StripeApp.svelte';
	import EmailApp from './EmailApp.svelte';
	import SettingsApp from './SettingsApp.svelte';
	import CreditsApp from './CreditsApp.svelte';
	import TaskManagerApp from './TaskManagerApp.svelte';
	import RtlTestApp from './RtlTestApp.svelte';
	import HackrfTestApp from './HackrfTestApp.svelte';
	import DynamicApp from './DynamicApp.svelte';
	import PremiumGuard from './PremiumGuard.svelte';
	import PremiumApp from './PremiumApp.svelte';
	import PatreonApp from './PatreonApp.svelte';

	interface Props {
		appId: string;
		store: DesktopStore;
		session: Session;
		onOpen: (appId: string) => void;
	}

	let { appId, store, session, onOpen }: Props = $props();
	let dynamicApp = $derived(store.catalogApps.find((app) => app.id === appId) ?? null);
</script>

<svelte:boundary onerror={(error) => console.error(`app ${appId} failed`, error)}>
	{#if appId === 'welcome'}
		<WelcomeApp
			{store}
			windowCount={store.windows.length}
			workspace={store.activeWorkspace}
			mode={store.mode}
			{session}
			{onOpen}
		/>
	{:else if appId === 'admin'}
		<AdminApp {session} {store} {onOpen} />
	{:else if appId === 'stripe'}
		<StripeApp {session} />
	{:else if appId === 'email'}
		<EmailApp {session} />
	{:else if appId === 'settings'}
		<SettingsApp {store} {session} {onOpen} />
	{:else if appId === 'credits'}
		<CreditsApp />
	{:else if appId === 'taskmanager'}
		<TaskManagerApp {store} {session} />
	{:else if appId === 'rtltest'}
		<RtlTestApp />
	{:else if appId === 'hackrftest'}
		<HackrfTestApp />
	{:else if appId === 'premium'}
		<PremiumApp {session} />
	{:else if appId === 'patreon'}
		<PatreonApp {session} />
	{:else if dynamicApp}
		<PremiumGuard app={dynamicApp} {session} {onOpen}>
			<DynamicApp app={dynamicApp} {session} {onOpen} />
		</PremiumGuard>
	{:else}
		<div class="missing">
			<p class="mono">[ app unavailable ]</p>
			<span>This catalog entry is no longer visible to this account.</span>
		</div>
	{/if}

	{#snippet failed(error, reset)}
		<div class="crashed">
			<p class="mono">[ app crashed ]</p>
			<strong>{appId} stopped unexpectedly.</strong>
			<span>{error instanceof Error ? error.message : String(error)}</span>
			<button class="mono" onclick={reset}>[ reload app ]</button>
		</div>
	{/snippet}
</svelte:boundary>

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

	.crashed {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 100%;
		padding: 24px;
		text-align: center;
		background: var(--forge-pane);
		color: var(--forge-text-dim);
		font-size: 11px;
	}

	.crashed strong {
		color: var(--forge-white);
		font-size: 13px;
		font-weight: 500;
	}

	.crashed button {
		margin-top: 6px;
		padding: 7px 9px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-size: 9px;
	}
</style>
