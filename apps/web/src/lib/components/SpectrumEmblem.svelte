<script lang="ts">
	interface Props {
		size?: number;
	}

	let { size = 150 }: Props = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 200 300"
	fill="none"
	preserveAspectRatio="xMidYMid meet"
	aria-hidden="true"
	class="emblem-svg"
>
	<defs>
		<linearGradient id="spectrumWave" x1="24" y1="30" x2="176" y2="150">
			<stop stop-color="#67e8f9" />
			<stop offset="0.42" stop-color="#22d3ee" />
			<stop offset="0.72" stop-color="#34d399" />
			<stop offset="1" stop-color="#fbbf24" />
		</linearGradient>
		<linearGradient id="towerStroke" x1="38" y1="70" x2="164" y2="296">
			<stop stop-color="#e6feff" />
			<stop offset="0.52" stop-color="#67e8f9" />
			<stop offset="1" stop-color="#22d3ee" />
		</linearGradient>
		<linearGradient id="towerFill" x1="100" y1="80" x2="100" y2="294">
			<stop stop-color="#22d3ee" stop-opacity="0.12" />
			<stop offset="1" stop-color="#34d399" stop-opacity="0.015" />
		</linearGradient>
		<filter id="spectrumGlow" x="-30%" y="-30%" width="160%" height="160%">
			<feGaussianBlur stdDeviation="3" result="blur" />
			<feMerge>
				<feMergeNode in="blur" />
				<feMergeNode in="SourceGraphic" />
			</feMerge>
		</filter>
	</defs>

	<g
		fill="none"
		stroke="url(#spectrumWave)"
		stroke-linecap="round"
		stroke-width="6"
		filter="url(#spectrumGlow)"
	>
		<circle
			cx="100"
			cy="94"
			r="30"
			pathLength="100"
			stroke-dasharray="82 18"
			stroke-width="7"
			transform="rotate(120 100 94)"
		/>
		<circle
			cx="100"
			cy="94"
			r="54"
			pathLength="100"
			stroke-dasharray="84 16"
			stroke-width="6"
			opacity="0.72"
			transform="rotate(120 100 94)"
		/>
		<circle
			cx="100"
			cy="94"
			r="80"
			pathLength="100"
			stroke-dasharray="86 14"
			stroke-width="5"
			opacity="0.48"
			transform="rotate(120 100 94)"
		/>
	</g>

	<path
		d="M100 72 10 292M100 72 190 292M100 252 100 292"
		fill="none"
		stroke="url(#towerStroke)"
		stroke-linecap="round"
		stroke-linejoin="round"
		stroke-width="10"
		filter="url(#spectrumGlow)"
	/>
	<path
		d="M100 80V286"
		fill="none"
		stroke="url(#towerStroke)"
		stroke-linecap="round"
		stroke-width="7"
	/>
	<path
		d="M100 92 78 150 100 184 122 150ZM100 184 54 224 100 270 146 224ZM100 270 26 292 100 292 174 292Z"
		fill="url(#towerFill)"
		stroke="url(#towerStroke)"
		stroke-linecap="round"
		stroke-linejoin="round"
		stroke-width="4"
	/>
	<path
		d="M78 150H122M54 224H146M26 292H174"
		fill="none"
		stroke="url(#towerStroke)"
		stroke-linecap="round"
		stroke-width="3"
		opacity="0.78"
	/>
	<circle cx="100" cy="75" r="3.5" fill="#fbbf24" />
</svg>

<style>
	.emblem-svg {
		display: block;
		overflow: visible;
		filter: drop-shadow(0 0 20px rgba(34, 211, 238, 0.24));
	}
</style>
