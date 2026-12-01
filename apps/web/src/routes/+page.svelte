<script lang="ts">
	import { onMount } from 'svelte';
	import type { AuthInput, Session } from '../lib/api';
	import { completeBillingCheckout, verifyEmail } from '../lib/api';
	import { authenticateSession, logoutSession, restoreSessionResult } from '../lib/session';
	import BootScreen from '../lib/components/BootScreen.svelte';
	import LoginScreen from '../lib/components/LoginScreen.svelte';
	import Desktop from '../lib/components/Desktop.svelte';
	import { applyUiScale, cachedUiScale } from '../lib/accessibility';
	import { initialBootChecks, type BootCheck, type BootCheckStatus } from '../lib/boot';

	type Phase = 'login' | 'desktop';

	let phase = $state<Phase>('login');
	let session = $state<Session | null>(null);
	let pendingSession = $state<Session | null>(null);
	let apiOnline = $state(false);
	const initialParams = new URLSearchParams(
		typeof window === 'undefined' ? '' : window.location.search
	);
	const skipBoot = initialParams.get('standalone') === '1' && Boolean(initialParams.get('app'));
	let startupOverlay = $state(false);
	let hideOverlayTimer: ReturnType<typeof setTimeout> | undefined;
	let restoring = $state(true);
	let loginNotice = $state('');
	let bootChecks = $state<BootCheck[]>(initialBootChecks());
	let releaseVersion = $state('checking release');
	let bootComplete = $state(false);
	let bootElapsedMs = $state(0);

	function delay(ms: number) {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}

	function setBootCheck(id: string, status: BootCheckStatus, detail: string, durationMs = 0) {
		bootChecks = bootChecks.map((check) =>
			check.id === id
				? { ...check, status, detail, durationMs: Math.max(0, Math.round(durationMs)) }
				: check
		);
		if (status === 'error' && !skipBoot) startupOverlay = true;
	}

	function hideOverlay(delayMs = 0) {
		if (hideOverlayTimer) clearTimeout(hideOverlayTimer);
		hideOverlayTimer = setTimeout(() => {
			startupOverlay = false;
			hideOverlayTimer = undefined;
		}, delayMs);
	}

	function browserLabel() {
		const agent = navigator.userAgent;
		const browsers: Array<[string, RegExp]> = [
			['Edge', /Edg\/([\d.]+)/],
			['Firefox', /Firefox\/([\d.]+)/],
			['Chrome', /Chrome\/([\d.]+)/],
			['Safari', /Version\/([\d.]+).*Safari/]
		];
		for (const [name, pattern] of browsers) {
			const match = agent.match(pattern);
			if (match) return `${name} ${match[1].split('.')[0]}`;
		}
		return 'unknown browser';
	}

	function checkBrowserCapabilities() {
		const nav = navigator as Navigator & {
			usb?: unknown;
			serial?: unknown;
			connection?: { effectiveType?: string };
		};
		const isolated = Boolean(window.crossOriginIsolated);
		const usb = Boolean(nav.usb);
		const serial = Boolean(nav.serial);
		const wasm = typeof WebAssembly === 'object';
		const shared = typeof SharedArrayBuffer !== 'undefined' && isolated;
		const connection = nav.connection?.effectiveType;

		setBootCheck('browser', 'ok', browserLabel());
		setBootCheck(
			'isolation',
			isolated ? 'ok' : 'warn',
			isolated ? 'cross-origin isolated' : 'not cross-origin isolated'
		);
		setBootCheck('webusb', usb ? 'ok' : 'warn', usb ? 'available' : 'unavailable');
		setBootCheck('webserial', serial ? 'ok' : 'warn', serial ? 'available' : 'unavailable');
		setBootCheck('webassembly', wasm ? 'ok' : 'warn', wasm ? 'available' : 'unavailable');
		setBootCheck(
			'sharedarraybuffer',
			shared ? 'ok' : 'warn',
			shared ? 'available' : isolated ? 'unavailable' : 'requires isolation'
		);
		setBootCheck(
			'viewport',
			'ok',
			`${window.innerWidth}×${window.innerHeight} @ ${window.devicePixelRatio}x`
		);
		setBootCheck(
			'network',
			navigator.onLine ? 'ok' : 'warn',
			`${navigator.onLine ? 'online' : 'offline'}${connection ? ` · ${connection}` : ''}`
		);
	}

	async function checkHealth() {
		const started = performance.now();
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 2500);
		try {
			const response = await fetch('/api/v1/health', {
				credentials: 'include',
				signal: controller.signal
			});
			apiOnline = response.ok;
			const body = (await response.json().catch(() => ({}))) as { status?: string };
			const duration = performance.now() - started;
			setBootCheck(
				'api-health',
				response.ok ? 'ok' : 'error',
				`${response.status} ${response.statusText || body.status || ''} · ${Math.round(duration)} ms`,
				duration
			);
		} catch {
			const duration = performance.now() - started;
			apiOnline = false;
			setBootCheck('api-health', 'error', 'unreachable · request failed', duration);
		} finally {
			clearTimeout(timer);
		}
	}

	async function checkRelease() {
		const started = performance.now();
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 2500);
		try {
			const response = await fetch('/api/v1/system/version', {
				credentials: 'include',
				signal: controller.signal
			});
			const body = (await response.json().catch(() => ({}))) as { version?: string };
			const version = response.ok ? body.version || 'unknown' : 'unavailable';
			releaseVersion = version;
			setBootCheck(
				'release',
				response.ok && version !== 'unknown' ? 'ok' : 'warn',
				version,
				performance.now() - started
			);
		} catch {
			releaseVersion = 'unavailable';
			setBootCheck('release', 'warn', 'unavailable', performance.now() - started);
		} finally {
			clearTimeout(timer);
		}
	}

	async function checkServiceWorker() {
		const started = performance.now();
		if (!('serviceWorker' in navigator)) {
			setBootCheck('service-worker', 'warn', 'unsupported', performance.now() - started);
			return;
		}
		try {
			const registration = await navigator.serviceWorker.register('/sw.js');
			const state = registration.active?.state ?? registration.installing?.state ?? 'registered';
			setBootCheck('service-worker', 'ok', state, performance.now() - started);
		} catch {
			setBootCheck('service-worker', 'warn', 'registration failed', performance.now() - started);
		}
	}

	async function restoreAccount() {
		const started = performance.now();
		const params = new URLSearchParams(window.location.search);
		const checkout = params.get('checkout');
		const checkoutToken = params.get('token');
		const verifyToken = params.get('verify');
		const upgrade = params.get('upgrade');
		let detail = 'no saved session';
		let status: BootCheckStatus = 'ok';

		setBootCheck('session', 'pending', 'restoring account');
		try {
			if (verifyToken) {
				try {
					await verifyEmail(verifyToken);
					loginNotice = 'email verified; welcome aboard';
				} catch (error) {
					loginNotice = error instanceof Error ? error.message : 'could not verify email';
				}
				history.replaceState(null, '', window.location.pathname);
			}

			if (checkout === 'success' && checkoutToken) {
				try {
					pendingSession = await completeBillingCheckout(checkoutToken);
					detail = 'checkout completed · account session restored';
				} catch (error) {
					loginNotice = error instanceof Error ? error.message : 'could not complete checkout';
					const result = await restoreSessionResult();
					pendingSession = result.session;
					status = result.error ? 'warn' : 'ok';
					detail = result.error
						? `session check failed: ${result.error}`
						: 'checkout failed · no saved session';
				}
			} else {
				const result = await restoreSessionResult();
				pendingSession = result.session;
				if (result.error) {
					status = 'warn';
					detail = `session check failed: ${result.error}`;
				} else {
					detail = pendingSession ? 'account session restored' : 'no saved session';
				}
				if (checkout === 'cancelled') {
					loginNotice = 'checkout cancelled; no charge was made';
				}
				if (upgrade === 'success') {
					for (let attempt = 0; attempt < 8; attempt += 1) {
						if (pendingSession?.premium) break;
						await delay(1000);
						const next = await restoreSessionResult();
						if (next.error) {
							status = 'warn';
							detail = `session check failed: ${next.error}`;
							break;
						}
						pendingSession = next.session;
					}
					loginNotice = pendingSession?.premium
						? 'premium activated; every app is unlocked'
						: 'payment received; premium activation may take another moment';
					detail = pendingSession?.premium
						? 'premium activated · account session restored'
						: 'premium activation pending';
				} else if (upgrade === 'cancelled') {
					loginNotice = 'premium checkout cancelled; your free account is unchanged';
				}
			}
		} catch (error) {
			status = 'error';
			loginNotice = error instanceof Error ? error.message : 'startup failed';
			detail = loginNotice;
		} finally {
			setBootCheck('session', status, detail, performance.now() - started);
			restoring = false;
		}
	}

	async function runBoot() {
		const started = performance.now();
		setBootCheck('shell', 'ok', 'client mounted', performance.now() - started);
		try {
			applyUiScale(cachedUiScale());
			setBootCheck(
				'preferences',
				'ok',
				`ui scale ${cachedUiScale()}%`,
				performance.now() - started
			);
		} catch {
			setBootCheck(
				'preferences',
				'warn',
				'local preferences unavailable',
				performance.now() - started
			);
		}

		checkBrowserCapabilities();
		await Promise.allSettled([
			checkServiceWorker(),
			checkHealth(),
			checkRelease(),
			restoreAccount()
		]);

		bootElapsedMs = Math.round(performance.now() - started);
		bootComplete = true;
		if (startupOverlay) hideOverlay(900);
	}

	onMount(() => {
		void runBoot();
		const overlayTimer = !skipBoot
			? setTimeout(() => {
					if (!bootComplete) startupOverlay = true;
				}, 300)
			: undefined;
		return () => {
			if (overlayTimer) clearTimeout(overlayTimer);
			if (hideOverlayTimer) clearTimeout(hideOverlayTimer);
		};
	});

	$effect(() => {
		if (restoring) return;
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
		hideOverlay();
	}
</script>

{#if phase === 'login' && !session}
	<LoginScreen {apiOnline} {loginNotice} {releaseVersion} onAuthenticate={handleAuthenticate} />
{:else if session}
	<Desktop {session} {apiOnline} onLogout={handleLogout} />
{/if}

{#if startupOverlay && !skipBoot}
	<BootScreen
		checks={bootChecks}
		{releaseVersion}
		complete={bootComplete}
		elapsedMs={bootElapsedMs}
		onComplete={handleBootComplete}
	/>
{/if}
