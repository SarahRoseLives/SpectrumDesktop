<script lang="ts">
	import type { Session } from '../api';
	import BillingPanel from './BillingPanel.svelte';
	import Icon from './Icon.svelte';

	interface Props {
		session: Session;
		onLogout: () => void;
	}

	let { session, onLogout }: Props = $props();
</script>

<main class="billing-gate">
	<div class="gate-grid" aria-hidden="true"></div>
	<header class="gate-head mono">
		<span>spectrum / plan</span>
		<button class="signout" onclick={onLogout}>[ sign out ]</button>
	</header>
	<section class="gate-card">
		<div class="mark"><Icon name="shield" size={26} /></div>
		<p class="eyebrow mono">[ subscription required ]</p>
		<h1>Your plan needs attention.</h1>
		<p class="copy">
			Signed in as <strong>{session.user.email}</strong>. Update your billing or reactivate the plan
			to return to the desktop.
		</p>
		<BillingPanel />
	</section>
</main>

<style>
	.billing-gate {
		position: fixed;
		inset: 0;
		display: grid;
		grid-template-rows: auto 1fr;
		overflow: auto;
		padding: 18px;
		background:
			radial-gradient(circle at 18% 12%, rgba(34, 211, 238, 0.08), transparent 30%),
			radial-gradient(circle at 88% 82%, rgba(52, 211, 153, 0.05), transparent 34%), var(--forge-bg);
	}
	.gate-grid {
		position: fixed;
		inset: 0;
		pointer-events: none;
		opacity: 0.35;
		background-image:
			linear-gradient(rgba(34, 211, 238, 0.05) 1px, transparent 1px),
			linear-gradient(90deg, rgba(34, 211, 238, 0.05) 1px, transparent 1px);
		background-size: 42px 42px;
		mask-image: linear-gradient(to bottom, black, transparent 80%);
	}
	.gate-head {
		position: relative;
		z-index: 1;
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 6px 2px;
		color: var(--forge-text-dim);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}
	.signout {
		border: 0;
		background: transparent;
		color: var(--forge-text-dim);
		font: inherit;
	}
	.signout:hover {
		color: var(--forge-cyan);
	}
	.gate-card {
		position: relative;
		z-index: 1;
		align-self: center;
		justify-self: center;
		width: min(560px, 100%);
		padding: clamp(20px, 4vw, 34px);
		border: 1px solid var(--forge-border);
		background: color-mix(in srgb, var(--forge-pane) 92%, transparent);
		box-shadow: var(--forge-shadow);
	}
	.mark {
		display: grid;
		place-items: center;
		width: 48px;
		height: 48px;
		margin-bottom: 18px;
		border: 1px solid rgba(34, 211, 238, 0.4);
		color: var(--forge-cyan);
	}
	.eyebrow {
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}
	h1 {
		margin-top: 7px;
		color: var(--forge-white);
		font-family: system-ui, sans-serif;
		font-size: clamp(24px, 4vw, 34px);
		font-weight: 650;
		letter-spacing: -0.035em;
	}
	.copy {
		margin: 9px 0 20px;
		color: var(--forge-text-dim);
		font-size: 11px;
		line-height: 1.55;
	}
	.copy strong {
		color: var(--forge-text);
		font-weight: 500;
	}
</style>
