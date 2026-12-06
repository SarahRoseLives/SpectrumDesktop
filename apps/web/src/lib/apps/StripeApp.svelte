<script lang="ts">
	import { onMount } from 'svelte';
	import {
		getAdminBilling,
		testAdminBilling,
		updateAdminBilling,
		type BillingSettings,
		type Session
	} from '../api';
	import Icon from '../components/Icon.svelte';

	interface Props {
		session: Session;
	}

	let { session }: Props = $props();
	let settings = $state<BillingSettings | null>(null);
	let secretKey = $state('');
	let publishableKey = $state('');
	let webhookSecret = $state('');
	let error = $state('');
	let message = $state('');
	let accountID = $state('');
	let busy = $state('');
	let copying = $state(false);

	onMount(() => {
		if (session.user.role === 'admin') void load();
	});

	async function load() {
		error = '';
		try {
			settings = await getAdminBilling();
			publishableKey = settings.publishableKey;
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not load stripe settings';
		}
	}

	async function save() {
		busy = 'save';
		error = '';
		message = '';
		try {
			settings = await updateAdminBilling({
				secretKey: secretKey.trim(),
				publishableKey: publishableKey.trim(),
				webhookSecret: webhookSecret.trim()
			});
			secretKey = '';
			webhookSecret = '';
			message = 'stripe credentials saved';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not save stripe credentials';
		} finally {
			busy = '';
		}
	}

	async function test() {
		busy = 'test';
		error = '';
		message = '';
		accountID = '';
		try {
			const result = await testAdminBilling();
			accountID = result.accountId;
			message = 'stripe connection verified';
		} catch (err) {
			error = err instanceof Error ? err.message : 'stripe connection failed';
		} finally {
			busy = '';
		}
	}

	async function copyWebhook() {
		if (!settings?.webhookUrl) return;
		await navigator.clipboard.writeText(settings.webhookUrl);
		copying = true;
		setTimeout(() => (copying = false), 1200);
	}
</script>

{#if session.user.role !== 'admin'}
	<div class="no-access">
		<Icon name="shield" size={28} />
		<h2>Admin access required</h2>
		<p>Stripe credentials are restricted to administrators.</p>
	</div>
{:else}
	<div class="stripe-app">
		<header class="head">
			<div>
				<p class="eyebrow mono">[ billing / stripe api ]</p>
				<h2>Stripe configuration</h2>
			</div>
			<span class:configured={settings?.configured} class="status mono">
				{settings?.configured ? 'CONNECTED' : 'NOT CONFIGURED'}
			</span>
		</header>

		<div class="plan-card">
			<div>
				<p class="mono label">account registration</p>
				<strong>$4.99<span>/month</span></strong>
			</div>
			<p class="mono plan-copy">
				New accounts are created after Stripe Checkout completes. Subscriptions renew monthly;
				cancellation and renewal state are reconciled from Stripe webhooks.
			</p>
		</div>

		{#if error}<p class="notice error mono">[ error ] {error}</p>{/if}
		{#if message}<p class="notice ok mono">[ ok ] {message}</p>{/if}
		{#if accountID}<p class="notice dim mono">stripe account: {accountID}</p>{/if}

		<form
			class="settings-form"
			onsubmit={(event) => {
				event.preventDefault();
				void save();
			}}
		>
			<label class="field">
				<span class="mono">publishable key</span>
				<input
					bind:value={publishableKey}
					placeholder="pk_live_..."
					autocomplete="off"
					spellcheck="false"
				/>
				<small class="mono">Used by browser-facing billing surfaces. Safe to display.</small>
			</label>

			<label class="field">
				<span class="mono">secret key {settings?.secretKeySet ? '(configured)' : ''}</span>
				<input
					bind:value={secretKey}
					type="password"
					placeholder={settings?.secretKeySet ? 'enter a new key to replace' : 'sk_live_...'}
					autocomplete="new-password"
					spellcheck="false"
				/>
				<small class="mono">Encrypted at rest. Never returned to the browser.</small>
			</label>

			<label class="field">
				<span class="mono">webhook secret {settings?.webhookSecretSet ? '(configured)' : ''}</span>
				<input
					bind:value={webhookSecret}
					type="password"
					placeholder={settings?.webhookSecretSet ? 'enter a new secret to replace' : 'whsec_...'}
					autocomplete="new-password"
					spellcheck="false"
				/>
				<small class="mono">Required to validate subscription and renewal events.</small>
			</label>

			<label class="field">
				<span class="mono">webhook endpoint</span>
				<div class="webhook-row">
					<input readonly value={settings?.webhookUrl ?? ''} spellcheck="false" />
					<button class="action mono" type="button" onclick={copyWebhook}>
						{copying ? '[ copied ]' : '[ copy ]'}
					</button>
				</div>
				<small class="mono">
					In Stripe, subscribe to checkout.session.completed and customer.subscription.* events.
				</small>
			</label>

			<div class="buttons">
				<button class="action primary mono" type="submit" disabled={busy !== ''}>
					{busy === 'save' ? '[ saving... ]' : '[ save credentials ]'}
				</button>
				<button
					class="action mono"
					type="button"
					onclick={test}
					disabled={busy !== '' || !settings?.secretKeySet}
				>
					{busy === 'test' ? '[ testing... ]' : '[ test connection ]'}
				</button>
			</div>
		</form>
	</div>
{/if}

<style>
	.stripe-app {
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
		margin-bottom: 16px;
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

	.plan-card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 24px;
		margin-bottom: 16px;
		padding: 14px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
	}

	.label {
		color: var(--forge-text-dim);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	.plan-card strong {
		display: block;
		margin-top: 3px;
		color: var(--forge-white);
		font-size: 27px;
	}

	.plan-card strong span {
		color: var(--forge-cyan);
		font-size: 12px;
		font-weight: 500;
	}

	.plan-copy {
		max-width: 520px;
		color: var(--forge-text-dim);
		font-size: 10px;
		line-height: 1.55;
	}

	.settings-form {
		display: flex;
		flex-direction: column;
		gap: 14px;
		max-width: 720px;
		padding: 16px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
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

	.webhook-row {
		display: flex;
		gap: 8px;
	}

	.webhook-row .action {
		flex: 0 0 auto;
	}

	.buttons {
		display: flex;
		gap: 8px;
		padding-top: 2px;
	}

	.action {
		padding: 7px 9px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-size: 9px;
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

	.notice.dim {
		color: var(--forge-text-dim);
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
</style>
