<script lang="ts">
	import { onMount } from 'svelte';
	import {
		getAdminEmail,
		testAdminEmail,
		updateAdminEmail,
		type EmailSettings,
		type Session
	} from '../api';
	import Icon from '../components/Icon.svelte';

	interface Props {
		session: Session;
	}

	let { session }: Props = $props();
	let settings = $state<EmailSettings | null>(null);
	let apiKey = $state('');
	let fromEmail = $state('');
	let fromName = $state('');
	let replyTo = $state('');
	let testTo = $state('');
	let error = $state('');
	let message = $state('');
	let busy = $state('');

	onMount(() => {
		if (session.user.role === 'admin') void load();
	});

	async function load() {
		error = '';
		try {
			settings = await getAdminEmail();
			fromEmail = settings.fromEmail;
			fromName = settings.fromName;
			replyTo = settings.replyTo;
			if (!testTo) testTo = session.user.email ?? '';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not load resend settings';
		}
	}

	async function save() {
		busy = 'save';
		error = '';
		message = '';
		try {
			settings = await updateAdminEmail({
				apiKey: apiKey.trim(),
				fromEmail: fromEmail.trim(),
				fromName: fromName.trim(),
				replyTo: replyTo.trim()
			});
			apiKey = '';
			message = 'resend email settings saved';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not save resend settings';
		} finally {
			busy = '';
		}
	}

	async function sendTest() {
		busy = 'test';
		error = '';
		message = '';
		try {
			await testAdminEmail(testTo.trim());
			message = `test email sent to ${testTo}`;
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not send test email';
		} finally {
			busy = '';
		}
	}
</script>

{#if session.user.role !== 'admin'}
	<div class="no-access">
		<Icon name="shield" size={28} />
		<h2>Admin access required</h2>
		<p>Email credentials are restricted to administrators.</p>
	</div>
{:else}
	<div class="email-app">
		<header class="head">
			<div>
				<p class="eyebrow mono">[ email / resend api ]</p>
				<h2>Resend configuration</h2>
			</div>
			<span class:configured={settings?.configured} class="status mono">
				{settings?.configured ? 'CONNECTED' : 'NOT CONFIGURED'}
			</span>
		</header>

		<p class="intro mono">
			Resend is the transactional email provider for SpectrumDesktop. The API key is encrypted at
			rest and is never returned to the browser.
		</p>

		{#if error}<p class="notice error mono">[ error ] {error}</p>{/if}
		{#if message}<p class="notice ok mono">[ ok ] {message}</p>{/if}

		<form
			class="settings-form"
			onsubmit={(event) => {
				event.preventDefault();
				void save();
			}}
		>
			<label class="field">
				<span class="mono">api key {settings?.apiKeySet ? '(configured)' : ''}</span>
				<input
					bind:value={apiKey}
					type="password"
					placeholder={settings?.apiKeySet ? 'enter a new key to replace' : 're_...'}
					autocomplete="new-password"
					spellcheck="false"
				/>
				<small class="mono">Resend API key with send permission.</small>
			</label>

			<div class="two">
				<label class="field">
					<span class="mono">from email</span>
					<input
						bind:value={fromEmail}
						type="email"
						placeholder="desktop@spectrumdesktop.com"
						autocomplete="off"
						spellcheck="false"
					/>
				</label>
				<label class="field">
					<span class="mono">from name</span>
					<input bind:value={fromName} placeholder="SpectrumDesktop" autocomplete="off" />
				</label>
			</div>

			<label class="field">
				<span class="mono">reply-to</span>
				<input
					bind:value={replyTo}
					type="email"
					placeholder="support@spectrumdesktop.com"
					autocomplete="off"
					spellcheck="false"
				/>
			</label>

			<div class="buttons">
				<button class="action primary mono" type="submit" disabled={busy !== ''}>
					{busy === 'save' ? '[ saving... ]' : '[ save settings ]'}
				</button>
			</div>
		</form>

		<section class="test-panel">
			<div class="panel-head mono"><span>[ send a test ]</span></div>
			<div class="test-row">
				<input bind:value={testTo} type="email" placeholder="you@example.com" />
				<button
					class="action mono"
					type="button"
					onclick={sendTest}
					disabled={busy !== '' || !settings?.configured}
				>
					{busy === 'test' ? '[ sending... ]' : '[ send test email ]'}
				</button>
			</div>
			<p class="mono hint">
				The from address must be on a domain verified in Resend. This sends a real email.
			</p>
		</section>
	</div>
{/if}

<style>
	.email-app {
		height: 100%;
		overflow: auto;
		padding: 18px;
		background: var(--forge-pane);
	}

	.head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 10px;
	}

	.eyebrow {
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.15em;
		text-transform: uppercase;
	}

	h2 {
		margin-top: 4px;
		color: var(--forge-white);
		font-size: 24px;
		font-weight: 600;
	}

	.status {
		padding: 4px 7px;
		border: 1px solid rgba(251, 191, 36, 0.4);
		color: var(--forge-amber);
		font-size: 9px;
	}

	.status.configured {
		border-color: rgba(52, 211, 153, 0.4);
		color: var(--forge-green);
	}

	.intro {
		max-width: 640px;
		margin-bottom: 16px;
		color: var(--forge-text-dim);
		font-size: 10px;
		line-height: 1.55;
	}

	.settings-form,
	.test-panel {
		display: flex;
		flex-direction: column;
		gap: 14px;
		max-width: 720px;
		padding: 16px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
	}

	.test-panel {
		margin-top: 14px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.field > span {
		color: var(--forge-text-dim);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	.field small {
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
	}

	input {
		width: 100%;
		padding: 9px 10px;
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 12px;
	}

	input:focus {
		outline: none;
		border-color: var(--forge-cyan);
	}

	.buttons,
	.test-row {
		display: flex;
		gap: 8px;
	}

	.test-row input {
		flex: 1;
	}

	.action {
		padding: 7px 9px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-size: 9px;
		white-space: nowrap;
	}

	.action:hover:not(:disabled) {
		border-color: var(--forge-cyan);
		color: var(--forge-white);
	}

	.action.primary {
		border-color: var(--forge-cyan);
	}

	.action:disabled {
		opacity: 0.5;
		cursor: wait;
	}

	.panel-head {
		color: var(--forge-text-dim);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	.hint {
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.notice {
		margin-bottom: 10px;
		padding: 7px 9px;
		border: 1px solid var(--forge-border-soft);
		font-size: 10px;
	}

	.notice.error {
		border-color: rgba(248, 113, 113, 0.4);
		color: var(--forge-red);
	}

	.notice.ok {
		border-color: rgba(52, 211, 153, 0.35);
		color: var(--forge-green);
	}

	.no-access {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 100%;
		color: var(--forge-text-dim);
	}

	.no-access h2 {
		font-size: 18px;
	}

	@media (max-width: 560px) {
		.two {
			grid-template-columns: 1fr;
		}
	}
</style>
