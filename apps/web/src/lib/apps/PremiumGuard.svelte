<script lang="ts">
	import { onDestroy, onMount, type Snippet } from 'svelte';
	import {
		reactivateAccount,
		startAppTrial,
		stopAppTrial,
		type CatalogApp,
		type Session
	} from '../api';
	import Icon from '../components/Icon.svelte';

	interface Props {
		app: CatalogApp;
		session: Session;
		children: Snippet;
	}

	let { app, session, children }: Props = $props();
	let phase = $state<'checking' | 'active' | 'exhausted' | 'error'>('checking');
	let remaining = $state(0);
	let error = $state('');
	let upgrading = $state(false);
	let trialActive = $state(false);
	let destroyed = false;
	let endsAt = 0;
	let timer: ReturnType<typeof setInterval> | undefined;

	$effect(() => {
		if (phase === 'active' && remaining <= 0 && trialActive) void expire();
	});

	onMount(() => {
		void begin();
		return () => {
			destroyed = true;
			if (timer) clearInterval(timer);
			if (trialActive) {
				trialActive = false;
				void stopAppTrial(app.id).catch(() => undefined);
			}
		};
	});

	onDestroy(() => {
		destroyed = true;
	});

	async function begin() {
		if (!app.premium || session.premium) {
			phase = 'active';
			return;
		}
		try {
			const status = await startAppTrial(app.id);
			if (destroyed) {
				void stopAppTrial(app.id).catch(() => undefined);
				return;
			}
			if (!status.appPremium || status.premium) {
				phase = 'active';
				return;
			}
			if (!status.allowed || status.remainingSeconds <= 0) {
				remaining = 0;
				phase = 'exhausted';
				return;
			}
			trialActive = true;
			remaining = status.remainingSeconds;
			endsAt = Date.now() + remaining * 1000;
			phase = 'active';
			timer = setInterval(() => {
				remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
			}, 500);
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not check premium access';
			phase = 'error';
		}
	}

	async function expire() {
		if (remaining > 0 || phase !== 'active') return;
		trialActive = false;
		if (timer) clearInterval(timer);
		timer = undefined;
		phase = 'exhausted';
		await stopAppTrial(app.id).catch(() => undefined);
	}

	async function upgrade() {
		upgrading = true;
		error = '';
		try {
			const result = await reactivateAccount();
			window.location.assign(result.checkoutUrl);
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not start premium checkout';
			upgrading = false;
		}
	}

	function clock(seconds: number) {
		return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
	}
</script>

{#if !app.premium || session.premium}
	{@render children()}
{:else if phase === 'checking'}
	<div class="premium-state mono">[ checking premium access ]</div>
{:else if phase === 'error'}
	<div class="premium-state premium-error">
		<Icon name="shield" size={22} />
		<p class="mono">[ premium access error ]</p>
		<strong>{error}</strong>
		<button class="premium-action mono" onclick={begin}>[ retry ]</button>
	</div>
{:else if phase === 'exhausted'}
	<div class="premium-state premium-paywall">
		<Icon name="shield" size={28} />
		<p class="mono">[ daily preview ended ]</p>
		<h2>Go premium for unlimited access.</h2>
		<p>
			Your free preview for {app.name} is used up for today. Premium includes every app with no daily
			limits.
		</p>
		<button class="premium-action primary mono" onclick={upgrade} disabled={upgrading}>
			{upgrading ? '[ opening checkout ]' : '[ go premium — $15/month ]'}
		</button>
		{#if error}<p class="premium-sub-error mono">{error}</p>{/if}
	</div>
{:else}
	<div class="premium-guard">
		{#if trialActive}
			<div class="trial-bar mono">
				<span>[ free preview ] {clock(remaining)} left today</span>
				<button onclick={upgrade} disabled={upgrading}>[ go premium ]</button>
			</div>
		{/if}
		<div class="premium-content">
			{@render children()}
		</div>
	</div>
{/if}

<style>
	.premium-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 9px;
		height: 100%;
		padding: 24px;
		text-align: center;
		background: var(--forge-pane);
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.premium-state > p {
		color: var(--forge-violet);
		font-size: 9px;
		letter-spacing: 0.1em;
	}

	.premium-state strong {
		color: var(--forge-white);
		font-size: 11px;
		font-weight: 500;
	}

	.premium-paywall h2 {
		color: var(--forge-white);
		font-size: 20px;
		font-weight: 500;
		letter-spacing: -0.02em;
	}

	.premium-paywall > p:not(.mono):not(.premium-sub-error) {
		max-width: 430px;
		font-size: 11px;
		line-height: 1.6;
	}

	.premium-action {
		margin-top: 8px;
		padding: 8px 10px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-size: 9px;
	}

	.premium-action.primary {
		border-color: var(--forge-violet);
		color: #e0e7ff;
		background: rgba(129, 140, 248, 0.12);
	}

	.premium-sub-error {
		color: var(--forge-red);
		font-size: 9px;
	}

	.premium-guard {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}

	.trial-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex: 0 0 auto;
		padding: 5px 8px;
		border-bottom: 1px solid rgba(129, 140, 248, 0.35);
		background: rgba(63, 60, 153, 0.18);
		color: #c7d2fe;
		font-size: 8px;
		letter-spacing: 0.05em;
	}

	.trial-bar button {
		padding: 3px 6px;
		border: 1px solid rgba(129, 140, 248, 0.55);
		background: rgba(129, 140, 248, 0.12);
		color: #e0e7ff;
		font-size: 8px;
	}

	.premium-content {
		flex: 1;
		min-height: 0;
	}
</style>
