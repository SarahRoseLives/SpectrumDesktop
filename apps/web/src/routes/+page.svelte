<script lang="ts">
	import { onMount } from 'svelte';
	import type { AuthInput, Session } from '../lib/api';
	import { completeBillingCheckout, getHealth, verifyEmail } from '../lib/api';
	import { authenticateSession, logoutSession, restoreSession } from '../lib/session';
	import BootScreen from '../lib/components/BootScreen.svelte';
	import LoginScreen from '../lib/components/LoginScreen.svelte';
	import Desktop from '../lib/components/Desktop.svelte';
	import { applyUiScale, cachedUiScale } from '../lib/accessibility';

	type Phase = 'boot' | 'login' | 'desktop';

	let phase = $state<Phase>('boot');
	let session = $state<Session | null>(null);
	let pendingSession = $state<Session | null>(null);
	let apiOnline = $state(false);
	const initialParams = new URLSearchParams(
		typeof window === 'undefined' ? '' : window.location.search
	);
	const skipBoot = initialParams.get('standalone') === '1' && Boolean(initialParams.get('app'));
	let booted = $state(skipBoot);
	let restoring = $state(true);
	let loginNotice = $state('');

	onMount(() => {
		applyUiScale(cachedUiScale());
		const params = new URLSearchParams(location.search);
		if (import.meta.env.DEV && params.get('boot') === 'skip') {
			booted = true;
		}
		const checkout = params.get('checkout');
		const checkoutToken = params.get('token');
		const verifyToken = params.get('verify');
		const upgrade = params.get('upgrade');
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
				if (upgrade === 'success') {
					for (let attempt = 0; attempt < 8; attempt += 1) {
						if (pendingSession?.premium) break;
						await new Promise((resolve) => setTimeout(resolve, 1000));
						pendingSession = await restoreSession();
					}
					loginNotice = pendingSession?.premium
						? 'premium activated; every app is unlocked'
						: 'payment received; premium activation may take another moment';
				} else if (upgrade === 'cancelled') {
					loginNotice = 'premium checkout cancelled; your free account is unchanged';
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

	async function handleLogout() {
		await logoutSession();
		session = null;
		pendingSession = null;
		phase = 'login';
	}

	function handleBootComplete() {
		booted = true;
	}
</script>

{#if phase === 'boot' && !skipBoot}
	<BootScreen onComplete={handleBootComplete} />
{:else if phase === 'login' && !session}
	<LoginScreen {apiOnline} {loginNotice} onAuthenticate={handleAuthenticate} />
{:else if session}
	<Desktop {session} {apiOnline} onLogout={handleLogout} />
{/if}
