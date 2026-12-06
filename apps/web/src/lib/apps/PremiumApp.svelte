<script lang="ts">
	import { reactivateAccount, type Session } from '../api';
	import Icon from '../components/Icon.svelte';

	interface Props {
		session: Session;
	}

	let { session }: Props = $props();
	let busy = $state(false);
	let error = $state('');

	const benefits = [
		'Unlimited access to every premium app',
		'No 15-minute daily preview limits',
		'All future premium apps included',
		'Sync app settings across devices',
		'Custom desktop backgrounds',
		'Window transparency controls',
		'90-day Event Viewer history with 300,000 events',
		'Saved named workspaces',
		'Free desktop features and account persistence included',
		'Cancel anytime from Settings → Plan'
	];

	async function upgrade() {
		busy = true;
		error = '';
		try {
			const result = await reactivateAccount();
			window.location.assign(result.checkoutUrl);
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not start premium checkout';
			busy = false;
		}
	}
</script>

<div class="premium-app">
	<header class="premium-head">
		<div>
			<p class="eyebrow mono">[ spectrum premium ]</p>
			<h2>The whole radio bench, unlocked.</h2>
			<p class="lede">
				Premium is an optional subscription for accounts that want every app without daily preview
				limits. Regular apps and your desktop stay free.
			</p>
		</div>
		<span class="premium-mark"><Icon name="shield" size={30} /></span>
	</header>

	<section class="price-card">
		<div>
			<span class="price-label mono">premium access</span>
			<strong>$4.99</strong><span class="price-period">/ month</span>
		</div>
		<span class="price-note mono">billed securely through Stripe</span>
	</section>

	<section class="benefits">
		<p class="section-label mono">[ what you get ]</p>
		<ul>
			{#each benefits as benefit (benefit)}
				<li><span class="check">✓</span><span>{benefit}</span></li>
			{/each}
		</ul>
	</section>

	<div class="premium-footer">
		{#if session.premium}
			<p class="active-state mono">[ premium active ]</p>
			<p class="fine-print">Premium is already active on this account.</p>
		{:else}
			<button class="upgrade mono" onclick={upgrade} disabled={busy}>
				{busy ? '[ opening checkout ]' : '[ upgrade to premium — $4.99/month ]'}
			</button>
			<p class="fine-print">
				Free accounts can still preview premium apps for 15 minutes per day. Open Settings → Plan
				after upgrading to manage billing.
			</p>
			{#if error}<p class="premium-error mono">{error}</p>{/if}
		{/if}
	</div>
</div>

<style>
	.premium-app {
		display: flex;
		flex-direction: column;
		gap: 18px;
		height: 100%;
		min-height: 0;
		overflow: auto;
		padding: 24px;
		background:
			radial-gradient(circle at 18% 8%, rgba(129, 140, 248, 0.14), transparent 34%),
			radial-gradient(circle at 88% 88%, rgba(34, 211, 238, 0.08), transparent 30%),
			var(--forge-pane);
	}

	.premium-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 18px;
	}

	.eyebrow {
		margin-bottom: 6px;
		color: var(--forge-violet);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h2 {
		max-width: 380px;
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: 26px;
		font-weight: 650;
		letter-spacing: -0.03em;
		line-height: 1.1;
	}

	.lede {
		max-width: 430px;
		margin-top: 10px;
		color: var(--forge-text-dim);
		font-size: 12px;
		line-height: 1.6;
	}

	.premium-mark {
		display: grid;
		place-items: center;
		width: 48px;
		height: 48px;
		flex: 0 0 auto;
		border: 1px solid rgba(129, 140, 248, 0.5);
		background: rgba(129, 140, 248, 0.1);
		color: var(--forge-violet);
	}

	.price-card {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
		padding: 14px 16px;
		border: 1px solid rgba(129, 140, 248, 0.35);
		background: rgba(129, 140, 248, 0.07);
	}

	.price-label {
		display: block;
		margin-bottom: 2px;
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}

	.price-card strong {
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: 38px;
		font-weight: 650;
		letter-spacing: -0.04em;
	}

	.price-period {
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 11px;
	}

	.price-note {
		color: var(--forge-text-dim);
		font-size: 8px;
	}

	.benefits {
		display: flex;
		flex-direction: column;
		gap: 9px;
	}

	.section-label {
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}

	.benefits ul {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		align-items: start;
		gap: 7px 22px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.benefits li {
		display: flex;
		align-items: flex-start;
		gap: 9px;
		color: var(--forge-text);
		font-size: 11px;
		line-height: 1.45;
	}

	.check {
		flex: 0 0 auto;
		color: var(--forge-green);
		font-family: var(--forge-font-mono);
		font-size: 12px;
	}

	.premium-footer {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
		margin-top: auto;
	}

	.upgrade {
		width: 100%;
		padding: 11px 14px;
		border: 1px solid rgba(129, 140, 248, 0.7);
		background: rgba(129, 140, 248, 0.16);
		color: #e0e7ff;
		font-size: 10px;
		letter-spacing: 0.02em;
	}

	.upgrade:hover:not(:disabled) {
		border-color: var(--forge-violet);
		background: rgba(129, 140, 248, 0.25);
		color: var(--forge-white);
	}

	.upgrade:disabled {
		opacity: 0.65;
		cursor: wait;
	}

	.fine-print {
		color: var(--forge-text-dim);
		font-size: 9px;
		line-height: 1.5;
	}

	.active-state {
		color: var(--forge-green);
		font-size: 10px;
	}

	.premium-error {
		color: var(--forge-red);
		font-size: 9px;
	}

	@media (max-width: 560px) {
		.benefits ul {
			grid-template-columns: 1fr;
		}
	}

	@media (max-width: 520px) {
		.premium-app {
			padding: 18px;
		}
		.premium-head {
			flex-direction: column;
		}
		.premium-mark {
			display: none;
		}
	}
</style>
