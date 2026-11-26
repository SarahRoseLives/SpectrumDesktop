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
		<linearGradient
			id="anvilStroke"
			x1="20"
			y1="40"
			x2="130"
			y2="130"
			gradientUnits="userSpaceOnUse"
		>
			<stop stop-color="#c084fc" />
			<stop offset="0.55" stop-color="#8b5cf6" />
			<stop offset="1" stop-color="#ec4899" />
		</linearGradient>
		<linearGradient
			id="hammerStroke"
			x1="105"
			y1="2"
			x2="145"
			y2="45"
			gradientUnits="userSpaceOnUse"
		>
			<stop stop-color="#f3e8ff" />
			<stop offset="0.5" stop-color="#a855f7" />
			<stop offset="1" stop-color="#7c3aed" />
		</linearGradient>
		<linearGradient id="sparkStroke" x1="72" y1="46" x2="98" y2="66" gradientUnits="userSpaceOnUse">
			<stop stop-color="#fbbf24" />
			<stop offset="1" stop-color="#f97316" />
		</linearGradient>
		<linearGradient id="anvilFill" x1="30" y1="50" x2="120" y2="130" gradientUnits="userSpaceOnUse">
			<stop stop-color="#a855f7" stop-opacity="0.2" />
			<stop offset="1" stop-color="#ec4899" stop-opacity="0.03" />
		</linearGradient>
		<filter id="softGlow" x="-50%" y="-50%" width="200%" height="200%">
			<feGaussianBlur stdDeviation="3" result="blur" />
			<feMerge>
				<feMergeNode in="blur" />
				<feMergeNode in="SourceGraphic" />
			</feMerge>
		</filter>
	</defs>

	<g opacity="0.35">
		<path d="M20 130h120" stroke="#8b5cf6" stroke-width="0.6" stroke-dasharray="2 5" />
		<path d="M12 118h136" stroke="#8b5cf6" stroke-width="0.4" stroke-dasharray="1 7" />
	</g>

	<g filter="url(#softGlow)">
		<path
			d="M24 62h58l15-11 10 8-10 17H72l-3 9H55l-3-9H24c-9 0-15-3-15-7s6-7 15-7Z"
			fill="url(#anvilFill)"
			stroke="url(#anvilStroke)"
			stroke-width="2.6"
			stroke-linejoin="round"
		/>
		<path
			d="M58 85h28l-4 22H64l-6-22Z"
			fill="url(#anvilFill)"
			stroke="url(#anvilStroke)"
			stroke-width="2.6"
			stroke-linejoin="round"
		/>
		<path
			d="M47 107h52l9 13H38l9-13Z"
			fill="url(#anvilFill)"
			stroke="url(#anvilStroke)"
			stroke-width="2.6"
			stroke-linejoin="round"
		/>
		<path
			d="M44 120h62v8H44z"
			fill="url(#anvilFill)"
			stroke="url(#anvilStroke)"
			stroke-width="2.6"
			stroke-linejoin="round"
		/>

		<path d="M86 57 126 17" stroke="url(#hammerStroke)" stroke-width="6" stroke-linecap="round" />
		<path
			d="M111 23 135 3l17 15-20 20-21-15Z"
			fill="url(#anvilFill)"
			stroke="url(#hammerStroke)"
			stroke-width="2.6"
			stroke-linejoin="round"
		/>
		<path
			d="M111 23l-7-8 8-7 8 7"
			stroke="url(#hammerStroke)"
			stroke-width="2.2"
			stroke-linejoin="round"
		/>

		<g stroke="url(#sparkStroke)" stroke-width="2.2" stroke-linecap="round">
			<path d="m85 57-10-10" />
			<path d="m90 54 1-14" />
			<path d="m94 59 12-7" />
			<path d="m83 62-13 2" />
		</g>
		<g fill="#fbbf24">
			<circle cx="72" cy="44" r="1.8" />
			<circle cx="93" cy="36" r="1.3" />
			<circle cx="108" cy="53" r="1.5" />
			<circle cx="67" cy="65" r="1.2" />
		</g>

		<g stroke="#8b5cf6" stroke-width="1.2" stroke-linecap="round" opacity="0.9">
			<path d="M45 74h12v-7h11" />
			<path d="M48 82h10v-5" />
			<path d="M84 76h12v-6" />
			<path d="M76 82h8v8h9" />
			<path d="M62 96h17" />
			<path d="M70 124h11" />
			<path d="M86 124h10" />
		</g>
		<g fill="#f59e0b">
			<circle cx="45" cy="74" r="2" />
			<circle cx="57" cy="67" r="1.6" />
			<circle cx="84" cy="76" r="1.6" />
			<circle cx="93" cy="98" r="1.6" />
			<circle cx="70" cy="124" r="1.5" />
		</g>
	</g>
</svg>

<style>
	.emblem-svg {
		display: block;
		overflow: visible;
		filter: drop-shadow(0 0 18px rgba(168, 85, 247, 0.28));
	}
</style>
