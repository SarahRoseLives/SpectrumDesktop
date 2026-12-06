<script lang="ts">
	import Icon from './Icon.svelte';
	import { TRIAL_THEMES, themeById } from '../desktop/themes';

	interface Props {
		endsAt: string;
		onClose: () => void;
		onCustomize: () => void;
		onTheme?: (themeId: string) => Promise<void> | void;
		onOpenApp?: (appId: string) => void;
	}

	let { endsAt, onClose, onCustomize, onTheme, onOpenApp }: Props = $props();
	let selectedTheme = $state('spectrum');
	let themeSaving = $state(false);

	const benefits = [
		'Every premium app with no daily preview limits',
		'Custom desktop background',
		'Window transparency controls',
		'Saved named workspaces',
		'Cross-device app settings sync',
		'90-day Event Viewer history',
		'10,000-entry Signal Library quota'
	];

	function endDate(value: string) {
		const date = new Date(value);
		return Number.isNaN(date.getTime())
			? 'in 7 days'
			: date.toLocaleDateString(undefined, {
					month: 'long',
					day: 'numeric',
					year: 'numeric'
				});
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={onKeydown} />

<button class="trial-backdrop" onclick={onClose} aria-label="Close premium trial message"></button>
<div class="trial-window" role="dialog" aria-modal="true" aria-labelledby="trial-title">
	<div class="trial-titlebar mono">
		<span class="trial-title"><Icon name="shield" size={12} /> spectrum premium</span>
		<span class="trial-dots" aria-hidden="true"><i></i><i></i><i></i></span>
		<button class="trial-close" onclick={onClose} aria-label="Close">
			<Icon name="x" size={13} />
		</button>
	</div>
	<div class="trial-body">
		<p class="eyebrow mono">[ 7-day trial active ]</p>
		<h2 id="trial-title">The whole radio bench is yours.</h2>
		<p class="lede">
			Your free account has 7 days of Spectrum Premium, starting now. No card is required. The
			account returns to free automatically after {endDate(endsAt)}.
		</p>
		<ul class="trial-benefits">
			{#each benefits as benefit (benefit)}
				<li><span class="check mono">✓</span><span>{benefit}</span></li>
			{/each}
		</ul>
		{#if onTheme}
			<div class="trial-themes">
				<span class="section-label mono">[ try a desktop theme ]</span>
				<div class="trial-theme-grid">
					{#each TRIAL_THEMES as themeId (themeId)}
						{@const theme = themeById(themeId)}
						<button
							class="trial-theme"
							class:selected={selectedTheme === themeId}
							style:--theme-wallpaper={theme.wallpaper}
							onclick={async () => {
								selectedTheme = themeId;
								themeSaving = true;
								try {
									await onTheme?.(themeId);
								} finally {
									themeSaving = false;
								}
							}}
						>
							<span></span>
							<strong>{theme.label}</strong>
						</button>
					{/each}
				</div>
			</div>
		{/if}
		{#if onOpenApp}
			<div class="trial-apps">
				<span class="section-label mono">[ try a premium app ]</span>
				<div class="trial-app-grid">
					<button class="trial-app mono" onclick={() => onOpenApp?.('dedective')}>DECT</button>
					<button class="trial-app mono" onclick={() => onOpenApp?.('openitc')}>SpectrumITC</button>
					<button class="trial-app mono" onclick={() => onOpenApp?.('acars')}>ACARS</button>
				</div>
			</div>
		{/if}
		<div class="trial-actions">
			<button class="trial-primary mono" onclick={onCustomize} disabled={themeSaving}>
				{themeSaving ? '[ applying theme ]' : '[ customize my desktop ]'}
			</button>
			<button class="trial-secondary mono" onclick={onClose}>[ got it ]</button>
		</div>
	</div>
</div>

<style>
	.trial-backdrop {
		position: fixed;
		inset: 0;
		z-index: 69;
		border: 0;
		background: rgba(3, 8, 12, 0.55);
		backdrop-filter: blur(1px);
	}

	.trial-window {
		position: fixed;
		z-index: 70;
		top: 50%;
		left: 50%;
		width: min(560px, calc(100vw - 28px));
		max-height: calc(100vh - 36px);
		transform: translate(-50%, -50%);
		border: 1px solid rgba(129, 140, 248, 0.55);
		background: var(--forge-pane);
		box-shadow: 0 24px 80px rgba(0, 0, 0, 0.5);
		color: var(--forge-text);
	}

	.trial-titlebar {
		display: flex;
		align-items: center;
		gap: 9px;
		height: 30px;
		padding: 0 8px 0 10px;
		border-bottom: 1px solid rgba(129, 140, 248, 0.35);
		background: rgba(129, 140, 248, 0.1);
		color: #c7d2fe;
		font-size: 9px;
		letter-spacing: 0.05em;
	}

	.trial-title {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.trial-dots {
		display: flex;
		gap: 4px;
		margin-left: auto;
	}

	.trial-dots i {
		width: 5px;
		height: 5px;
		border: 1px solid rgba(199, 210, 254, 0.5);
		border-radius: 50%;
	}

	.trial-close {
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		border: 0;
		background: transparent;
		color: #c7d2fe;
	}

	.trial-close:hover {
		background: rgba(129, 140, 248, 0.18);
		color: var(--forge-white);
	}

	.trial-body {
		padding: 20px;
		overflow: auto;
	}

	.eyebrow {
		color: var(--forge-violet);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h2 {
		margin-top: 7px;
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: 25px;
		font-weight: 650;
		letter-spacing: -0.03em;
		line-height: 1.1;
	}

	.lede {
		margin-top: 10px;
		color: var(--forge-text-dim);
		font-size: 12px;
		line-height: 1.6;
	}

	.trial-benefits {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 7px 18px;
		margin: 17px 0 0;
		padding: 0;
		list-style: none;
	}

	.trial-benefits li {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		color: var(--forge-text);
		font-size: 11px;
		line-height: 1.4;
	}

	.check {
		color: var(--forge-green);
		font-size: 12px;
	}

	.trial-themes {
		display: flex;
		flex-direction: column;
		gap: 7px;
		margin-top: 17px;
	}
	.section-label {
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}
	.trial-theme-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 7px;
	}
	.trial-theme {
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 5px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 9px;
		text-align: left;
	}
	.trial-theme:hover,
	.trial-theme.selected {
		border-color: var(--forge-violet);
		color: var(--forge-white);
	}
	.trial-theme > span {
		display: block;
		width: 35px;
		height: 26px;
		flex: 0 0 auto;
		background: var(--theme-wallpaper);
		border: 1px solid var(--forge-border-soft);
	}
	.trial-theme strong {
		font-weight: 500;
	}
	.trial-apps {
		display: flex;
		flex-direction: column;
		gap: 7px;
		margin-top: 13px;
	}
	.trial-app-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.trial-app {
		padding: 5px 7px;
		border: 1px solid rgba(129, 140, 248, 0.45);
		background: rgba(129, 140, 248, 0.08);
		color: #c7d2fe;
		font-size: 9px;
	}
	.trial-app:hover {
		border-color: var(--forge-violet);
		color: var(--forge-white);
	}
	.trial-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 20px;
	}

	.trial-primary,
	.trial-secondary {
		padding: 9px 11px;
		border: 1px solid var(--forge-border);
		font-size: 10px;
	}

	.trial-primary {
		border-color: rgba(129, 140, 248, 0.7);
		background: rgba(129, 140, 248, 0.16);
		color: #e0e7ff;
	}

	.trial-primary:hover {
		background: rgba(129, 140, 248, 0.25);
		color: var(--forge-white);
	}

	.trial-secondary {
		background: transparent;
		color: var(--forge-text-dim);
	}

	.trial-secondary:hover {
		color: var(--forge-white);
		background: var(--forge-pane-raised);
	}

	@media (max-width: 560px) {
		.trial-benefits {
			grid-template-columns: 1fr;
		}
	}
</style>
