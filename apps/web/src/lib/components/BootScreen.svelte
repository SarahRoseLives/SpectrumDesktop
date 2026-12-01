<script lang="ts">
	import { bootStatusLabel, type BootCheck } from '../boot';

	interface Props {
		checks: BootCheck[];
		releaseVersion: string;
		complete: boolean;
		elapsedMs: number;
		onComplete: () => void;
	}

	let { checks, releaseVersion, complete, elapsedMs, onComplete }: Props = $props();

	let finishedCount = $derived(checks.filter((check) => check.status !== 'pending').length);

	function skip(event?: KeyboardEvent) {
		if (event && event.key !== 'Escape') return;
		onComplete();
	}
</script>

<svelte:window onkeydown={skip} />

<main class="boot" aria-label="SpectrumDesktop page startup">
	<header class="boot-head">
		<div class="brand">
			<span class="wordmark">SpectrumDesktop</span>
			<span class="page-label mono">page startup</span>
		</div>
		<span class="release mono">release {releaseVersion}</span>
	</header>

	<section class="boot-panel">
		<div class="panel-head mono">
			<span>startup checks</span>
			<span>{finishedCount}/{checks.length}</span>
		</div>
		<div class="boot-log mono" role="status" aria-live="polite">
			{#each checks as check (check.id)}
				<div class="check-line" data-status={check.status}>
					<span class="tag">{bootStatusLabel(check.status)}</span>
					<span class="check-label">{check.label}</span>
					<span class="check-detail">{check.detail}</span>
					<span class="check-time">
						{check.status === 'pending' ? '...' : `${check.durationMs ?? 0} ms`}
					</span>
				</div>
			{/each}
		</div>
	</section>

	<footer class="boot-foot mono">
		<span>{complete ? `ready in ${elapsedMs} ms` : 'checking startup state'}</span>
		<button type="button" onclick={() => skip()}>[ escape · skip ]</button>
	</footer>
</main>

<style>
	.boot {
		position: fixed;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 18px;
		padding: 32px;
		background: var(--forge-bg);
		color: var(--forge-text);
		z-index: 60;
	}

	.boot-head,
	.boot-panel,
	.boot-foot {
		width: min(760px, 100%);
	}

	.boot-head {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 24px;
		padding-bottom: 10px;
		border-bottom: 1px solid var(--forge-border);
	}

	.brand {
		display: flex;
		align-items: baseline;
		gap: 12px;
		min-width: 0;
	}

	.wordmark {
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: clamp(18px, 2.4vw, 26px);
		font-weight: 600;
		letter-spacing: -0.03em;
		white-space: nowrap;
	}

	.page-label,
	.release {
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.boot-panel {
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
	}

	.panel-head {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 8px 10px;
		border-bottom: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 9px;
		text-transform: lowercase;
	}

	.boot-log {
		padding: 7px 10px 9px;
	}

	.check-line {
		display: grid;
		grid-template-columns: 62px minmax(120px, 0.7fr) minmax(0, 1.5fr) 52px;
		gap: 10px;
		align-items: baseline;
		padding: 4px 0;
		font-size: 10px;
		line-height: 1.35;
	}

	.tag {
		color: var(--forge-text-dim);
		white-space: nowrap;
	}

	.check-line[data-status='ok'] .tag {
		color: var(--forge-green);
	}

	.check-line[data-status='warn'] .tag {
		color: var(--forge-amber);
	}

	.check-line[data-status='error'] .tag {
		color: #f87171;
	}

	.check-label {
		color: var(--forge-text);
	}

	.check-detail {
		color: var(--forge-text-dim);
		overflow-wrap: anywhere;
	}

	.check-time {
		color: var(--forge-text-dim);
		text-align: right;
		white-space: nowrap;
	}

	.boot-foot {
		display: flex;
		justify-content: space-between;
		gap: 16px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.boot-foot button {
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--forge-text-dim);
		font: inherit;
		cursor: pointer;
	}

	.boot-foot button:hover {
		color: var(--forge-white);
	}

	@media (max-width: 640px) {
		.boot {
			justify-content: flex-start;
			padding: 20px 14px;
		}

		.boot-head {
			align-items: flex-start;
			flex-direction: column;
			gap: 4px;
		}

		.check-line {
			grid-template-columns: 55px minmax(0, 1fr) 46px;
		}

		.check-detail {
			grid-column: 2 / -1;
			padding-left: 0;
		}

		.check-time {
			grid-column: 3;
			grid-row: 1;
		}

		.boot-foot {
			align-items: flex-start;
			flex-direction: column;
			gap: 6px;
		}
	}
</style>
