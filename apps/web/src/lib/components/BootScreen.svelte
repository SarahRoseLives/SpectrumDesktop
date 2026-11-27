<script lang="ts">
	import { onMount } from 'svelte';
	import SpectrumEmblem from './SpectrumEmblem.svelte';

	interface Props {
		onComplete: () => void;
	}

	let { onComplete }: Props = $props();

	type BootLine = {
		id: string;
		text: string;
		at: number;
		ok?: boolean;
		pending?: boolean;
	};

	let logs = $state<BootLine[]>([
		{ id: 'probe', text: 'Reading release metadata...', at: 4, pending: true }
	]);
	let releaseVersion = $state('checking release');
	let progress = $state(0);
	let finished = $state(false);

	function finish() {
		if (finished) return;
		finished = true;
		onComplete();
	}

	function displayRelease(value: string) {
		return value.replace(/^spectrum-/, '');
	}

	async function probeBoot() {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 2500);
		try {
			const [versionResponse, healthResponse] = await Promise.allSettled([
				fetch('/api/v1/system/version', { credentials: 'include', signal: controller.signal }),
				fetch('/api/v1/health', { credentials: 'include', signal: controller.signal })
			]);
			let version = 'unknown';
			if (versionResponse.status === 'fulfilled' && versionResponse.value.ok) {
				const body = (await versionResponse.value.json()) as { version?: string };
				version = body.version || 'unknown';
			}
			releaseVersion = version;
			const apiOnline = healthResponse.status === 'fulfilled' && healthResponse.value.ok;
			const isolated = window.crossOriginIsolated;
			const usb = Boolean((navigator as Navigator & { usb?: unknown }).usb);
			const release = displayRelease(version);

			logs = [
				{
					id: 'release',
					text: version === 'unknown' ? 'Release metadata unavailable' : `Release ${release}`,
					at: 4,
					ok: version !== 'unknown'
				},
				{
					id: 'api',
					text: apiOnline ? 'API and database online' : 'API offline; login will retry',
					at: 18,
					ok: apiOnline
				},
				{
					id: 'isolation',
					text: isolated ? 'Cross-origin isolation ready' : 'Cross-origin isolation limited',
					at: 36,
					ok: isolated
				},
				{
					id: 'usb',
					text: usb ? 'WebUSB hardware bridge ready' : 'WebUSB unavailable in this browser',
					at: 54,
					ok: usb
				},
				{
					id: 'shell',
					text: `Starting SpectrumDesktop ${release}`,
					at: 78,
					ok: true
				}
			];
		} finally {
			clearTimeout(timeout);
		}
	}

	onMount(() => {
		void probeBoot();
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

<main class="boot" aria-label="SpectrumDesktop boot sequence">
	<div class="boot-bg" aria-hidden="true"></div>
	<div class="boot-grain" aria-hidden="true"></div>
	<div class="boot-scanlines" aria-hidden="true"></div>

	<svg class="deco rf-left" viewBox="0 0 220 220" aria-hidden="true">
		<g fill="none" stroke="#22d3ee" stroke-width="2">
			<path d="M34 156a76 76 0 0 1 0-108" opacity=".24" />
			<path d="M62 172a112 112 0 0 1 0-156" opacity=".18" />
			<circle cx="34" cy="102" r="7" opacity=".2" />
			<path d="M34 102h44M78 92v20M86 86v32" opacity=".2" />
		</g>
	</svg>

	<svg class="deco waterfall tr" viewBox="0 0 300 200" aria-hidden="true">
		<g fill="#22d3ee">
			<rect x="14" y="148" width="7" height="24" opacity=".16" />
			<rect x="28" y="136" width="7" height="36" opacity=".2" />
			<rect x="42" y="112" width="7" height="60" opacity=".22" />
			<rect x="56" y="92" width="7" height="80" opacity=".28" />
			<rect x="70" y="118" width="7" height="54" opacity=".2" />
			<rect x="84" y="78" width="7" height="94" opacity=".3" />
			<rect x="98" y="102" width="7" height="70" opacity=".22" />
			<rect x="112" y="124" width="7" height="48" opacity=".18" />
			<rect x="126" y="88" width="7" height="84" opacity=".26" />
			<rect x="140" y="116" width="7" height="56" opacity=".2" />
		</g>
		<g stroke="#34d399" stroke-width="1" opacity=".2">
			<path d="M8 172h190M8 156h190M8 140h190M8 124h190M8 108h190" />
			<path d="M14 102v76M42 102v76M70 102v76M98 102v76M126 102v76M154 102v76" />
		</g>
		<path d="M8 102h190" stroke="#fbbf24" stroke-width="1" opacity=".3" />
	</svg>

	<svg class="deco antenna" viewBox="0 0 260 260" aria-hidden="true">
		<g fill="none" stroke="#22d3ee" stroke-width="1.5" opacity=".18">
			<path
				d="M118 216 150 40M166 216 150 40M150 40v-14M136 94h28M128 132h44M120 174h60M112 216h76"
			/>
			<circle cx="150" cy="42" r="4" fill="#22d3ee" stroke="none" />
			<path
				d="M174 52a38 38 0 0 1 0 62M188 38a54 54 0 0 1 0 90M202 24a70 70 0 0 1 0 118"
				opacity=".55"
			/>
		</g>
	</svg>

	<svg class="deco spectrum br" viewBox="0 0 300 180" aria-hidden="true">
		<g fill="none" stroke="#34d399" stroke-width="1" opacity=".17">
			<path d="M12 146h276M12 128h276M12 110h276M12 92h276M12 74h276M12 56h276" />
			<path d="M12 56v90M58 56v90M104 56v90M150 56v90M196 56v90M242 56v90M288 56v90" />
		</g>
		<path
			d="M8 140 26 136 44 142 62 122 80 130 98 110 116 120 134 86 152 112 170 104 188 126 206 118 224 132 242 126 260 138 278 132 292 142"
			stroke="#34d399"
			stroke-width="2"
			opacity=".3"
		/>
		<circle cx="134" cy="86" r="4" fill="none" stroke="#fbbf24" stroke-width="1.4" opacity=".55" />
	</svg>

	<button class="skip mono" onclick={finish}>[ skip ]</button>

	<section class="boot-core">
		<div class="logo-row">
			<div class="emblem-wrap"><SpectrumEmblem size={178} /></div>
		</div>

		<h1 class="wordmark">
			<span class="spectrum">Spectrum</span><span class="desktop">Desktop</span>
		</h1>

		<div class="progress-shell" aria-hidden="true">
			<div class="progress-fill" style={`width:${progress}%`}></div>
		</div>

		<div class="boot-log mono" aria-live="polite">
			{#each logs as line, index (line.id)}
				{#if progress >= line.at}
					{@const pending = line.pending === true && progress < 100}
					<div class="log-line" style={`--order:${index}`}>
						<span
							class="tag"
							class:ok={line.ok === true}
							class:pending={pending || line.ok === false}
						>
							{pending ? '[ .. ]' : line.ok === false ? '[ -- ]' : '[ OK ]'}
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
		<span>release {displayRelease(releaseVersion)}</span>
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
		background: #050a0e;
		color: var(--forge-text);
		z-index: 60;
	}

	.boot-bg {
		position: absolute;
		inset: 0;
		background:
			radial-gradient(circle at 50% 38%, rgba(34, 211, 238, 0.15), transparent 29%),
			radial-gradient(circle at 52% 60%, rgba(52, 211, 153, 0.07), transparent 34%),
			radial-gradient(circle at 85% 82%, rgba(244, 114, 182, 0.04), transparent 22%),
			linear-gradient(145deg, #060d12, #050a0e 45%, #071018);
	}

	.boot-bg::before {
		content: '';
		position: absolute;
		inset: 0;
		background-image:
			linear-gradient(rgba(34, 211, 238, 0.055) 1px, transparent 1px),
			linear-gradient(90deg, rgba(34, 211, 238, 0.055) 1px, transparent 1px);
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

	.rf-left {
		width: 230px;
		height: 230px;
		top: 4%;
		left: 3%;
	}

	.waterfall.tr {
		width: 310px;
		height: 220px;
		top: 3%;
		right: 2%;
	}

	.antenna {
		width: 300px;
		height: 300px;
		left: -2%;
		bottom: -3%;
	}

	.spectrum.br {
		width: 300px;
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
		background: rgba(34, 211, 238, 0.13);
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

	.wordmark {
		display: flex;
		align-items: baseline;
		margin: 0 0 22px;
		font-family: var(--forge-font-sans);
		font-size: clamp(40px, 6.5vw, 78px);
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

	.spectrum {
		color: #f8fafc;
		text-shadow:
			0 0 22px rgba(255, 255, 255, 0.12),
			0 0 60px rgba(34, 211, 238, 0.16);
	}

	.desktop {
		background: linear-gradient(110deg, #67e8f9 0%, #22d3ee 35%, #34d399 76%, #fbbf24 100%);
		-webkit-background-clip: text;
		background-clip: text;
		color: transparent;
		filter: drop-shadow(0 0 18px rgba(34, 211, 238, 0.32));
	}

	.progress-shell {
		position: relative;
		width: min(520px, 82vw);
		height: 19px;
		padding: 3px;
		border: 1px solid rgba(34, 211, 238, 0.7);
		border-radius: 999px;
		background: rgba(5, 14, 19, 0.92);
		box-shadow:
			0 0 0 1px rgba(34, 211, 238, 0.1),
			0 0 24px rgba(34, 211, 238, 0.16);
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
		background: linear-gradient(90deg, #22d3ee 0%, #34d399 48%, #fbbf24 76%, #f472b6 100%);
		box-shadow:
			0 0 12px rgba(34, 211, 238, 0.7),
			0 0 26px rgba(251, 191, 36, 0.22);
		transition: width 70ms linear;
	}

	.boot-log {
		width: min(500px, 80vw);
		margin-top: 13px;
		font-size: clamp(10px, 1.1vw, 12px);
		line-height: 1.46;
		text-align: left;
		color: rgba(165, 243, 252, 0.78);
		min-height: 104px;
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
		color: rgba(165, 243, 252, 0.3);
	}

	@media (max-width: 720px) {
		.logo-row {
			height: 150px;
		}

		.emblem-wrap :global(svg) {
			width: 146px;
			height: 146px;
		}

		.rf-left,
		.waterfall.tr {
			opacity: 0.6;
		}

		.antenna,
		.spectrum.br {
			opacity: 0.5;
		}

		.boot-log {
			min-height: 104px;
		}
	}

	@media (max-width: 480px) {
		.logo-row {
			height: 132px;
		}

		.wordmark {
			font-size: 34px;
		}
	}
</style>
