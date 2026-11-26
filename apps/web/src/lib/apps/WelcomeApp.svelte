<script lang="ts">
	import type { Session } from '../api';
	import Icon from '../components/Icon.svelte';

	interface Props {
		windowCount: number;
		workspace: number;
		mode: 'tiling' | 'windowed';
		session: Session;
		onOpen: (appId: string) => void;
	}

	let { windowCount, workspace, mode, session, onOpen }: Props = $props();

	let quickApps = $derived([
		{
			id: 'console' as const,
			label: 'Forge Console',
			hint: 'real account + admin commands',
			icon: 'terminal' as const,
			accent: 'var(--forge-green)'
		},
		{
			id: 'settings' as const,
			label: 'Settings',
			hint: 'desktop, devices, account',
			icon: 'sliders' as const,
			accent: 'var(--forge-cyan)'
		},
		...(session.user.role === 'admin'
			? [
					{
						id: 'admin' as const,
						label: 'Admin',
						hint: 'users, sessions, releases',
						icon: 'shield' as const,
						accent: 'var(--forge-violet)'
					}
				]
			: [])
	]);
</script>

<div class="welcome-shell">
	<div class="welcome">
		<div class="welcome-main">
			<div class="mark"><Icon name="hammer" size={26} stroke={1.3} /></div>
			<p class="eyebrow mono">[ workspace mounted ]</p>
			<h1>The workshop<br /><span>is open.</span></h1>
			<p class="lede">
				This is ForgeDesktop: a tiling desktop with Postgres-backed accounts, a real Forge Console,
				and an admin console for managing users, sessions, and release notices.
			</p>

			<div class="quick-grid">
				{#each quickApps as app (app.id)}
					<button class="quick" style={`--accent:${app.accent}`} onclick={() => onOpen(app.id)}>
						<span class="quick-icon"><Icon name={app.icon} size={16} /></span>
						<span class="quick-copy">
							<strong>{app.label}</strong>
							<span>{app.hint}</span>
						</span>
						<span class="quick-arrow mono">[ enter ]</span>
					</button>
				{/each}
			</div>
		</div>

		<aside class="welcome-side">
			<div class="side-block">
				<p class="side-label mono">[ desktop state ]</p>
				<div class="stat-row"><span>workspace</span><strong>{workspace} / 9</strong></div>
				<div class="stat-row"><span>windows</span><strong>{windowCount}</strong></div>
				<div class="stat-row"><span>layout</span><strong class="accent">{mode}</strong></div>
				<div class="stat-row"><span>session</span><strong>{session.mode}</strong></div>
				<div class="stat-row"><span>role</span><strong>{session.user.role}</strong></div>
			</div>

			<div class="side-block">
				<p class="side-label mono">[ try this ]</p>
				<ul class="hints">
					<li>Drag a titlebar onto another tile to swap.</li>
					<li>Drag to a tile edge to split.</li>
					<li>Drag a divider to resize.</li>
					<li>Use the top-bar toggle to float everything.</li>
				</ul>
			</div>

			<div class="side-block status">
				<p class="side-label mono">[ subsystems ]</p>
				<div class="status-line mono"><span class="ok">[ ok ]</span> compositor</div>
				<div class="status-line mono"><span class="ok">[ ok ]</span> postgres auth</div>
				<div class="status-line mono">
					<span class="ok">[ ok ]</span>
					{session.user.role} session
				</div>
				<div class="status-line mono"><span class="warn">[ -- ]</span> sdr driver (phase 6)</div>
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
			radial-gradient(circle at 12% 8%, rgba(236, 72, 153, 0.09), transparent 28%),
			radial-gradient(circle at 85% 90%, rgba(6, 182, 212, 0.06), transparent 32%),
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
		border: 1px solid rgba(236, 72, 153, 0.35);
		background: rgba(236, 72, 153, 0.06);
		color: var(--forge-pink);
		transform: rotate(45deg);
	}

	.mark :global(svg) {
		transform: rotate(-45deg);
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
		color: var(--forge-pink);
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
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border: 1px solid var(--forge-border);
		color: var(--accent);
		background: var(--forge-header);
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
		color: var(--forge-pink);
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
