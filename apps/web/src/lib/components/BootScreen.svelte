<script lang="ts">
	import { onMount } from 'svelte';
	import ForgeEmblem from './ForgeEmblem.svelte';

	interface Props {
		onComplete: () => void;
	}

	let { onComplete }: Props = $props();

	const logs = [
		{ text: 'Loading Forge Kernel v0.3.0', at: 6 },
		{ text: 'Connecting session store...', at: 24 },
		{ text: 'Mounting account services...', at: 44 },
		{ text: 'Starting UI compositor...', at: 64 },
		{ text: 'Booting ForgeDesktop...', at: 84 }
	];

	let progress = $state(0);
	let finished = $state(false);

	function finish() {
		if (finished) return;
		finished = true;
		onComplete();
	}

	onMount(() => {
		const timer = setInterval(() => {
			progress = Math.min(100, progress + 2);
			if (progress >= 100) {
				clearInterval(timer);
				setTimeout(finish, 420);
			}
		}, 58);

		return () => clearInterval(timer);
	});
</script>

<svelte:window onkeydown={finish} />

<main class="boot" aria-label="ForgeDesktop boot sequence">
	<div class="boot-bg" aria-hidden="true"></div>
	<div class="boot-grain" aria-hidden="true"></div>
	<div class="boot-scanlines" aria-hidden="true"></div>

	<svg class="deco waves" viewBox="0 0 180 180" aria-hidden="true">
		<g fill="none" stroke="#7c3aed" stroke-width="2">
			<path d="M30 122a52 52 0 0 1 0-74" opacity=".22" />
			<path d="M56 136a86 86 0 0 1 0-102" opacity=".18" />
			<path d="M82 150a120 120 0 0 1 0-130" opacity=".13" />
			<circle cx="31" cy="85" r="8" opacity=".18" />
		</g>
	</svg>

	<svg class="deco circuit tr" viewBox="0 0 240 190" aria-hidden="true">
		<g fill="none" stroke="#8b5cf6" stroke-width="1">
			<path d="M18 6h52v28h34v24h44" opacity=".25" />
			<path d="M126 6v22h28v26h36" opacity=".2" />
			<path d="M82 58v30h-24v34" opacity=".18" />
			<path d="M160 54h32v22h28" opacity=".16" />
			<circle cx="104" cy="34" r="4" fill="#8b5cf6" opacity=".3" />
			<circle cx="82" cy="88" r="4" fill="#8b5cf6" opacity=".24" />
			<circle cx="192" cy="76" r="4" fill="#8b5cf6" opacity=".22" />
			<circle cx="220" cy="76" r="3" fill="#8b5cf6" opacity=".18" />
		</g>
	</svg>

	<svg class="deco gears" viewBox="0 0 250 230" aria-hidden="true">
		<g fill="none" stroke="#7c3aed" stroke-width="1.5" opacity=".18">
			<circle cx="78" cy="150" r="44" />
			<circle cx="78" cy="150" r="29" />
			<g>
				<path
					d="M78 99v12M78 189v12M27 150h12M117 150h12M42 114l8 8M106 178l8 8M42 186l8-8M106 122l8-8"
				/>
			</g>
			<circle cx="158" cy="94" r="24" />
			<circle cx="158" cy="94" r="13" />
			<path d="M158 64v8M158 116v8M128 94h8M180 94h8" />
		</g>
	</svg>

	<svg class="deco circuit br" viewBox="0 0 210 140" aria-hidden="true">
		<g fill="none" stroke="#8b5cf6" stroke-width="1" opacity=".15">
			<path d="M206 132H150v-22h-42v-24H62" />
			<path d="M188 96h-28V70h-34V34" />
			<circle cx="62" cy="86" r="3.5" fill="#8b5cf6" />
			<circle cx="126" cy="34" r="3.5" fill="#8b5cf6" />
		</g>
	</svg>

	<button class="skip mono" onclick={finish}>[ skip ]</button>

	<section class="boot-core">
		<div class="logo-row">
			<div class="emblem-wrap"><ForgeEmblem size={178} /></div>
			<div class="prompt mono">sarah@forge:~</div>
		</div>

		<h1 class="wordmark">
			<span class="forge">Forge</span><span class="desktop">Desktop</span>
		</h1>

		<div class="progress-shell" aria-hidden="true">
			<div class="progress-fill" style={`width:${progress}%`}></div>
		</div>

		<div class="boot-log mono" aria-live="polite">
			{#each logs as line, index (line.text)}
				{#if progress >= line.at}
					{@const done = index < logs.length - 1 || progress >= 100}
					<div class="log-line" style={`--order:${index}`}>
						<span class="tag" class:ok={done} class:pending={!done}>
							{done ? '[ OK ]' : '[ .. ]'}
						</span>
						<span>{line.text}</span>
						{#if index === logs.length - 1 && progress < 100}
							<span class="blink">_</span>
						{/if}
					</div>
				{/if}
			{/each}
		</div>
	</section>

	<div class="boot-meta mono">
		<span>forge.bios / 0.1.0</span>
		<span>{String(progress).padStart(3, '0')}%</span>
	</div>
</main>

<style>
	.boot {
		position: fixed;
		inset: 0;
		display: grid;
		place-items: center;
		overflow: hidden;
		background: #070711;
		color: var(--forge-text);
		z-index: 60;
	}

	.boot-bg {
		position: absolute;
		inset: 0;
		background:
			radial-gradient(circle at 50% 38%, rgba(124, 58, 237, 0.18), transparent 27%),
			radial-gradient(circle at 52% 60%, rgba(236, 72, 153, 0.08), transparent 32%),
			radial-gradient(circle at 85% 82%, rgba(245, 158, 11, 0.04), transparent 22%),
			linear-gradient(145deg, #090812, #070711 45%, #0a0814);
	}

	.boot-bg::before {
		content: '';
		position: absolute;
		inset: 0;
		background-image:
			linear-gradient(rgba(124, 58, 237, 0.06) 1px, transparent 1px),
			linear-gradient(90deg, rgba(124, 58, 237, 0.06) 1px, transparent 1px);
		background-size: 64px 64px;
		mask-image: radial-gradient(circle at 50% 45%, black, transparent 78%);
	}

	.boot-grain {
		position: absolute;
		inset: 0;
		opacity: 0.18;
		background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.35'/%3E%3C/svg%3E");
		pointer-events: none;
	}

	.boot-scanlines {
		position: absolute;
		inset: 0;
		background: repeating-linear-gradient(
			to bottom,
			transparent 0,
			transparent 3px,
			rgba(0, 0, 0, 0.16) 4px
		);
		opacity: 0.2;
		pointer-events: none;
	}

	.deco {
		position: absolute;
		pointer-events: none;
	}

	.waves {
		width: 230px;
		height: 230px;
		top: 4%;
		left: 3%;
	}

	.circuit.tr {
		width: 310px;
		height: 240px;
		top: 3%;
		right: 2%;
	}

	.gears {
		width: 340px;
		height: 320px;
		left: -2%;
		bottom: -2%;
	}

	.circuit.br {
		width: 280px;
		height: 190px;
		right: 2%;
		bottom: 2%;
	}

	.skip {
		position: absolute;
		top: 18px;
		right: 22px;
		z-index: 2;
		padding: 5px 7px;
		border: 1px solid transparent;
		background: transparent;
		color: rgba(196, 181, 253, 0.45);
		font-size: 10px;
		letter-spacing: 0.08em;
	}

	.skip:hover {
		border-color: rgba(168, 85, 247, 0.35);
		background: rgba(124, 58, 237, 0.08);
		color: #ddd6fe;
	}

	.boot-core {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		width: min(660px, calc(100vw - 48px));
		padding-bottom: 18px;
	}

	.logo-row {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 176px;
		margin-bottom: 2px;
	}

	.emblem-wrap {
		position: relative;
		display: grid;
		place-items: center;
		animation: emblem-in 700ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}

	.emblem-wrap::before {
		content: '';
		position: absolute;
		width: 150px;
		height: 150px;
		border-radius: 50%;
		background: rgba(124, 58, 237, 0.15);
		filter: blur(48px);
	}

	@keyframes emblem-in {
		from {
			opacity: 0;
			transform: translateY(8px) scale(0.96);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	.prompt {
		position: absolute;
		left: calc(50% + 78px);
		top: 59%;
		white-space: nowrap;
		color: rgba(196, 181, 253, 0.72);
		font-size: clamp(14px, 1.7vw, 20px);
		letter-spacing: 0.015em;
		text-shadow: 0 0 16px rgba(139, 92, 246, 0.25);
	}

	.wordmark {
		display: flex;
		align-items: baseline;
		margin: 0 0 22px;
		font-family: var(--forge-font-sans);
		font-size: clamp(46px, 7.2vw, 86px);
		font-weight: 800;
		letter-spacing: -0.055em;
		line-height: 0.95;
		animation: wordmark-in 600ms 160ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}

	@keyframes wordmark-in {
		from {
			opacity: 0;
			transform: translateY(7px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	.forge {
		color: #f8fafc;
		text-shadow:
			0 0 22px rgba(255, 255, 255, 0.12),
			0 0 60px rgba(139, 92, 246, 0.14);
	}

	.desktop {
		background: linear-gradient(110deg, #c084fc 0%, #a855f7 42%, #8b5cf6 100%);
		-webkit-background-clip: text;
		background-clip: text;
		color: transparent;
		filter: drop-shadow(0 0 18px rgba(168, 85, 247, 0.38));
	}

	.progress-shell {
		position: relative;
		width: min(520px, 82vw);
		height: 19px;
		padding: 3px;
		border: 1px solid rgba(168, 85, 247, 0.75);
		border-radius: 999px;
		background: rgba(12, 9, 24, 0.9);
		box-shadow:
			0 0 0 1px rgba(124, 58, 237, 0.12),
			0 0 24px rgba(124, 58, 237, 0.18);
		overflow: hidden;
	}

	.progress-shell::after {
		content: '';
		position: absolute;
		inset: 3px;
		border-radius: 999px;
		background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.1), transparent);
		animation: sheen 2s linear infinite;
		pointer-events: none;
	}

	@keyframes sheen {
		from {
			transform: translateX(-100%);
		}
		to {
			transform: translateX(100%);
		}
	}

	.progress-fill {
		height: 100%;
		min-width: 2%;
		border-radius: 999px;
		background: linear-gradient(90deg, #7c3aed 0%, #a855f7 48%, #f59e0b 100%);
		box-shadow:
			0 0 12px rgba(168, 85, 247, 0.75),
			0 0 26px rgba(245, 158, 11, 0.28);
		transition: width 70ms linear;
	}

	.boot-log {
		width: min(500px, 80vw);
		margin-top: 13px;
		font-size: clamp(10px, 1.1vw, 12px);
		line-height: 1.46;
		text-align: left;
		color: rgba(196, 181, 253, 0.78);
		min-height: 88px;
	}

	.log-line {
		display: flex;
		gap: 7px;
		animation: log-in 160ms ease-out both;
		animation-delay: calc(var(--order) * 24ms);
	}

	@keyframes log-in {
		from {
			opacity: 0;
			transform: translateX(-4px);
		}
		to {
			opacity: 1;
			transform: translateX(0);
		}
	}

	.tag {
		flex: 0 0 auto;
	}

	.tag.ok {
		color: #34d399;
		text-shadow: 0 0 10px rgba(52, 211, 153, 0.25);
	}

	.tag.pending {
		color: #fbbf24;
	}

	.blink {
		color: #fbbf24;
		animation: forge-pulse 0.9s steps(2, start) infinite;
	}

	.boot-meta {
		position: absolute;
		left: 22px;
		right: 22px;
		bottom: 16px;
		display: flex;
		justify-content: space-between;
		font-size: 9px;
		letter-spacing: 0.08em;
		color: rgba(196, 181, 253, 0.26);
	}

	@media (max-width: 720px) {
		.logo-row {
			height: 150px;
		}

		.emblem-wrap :global(svg) {
			width: 146px;
			height: 146px;
		}

		.prompt {
			left: calc(50% + 58px);
			font-size: 13px;
		}

		.waves,
		.circuit.tr {
			opacity: 0.6;
		}

		.gears,
		.circuit.br {
			opacity: 0.5;
		}

		.boot-log {
			min-height: 104px;
		}
	}

	@media (max-width: 480px) {
		.prompt {
			display: none;
		}

		.logo-row {
			height: 132px;
		}

		.wordmark {
			font-size: 42px;
		}
	}
</style>
