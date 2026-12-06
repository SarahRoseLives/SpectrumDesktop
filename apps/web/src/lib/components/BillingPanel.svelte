<script lang="ts">
	import { onMount } from 'svelte';
	import {
		cancelAccountPlan,
		createBillingPortal,
		getAccountBilling,
		reactivateAccount,
		resumeAccountPlan,
		type AccountBilling
	} from '../api';
	import Icon from './Icon.svelte';

	interface Props {
		admin?: boolean;
	}

	let { admin = false }: Props = $props();
	let billing = $state<AccountBilling | null>(null);
	let loading = $state(false);
	let busy = $state('');
	let error = $state('');
	let message = $state('');

	onMount(() => {
		if (!admin) void load();
	});

	async function load() {
		loading = true;
		error = '';
		try {
			billing = await getAccountBilling();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not load billing';
		} finally {
			loading = false;
		}
	}

	async function portal() {
		busy = 'portal';
		error = '';
		try {
			const result = await createBillingPortal();
			window.location.assign(result.url);
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not open billing portal';
		} finally {
			busy = '';
		}
	}

	async function cancel() {
		if (!window.confirm('Cancel the subscription at the end of the current billing period?'))
			return;
		busy = 'cancel';
		error = '';
		message = '';
		try {
			billing = await cancelAccountPlan();
			message = 'Cancellation scheduled for the end of the billing period.';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not cancel plan';
		} finally {
			busy = '';
		}
	}

	async function resume() {
		busy = 'resume';
		error = '';
		message = '';
		try {
			billing = await resumeAccountPlan();
			message = 'Subscription will renew automatically again.';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not resume plan';
		} finally {
			busy = '';
		}
	}

	async function reactivate() {
		busy = 'reactivate';
		error = '';
		try {
			const result = await reactivateAccount();
			window.location.assign(result.checkoutUrl);
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not start reactivation';
		} finally {
			busy = '';
		}
	}

	function price(value: number, currency: string) {
		return new Intl.NumberFormat(undefined, {
			style: 'currency',
			currency: currency.toUpperCase()
		}).format(value / 100);
	}

	function date(value?: string) {
		return value ? new Date(value).toLocaleString() : 'not synced';
	}

	function activeStatus(status: string) {
		return status === 'active' || status === 'trialing';
	}

	function statusClass(status: string) {
		if (status === 'active' || status === 'trialing') return 'ok';
		if (status === 'past_due') return 'warn';
		return 'bad';
	}
</script>

<div class="billing-panel">
	{#if admin}
		<div class="admin-exempt">
			<Icon name="shield" size={18} />
			<div>
				<strong>Administrator account</strong>
				<span>Billing is exempt for administrator accounts.</span>
			</div>
		</div>
	{:else if loading && !billing}
		<p class="state mono">[ loading plan ]</p>
	{:else if billing?.billingExempt}
		<div class="admin-exempt">
			<Icon name="shield" size={18} />
			<div>
				<strong>Complimentary account</strong>
				<span>This account has billing-free access. No plan or payment is required.</span>
			</div>
		</div>
	{:else if billing && billing.premiumTrialActive}
		<div class="plan-head">
			<div>
				<p class="eyebrow mono">[ plan ]</p>
				<h3>Premium trial</h3>
			</div>
			<span class="status mono ok">trial</span>
		</div>
		<p class="free-copy">
			Every premium app and advanced desktop feature is unlocked. Your 7-day trial ends
			{date(billing.premiumTrialEndsAt)}; no card is required and the account returns to free
			automatically.
		</p>
		<div class="actions">
			<button class="action primary mono" onclick={reactivate} disabled={busy !== ''}>
				{busy === 'reactivate' ? '[ opening checkout ]' : '[ keep premium — $4.99/month ]'}
			</button>
			<button class="action mono" onclick={load} disabled={loading || busy !== ''}>
				[ refresh ]
			</button>
		</div>
	{:else if billing && billing.status === 'free' && billing.patreonActive}
		<div class="plan-head">
			<div>
				<p class="eyebrow mono">[ plan ]</p>
				<h3>Patreon supporter</h3>
			</div>
			<span class="status mono ok">premium</span>
		</div>
		<p class="free-copy">
			Premium is included through your active Patreon membership. No Stripe subscription is required
			on this account.
		</p>
		{#if billing.patreonTierNames.length}
			<p class="notice ok mono">tiers: {billing.patreonTierNames.join(', ')}</p>
		{/if}
		<div class="actions">
			<button class="action mono" onclick={load} disabled={loading || busy !== ''}>
				[ refresh ]
			</button>
		</div>
	{:else if billing && billing.status === 'free'}
		<div class="plan-head">
			<div>
				<p class="eyebrow mono">[ plan ]</p>
				<h3>Free account</h3>
			</div>
			<span class="status mono ok">free</span>
		</div>
		<p class="free-copy">
			Regular apps are included. Premium apps have a 15-minute daily preview; go premium for
			unlimited access to every app.
		</p>
		{#if billing.patreonLinked}
			<p class="notice warn mono">
				Patreon is linked, but no selected tier is currently active. Premium will return when an
				eligible membership is active.
			</p>
		{/if}
		{#if message}<p class="notice ok mono">{message}</p>{/if}
		<div class="actions">
			<button class="action primary mono" onclick={reactivate} disabled={busy !== ''}>
				{busy === 'reactivate' ? '[ opening checkout ]' : '[ go premium — $4.99/month ]'}
			</button>
			<button class="action mono" onclick={load} disabled={loading || busy !== ''}>
				[ refresh ]
			</button>
		</div>
	{:else if billing}
		<div class="plan-head">
			<div>
				<p class="eyebrow mono">[ plan ]</p>
				<h3>{billing.planName}</h3>
			</div>
			<span class="status mono {statusClass(billing.status)}">{billing.status}</span>
		</div>
		<div class="plan-grid">
			<div>
				<span>price</span>
				<strong>{price(billing.priceCents, billing.currency)} / month</strong>
			</div>
			<div>
				<span>renews</span>
				<strong>{date(billing.currentPeriodEnd)}</strong>
			</div>
			<div>
				<span>billing</span>
				<strong>{billing.cancelAtPeriodEnd ? 'cancels at period end' : 'automatic renewal'}</strong>
			</div>
		</div>
		{#if billing.cancelAtPeriodEnd}
			<p class="notice warn mono">
				Your plan remains active until {date(billing.currentPeriodEnd)}. Resume renewal below.
			</p>
		{:else if !activeStatus(billing.status)}
			<p class="notice bad mono">
				Your plan is not active. Update billing or start a new subscription to reactivate.
			</p>
		{/if}
		{#if message}<p class="notice ok mono">{message}</p>{/if}
		<div class="actions">
			{#if billing.canManage}
				<button class="action mono" onclick={portal} disabled={busy !== ''}>
					{busy === 'portal' ? '[ opening ]' : '[ manage billing ]'}
				</button>
				{#if activeStatus(billing.status)}
					{#if billing.cancelAtPeriodEnd}
						<button class="action mono" onclick={resume} disabled={busy !== ''}>
							{busy === 'resume' ? '[ resuming ]' : '[ resume plan ]'}
						</button>
					{:else}
						<button class="action danger mono" onclick={cancel} disabled={busy !== ''}>
							{busy === 'cancel' ? '[ cancelling ]' : '[ cancel plan ]'}
						</button>
					{/if}
				{:else if billing.status !== 'past_due'}
					<button class="action primary mono" onclick={reactivate} disabled={busy !== ''}>
						{busy === 'reactivate' ? '[ opening checkout ]' : '[ reactivate plan ]'}
					</button>
				{/if}
			{:else}
				<p class="notice mono">Billing is managed by an administrator for this account.</p>
			{/if}
			<button class="action mono" onclick={load} disabled={loading || busy !== ''}>
				[ refresh ]
			</button>
		</div>
	{/if}
	{#if error}<p class="notice bad mono">[ error ] {error}</p>{/if}
</div>

<style>
	.billing-panel {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 14px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
	}
	.admin-exempt {
		display: flex;
		align-items: center;
		gap: 10px;
		color: var(--forge-cyan);
	}
	.admin-exempt div,
	.plan-grid div {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.admin-exempt strong,
	.plan-head h3,
	.plan-grid strong {
		color: var(--forge-white);
		font-weight: 500;
	}
	.admin-exempt span,
	.plan-grid span,
	.state {
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.plan-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}
	.eyebrow {
		margin-bottom: 4px;
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.1em;
	}
	.plan-head h3 {
		font-size: 16px;
	}
	.status {
		padding: 3px 6px;
		border: 1px solid var(--forge-border);
		font-size: 9px;
		text-transform: uppercase;
	}
	.status.ok {
		border-color: rgba(16, 185, 129, 0.4);
		color: var(--forge-green);
	}
	.status.warn {
		border-color: rgba(251, 191, 36, 0.4);
		color: var(--forge-amber);
	}
	.status.bad {
		border-color: rgba(239, 68, 68, 0.4);
		color: var(--forge-red);
	}
	.free-copy {
		color: var(--forge-text-dim);
		font-size: 10px;
		line-height: 1.6;
	}

	.plan-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 10px;
		padding: 10px 0;
		border-top: 1px solid var(--forge-border-soft);
		border-bottom: 1px solid var(--forge-border-soft);
	}
	.plan-grid span {
		font-family: var(--forge-font-mono);
		font-size: 8px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.plan-grid strong {
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}
	.notice {
		padding: 7px;
		border: 1px solid var(--forge-border-soft);
		font-size: 9px;
		line-height: 1.45;
	}
	.notice.ok {
		border-color: rgba(16, 185, 129, 0.35);
		color: var(--forge-green);
	}
	.notice.warn {
		border-color: rgba(251, 191, 36, 0.4);
		color: var(--forge-amber);
	}
	.notice.bad {
		border-color: rgba(239, 68, 68, 0.4);
		color: var(--forge-red);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 7px;
	}
	.action {
		padding: 7px 9px;
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
		color: var(--forge-cyan);
		font-size: 9px;
	}
	.action:hover:not(:disabled) {
		border-color: var(--forge-cyan);
		color: var(--forge-white);
	}
	.action.primary {
		border-color: rgba(34, 211, 238, 0.5);
	}
	.action.danger {
		border-color: rgba(239, 68, 68, 0.35);
		color: var(--forge-red);
	}
	.action:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	@media (max-width: 620px) {
		.plan-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
