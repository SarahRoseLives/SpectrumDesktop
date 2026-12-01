<script lang="ts">
	import { onMount } from 'svelte';
	import {
		getAccountActivity,
		getAdminActivityAnalytics,
		getAdminActivityOverview,
		getAdminActivityUser,
		getAdminActivityUsers,
		type AccountActivity,
		type AdminActivityAnalytics,
		type AdminActivityDetail,
		type AdminActivityOverview,
		type AdminActivityUser,
		type Session
	} from '../api';
	import type { DesktopStore } from '../desktop/desktop.svelte';
	import { APP_LIST } from '../desktop/apps';

	interface Props {
		store: DesktopStore;
		session: Session;
	}

	let { store, session }: Props = $props();
	const isAdmin = $derived(session.user.role === 'admin');
	let mode = $state<'session' | 'fleet' | 'analytics'>('session');
	let account = $state<AccountActivity | null>(null);
	let overview = $state<AdminActivityOverview | null>(null);
	let users = $state<AdminActivityUser[]>([]);
	let analytics = $state<AdminActivityAnalytics | null>(null);
	let selected = $state<AdminActivityDetail | null>(null);
	let onlineOnly = $state(true);
	let query = $state('');
	let loading = $state(false);
	let error = $state('');
	let timer: ReturnType<typeof setInterval> | undefined;

	const builtInNames = new Map(APP_LIST.map((app) => [app.id, app.name]));

	function appName(id: string) {
		return store.catalogApps.find((app) => app.id === id)?.name ?? builtInNames.get(id) ?? id;
	}

	function duration(seconds: number) {
		if (!Number.isFinite(seconds) || seconds <= 0) return '0m';
		if (seconds < 60) return '<1m';
		if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
		return `${(seconds / 3600).toFixed(1)}h`;
	}

	function clock(value?: string) {
		if (!value) return 'never';
		return new Date(value).toLocaleString(undefined, {
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function ago(value?: string) {
		if (!value) return 'unknown';
		const seconds = Math.max(0, (Date.now() - new Date(value).getTime()) / 1000);
		if (seconds < 60) return `${Math.floor(seconds)}s ago`;
		if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
		if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
		return `${Math.floor(seconds / 86400)}d ago`;
	}

	function pct(value: number) {
		return `${value.toFixed(1)}%`;
	}

	let displayApps = $derived.by(() => {
		const server = new Map((account?.apps ?? []).map((app) => [app.windowId, app]));
		return store.workspaces.flatMap((workspace) =>
			workspace.windows.map((win) => {
				const existing = server.get(win.id);
				return (
					existing ?? {
						windowId: win.id,
						appId: win.appId,
						workspace: workspace.id,
						openedAt: '',
						lastSeenAt: '',
						focusedSeconds: 0,
						openSeconds: 0
					}
				);
			})
		);
	});

	let filteredUsers = $derived.by(() => {
		const needle = query.trim().toLowerCase();
		return users.filter(
			(user) =>
				!needle ||
				`${user.name} ${user.email} ${user.apps.map((app) => appName(app.appId)).join(' ')}`
					.toLowerCase()
					.includes(needle)
		);
	});

	let insights = $derived.by(() => {
		if (!analytics || !analytics.apps.length) return [] as string[];
		const apps = [...analytics.apps].sort((a, b) => b.adoptionPct - a.adoptionPct);
		const longest = [...analytics.apps].sort((a, b) => b.avgSessionSec - a.avgSessionSec)[0];
		const device = analytics.devices
			.flatMap((item) => item.topApps.map((app) => ({ device: item.device, ...app })))
			.sort((a, b) => b.index - a.index)[0];
		const premium = analytics.plans.find((plan) => plan.plan === 'premium');
		const free = analytics.plans.find((plan) => plan.plan === 'free');
		const result = [
			`Top adoption: ${appName(apps[0].appId)} at ${pct(apps[0].adoptionPct)} of active users.`
		];
		if (longest) {
			result.push(
				`Longest sessions: ${appName(longest.appId)} averages ${duration(longest.avgSessionSec)} per launch.`
			);
		}
		if (device && device.index > 1) {
			result.push(
				`${device.device} users over-index on ${appName(device.appId)} (${device.index.toFixed(1)}× the overall share).`
			);
		}
		if (premium && free && free.returningPct > 0) {
			result.push(
				`Premium returning rate is ${(premium.returningPct / free.returningPct).toFixed(1)}× the free rate.`
			);
		}
		return result;
	});

	async function loadAccount() {
		account = await getAccountActivity();
	}

	async function loadFleet() {
		if (!isAdmin) return;
		[overview, users] = await Promise.all([
			getAdminActivityOverview(),
			getAdminActivityUsers(onlineOnly, 150)
		]);
		if (selected) {
			selected = await getAdminActivityUser(selected.user.userId);
		}
	}

	async function loadAnalytics() {
		if (!isAdmin) return;
		analytics = await getAdminActivityAnalytics(30);
	}

	async function load() {
		loading = true;
		error = '';
		try {
			if (mode === 'session') await loadAccount();
			if (mode === 'fleet') await loadFleet();
			if (mode === 'analytics') await loadAnalytics();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not load activity';
		} finally {
			loading = false;
		}
	}

	async function selectUser(user: AdminActivityUser) {
		error = '';
		try {
			selected = await getAdminActivityUser(user.userId);
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not load user activity';
		}
	}

	async function refresh() {
		await load();
	}

	function switchMode(next: 'session' | 'fleet' | 'analytics') {
		mode = next;
		selected = null;
		void load();
	}

	onMount(() => {
		void load();
		timer = setInterval(() => void load(), 10_000);
		return () => {
			if (timer) clearInterval(timer);
		};
	});
</script>

<div class="task-manager">
	<header class="task-head">
		<div>
			<p class="eyebrow mono">[ task manager / presence + usage ]</p>
			<h1>Task Manager</h1>
			<p class="sub mono">What this session is running and, for admins, the live fleet.</p>
		</div>
		<div class="head-actions">
			<span class="status-dot {loading ? 'busy' : ''}"></span>
			<span class="mono">{loading ? 'syncing' : 'live'}</span>
			<button class="action" onclick={refresh} disabled={loading}>[ refresh ]</button>
		</div>
	</header>

	<nav class="tabs mono">
		<button class:active={mode === 'session'} onclick={() => switchMode('session')}>
			this session
		</button>
		{#if isAdmin}
			<button class:active={mode === 'fleet'} onclick={() => switchMode('fleet')}>fleet</button>
			<button class:active={mode === 'analytics'} onclick={() => switchMode('analytics')}>
				analytics
			</button>
		{/if}
	</nav>

	{#if error}<p class="error mono">{error}</p>{/if}

	{#if mode === 'session'}
		<section class="stats">
			<div>
				<span class="mono">state</span><strong>
					{account?.presence[0]?.online ? 'online' : 'no heartbeat'}
				</strong>
			</div>
			<div><span class="mono">workspace</span><strong>{store.activeWorkspace}</strong></div>
			<div>
				<span class="mono">active app</span><strong>
					{store.activeWindow ? appName(store.activeWindow.appId) : '—'}
				</strong>
			</div>
			<div><span class="mono">open apps</span><strong>{displayApps.length}</strong></div>
		</section>

		<div class="grid two">
			<section class="panel">
				<div class="panel-head mono"><span>open now</span><span>{displayApps.length}</span></div>
				<div class="app-list">
					{#each displayApps as app (app.windowId)}
						<div class="app-row">
							<span class="app-mark mono">▣</span>
							<div>
								<strong>{appName(app.appId)}</strong><span class="mono">
									workspace {app.workspace}
								</span>
							</div>
							<span class="time mono">{app.openSeconds ? duration(app.openSeconds) : 'open'}</span>
							<span class="time mono">
								{app.focusedSeconds ? duration(app.focusedSeconds) + ' focused' : 'live'}
							</span>
						</div>
					{:else}
						<p class="empty">No open apps in this session.</p>
					{/each}
				</div>
			</section>

			<section class="panel">
				<div class="panel-head mono">
					<span>today</span><span>{account?.daily[0]?.day ?? 'no activity'}</span>
				</div>
				<div class="metric-line">
					<span>active time</span><strong>{duration(account?.daily[0]?.activeSeconds ?? 0)}</strong>
				</div>
				<div class="metric-line">
					<span>launches</span><strong>{account?.daily[0]?.launches ?? 0}</strong>
				</div>
				<div class="panel-head mono subhead">
					<span>app usage / 30d</span><span>open time</span>
				</div>
				<div class="compact-list">
					{#each account?.appDaily.slice(0, 10) ?? [] as usage (`${usage.day}:${usage.appId}`)}
						<div class="compact-row">
							<span>{appName(usage.appId)}</span>
							<strong class="mono">{duration(usage.openSeconds + usage.focusedSeconds)}</strong>
						</div>
					{:else}
						<p class="empty">Usage will appear after the first heartbeat.</p>
					{/each}
				</div>
			</section>
		</div>

		<section class="panel">
			<div class="panel-head mono">
				<span>this account / devices</span><span>{account?.presence.length ?? 0} clients</span>
			</div>
			<div class="device-list">
				{#each account?.presence ?? [] as presence (presence.clientId)}
					<div class="device-row">
						<span class="status-dot {presence.online ? '' : 'offline'}"></span>
						<div>
							<strong class="mono">{presence.clientId.slice(0, 18)}</strong><span class="mono">
								{presence.visibility} · workspace {presence.workspace}
							</span>
						</div>
						<span class="mono">seen {ago(presence.lastHeartbeatAt)}</span>
					</div>
				{:else}
					<p class="empty">No browser client has sent a heartbeat yet.</p>
				{/each}
			</div>
		</section>
		<p class="privacy mono">
			Admins can see app IDs, workspace numbers, timestamps, and durations. Window titles, files,
			frequencies, and content are not recorded.
		</p>
	{:else if mode === 'fleet' && isAdmin}
		<section class="stats">
			<div><span class="mono">online now</span><strong>{overview?.onlineUsers ?? 0}</strong></div>
			<div><span class="mono">active today</span><strong>{overview?.activeToday ?? 0}</strong></div>
			<div><span class="mono">active / 7d</span><strong>{overview?.active7d ?? 0}</strong></div>
			<div>
				<span class="mono">returning / 7d</span><strong>{overview?.returning7d ?? 0}</strong>
			</div>
			<div>
				<span class="mono">app time / 7d</span><strong>
					{duration(overview?.appSeconds7d ?? 0)}
				</strong>
			</div>
			<div>
				<span class="mono">avg app session</span><strong>
					{duration(overview?.averageSessionSec ?? 0)}
				</strong>
			</div>
		</section>

		<section class="panel">
			<div class="panel-head mono">
				<span>currently open</span><span>{overview?.currentApps.length ?? 0} apps</span>
			</div>
			<div class="chips">
				{#each overview?.currentApps ?? [] as app (app.appId)}
					<span class="chip mono">
						{appName(app.appId)} · {app.users}
						{app.users === 1 ? 'user' : 'users'}
					</span>
				{:else}
					<span class="empty">No online app sessions.</span>
				{/each}
			</div>
		</section>

		<div class="fleet-grid">
			<section class="panel">
				<div class="panel-head mono"><span>users</span><span>{filteredUsers.length}</span></div>
				<div class="fleet-controls">
					<input bind:value={query} placeholder="search name, email, or app" spellcheck="false" />
					<label class="toggle mono">
						<input type="checkbox" bind:checked={onlineOnly} onchange={() => void loadFleet()} /> online
						only
					</label>
				</div>
				<div class="user-list">
					{#each filteredUsers as user (user.userId)}
						<button class="user-row" onclick={() => void selectUser(user)}>
							<span class="status-dot {user.online ? '' : 'offline'}"></span>
							<span class="user-identity">
								<strong>{user.name}</strong><span class="mono">{user.email}</span>
							</span>
							<span class="user-current">
								{user.apps.map((app) => appName(app.appId)).join(', ') || 'idle'}
							</span>
							<span class="mono user-time">
								{user.visibility} · ws {user.workspace}<br />{ago(user.lastHeartbeatAt)}
							</span>
						</button>
					{:else}
						<p class="empty">No users match this view.</p>
					{/each}
				</div>
			</section>

			<section class="panel detail-panel">
				<div class="panel-head mono">
					<span>user detail</span><span>{selected?.user.email ?? 'select a user'}</span>
				</div>
				{#if selected}
					<div class="selected-head">
						<strong>{selected.user.name}</strong>
						<span class="mono">
							{selected.user.online ? 'online' : 'last seen ' + ago(selected.user.lastHeartbeatAt)}
						</span>
					</div>
					<div class="detail-meta mono">
						<span>workspace {selected.user.workspace}</span>
						<span>
							active {selected.user.activeAppId ? appName(selected.user.activeAppId) : '—'}
						</span>
						<span>session {clock(selected.user.sessionStarted)}</span>
					</div>
					<div class="compact-list">
						{#each selected.apps as app (app.windowId)}
							<div class="compact-row">
								<span>{appName(app.appId)} · ws {app.workspace}</span><strong class="mono">
									{duration(app.openSeconds)}
								</strong>
							</div>
						{:else}
							<p class="empty">No apps open.</p>
						{/each}
					</div>
					<div class="panel-head mono subhead">
						<span>daily / 90d</span><span>active time</span>
					</div>
					<div class="compact-list">
						{#each selected.daily.slice(0, 12) as day (day.day)}
							<div class="compact-row">
								<span>{day.day}</span><strong class="mono">
									{duration(day.activeSeconds)} · {day.launches} launches
								</strong>
							</div>
						{:else}
							<p class="empty">No daily history.</p>
						{/each}
					</div>
				{:else}
					<p class="empty">Select a user to see their recent activity.</p>
				{/if}
			</section>
		</div>
	{:else if mode === 'analytics' && isAdmin}
		<section class="panel insights-panel">
			<div class="panel-head mono">
				<span>patterns</span><span>last {analytics?.days ?? 30} days</span>
			</div>
			<div class="insights">
				{#each insights as insight (insight)}<p class="insight">{insight}</p>{:else}<p
						class="empty"
					>
						Not enough activity yet to form patterns.
					</p>{/each}
			</div>
		</section>

		<div class="analytics-grid">
			<section class="panel">
				<div class="panel-head mono">
					<span>app adoption</span><span>{analytics?.activeUsers ?? 0} active users</span>
				</div>
				<div class="table">
					<div class="table-head mono">
						<span>app</span><span>users</span><span>adoption</span><span>launches</span><span>
							avg session
						</span>
					</div>
					{#each analytics?.apps ?? [] as app (app.appId)}
						<div class="table-row">
							<span>{appName(app.appId)}</span>
							<span class="mono">{app.users}</span>
							<span class="bar-cell">
								<i style:width={`${Math.min(100, app.adoptionPct)}%`}></i><b class="mono">
									{pct(app.adoptionPct)}
								</b>
							</span>
							<span class="mono">{app.launches}</span>
							<span class="mono">{duration(app.avgSessionSec)}</span>
						</div>
					{:else}
						<p class="empty">No app sessions yet.</p>
					{/each}
				</div>
			</section>

			<section class="panel">
				<div class="panel-head mono"><span>premium vs free</span><span>returning rate</span></div>
				<div class="plan-list">
					{#each analytics?.plans ?? [] as plan (plan.plan)}
						<div class="plan-row">
							<strong class="mono">{plan.plan}</strong>
							<span>{plan.users} users</span>
							<span>{pct(plan.returningPct)} returning</span>
							<span class="mono">{plan.avgActiveDays.toFixed(1)} active days</span>
							<span class="mono">{duration(plan.activeSeconds)} active time</span>
						</div>
					{:else}
						<p class="empty">No plan history yet.</p>
					{/each}
				</div>
			</section>
		</div>

		<section class="panel">
			<div class="panel-head mono"><span>device cohorts</span><span>app skew</span></div>
			<div class="device-cohorts">
				{#each analytics?.devices ?? [] as device (device.device)}
					<div class="cohort">
						<div class="cohort-head">
							<strong>{device.device}</strong><span class="mono">{device.users} users</span>
						</div>
						{#each device.topApps as app (`${device.device}:${app.appId}`)}
							<div class="cohort-app">
								<span>{appName(app.appId)}</span>
								<span class="mono">{pct(app.sharePct)} share · {app.index.toFixed(1)}×</span>
							</div>
						{:else}
							<p class="empty">No app data.</p>
						{/each}
					</div>
				{:else}
					<p class="empty">No device cohorts yet.</p>
				{/each}
			</div>
		</section>
	{:else}
		<section class="panel"><p class="empty">Admin access required.</p></section>
	{/if}
</div>

<style>
	.task-manager {
		display: flex;
		flex-direction: column;
		gap: 10px;
		height: 100%;
		min-height: 0;
		overflow: auto;
		padding: 14px;
		background:
			radial-gradient(circle at 8% 0%, rgba(129, 140, 248, 0.1), transparent 30%),
			radial-gradient(circle at 92% 88%, rgba(34, 211, 238, 0.06), transparent 34%), var(--forge-bg);
	}
	.task-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}
	.eyebrow {
		margin: 0;
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}
	h1 {
		margin: 3px 0 2px;
		color: var(--forge-white);
		font:
			650 23px ui-sans-serif,
			system-ui,
			sans-serif;
		letter-spacing: -0.03em;
	}
	.sub {
		margin: 0;
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.head-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.status-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--forge-green);
		box-shadow: 0 0 8px rgba(52, 211, 153, 0.7);
		flex: 0 0 auto;
	}
	.status-dot.offline {
		background: var(--forge-text-dim);
		box-shadow: none;
	}
	.status-dot.busy {
		background: var(--forge-amber);
		box-shadow: none;
	}
	.tabs {
		display: flex;
		gap: 1px;
		border-bottom: 1px solid var(--forge-border);
	}
	.tabs button {
		padding: 7px 10px;
		border: 0;
		border-bottom: 1px solid transparent;
		background: transparent;
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.tabs button.active {
		border-bottom-color: var(--forge-cyan);
		color: var(--forge-cyan);
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 1px;
		border: 1px solid var(--forge-border);
		background: var(--forge-border);
	}
	.stats > div {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 8px;
		background: var(--forge-pane);
	}
	.stats span {
		color: var(--forge-text-dim);
		font-size: 8px;
	}
	.stats strong {
		color: var(--forge-white);
		font-size: 13px;
		font-weight: 500;
	}
	.grid {
		display: grid;
		gap: 10px;
	}
	.grid.two {
		grid-template-columns: 1fr 1fr;
	}
	.panel {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		border: 1px solid var(--forge-border);
		background: rgba(12, 19, 27, 0.76);
	}
	.panel-head {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		color: var(--forge-amber);
		font-size: 9px;
	}
	.panel-head span:last-child {
		color: var(--forge-text-dim);
	}
	.subhead {
		margin-top: 4px;
		padding-top: 8px;
		border-top: 1px solid var(--forge-border);
	}
	.app-list,
	.compact-list,
	.user-list,
	.device-list,
	.plan-list {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.app-row {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr) auto auto;
		gap: 8px;
		align-items: center;
		padding: 7px;
		background: rgba(5, 9, 13, 0.5);
	}
	.app-row strong,
	.compact-row strong {
		display: block;
		color: var(--forge-white);
		font-weight: 500;
	}
	.app-row span:not(.app-mark) {
		color: var(--forge-text-dim);
		font-size: 8px;
	}
	.app-mark {
		color: var(--forge-cyan);
	}
	.time {
		color: var(--forge-text-dim);
		font-size: 8px;
		white-space: nowrap;
	}
	.compact-row {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		padding: 6px 7px;
		background: rgba(5, 9, 13, 0.42);
		color: var(--forge-text);
		font-size: 9px;
	}
	.empty {
		margin: 0;
		padding: 10px 2px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.metric-line {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		padding: 5px 0;
		border-bottom: 1px solid rgba(34, 51, 63, 0.5);
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.metric-line strong {
		color: var(--forge-white);
		font-weight: 500;
	}
	.device-row {
		display: grid;
		grid-template-columns: 10px minmax(0, 1fr) auto;
		gap: 8px;
		align-items: center;
		padding: 7px;
		background: rgba(5, 9, 13, 0.42);
	}
	.device-row strong {
		display: block;
		color: var(--forge-white);
		font-weight: 500;
	}
	.device-row span {
		display: block;
		color: var(--forge-text-dim);
		font-size: 8px;
	}
	.privacy {
		margin: 0;
		color: var(--forge-text-dim);
		font-size: 8px;
		line-height: 1.5;
	}
	.fleet-grid {
		display: grid;
		grid-template-columns: minmax(0, 1.35fr) minmax(300px, 0.65fr);
		gap: 10px;
		min-height: 320px;
	}
	.fleet-controls {
		display: flex;
		gap: 8px;
		align-items: center;
	}
	.fleet-controls input {
		flex: 1;
		min-width: 0;
		padding: 6px 7px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-white);
		font-size: 9px;
	}
	.toggle {
		display: flex;
		gap: 5px;
		align-items: center;
		color: var(--forge-text-dim);
		font-size: 8px;
		white-space: nowrap;
	}
	.user-row {
		display: grid;
		grid-template-columns: 10px minmax(130px, 1fr) minmax(120px, 1.2fr) auto;
		gap: 8px;
		align-items: center;
		width: 100%;
		padding: 8px 7px;
		border: 0;
		border-top: 1px solid rgba(34, 51, 63, 0.45);
		background: transparent;
		color: var(--forge-text);
		text-align: left;
	}
	.user-row:hover {
		background: rgba(34, 211, 238, 0.06);
	}
	.user-identity {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.user-identity strong {
		color: var(--forge-white);
		font-size: 10px;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.user-identity span {
		color: var(--forge-text-dim);
		font-size: 8px;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.user-current {
		color: var(--forge-text);
		font-size: 9px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.user-time {
		color: var(--forge-text-dim);
		font-size: 8px;
		text-align: right;
		white-space: nowrap;
	}
	.detail-panel {
		min-width: 0;
	}
	.selected-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
	}
	.selected-head strong {
		color: var(--forge-white);
		font-size: 12px;
		font-weight: 500;
	}
	.selected-head span,
	.detail-meta span {
		color: var(--forge-text-dim);
		font-size: 8px;
	}
	.detail-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 5px 10px;
		padding: 6px 0;
		border-bottom: 1px solid rgba(34, 51, 63, 0.5);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
	}
	.chip {
		padding: 4px 6px;
		border: 1px solid var(--forge-border);
		background: rgba(5, 9, 13, 0.5);
		color: var(--forge-text);
		font-size: 8px;
	}
	.insights-panel {
		border-color: rgba(129, 140, 248, 0.32);
	}
	.insights {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}
	.insight {
		margin: 0;
		padding: 7px 8px;
		border-left: 2px solid var(--forge-violet);
		background: rgba(129, 140, 248, 0.06);
		color: var(--forge-white);
		font-size: 10px;
		line-height: 1.45;
	}
	.analytics-grid {
		display: grid;
		grid-template-columns: minmax(0, 1.4fr) minmax(270px, 0.6fr);
		gap: 10px;
	}
	.table {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.table-head,
	.table-row {
		display: grid;
		grid-template-columns: minmax(130px, 1.2fr) 50px minmax(110px, 1fr) 55px 78px;
		gap: 7px;
		align-items: center;
		padding: 6px 7px;
	}
	.table-head {
		color: var(--forge-text-dim);
		font-size: 8px;
		border-bottom: 1px solid var(--forge-border);
	}
	.table-row {
		color: var(--forge-text);
		font-size: 9px;
		background: rgba(5, 9, 13, 0.42);
	}
	.table-row > span:first-child {
		color: var(--forge-white);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.bar-cell {
		display: flex;
		align-items: center;
		gap: 5px;
		min-width: 0;
	}
	.bar-cell i {
		display: block;
		height: 5px;
		min-width: 2px;
		max-width: 75px;
		background: var(--forge-cyan);
	}
	.bar-cell b {
		color: var(--forge-text-dim);
		font-size: 8px;
		font-weight: 400;
	}
	.plan-row {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 8px;
		border: 1px solid var(--forge-border);
		background: rgba(5, 9, 13, 0.42);
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.plan-row strong {
		color: var(--forge-cyan);
		font-size: 10px;
	}
	.plan-row span {
		display: block;
	}
	.device-cohorts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 8px;
	}
	.cohort {
		padding: 8px;
		border: 1px solid var(--forge-border);
		background: rgba(5, 9, 13, 0.42);
	}
	.cohort-head {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		padding-bottom: 5px;
		border-bottom: 1px solid rgba(34, 51, 63, 0.5);
		color: var(--forge-white);
		font-size: 10px;
	}
	.cohort-head span {
		color: var(--forge-text-dim);
		font-size: 8px;
	}
	.cohort-app {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		padding-top: 5px;
		color: var(--forge-text);
		font-size: 9px;
	}
	.cohort-app span:last-child {
		color: var(--forge-text-dim);
		font-size: 8px;
		text-align: right;
	}
	.error {
		margin: 0;
		padding: 7px 8px;
		border: 1px solid rgba(248, 113, 113, 0.4);
		color: var(--forge-red);
		font-size: 9px;
	}
	@media (max-width: 900px) {
		.grid.two,
		.fleet-grid,
		.analytics-grid {
			grid-template-columns: 1fr;
		}
		.stats {
			grid-template-columns: 1fr 1fr;
		}
		.table-head,
		.table-row {
			grid-template-columns: minmax(110px, 1fr) 42px minmax(90px, 1fr) 42px 66px;
		}
	}
</style>
