<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { resetPassword } from '../../lib/api';
	import SpectrumEmblem from '../../lib/components/SpectrumEmblem.svelte';

	let token = $state('');
	let password = $state('');
	let confirm = $state('');
	let busy = $state(false);
	let error = $state('');
	let complete = $state(false);

	onMount(() => {
		token = new URLSearchParams(window.location.search).get('token') ?? '';
		if (!token) error = 'this reset link is missing its token';
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		error = '';
		if (password.length < 8) {
			error = 'password must be at least 8 characters';
			return;
		}
		if (password !== confirm) {
			error = 'passwords do not match';
			return;
		}
		busy = true;
		try {
			await resetPassword(token, password);
			complete = true;
			window.history.replaceState(null, '', '/reset');
			setTimeout(() => window.location.assign('/?reset=success'), 1200);
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not reset password';
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>Reset password · SpectrumDesktop</title>
</svelte:head>

<main class="reset-page">
	<div class="reset-card">
		<div class="reset-mark"><SpectrumEmblem size={72} /></div>
		<p class="eyebrow mono">[ account recovery ]</p>
		<h1>Reset your password</h1>

		{#if complete}
			<p class="ok mono">[ ok ] password updated; redirecting to sign in</p>
		{:else}
			<p class="sub">Choose a new password for your SpectrumDesktop account.</p>
			<form onsubmit={submit}>
				<label>
					<span class="mono">new password</span>
					<input bind:value={password} type="password" autocomplete="new-password" />
				</label>
				<label>
					<span class="mono">confirm password</span>
					<input bind:value={confirm} type="password" autocomplete="new-password" />
				</label>
				{#if error}<p class="error mono">[ error ] {error}</p>{/if}
				<button class="primary mono" type="submit" disabled={busy || !token}>
					{busy ? '[ resetting ]' : '[ set new password ]'}
				</button>
			</form>
		{/if}

		<a class="back mono" href={resolve('/')}>[ back to sign in ]</a>
	</div>
</main>

<style>
	.reset-page {
		display: grid;
		place-items: center;
		min-height: 100vh;
		padding: 24px;
		background:
			radial-gradient(circle at 50% 20%, rgba(34, 211, 238, 0.12), transparent 38%), var(--forge-bg);
	}

	.reset-card {
		width: min(440px, 100%);
		padding: 30px;
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
		box-shadow: var(--forge-shadow);
	}

	.reset-mark {
		margin-bottom: 6px;
	}

	.eyebrow {
		color: var(--forge-cyan);
		font-size: 10px;
		letter-spacing: 0.14em;
		text-transform: uppercase;
	}

	h1 {
		margin-top: 8px;
		color: var(--forge-white);
		font-size: 30px;
		letter-spacing: -0.03em;
	}

	.sub {
		margin: 10px 0 20px;
		color: var(--forge-text);
		font-size: 12px;
		line-height: 1.6;
	}

	form {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	label {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	label span {
		color: var(--forge-text-dim);
		font-size: 9px;
		text-transform: uppercase;
	}

	input {
		padding: 9px 10px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-white);
	}

	input:focus {
		outline: 1px solid var(--forge-cyan);
	}

	.error {
		color: var(--forge-red);
		font-size: 10px;
	}

	.ok {
		margin-top: 16px;
		color: var(--forge-green);
		font-size: 11px;
	}

	.primary {
		padding: 10px;
		border: 1px solid var(--forge-cyan);
		background: rgba(34, 211, 238, 0.08);
		color: var(--forge-cyan);
		font-size: 10px;
		cursor: pointer;
	}

	.back {
		display: inline-block;
		margin-top: 18px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}
</style>
