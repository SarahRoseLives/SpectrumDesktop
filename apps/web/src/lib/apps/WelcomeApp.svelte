<script lang="ts">
	import { onMount } from 'svelte';
	import type { Session } from '../api';
	import type { DesktopStore } from '../desktop/desktop.svelte';
	import Icon from '../components/Icon.svelte';

	interface Props {
		store: DesktopStore;
		windowCount: number;
		workspace: number;
		mode: 'tiling' | 'windowed';
		session: Session;
		onOpen: (appId: string) => void;
	}

	let { store, windowCount, workspace, mode, session, onOpen }: Props = $props();
	let webusb = $state(false);

	const quickCandidates = [
		{
			id: 'spectrum-sdr',
			label: 'Spectrum SDR',
			hint: 'live RTL-SDR receiver',
			icon: 'radio' as const,
			accent: 'var(--forge-cyan)',
			needsCatalog: true
		},
		{
			id: 'dedective',
			label: 'DECT',
			hint: 'HackRF DECT decoder',
			icon: 'radio' as const,
			accent: 'var(--forge-violet)',
			needsCatalog: true
		},
		{
			id: 'openitc',
			label: 'SpectrumITC',
			hint: '220 MHz PTC / ITC monitor',
			icon: 'radio' as const,
			accent: 'var(--forge-green)',
			needsCatalog: true
		},
		{
			id: 'settings',
			label: 'Settings',
			hint: 'layout, hardware, account',
			icon: 'sliders' as const,
			accent: 'var(--forge-cyan)',
			needsCatalog: false
		}
	];

	let quickApps = $derived(
		quickCandidates
			.filter((app) => !app.needsCatalog || store.hasCatalogApp(app.id))
			.map((app) => {
				const catalog = store.catalogApps.find((item) => item.id === app.id);
				return {
					...app,
					premium: catalog?.premium ?? false,
					dev: catalog?.visibility === 'admin'
				};
			})
	);
	let persistence = $derived(session.mode === 'guest' ? 'temporary guest' : 'saved to account');

	onMount(() => {
		webusb = Boolean((navigator as unknown as { usb?: unknown }).usb);
	});
</script>

<div class="welcome-shell">
	<div class="welcome">
		<div class="welcome-main">
			<div class="mark"><Icon name="wave" size={26} stroke={1.3} /></div>
			<p class="eyebrow mono">[ spectrumdesktop / ready ]</p>
			<h1>Your radio bench,<br /><span>in the browser.</span></h1>
			<p class="lede">
				Open a live receiver, decode DECT and ITC traffic, and arrange the workspace around the way
				you operate. Your app layout and settings come back with your account.
			</p>

			<div class="quick-grid">
				{#each quickApps as app (app.id)}
					<button class="quick" style={`--accent:${app.accent}`} onclick={() => onOpen(app.id)}>
						<span class="quick-icon">
							<Icon name={app.icon} size={16} />
							{#if app.premium || app.dev}
								<span class="app-badges">
									{#if app.premium}<span class="premium-badge mono">premium</span>{/if}
									{#if app.dev}<span class="dev-badge mono">dev</span>{/if}
								</span>
							{/if}
						</span>
						<span class="quick-copy">
							<strong>{app.label}</strong>
							<span>{app.hint}</span>
						</span>
						<span class="quick-arrow mono">[ enter ]</span>
					</button>
				{/each}
			</div>
			<p class="launcher-note mono">more tools are in the SPECTRUM menu above</p>
		</div>

		<aside class="welcome-side">
			<div class="side-block">
				<p class="side-label mono">[ your workspace ]</p>
				<div class="stat-row"><span>workspace</span><strong>{workspace} / 9</strong></div>
				<div class="stat-row"><span>windows</span><strong>{windowCount}</strong></div>
				<div class="stat-row"><span>layout</span><strong class="accent">{mode}</strong></div>
				<div class="stat-row"><span>saved</span><strong>{persistence}</strong></div>
			</div>

			<div class="side-block">
				<p class="side-label mono">[ hardware ]</p>
				<div class="status-line mono">
					<span class:ok={webusb} class:warn={!webusb}>
						{webusb ? '[ ready ]' : '[ unavailable ]'}
					</span>
					WebUSB
				</div>
				<div class="hardware-row">
					<span>RTL-SDR / Airspy</span><strong>Spectrum SDR · SpectrumITC</strong>
				</div>
				<div class="hardware-row"><span>HackRF</span><strong>DECT</strong></div>
				<p class="side-note">
					{webusb
						? 'Connect your radio from inside the app using Chromium or Edge. Settings → Devices checks browser support.'
						: 'SDR hardware needs Chromium or Edge over HTTPS. Settings → Devices checks browser support.'}
				</p>
			</div>

			<div class="side-block">
				<p class="side-label mono">[ window controls ]</p>
				<ul class="hints">
					<li>Drag a titlebar onto another tile to swap.</li>
					<li>Drag to a tile edge to split.</li>
					<li>Drag a divider to resize.</li>
					<li>Use the top-bar toggle to float everything.</li>
				</ul>
			</div>
		</aside>
	</div>
</div>

<style>
	.welcome-shell {
		height: 100%;
		min-height: 0;
		container-type: inline-size;
	}

	.welcome {
		display: grid;
		grid-template-columns: minmax(0, 1.4fr) minmax(230px, 0.6fr);
		height: 100%;
		min-height: 0;
		overflow: auto;
		background:
			radial-gradient(circle at 12% 8%, rgba(34, 211, 238, 0.08), transparent 29%),
			radial-gradient(circle at 85% 90%, rgba(52, 211, 153, 0.055), transparent 33%),
			var(--forge-pane);
	}

	.welcome-main {
		padding: clamp(20px, 3vw, 38px);
		min-width: 0;
	}

	.mark {
		display: grid;
		place-items: center;
		width: 52px;
		height: 52px;
		margin-bottom: 16px;
		border: 1px solid rgba(34, 211, 238, 0.35);
		background: rgba(34, 211, 238, 0.06);
		color: var(--forge-cyan);
	}

	.eyebrow {
		color: var(--forge-cyan);
		font-size: 10px;
		letter-spacing: 0.15em;
		text-transform: uppercase;
		margin-bottom: 10px;
	}

	h1 {
		font-size: clamp(26px, 3.2vw, 44px);
		line-height: 1.02;
		font-weight: 600;
		letter-spacing: -0.02em;
		color: var(--forge-white);
	}

	h1 span {
		color: var(--forge-cyan);
	}

	.lede {
		max-width: 620px;
		margin-top: 16px;
		font-size: 13px;
		line-height: 1.65;
		color: var(--forge-text);
	}

	.quick-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
		margin-top: 26px;
		max-width: 680px;
	}

	.quick:last-child:nth-child(odd) {
		grid-column: 1 / -1;
	}

	.quick {
		display: grid;
		grid-template-columns: 32px 1fr auto;
		align-items: center;
		gap: 10px;
		padding: 10px;
		border: 1px solid var(--forge-border-soft);
		background: rgba(15, 17, 21, 0.45);
		color: var(--forge-text);
		text-align: left;
		transition:
			border-color 140ms,
			background 140ms;
	}

	.quick:hover {
		border-color: var(--accent);
		background: var(--forge-pane-raised);
	}

	.quick-icon {
		position: relative;
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border: 1px solid var(--forge-border);
		color: var(--accent);
		background: var(--forge-header);
	}

	.quick-icon .app-badges {
		position: absolute;
		top: -6px;
		left: -8px;
		display: flex;
		gap: 2px;
	}

	.quick-icon .premium-badge,
	.quick-icon .dev-badge {
		padding: 1px 4px;
		font-size: 6px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.quick-icon .premium-badge {
		border: 1px solid rgba(129, 140, 248, 0.75);
		background: #3f3c99;
		color: #eef2ff;
	}

	.quick-icon .dev-badge {
		border: 1px solid rgba(251, 191, 36, 0.75);
		background: #713f12;
		color: #fef3c7;
	}

	.quick-copy {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.quick-copy strong {
		font-size: 12px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.quick-copy span {
		font-family: var(--forge-font-mono);
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.quick-arrow {
		font-size: 9px;
		color: var(--forge-text-dim);
		opacity: 0;
	}

	.quick:hover .quick-arrow {
		opacity: 1;
		color: var(--accent);
	}

	.launcher-note {
		margin-top: 12px;
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.welcome-side {
		display: flex;
		flex-direction: column;
		gap: 1px;
		border-left: 1px solid var(--forge-border-soft);
		background: rgba(10, 12, 15, 0.35);
		overflow: auto;
	}

	.side-block {
		padding: 16px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.side-label {
		margin-bottom: 10px;
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--forge-text-dim);
	}

	.stat-row {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding: 5px 0;
		font-family: var(--forge-font-mono);
		font-size: 10px;
		color: var(--forge-text-dim);
	}

	.stat-row strong {
		color: var(--forge-white);
		font-weight: 500;
	}

	.stat-row strong.accent {
		color: var(--forge-cyan);
	}

	.hints {
		display: flex;
		flex-direction: column;
		gap: 7px;
		padding: 0;
		margin: 0;
		list-style: none;
		font-family: var(--forge-font-mono);
		font-size: 9px;
		line-height: 1.5;
		color: var(--forge-text-dim);
	}

	.hints li {
		padding-left: 12px;
		position: relative;
	}

	.hints li::before {
		content: '>';
		position: absolute;
		left: 0;
		color: var(--forge-cyan);
	}

	.status-line {
		padding: 3px 0;
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.status-line .ok {
		color: var(--forge-green);
	}

	.status-line .warn {
		color: var(--forge-amber);
	}

	.hardware-row {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		padding: 4px 0;
		font-family: var(--forge-font-mono);
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.hardware-row strong {
		color: var(--forge-white);
		font-weight: 500;
	}

	.side-note {
		margin-top: 8px;
		font-size: 9px;
		line-height: 1.55;
		color: var(--forge-text-dim);
	}

	@container (max-width: 760px) {
		.welcome {
			grid-template-columns: 1fr;
		}

		.welcome-side {
			border-left: 0;
			border-top: 1px solid var(--forge-border-soft);
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}

		.side-block {
			border-bottom: 0;
			border-right: 1px solid var(--forge-border-soft);
		}
	}

	@container (max-width: 520px) {
		.quick-grid {
			grid-template-columns: 1fr;
		}

		.welcome-side {
			grid-template-columns: 1fr;
		}

		.side-block {
			border-right: 0;
			border-bottom: 1px solid var(--forge-border-soft);
		}
	}

	@media (max-width: 860px) {
		.welcome {
			grid-template-columns: 1fr;
		}

		.welcome-side {
			border-left: 0;
			border-top: 1px solid var(--forge-border-soft);
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}

		.side-block {
			border-bottom: 0;
			border-right: 1px solid var(--forge-border-soft);
		}
	}

	@media (max-width: 600px) {
		.quick-grid {
			grid-template-columns: 1fr;
		}

		.welcome-side {
			grid-template-columns: 1fr;
		}

		.side-block {
			border-right: 0;
			border-bottom: 1px solid var(--forge-border-soft);
		}
	}
</style>
