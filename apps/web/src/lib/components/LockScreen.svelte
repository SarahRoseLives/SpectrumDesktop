<script lang="ts">
	import { onMount } from 'svelte';
	import { unlockSession, type Session } from '../api';
	import Icon from './Icon.svelte';
	import SpectrumEmblem from './SpectrumEmblem.svelte';

	interface Props {
		session: Session;
		onUnlock: () => void;
		onLogout: () => void;
	}

	let { session, onUnlock, onLogout }: Props = $props();
	let now = $state(Date.now());
	let password = $state('');
	let busy = $state(false);
	let error = $state('');
	let input: HTMLInputElement;

	let clock = $derived(
		new Intl.DateTimeFormat(
			undefined,
			session.clockFormat === '24h'
				? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
				: { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }
		).format(new Date(now))
	);
	let date = $derived(
		new Intl.DateTimeFormat(undefined, {
			weekday: 'long',
			month: 'long',
			day: 'numeric'
		}).format(new Date(now))
	);

	onMount(() => {
		const timer = setInterval(() => (now = Date.now()), 1000);
		input?.focus();
		return () => clearInterval(timer);
	});

	async function unlock(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		if (!password) {
			error = 'enter your password';
			return;
		}
		busy = true;
		error = '';
		try {
			await unlockSession(password);
			password = '';
			onUnlock();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not unlock';
			password = '';
			input?.focus();
		} finally {
			busy = false;
		}
	}
</script>

<div class="lock-screen" role="dialog" aria-modal="true" aria-labelledby="lock-title">
	<div class="lock-bg" aria-hidden="true"></div>
	<div class="lock-card">
		<div class="lock-mark"><SpectrumEmblem size={82} /></div>
		<p class="eyebrow mono">[ spectrumdesktop / locked ]</p>
		<p class="lock-clock mono">{clock}</p>
		<p class="lock-date mono">{date}</p>
		<h1 id="lock-title">Welcome back, {session.user.name}.</h1>
		<p class="lock-sub">Enter your password to resume the desktop.</p>

		<form onsubmit={unlock}>
			<label class="lock-field">
				<span class="mono">password</span>
				<div>
					<Icon name="lock" size={14} />
					<input
						bind:this={input}
						bind:value={password}
						type="password"
						autocomplete="current-password"
						placeholder="password"
					/>
				</div>
			</label>
			{#if error}<p class="lock-error mono">[ error ] {error}</p>{/if}
			<button class="lock-submit mono" type="submit" disabled={busy}>
				{busy ? '[ checking ]' : '[ unlock desktop ]'}
			</button>
		</form>

		<button class="lock-signout mono" onclick={onLogout}>[ sign out ]</button>
	</div>
</div>

<style>
	.lock-screen {
		position: fixed;
		inset: 0;
		z-index: 70;
		display: grid;
		place-items: center;
		padding: 24px;
		background: #050a0e;
		color: var(--forge-text);
	}

	.lock-bg {
		position: absolute;
		inset: 0;
		background:
			radial-gradient(circle at 50% 34%, rgba(34, 211, 238, 0.15), transparent 34%),
			radial-gradient(circle at 50% 80%, rgba(52, 211, 153, 0.06), transparent 38%),
			linear-gradient(145deg, #060d12, #050a0e 52%, #071018);
	}

	.lock-bg::after {
		content: '';
		position: absolute;
		inset: 0;
		background-image:
			linear-gradient(rgba(34, 211, 238, 0.045) 1px, transparent 1px),
			linear-gradient(90deg, rgba(34, 211, 238, 0.045) 1px, transparent 1px);
		background-size: 64px 64px;
		mask-image: radial-gradient(circle at 50% 45%, black, transparent 72%);
	}

	.lock-card {
		position: relative;
		z-index: 1;
		width: min(430px, 100%);
		padding: 30px clamp(22px, 4vw, 36px);
		border: 1px solid var(--forge-border);
		background: rgba(12, 19, 27, 0.94);
		box-shadow: var(--forge-shadow);
	}

	.lock-mark {
		margin-bottom: 4px;
	}

	.eyebrow {
		color: var(--forge-cyan);
		font-size: 10px;
		letter-spacing: 0.14em;
		text-transform: uppercase;
	}

	.lock-clock {
		margin-top: 20px;
		color: var(--forge-white);
		font-size: 44px;
		line-height: 1;
		letter-spacing: -0.04em;
	}

	.lock-date {
		margin-top: 5px;
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	h1 {
		margin-top: 22px;
		color: var(--forge-white);
		font-size: 22px;
		font-weight: 500;
		letter-spacing: -0.02em;
	}

	.lock-sub {
		margin-top: 6px;
		color: var(--forge-text-dim);
		font-size: 11px;
	}

	form {
		display: flex;
		flex-direction: column;
		gap: 11px;
		margin-top: 22px;
	}

	.lock-field {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.lock-field > span {
		color: var(--forge-text-dim);
		font-size: 9px;
		text-transform: uppercase;
	}

	.lock-field div {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 10px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text-dim);
	}

	.lock-field input {
		flex: 1;
		min-width: 0;
		padding: 10px 0;
		border: 0;
		background: transparent;
		color: var(--forge-white);
	}

	.lock-field input:focus {
		outline: 0;
	}

	.lock-field div:focus-within {
		border-color: var(--forge-cyan);
	}

	.lock-error {
		color: var(--forge-red);
		font-size: 9px;
	}

	.lock-submit {
		padding: 10px;
		border: 1px solid var(--forge-cyan);
		background: rgba(34, 211, 238, 0.08);
		color: var(--forge-cyan);
		font-size: 10px;
	}

	.lock-submit:hover:not(:disabled) {
		color: var(--forge-white);
		background: rgba(34, 211, 238, 0.16);
	}

	.lock-signout {
		margin-top: 16px;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.lock-signout:hover {
		color: var(--forge-red);
	}
</style>
