<script lang="ts">
	import { onMount } from 'svelte';
	import type { DesktopPreferences, Session } from '../api';
	import {
		getPatreonStatus,
		patreonStartUrl,
		saveAccountPreferences,
		type PatreonStatus
	} from '../api';
	import type { DesktopStore } from '../desktop/desktop.svelte';
	import Icon from './Icon.svelte';

	interface Props {
		store: DesktopStore;
		session: Session;
		onComplete: (preferences: DesktopPreferences) => void;
	}

	let { store, session, onComplete }: Props = $props();
	let step = $state(0);
	let mode = $state<'tiling' | 'windowed'>('tiling');
	let gap = $state(10);
	let accent = $state('#22d3ee');
	let busy = $state(false);
	let error = $state('');

	const accents = [
		{ name: 'Cyan', value: '#22d3ee' },
		{ name: 'Green', value: '#34d399' },
		{ name: 'Amber', value: '#fbbf24' },
		{ name: 'Pink', value: '#f472b6' },
		{ name: 'Violet', value: '#818cf8' }
	];
	const steps = ['layout', 'spacing', 'accent', 'patreon'];
	const DRAFT_KEY = 'forge.onboarding.draft';
	const RESUME_KEY = 'forge.onboarding.resume';
	let patreon = $state<PatreonStatus | null>(null);
	let patreonLoading = $state(false);
	let patreonNotice = $state('');

	function applyPreview() {
		store.setGap(gap);
		store.setAllModes(mode);
		document.documentElement.style.setProperty('--forge-cyan', accent);
	}

	onMount(() => {
		mode = session.desktopMode === 'windowed' ? 'windowed' : 'tiling';
		gap = Math.max(0, Math.min(48, Number.isFinite(session.desktopGap) ? session.desktopGap : 10));
		accent =
			typeof session.accent === 'string' && /^#[0-9a-f]{6}$/i.test(session.accent)
				? session.accent
				: '#22d3ee';
		try {
			const raw = sessionStorage.getItem(DRAFT_KEY);
			if (raw) {
				const draft = JSON.parse(raw) as {
					mode?: 'tiling' | 'windowed';
					gap?: number;
					accent?: string;
				};
				if (draft.mode === 'tiling' || draft.mode === 'windowed') mode = draft.mode;
				if (Number.isFinite(draft.gap)) gap = Math.max(0, Math.min(48, Number(draft.gap)));
				if (typeof draft.accent === 'string' && /^#[0-9a-f]{6}$/i.test(draft.accent)) {
					accent = draft.accent;
				}
			}
			if (sessionStorage.getItem(RESUME_KEY) === 'patreon') {
				step = steps.length - 1;
				const result = new URLSearchParams(window.location.search).get('patreon');
				if (result === 'linked') patreonNotice = 'Patreon connected.';
				else if (result === 'already-linked')
					patreonNotice = 'That Patreon account is already linked.';
				else if (result === 'error') patreonNotice = 'Patreon connection did not complete.';
			}
		} catch {
			// Ignore stale onboarding drafts.
		}
		applyPreview();
		void loadPatreon();
	});

	async function loadPatreon() {
		patreonLoading = true;
		try {
			patreon = await getPatreonStatus();
		} catch {
			patreon = null;
		} finally {
			patreonLoading = false;
		}
	}

	function saveDraft() {
		try {
			sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ mode, gap, accent }));
		} catch {
			// Onboarding still works without a draft.
		}
	}

	function connectPatreon() {
		saveDraft();
		try {
			sessionStorage.setItem(RESUME_KEY, 'patreon');
		} catch {
			// The OAuth return still works; only the wizard position is lost.
		}
		window.location.assign(patreonStartUrl('/'));
	}

	function next() {
		applyPreview();
		if (step < steps.length - 1) step += 1;
	}

	function back() {
		if (step > 0) step -= 1;
	}

	function chooseAccent(value: string) {
		accent = value;
		document.documentElement.style.setProperty('--forge-cyan', value);
	}

	async function finish() {
		busy = true;
		error = '';
		const preferences: DesktopPreferences = {
			desktopMode: mode,
			desktopGap: gap,
			accent,
			uiScale: session.uiScale ?? 100,
			clockFormat: session.clockFormat ?? '12h',
			onboardingCompleted: true
		};
		try {
			await saveAccountPreferences(preferences);
			try {
				sessionStorage.removeItem(DRAFT_KEY);
				sessionStorage.removeItem(RESUME_KEY);
			} catch {
				// Ignore storage cleanup failures.
			}
			applyPreview();
			onComplete(preferences);
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not save your setup';
		} finally {
			busy = false;
		}
	}
</script>

<div class="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
	<div class="onboarding-card">
		<div class="wizard-head">
			<div>
				<p class="eyebrow mono">[ first boot / setup ]</p>
				<h1 id="onboarding-title">Make the spectrum yours.</h1>
				<p class="sub">Four quick choices. You can change them later in Settings → Customize.</p>
			</div>
			<div class="step-count mono">{String(step + 1).padStart(2, '0')} / 04</div>
		</div>

		<div class="steps mono" aria-hidden="true">
			{#each steps as item, index (item)}
				<span class:active={index === step} class:done={index < step}>[{item}]</span>
			{/each}
		</div>

		{#if step === 0}
			<section class="wizard-section">
				<p class="section-label mono">[ window behavior ]</p>
				<h2>How should windows arrange?</h2>
				<div class="choice-grid">
					<button
						class="choice"
						class:selected={mode === 'tiling'}
						onclick={() => (mode = 'tiling')}
					>
						<span class="choice-icon"><Icon name="grid" size={20} /></span>
						<strong>Tiled</strong>
						<span>Windows snap into the split tree. Recommended.</span>
						<em>default</em>
					</button>
					<button
						class="choice"
						class:selected={mode === 'windowed'}
						onclick={() => (mode = 'windowed')}
					>
						<span class="choice-icon"><Icon name="float" size={20} /></span>
						<strong>Windowed</strong>
						<span>Windows float freely and can overlap.</span>
					</button>
				</div>
			</section>
		{:else if step === 1}
			<section class="wizard-section">
				<p class="section-label mono">[ spacing ]</p>
				<h2>How much room around and between windows?</h2>
				<div class="spacing-value mono">{gap}px</div>
				<input
					class="slider"
					type="range"
					min="0"
					max="32"
					step="1"
					bind:value={gap}
					oninput={applyPreview}
				/>
				<div class="slider-labels mono">
					<span>0 / tight</span><span>10 / default</span><span>32 / roomy</span>
				</div>
				<div class="preview-frame" style={`--preview-gap:${gap}px`}>
					<span class="preview-pane"></span>
					<span class="preview-pane"></span>
					<span class="preview-pane"></span>
				</div>
			</section>
		{:else if step === 2}
			<section class="wizard-section">
				<p class="section-label mono">[ accent ]</p>
				<h2>Pick your control color.</h2>
				<p class="section-copy">
					This color highlights controls and active surfaces across the shell.
				</p>
				<div class="swatches">
					{#each accents as item (item.value)}
						<button
							class="swatch"
							class:selected={accent.toLowerCase() === item.value.toLowerCase()}
							style={`--swatch:${item.value}`}
							title={item.name}
							aria-label={`Use ${item.name} accent`}
							onclick={() => chooseAccent(item.value)}
						>
							<span></span>
							<em>{item.name}</em>
						</button>
					{/each}
				</div>
				<div class="accent-preview" style={`--accent-preview:${accent}`}>
					<span class="preview-dot"></span>
					<span class="mono">accent / {accent}</span>
					<button class="preview-button mono">[ sample action ]</button>
				</div>
			</section>
		{:else}
			<section class="wizard-section patreon-step">
				<p class="section-label mono">[ patreon / optional ]</p>
				<h2>Support the spectrum.</h2>
				<p class="section-copy">
					Active Patreon supporters at a qualifying tier get SpectrumDesktop premium included. You
					can skip this now and connect later from the Patreon app.
				</p>
				{#if patreonNotice}<p class="patreon-notice mono">{patreonNotice}</p>{/if}
				{#if patreonLoading}
					<p class="patreon-state mono">[ checking Patreon ]</p>
				{:else if patreon?.active}
					<div class="patreon-card">
						<span><Icon name="shield" size={20} /></span>
						<div>
							<strong>Patreon premium is active.</strong>
							<small>
								{patreon.tierNames.length
									? patreon.tierNames.join(', ')
									: 'qualifying Patreon tier'}
							</small>
						</div>
					</div>
				{:else if patreon?.linked}
					<div class="patreon-card">
						<span><Icon name="shield" size={20} /></span>
						<div>
							<strong>Patreon is linked.</strong>
							<small>
								No selected tier is active right now. You can finish setup and refresh later.
							</small>
						</div>
					</div>
				{:else if patreon?.configured}
					<button class="action mono patreon-connect" onclick={connectPatreon}>
						[ connect Patreon ]
					</button>
				{:else}
					<p class="patreon-state mono">[ Patreon linking is not configured yet ]</p>
				{/if}
			</section>
		{/if}

		{#if error}<p class="wizard-error mono">[ error ] {error}</p>{/if}

		<footer class="wizard-foot">
			<button class="ghost mono" onclick={back} disabled={step === 0 || busy}>[ back ]</button>
			<div class="foot-right">
				{#if step < steps.length - 1}
					<button class="action mono" onclick={next}>[ continue ]</button>
				{:else}
					<button class="action primary mono" onclick={finish} disabled={busy}>
						{busy ? '[ saving ]' : '[ enter spectrum ]'}
					</button>
				{/if}
			</div>
		</footer>
	</div>
</div>

<style>
	.onboarding {
		position: fixed;
		inset: 0;
		z-index: 80;
		display: grid;
		place-items: center;
		padding: 18px;
		background: rgba(5, 10, 14, 0.78);
		backdrop-filter: blur(12px);
	}
	.onboarding-card {
		width: min(720px, 100%);
		max-height: min(760px, calc(100vh - 36px));
		overflow: auto;
		padding: clamp(20px, 4vw, 38px);
		border: 1px solid var(--forge-border);
		background: color-mix(in srgb, var(--forge-pane) 96%, transparent);
		box-shadow: var(--forge-shadow);
	}
	.wizard-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 18px;
	}
	.eyebrow,
	.section-label {
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}
	h1 {
		margin-top: 8px;
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: clamp(26px, 4vw, 40px);
		font-weight: 700;
		letter-spacing: -0.04em;
		line-height: 1;
	}
	h2 {
		margin-top: 8px;
		color: var(--forge-white);
		font-size: 20px;
		font-weight: 600;
	}
	.sub,
	.section-copy {
		margin-top: 8px;
		color: var(--forge-text-dim);
		font-size: 11px;
		line-height: 1.5;
	}
	.step-count {
		padding: 4px 6px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 9px;
		white-space: nowrap;
	}
	.steps {
		display: flex;
		gap: 7px;
		margin-top: 24px;
		padding-bottom: 14px;
		border-bottom: 1px solid var(--forge-border-soft);
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.steps .active,
	.steps .done {
		color: var(--forge-cyan);
	}
	.steps .done {
		opacity: 0.6;
	}
	.wizard-section {
		min-height: 285px;
		padding-top: 24px;
	}
	.choice-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 9px;
		margin-top: 18px;
	}
	.choice {
		display: grid;
		grid-template-columns: auto 1fr;
		grid-template-rows: auto auto auto;
		gap: 3px 11px;
		padding: 15px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		text-align: left;
	}
	.choice:hover,
	.choice.selected {
		border-color: var(--forge-cyan);
	}
	.choice.selected {
		background: color-mix(in srgb, var(--forge-cyan) 8%, var(--forge-header));
	}
	.choice-icon {
		grid-row: 1 / span 3;
		color: var(--forge-cyan);
	}
	.choice strong {
		color: var(--forge-white);
		font-size: 13px;
		font-weight: 500;
	}
	.choice span:not(.choice-icon) {
		color: var(--forge-text-dim);
		font-size: 10px;
		line-height: 1.4;
	}
	.choice em {
		color: var(--forge-green);
		font-family: var(--forge-font-mono);
		font-size: 8px;
		font-style: normal;
		text-transform: uppercase;
	}
	.spacing-value {
		margin-top: 18px;
		color: var(--forge-cyan);
		font-size: 42px;
		line-height: 1;
	}
	.slider {
		width: 100%;
		margin-top: 18px;
		accent-color: var(--forge-cyan);
	}
	.slider-labels {
		display: flex;
		justify-content: space-between;
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.preview-frame {
		display: grid;
		grid-template-columns: 1fr 1fr;
		grid-template-rows: 1fr 1fr;
		gap: var(--preview-gap);
		height: 100px;
		margin-top: 16px;
		padding: var(--preview-gap);
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-bg);
	}
	.preview-pane {
		border: 1px solid color-mix(in srgb, var(--forge-cyan) 45%, var(--forge-border));
		background: rgba(34, 211, 238, 0.06);
	}
	.preview-pane:first-child {
		grid-row: 1 / span 2;
	}
	.swatches {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin-top: 18px;
	}
	.swatch {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 5px;
		padding: 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 9px;
	}
	.swatch span {
		display: block;
		width: 28px;
		height: 28px;
		background: var(--swatch);
	}
	.swatch.selected {
		border-color: var(--swatch);
		color: var(--forge-white);
	}
	.swatch em {
		font-style: normal;
	}
	.accent-preview {
		display: flex;
		align-items: center;
		gap: 9px;
		margin-top: 20px;
		padding: 10px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.preview-dot {
		width: 8px;
		height: 8px;
		background: var(--accent-preview);
	}
	.preview-button {
		margin-left: auto;
		padding: 4px 6px;
		border: 1px solid var(--accent-preview);
		background: transparent;
		color: var(--accent-preview);
		font-size: 8px;
	}
	.wizard-error {
		padding: 7px;
		border: 1px solid rgba(239, 68, 68, 0.4);
		color: var(--forge-red);
		font-size: 9px;
	}
	.wizard-foot {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		margin-top: 24px;
		padding-top: 14px;
		border-top: 1px solid var(--forge-border-soft);
	}
	.ghost {
		border: 0;
		background: transparent;
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.ghost:hover:not(:disabled) {
		color: var(--forge-cyan);
	}
	.ghost:disabled {
		opacity: 0.3;
	}
	.action {
		padding: 8px 10px;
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
		background: var(--forge-cyan);
		color: var(--forge-bg);
	}
	.action:disabled {
		opacity: 0.5;
		cursor: wait;
	}
	.patreon-step {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.patreon-card {
		display: flex;
		align-items: center;
		gap: 11px;
		padding: 12px;
		border: 1px solid rgba(129, 140, 248, 0.4);
		background: rgba(129, 140, 248, 0.08);
	}

	.patreon-card > span {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border: 1px solid rgba(129, 140, 248, 0.5);
		color: var(--forge-violet);
	}

	.patreon-card div {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.patreon-card strong {
		color: var(--forge-white);
		font-size: 12px;
		font-weight: 500;
	}

	.patreon-card small {
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.patreon-connect {
		align-self: flex-start;
		padding: 9px 12px;
		border-color: rgba(129, 140, 248, 0.65);
		background: rgba(129, 140, 248, 0.13);
		color: #e0e7ff;
	}

	.patreon-state {
		padding: 9px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.patreon-notice {
		padding: 7px 9px;
		border: 1px solid rgba(52, 211, 153, 0.35);
		color: var(--forge-green);
		font-size: 9px;
	}

	@media (max-width: 560px) {
		.choice-grid {
			grid-template-columns: 1fr;
		}
		.onboarding-card {
			padding: 18px;
		}
	}
</style>
