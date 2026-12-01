<script lang="ts">
	import SpectrumEmblem from './SpectrumEmblem.svelte';

	interface Props {
		releaseVersion?: string;
	}

	let { releaseVersion = '' }: Props = $props();
</script>

<div
	class="restart-screen"
	role="status"
	aria-live="assertive"
	aria-label="Restarting SpectrumDesktop"
>
	<div class="restart-panel">
		<div class="mark" aria-hidden="true">
			<SpectrumEmblem size={58} />
		</div>
		<p class="wordmark mono">SPECTRUM DESKTOP</p>
		<p class="state mono">RESTARTING</p>
		<div class="progress" aria-hidden="true"><span></span></div>
		<p class="caption mono">Applying system updates...</p>
		{#if releaseVersion}
			<p class="release mono">release {releaseVersion}</p>
		{/if}
	</div>
</div>

<style>
	.restart-screen {
		position: fixed;
		inset: 0;
		z-index: 300;
		display: grid;
		place-items: center;
		overflow: hidden;
		background: #000;
		color: var(--forge-text);
	}

	.restart-panel {
		position: relative;
		width: min(440px, calc(100vw - 72px));
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
	}

	.mark {
		height: 58px;
		margin-bottom: 15px;
		color: var(--forge-cyan);
		filter: drop-shadow(0 0 16px rgba(34, 211, 238, 0.35));
	}

	.wordmark {
		margin: 0;
		color: var(--forge-white);
		font-size: 15px;
		font-weight: 600;
		letter-spacing: 0.13em;
	}

	.state {
		margin: 22px 0 15px;
		color: var(--forge-cyan);
		font-size: 14px;
		letter-spacing: 0.18em;
	}

	.progress {
		position: relative;
		width: 100%;
		height: 4px;
		overflow: hidden;
		border: 1px solid rgba(148, 163, 184, 0.28);
		background: rgba(148, 163, 184, 0.12);
	}

	.progress span {
		display: block;
		width: 0;
		height: 100%;
		background: linear-gradient(90deg, #22d3ee, #67e8f9);
		box-shadow: 0 0 14px rgba(34, 211, 238, 0.6);
		animation: restart-progress 2s linear forwards;
	}

	.caption {
		margin: 13px 0 0;
		color: var(--forge-text-dim);
		font-size: 11px;
	}

	.release {
		margin: 7px 0 0;
		color: var(--forge-text-dim);
		font-size: 9px;
		letter-spacing: 0.06em;
		opacity: 0.75;
	}

	@keyframes restart-progress {
		from {
			width: 0;
		}
		to {
			width: 100%;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.progress span {
			animation-duration: 2s;
		}
	}
</style>
