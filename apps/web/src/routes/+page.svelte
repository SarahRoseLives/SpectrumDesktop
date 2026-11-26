<script lang="ts">
	import { onMount } from 'svelte';
	import type { AuthInput, Session } from '../lib/api';
	import { getHealth } from '../lib/api';
	import { authenticateSession, logoutSession, restoreSession, startGuest } from '../lib/session';
	import BootScreen from '../lib/components/BootScreen.svelte';
	import LoginScreen from '../lib/components/LoginScreen.svelte';
	import Desktop from '../lib/components/Desktop.svelte';

	type Phase = 'boot' | 'login' | 'desktop';

	let phase = $state<Phase>('boot');
	let session = $state<Session | null>(null);
	let pendingSession = $state<Session | null>(null);
	let apiOnline = $state(false);
	let booted = $state(false);
	let restoring = $state(true);

	onMount(() => {
		if (import.meta.env.DEV && new URLSearchParams(location.search).get('boot') === 'skip') {
			booted = true;
		}
		void (async () => {
			const health = await getHealth();
			apiOnline = health !== null;
			pendingSession = await restoreSession();
			restoring = false;
		})();
	});

	$effect(() => {
		if (!booted || restoring) return;
		if (pendingSession) {
			session = pendingSession;
			phase = 'desktop';
		} else {
			phase = 'login';
		}
	});

	async function handleAuthenticate(input: AuthInput) {
		const next = await authenticateSession(input);
		apiOnline = true;
		session = next;
		pendingSession = next;
		phase = 'desktop';
	}

	async function handleGuest() {
		const next = await startGuest();
		apiOnline = true;
		session = next;
		pendingSession = next;
		phase = 'desktop';
	}

	async function handleLogout() {
		await logoutSession();
		session = null;
		pendingSession = null;
		phase = 'login';
	}

	function handleBootComplete() {
		booted = true;
	}

	function handleExpire() {
		void handleLogout();
	}
</script>

{#if phase === 'boot'}
	<BootScreen onComplete={handleBootComplete} />
{:else if phase === 'login' && !session}
	<LoginScreen {apiOnline} onAuthenticate={handleAuthenticate} onGuest={handleGuest} />
{:else if session}
	<Desktop {session} {apiOnline} onLogout={handleLogout} onExpire={handleExpire} />
{/if}
