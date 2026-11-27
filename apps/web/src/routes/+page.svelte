<script lang="ts">
	import { onMount } from 'svelte';
	import type { AuthInput, Session } from '../lib/api';
	import { completeBillingCheckout, getHealth, verifyEmail } from '../lib/api';
	import { authenticateSession, logoutSession, restoreSession, startGuest } from '../lib/session';
	import BootScreen from '../lib/components/BootScreen.svelte';
	import LoginScreen from '../lib/components/LoginScreen.svelte';
	import Desktop from '../lib/components/Desktop.svelte';
	import BillingGate from '../lib/components/BillingGate.svelte';

	type Phase = 'boot' | 'login' | 'desktop';

	let phase = $state<Phase>('boot');
	let session = $state<Session | null>(null);
	let pendingSession = $state<Session | null>(null);
	let apiOnline = $state(false);
	let booted = $state(false);
	let restoring = $state(true);
	let loginNotice = $state('');

	onMount(() => {
		const params = new URLSearchParams(location.search);
		if (import.meta.env.DEV && params.get('boot') === 'skip') {
			booted = true;
		}
		const checkout = params.get('checkout');
		const checkoutToken = params.get('token');
		const verifyToken = params.get('verify');
		if (params.get('reset') === 'success') {
			loginNotice = 'password updated; sign in with your new password';
		}
		void (async () => {
			if (verifyToken) {
				try {
					await verifyEmail(verifyToken);
					loginNotice = 'email verified; welcome aboard';
				} catch (err) {
					loginNotice = err instanceof Error ? err.message : 'could not verify email';
				}
				history.replaceState(null, '', window.location.pathname);
			}
			const health = await getHealth();
			apiOnline = health !== null;
			if (checkout === 'success' && checkoutToken) {
				try {
					pendingSession = await completeBillingCheckout(checkoutToken);
				} catch (err) {
					loginNotice = err instanceof Error ? err.message : 'could not complete checkout';
					pendingSession = await restoreSession();
				}
			} else {
				pendingSession = await restoreSession();
				if (checkout === 'cancelled') {
					loginNotice = 'checkout cancelled; no charge was made';
				}
			}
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
		const result = await authenticateSession(input);
		apiOnline = true;
		if ('checkoutUrl' in result) {
			window.location.assign(result.checkoutUrl);
			return;
		}
		session = result;
		pendingSession = result;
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
	<LoginScreen
		{apiOnline}
		{loginNotice}
		onAuthenticate={handleAuthenticate}
		onGuest={handleGuest}
	/>
{:else if session}
	{#if session.mode === 'account' && !session.entitled}
		<BillingGate {session} onLogout={handleLogout} />
	{:else}
		<Desktop {session} {apiOnline} onLogout={handleLogout} onExpire={handleExpire} />
	{/if}
{/if}
