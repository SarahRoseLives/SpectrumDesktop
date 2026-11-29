<script lang="ts">
	interface Props {
		name: string;
		size?: number;
		stroke?: number;
		label?: string;
	}

	let { name, size = 16, stroke = 1.6, label }: Props = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width={stroke}
	stroke-linecap="round"
	stroke-linejoin="round"
	role={label ? 'img' : undefined}
	aria-hidden={label ? undefined : 'true'}
>
	{#if label}<title>{label}</title>{/if}
	{#if name === 'hammer'}
		<path d="m15 12-8.373 8.373a1 1 0 1 1-3-3L12 9" />
		<path d="m18 15 4-4" />
		<path
			d="m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172V7l-2.26-2.26a6 6 0 0 0-4.202-1.756L9 2.96l.92.82A6.18 6.18 0 0 1 12 8.4V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5"
		/>
	{:else if name === 'mail'}
		<rect x="3" y="5" width="18" height="14" rx="2" />
		<path d="m3 7 9 6 9-6" />
	{:else if name === 'card'}
		<rect x="2" y="5" width="20" height="14" rx="2" />
		<line x1="2" y1="10" x2="22" y2="10" />
		<line x1="6" y1="15" x2="10" y2="15" />
	{:else if name === 'radio'}
		<path d="M4.9 19.1a10 10 0 0 1 0-14.2" />
		<path d="M7.8 16.2a6 6 0 0 1 0-8.4" />
		<circle cx="12" cy="12" r="2" />
		<path d="M16.2 7.8a6 6 0 0 1 0 8.4" />
		<path d="M19.1 4.9a10 10 0 0 1 0 14.2" />
	{:else if name === 'monitor'}
		<rect x="2" y="4" width="20" height="13" rx="2" />
		<path d="M8 21h8M12 17v4" />
	{:else if name === 'terminal'}
		<polyline points="4 17 10 11 4 5" />
		<line x1="12" y1="19" x2="20" y2="19" />
	{:else if name === 'folder'}
		<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
	{:else if name === 'sliders'}
		<line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" />
		<line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" />
		<line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" />
		<line x1="2" y1="14" x2="6" y2="14" /><line x1="10" y1="8" x2="14" y2="8" />
		<line x1="18" y1="16" x2="22" y2="16" />
	{:else if name === 'wave'}
		<path d="M2 12h2l2-8 4 16 4-12 2 4h6" />
	{:else if name === 'satellite'}
		<path d="m13 7-4-4-4 4 4 4" /><path d="m17 11 4 4-4 4-4-4" />
		<path d="m8 12 4 4" /><path d="m16 8 3-3" /><path d="M9 21a6 6 0 0 0-6-6" />
	{:else if name === 'note'}
		<path d="M5 3h10l4 4v14H5z" /><path d="M15 3v5h5" /><path d="M8 13h8M8 17h6" />
	{:else if name === 'package'}
		<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" />
	{:else if name === 'shield'}
		<path d="M12 3 20 6v6c0 5-4 8-8 9-4-1-8-4-8-9V6l8-3Z" />
		<path d="m9 12 2 2 4-4" />
	{:else if name === 'cpu'}
		<rect x="4" y="4" width="16" height="16" rx="2" /><rect x="9" y="9" width="6" height="6" />
		<path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2" />
	{:else if name === 'x'}
		<path d="M18 6 6 18M6 6l12 12" />
	{:else if name === 'minus'}
		<path d="M5 12h14" />
	{:else if name === 'maximize'}
		<rect x="4" y="4" width="16" height="16" rx="1" />
	{:else if name === 'float'}
		<rect x="3" y="5" width="18" height="14" rx="1" />
		<rect x="12" y="11" width="7" height="6" rx="0.5" />
	{:else if name === 'chevron'}
		<polyline points="6 9 12 15 18 9" />
	{:else if name === 'wifi'}
		<path d="M5 12.55a11 11 0 0 1 14.08 0" /><path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
		<line x1="12" y1="20" x2="12.01" y2="20" />
	{:else if name === 'volume'}
		<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
		<path d="M15.54 8.46a5 5 0 0 1 0 7.07" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
	{:else if name === 'bell'}
		<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
		<path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
	{:else if name === 'power'}
		<path d="M12 2v10" /><path d="M18.4 6.6a9 9 0 1 1-12.77.04" />
	{:else if name === 'grid'}
		<rect x="3" y="3" width="7" height="7" rx="1" /><rect
			x="14"
			y="3"
			width="7"
			height="7"
			rx="1"
		/>
		<rect x="3" y="14" width="7" height="7" rx="1" /><rect
			x="14"
			y="14"
			width="7"
			height="7"
			rx="1"
		/>
	{:else if name === 'lock'}
		<rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" />
	{:else if name === 'user'}
		<circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" />
	{:else if name === 'history'}
		<path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 7v5l3 2" />
	{:else if name === 'disk'}
		<circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2" />
	{/if}
</svg>
