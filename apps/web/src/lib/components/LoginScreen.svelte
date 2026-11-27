<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { requestPasswordReset, type AuthInput, type AuthMode } from '../api';
	import Icon from './Icon.svelte';
	import SpectrumEmblem from './SpectrumEmblem.svelte';

	interface Props {
		apiOnline: boolean;
		loginNotice?: string;
		onAuthenticate: (input: AuthInput) => Promise<void> | void;
		onGuest: () => Promise<void> | void;
	}

	let { apiOnline, loginNotice = '', onAuthenticate, onGuest }: Props = $props();
	let authMode = $state<AuthMode>('login');
	let busy = $state<AuthMode | 'guest' | 'forgot' | null>(null);
	let error = $state('');
	let notice = $state('');
	let recovering = $state(false);
	let inviteToken = $state('');

	$effect(() => {
		if (loginNotice) error = loginNotice;
	});
	let name = $state('');
	let email = $state('');
	let password = $state('');

	type CapabilityCheck = {
		id: 'webusb' | 'webserial' | 'webassembly' | 'sharedarraybuffer';
		label: string;
		detail: string;
		icon: string;
		supported: boolean;
	};

	let capabilityChecks = $state<CapabilityCheck[]>([
		{ id: 'webusb', label: 'WebUSB', detail: 'SDR hardware', icon: 'radio', supported: false },
		{
			id: 'webserial',
			label: 'WebSerial',
			detail: 'radio programming',
			icon: 'terminal',
			supported: false
		},
		{
			id: 'webassembly',
			label: 'WebAssembly',
			detail: 'DSP + decoding',
			icon: 'cpu',
			supported: false
		},
		{
			id: 'sharedarraybuffer',
			label: 'SharedArrayBuffer',
			detail: 'real-time buffers',
			icon: 'wave',
			supported: false
		}
	]);
	let capabilitiesReady = $state(false);
	let allCapabilitiesReady = $derived(
		capabilitiesReady && capabilityChecks.every((check) => check.supported)
	);

	onMount(() => {
		const token = new URLSearchParams(window.location.search).get('invite');
		if (token) {
			inviteToken = token;
			authMode = 'signup';
			history.replaceState(null, '', window.location.pathname);
		}
		const nav = navigator as Navigator & { usb?: unknown; serial?: unknown };
		capabilityChecks = capabilityChecks.map((check) => ({
			...check,
			supported:
				check.id === 'webusb'
					? Boolean(nav.usb)
					: check.id === 'webserial'
						? Boolean(nav.serial)
						: check.id === 'webassembly'
							? typeof WebAssembly === 'object'
							: typeof SharedArrayBuffer !== 'undefined' && window.crossOriginIsolated
		}));
		capabilitiesReady = true;
	});

	function errorMessage(err: unknown) {
		if (err instanceof TypeError) return 'authentication service is unreachable';
		if (err instanceof Error) return err.message;
		return 'authentication failed';
	}

	async function submit() {
		if (busy) return;
		error = '';
		notice = '';
		if (!email.trim()) {
			error = 'enter your email address';
			return;
		}
		if (recovering) {
			busy = 'forgot';
			try {
				await requestPasswordReset(email.trim());
				notice = 'if that email has an account, a reset link is on the way';
			} catch (err) {
				error = errorMessage(err);
			} finally {
				busy = null;
			}
			return;
		}
		if (!password) {
			error = 'enter your password';
			return;
		}
		if (authMode === 'signup' && password.length < 8) {
			error = 'password must be at least 8 characters';
			return;
		}
		busy = authMode;
		try {
			await onAuthenticate({
				mode: authMode,
				email: email.trim(),
				password,
				name: name.trim(),
				inviteToken: authMode === 'signup' ? inviteToken : undefined
			});
		} catch (err) {
			error = errorMessage(err);
		} finally {
			busy = null;
		}
	}

	async function guest() {
		if (busy) return;
		error = '';
		busy = 'guest';
		try {
			await onGuest();
		} catch (err) {
			error = errorMessage(err);
		} finally {
			busy = null;
		}
	}

	function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		void submit();
	}

	function switchMode() {
		authMode = authMode === 'login' ? 'signup' : 'login';
		recovering = false;
		error = '';
		notice = '';
	}
</script>

<main class="login">
	<div class="login-grid" aria-hidden="true"></div>
	<div class="ember ember-a" aria-hidden="true"></div>
	<div class="ember ember-b" aria-hidden="true"></div>

	<header class="login-top mono">
		<div class="system-state">
			<span class:online={apiOnline} class="state-dot"></span>
			<span>{apiOnline ? 'api online' : 'api offline'}</span>
			<span class="divider">|</span>
			<span class="dim">workspace 1</span>
		</div>
	</header>

	<section class="login-body">
		<div class="hero">
			<div class="hero-emblem"><SpectrumEmblem size={112} /></div>
			<p class="eyebrow mono">[ the spectrum, booted ]</p>
			<h1><span class="word-spectrum">Spectrum</span><span class="word-desktop">Desktop</span></h1>
			<p class="hero-copy">
				A browser-native desktop for radio, satellites, and the tools that decode them. Persistent
				workspaces. Real hardware. No install.
			</p>

			<div class="capability-head mono">
				<span>[ browser capability ]</span>
				{#if !capabilitiesReady}
					<span class="dim">checking...</span>
				{:else if allCapabilitiesReady}
					<span class="ok">[ ready ]</span>
				{:else}
					<span class="warn">[ limited browser ]</span>
				{/if}
			</div>

			<div class="capabilities">
				{#each capabilityChecks as check (check.id)}
					<div
						class="capability"
						class:ok={capabilitiesReady && check.supported}
						class:missing={capabilitiesReady && !check.supported}
					>
						<Icon name={check.icon} size={16} />
						<div>
							<strong>{check.label}</strong>
							<span>{check.detail}</span>
						</div>
						<span class="cap-state mono">
							{!capabilitiesReady ? 'checking' : check.supported ? 'ready' : 'missing'}
						</span>
					</div>
				{/each}
			</div>

			<p class="compat-note mono" class:ready={allCapabilitiesReady}>
				{#if !capabilitiesReady}
					[ checking browser APIs ]
				{:else if allCapabilitiesReady}
					[ browser ready for SpectrumDesktop ]
				{:else}
					[ some hardware features are unavailable; Chromium or Edge is recommended ]
				{/if}
			</p>
		</div>

		<div class="auth-pane">
			<div class="pane-titlebar mono">
				<div class="pane-title"><Icon name="lock" size={13} /> authenticate</div>
				<div class="pane-dots"><i></i><i></i><i></i></div>
			</div>

			<form class="auth-card" onsubmit={handleSubmit}>
				{#if inviteToken}
					<p class="invite-banner mono">
						[ invitation ] create your complimentary SpectrumDesktop account
					</p>
				{/if}
				<div class="auth-heading">
					<p class="mono dim">[{authMode === 'login' ? ' sign in ' : ' create account '}]</p>
					<h2>
						{authMode === 'login' ? 'Enter the spectrum' : 'Create your SpectrumDesktop account'}
					</h2>
					<p class="auth-sub">
						{authMode === 'login'
							? recovering
								? 'Enter your account email and we will send a password reset link.'
								: 'Use your SpectrumDesktop account, or recover it with an email link.'
							: 'Create your account, then verify your email from the welcome message.'}
					</p>
				</div>

				{#if authMode === 'signup'}
					<label class="field">
						<span class="field-label mono">name</span>
						<input
							bind:value={name}
							type="text"
							name="name"
							autocomplete="name"
							placeholder="sarah"
							spellcheck="false"
						/>
					</label>
				{/if}

				<label class="field">
					<span class="field-label mono">email</span>
					<input
						bind:value={email}
						type="email"
						name="email"
						autocomplete="username"
						placeholder="you@spectrum.local"
						spellcheck="false"
					/>
				</label>

				{#if !recovering}
					<label class="field">
						<span class="field-label mono">password</span>
						<input
							bind:value={password}
							type="password"
							name="password"
							autocomplete={authMode === 'signup' ? 'new-password' : 'current-password'}
							placeholder={authMode === 'signup' ? 'at least 8 characters' : 'password'}
						/>
					</label>
				{/if}

				{#if error}
					<p class="auth-error mono">[ error ] {error}</p>
				{/if}
				{#if notice}
					<p class="auth-notice mono">[ ok ] {notice}</p>
				{/if}

				<button class="primary-button" type="submit" disabled={busy !== null}>
					{#if busy === 'forgot'}
						<span class="spinner"></span>
						sending reset link
					{:else if busy === authMode}
						<span class="spinner"></span>
						{authMode === 'login' ? 'mounting workspace' : 'creating account'}
					{:else}
						<span class="button-bracket">[</span>
						{recovering
							? 'send reset link'
							: authMode === 'login'
								? 'enter spectrum'
								: 'continue to checkout'}
						<span class="button-bracket">]</span>
					{/if}
				</button>

				{#if authMode === 'login'}
					<button
						class="mode-switch mono"
						type="button"
						onclick={() => {
							recovering = !recovering;
							error = '';
							notice = '';
						}}
						disabled={busy !== null}
					>
						{recovering ? 'back to sign in' : 'forgot password?'}
					</button>
				{/if}

				<button
					class="mode-switch mono"
					type="button"
					onclick={switchMode}
					disabled={busy !== null}
				>
					{authMode === 'login' ? 'new here? create account' : 'already have an account? sign in'}
				</button>

				<div class="or"><span>or</span></div>

				<button class="guest-button" type="button" disabled={busy !== null} onclick={guest}>
					{#if busy === 'guest'}
						<span class="spinner"></span> starting guest session
					{:else}
						Continue as guest <span class="guest-time mono">15 min/day</span>
					{/if}
				</button>

				<p class="auth-foot mono">
					<span class="dim">guest session:</span> one 15-minute grant per network per day
				</p>
			</form>

			<div class="pane-foot mono">
				<span class="dot"></span>
				<span>{apiOnline ? 'spectrum-api: connected' : 'spectrum-api: unreachable'}</span>
				<span class="dim">/ auth: secure session</span>
			</div>
		</div>
	</section>

	<footer class="login-foot mono">
		<span>(c) 2026 SpectrumDesktop</span>
		<span class="foot-right">
			<a class="sys-link" href={resolve('/capabilities')} target="_blank" rel="noopener">
				[ capability probe ]
			</a>
			<a class="sys-link" href={resolve('/terms')}>[ terms ]</a>
			<a class="sys-link" href={resolve('/privacy')}>[ privacy ]</a>
			<span class="dim">press enter to sign in</span>
		</span>
	</footer>
</main>

<style>
	.login {
		position: fixed;
		inset: 0;
		display: grid;
		grid-template-rows: auto 1fr auto;
		padding: 0 clamp(18px, 4vw, 56px) 18px;
		background:
			radial-gradient(circle at 20% 35%, rgba(34, 211, 238, 0.1), transparent 31%),
			radial-gradient(circle at 78% 70%, rgba(52, 211, 153, 0.07), transparent 35%),
			linear-gradient(145deg, #060c11, var(--forge-bg) 46%, #071018);
		overflow: auto;
	}

	.login-grid {
		position: absolute;
		inset: 0;
		background-image:
			linear-gradient(rgba(44, 49, 60, 0.2) 1px, transparent 1px),
			linear-gradient(90deg, rgba(44, 49, 60, 0.2) 1px, transparent 1px);
		background-size: 54px 54px;
		mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.7), transparent 75%);
		pointer-events: none;
	}

	.ember {
		position: absolute;
		border-radius: 50%;
		filter: blur(70px);
		pointer-events: none;
		animation: forge-flicker 6s ease-in-out infinite;
	}

	.ember-a {
		width: 220px;
		height: 220px;
		left: 8%;
		top: 20%;
		background: rgba(34, 211, 238, 0.09);
	}

	.ember-b {
		width: 260px;
		height: 260px;
		right: 8%;
		bottom: 12%;
		background: rgba(52, 211, 153, 0.06);
		animation-delay: -2s;
	}

	.login-top,
	.login-body,
	.login-foot {
		position: relative;
		z-index: 1;
	}

	.login-top {
		display: flex;
		justify-content: flex-end;
		align-items: center;
		height: 38px;
		border-bottom: 1px solid var(--forge-border-soft);
		font-size: 11px;
		letter-spacing: 0.04em;
	}

	.system-state {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--forge-text-dim);
	}

	.state-dot,
	.dot {
		width: 7px;
		height: 7px;
		background: var(--forge-amber);
		box-shadow: 0 0 10px rgba(245, 158, 11, 0.5);
	}

	.state-dot.online {
		background: var(--forge-green);
		box-shadow: 0 0 10px rgba(16, 185, 129, 0.5);
	}

	.divider {
		color: var(--forge-border);
	}

	.login-body {
		display: grid;
		grid-template-columns: minmax(0, 1.15fr) minmax(360px, 0.85fr);
		gap: clamp(26px, 5vw, 92px);
		align-items: center;
		width: min(1280px, 100%);
		margin: 0 auto;
		padding: 28px 0;
	}

	.hero {
		max-width: 680px;
		padding-left: clamp(0px, 2vw, 22px);
	}

	.hero-emblem {
		display: inline-block;
		margin: -18px 0 -6px -12px;
	}

	.eyebrow {
		color: var(--forge-cyan);
		letter-spacing: 0.16em;
		font-size: 11px;
		text-transform: uppercase;
		margin-bottom: 12px;
	}

	.hero h1 {
		font-family: var(--forge-font-sans);
		font-size: clamp(42px, 6vw, 82px);
		line-height: 0.95;
		letter-spacing: -0.055em;
		font-weight: 800;
	}

	.word-spectrum {
		color: var(--forge-white);
		text-shadow: 0 0 34px rgba(34, 211, 238, 0.16);
	}

	.word-desktop {
		background: linear-gradient(
			110deg,
			#67e8f9 0%,
			var(--forge-cyan) 35%,
			var(--forge-green) 76%,
			var(--forge-amber) 100%
		);
		-webkit-background-clip: text;
		background-clip: text;
		color: transparent;
		filter: drop-shadow(0 0 16px rgba(34, 211, 238, 0.22));
	}

	.hero-copy {
		max-width: 540px;
		margin-top: 22px;
		color: var(--forge-text);
		font-size: clamp(14px, 1.2vw, 16px);
		line-height: 1.65;
	}

	.capability-head {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		max-width: 560px;
		margin-top: 26px;
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.capability-head .ok,
	.compat-note.ready {
		color: var(--forge-green);
	}

	.capability-head .warn {
		color: var(--forge-amber);
	}

	.capabilities {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
		margin-top: 8px;
		max-width: 560px;
	}

	.capability {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 12px;
		border: 1px solid var(--forge-border-soft);
		background: rgba(22, 25, 31, 0.5);
		color: var(--forge-cyan);
	}

	.capability.ok {
		border-color: rgba(16, 185, 129, 0.3);
	}

	.capability.missing {
		border-color: rgba(251, 191, 36, 0.28);
	}

	.capability div {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.capability strong {
		font-size: 12px;
		color: var(--forge-white);
		font-weight: 500;
	}

	.capability span {
		font-family: var(--forge-font-mono);
		font-size: 10px;
		color: var(--forge-text-dim);
	}

	.capability .cap-state {
		margin-left: auto;
		padding: 2px 4px;
		border: 1px solid var(--forge-border-soft);
		font-size: 8px;
		text-transform: uppercase;
	}

	.capability.ok .cap-state {
		border-color: rgba(16, 185, 129, 0.3);
		color: var(--forge-green);
	}

	.capability.missing .cap-state {
		border-color: rgba(251, 191, 36, 0.3);
		color: var(--forge-amber);
	}

	.compat-note {
		max-width: 560px;
		margin-top: 10px;
		color: var(--forge-amber);
		font-size: 10px;
	}

	.auth-pane {
		border: 1px solid var(--forge-border);
		background: rgba(22, 25, 31, 0.9);
		box-shadow: var(--forge-shadow);
	}

	.pane-titlebar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 30px;
		padding: 0 12px;
		border-bottom: 1px solid var(--forge-border);
		background: var(--forge-header);
		font-size: 11px;
		color: var(--forge-text-dim);
	}

	.pane-title {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.pane-dots {
		display: flex;
		gap: 5px;
	}

	.pane-dots i {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--forge-border);
	}

	.auth-card {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 28px clamp(20px, 3vw, 34px);
	}

	.auth-heading {
		margin-bottom: 4px;
	}

	.auth-heading h2 {
		margin-top: 6px;
		font-size: 24px;
		font-weight: 600;
		color: var(--forge-white);
	}

	.auth-sub {
		margin-top: 8px;
		font-size: 12px;
		color: var(--forge-text-dim);
		line-height: 1.5;
	}

	.invite-banner {
		padding: 8px 9px;
		border: 1px solid color-mix(in srgb, var(--forge-cyan) 48%, var(--forge-border));
		background: color-mix(in srgb, var(--forge-cyan) 8%, transparent);
		color: var(--forge-cyan);
		font-size: 9px;
		line-height: 1.45;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.field-label {
		font-size: 10px;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--forge-text-dim);
	}

	.field input {
		width: 100%;
		padding: 11px 12px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 13px;
		outline: none;
		transition: border-color 140ms;
	}

	.field input:focus {
		border-color: var(--forge-cyan);
	}

	.primary-button,
	.guest-button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 42px;
		border: 1px solid var(--forge-cyan);
		background: var(--forge-cyan);
		color: #041014;
		font-family: var(--forge-font-mono);
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		transition:
			background 140ms,
			color 140ms,
			border-color 140ms;
	}

	.primary-button:hover:not(:disabled) {
		background: #67e8f9;
		border-color: #67e8f9;
	}

	.primary-button:disabled,
	.guest-button:disabled {
		opacity: 0.7;
		cursor: wait;
	}

	.button-bracket {
		opacity: 0.55;
	}

	.mode-switch {
		align-self: center;
		padding: 2px 4px;
		border: 0;
		background: transparent;
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.02em;
	}

	.mode-switch:hover:not(:disabled) {
		color: var(--forge-white);
		text-decoration: underline;
	}

	.auth-error {
		padding: 7px 8px;
		border: 1px solid rgba(239, 68, 68, 0.42);
		background: rgba(239, 68, 68, 0.06);
		color: var(--forge-red);
		font-size: 10px;
		line-height: 1.4;
	}

	.auth-notice {
		padding: 7px 8px;
		border: 1px solid rgba(52, 211, 153, 0.4);
		background: rgba(52, 211, 153, 0.06);
		color: var(--forge-green);
		font-size: 10px;
		line-height: 1.4;
	}

	.or {
		display: flex;
		align-items: center;
		gap: 10px;
		color: var(--forge-border);
		font-family: var(--forge-font-mono);
		font-size: 10px;
		text-transform: uppercase;
	}

	.or::before,
	.or::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--forge-border-soft);
	}

	.guest-button {
		background: transparent;
		border-color: var(--forge-border);
		color: var(--forge-white);
		font-weight: 500;
	}

	.guest-button:hover:not(:disabled) {
		border-color: var(--forge-cyan);
		color: var(--forge-cyan);
	}

	.guest-time {
		padding: 1px 5px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.auth-foot {
		margin-top: 2px;
		font-size: 10px;
		line-height: 1.5;
		color: var(--forge-text-dim);
	}

	.pane-foot {
		display: flex;
		align-items: center;
		gap: 7px;
		height: 28px;
		padding: 0 12px;
		border-top: 1px solid var(--forge-border);
		background: var(--forge-header);
		font-size: 10px;
		color: var(--forge-text-dim);
	}

	.pane-foot .dot {
		width: 6px;
		height: 6px;
		background: var(--forge-green);
		box-shadow: 0 0 8px rgba(16, 185, 129, 0.5);
	}

	.spinner {
		width: 12px;
		height: 12px;
		border: 1px solid currentColor;
		border-top-color: transparent;
		border-radius: 50%;
		animation: spin 700ms linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.login-foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
		min-height: 30px;
		border-top: 1px solid var(--forge-border-soft);
		font-size: 10px;
		color: var(--forge-text-dim);
	}

	.foot-right {
		display: flex;
		align-items: center;
		gap: 14px;
	}

	.sys-link {
		color: var(--forge-cyan);
	}

	.sys-link:hover {
		color: var(--forge-white);
	}

	@media (max-width: 980px) {
		.login-body {
			grid-template-columns: 1fr;
			width: min(620px, 100%);
			padding: 20px 0 30px;
		}

		.hero {
			padding-left: 0;
		}

		.hero h1 {
			font-size: clamp(38px, 10vw, 62px);
		}

		.capabilities {
			grid-template-columns: 1fr;
		}

		.capability-head,
		.compat-note {
			max-width: none;
		}
	}

	@media (max-width: 620px) {
		.login {
			padding: 0 14px 14px;
		}

		.login-top {
			font-size: 10px;
		}

		.system-state .divider,
		.system-state .dim {
			display: none;
		}

		.auth-card {
			padding: 22px 18px;
		}

		.login-foot .dim {
			display: none;
		}
	}
</style>
