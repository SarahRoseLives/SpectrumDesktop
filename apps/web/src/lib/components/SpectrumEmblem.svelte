<script lang="ts">
	interface Props {
		size?: number;
	}

	let { size = 150 }: Props = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 160 150"
	fill="none"
	aria-hidden="true"
	class="emblem-svg"
>
	<defs>
		<linearGradient id="spectrumWave" x1="20" y1="40" x2="140" y2="96">
			<stop stop-color="#22d3ee" />
			<stop offset="0.4" stop-color="#34d399" />
			<stop offset="0.72" stop-color="#fbbf24" />
			<stop offset="1" stop-color="#f472b6" />
		</linearGradient>
		<linearGradient id="towerStroke" x1="70" y1="24" x2="92" y2="136">
			<stop stop-color="#e6feff" />
			<stop offset="0.48" stop-color="#67e8f9" />
			<stop offset="1" stop-color="#22d3ee" />
		</linearGradient>
		<linearGradient id="towerFill" x1="80" y1="58" x2="80" y2="136">
			<stop stop-color="#22d3ee" stop-opacity="0.14" />
			<stop offset="1" stop-color="#34d399" stop-opacity="0.02" />
		</linearGradient>
		<filter id="spectrumGlow" x="-40%" y="-40%" width="180%" height="180%">
			<feGaussianBlur stdDeviation="3" result="blur" />
			<feMerge>
				<feMergeNode in="blur" />
				<feMergeNode in="SourceGraphic" />
			</feMerge>
		</filter>
	</defs>

	<g opacity="0.4">
		<path d="M18 138h124" stroke="#22d3ee" stroke-width="0.8" stroke-dasharray="2 5" />
		<path d="M30 143h100" stroke="#34d399" stroke-width="0.6" stroke-dasharray="1 7" />
		<path d="M44 138v4M64 138v3M80 138v5M96 138v3M116 138v4" stroke="#fbbf24" stroke-width="0.9" />
	</g>

	<g fill="none" stroke="url(#spectrumWave)" stroke-linecap="round" filter="url(#spectrumGlow)">
		<path d="M54 50a26 26 0 0 1 52 0" stroke-width="2.4" opacity="0.88" />
		<path d="M42 57a40 40 0 0 1 76 0" stroke-width="2" opacity="0.5" />
		<path d="M30 65a54 54 0 0 1 100 0" stroke-width="1.6" opacity="0.28" />
		<path d="M18 74a68 68 0 0 1 124 0" stroke-width="1.2" opacity="0.15" />
	</g>

	<g fill="none" stroke="url(#spectrumWave)" stroke-linecap="round" opacity="0.45">
		<path d="M56 82a24 24 0 0 1-16-22" stroke-width="1.4" />
		<path d="M104 82a24 24 0 0 0 16-22" stroke-width="1.4" />
		<path d="M44 94a38 38 0 0 1-18-32" stroke-width="1.1" opacity="0.6" />
		<path d="M116 94a38 38 0 0 0 18-32" stroke-width="1.1" opacity="0.6" />
	</g>

	<g filter="url(#spectrumGlow)">
		<path d="M80 38v-16" stroke="url(#towerStroke)" stroke-width="2" stroke-linecap="round" />
		<circle cx="80" cy="19" r="3.4" fill="#fbbf24" />
		<circle cx="80" cy="19" r="7" fill="none" stroke="#fbbf24" stroke-width="0.8" opacity="0.3" />
	</g>

	<path d="M68 134 78 38h4l10 96Z" fill="url(#towerFill)" />
	<path
		d="M68 134 78 38h4l10 96M68 134h24"
		stroke="url(#towerStroke)"
		stroke-width="2.6"
		stroke-linejoin="round"
		stroke-linecap="round"
	/>
	<path
		d="M74 104 86 88M86 104 74 88M75 84 85 70M85 84 75 70M77 62 83 52M83 62 77 52"
		stroke="url(#towerStroke)"
		stroke-width="1.35"
		opacity="0.78"
	/>
	<path
		d="M72 120h16M74 104h12M75 88h10M77 70h6M78 52h4"
		stroke="#67e8f9"
		stroke-width="1.5"
		opacity="0.65"
	/>
	<path
		d="M63 134h34M57 138h46"
		stroke="url(#spectrumWave)"
		stroke-width="2.2"
		stroke-linecap="round"
	/>
	<path d="M70 124 80 138 90 124" stroke="url(#towerStroke)" stroke-width="1.4" opacity="0.65" />

	<g fill="#34d399">
		<circle cx="47" cy="44" r="1.5" />
		<circle cx="113" cy="48" r="1.2" />
	</g>
	<g stroke="#f472b6" stroke-width="1.1" stroke-linecap="round" opacity="0.8">
		<path d="M41 37v4M39 39h4" />
		<path d="M116 34v3M114.5 35.5h3" />
	</g>
</svg>

<style>
	.emblem-svg {
		display: block;
		overflow: visible;
		filter: drop-shadow(0 0 20px rgba(34, 211, 238, 0.24));
	}
</style>
