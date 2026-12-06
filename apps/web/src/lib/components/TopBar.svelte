<script lang="ts">
	import { onMount, tick } from 'svelte';
	import {
		getAccountPreferences,
		getAdminFeedbackSummary,
		getChangelog,
		saveAccountPreferences,
		type ChangelogEntry,
		type FeedbackSummary,
		type Session
	} from '../api';
	import type { DesktopStore } from '../desktop/desktop.svelte';
	import type { AppDefinition } from '../desktop/apps';
	import { openAppWindow } from '../desktop/app-window';
	import { creditsTarget } from '../desktop/credits.svelte';
	import AppContextMenu from './AppContextMenu.svelte';
	import FeedbackDialog from './FeedbackDialog.svelte';
	import Icon from './Icon.svelte';
	import { startJitteredPolling } from '../polling';
	import {
		APP_CATEGORY_META,
		categoryLabel,
		groupAppsByCategory,
		hardwareFilterOptions,
		hardwareForCapabilities,
		iqBusRoleForCapabilities,
		matchesHardwareFilter,
		type HardwareFilter
	} from '../desktop/app-catalog';

	interface Props {
		store: DesktopStore;
		session: Session;
		apiOnline: boolean;
		updateAvailable: boolean;
		releaseVersion: string;
		catalogUpdate: { name: string; version: string } | null;
		layoutStatus: 'loading' | 'saving' | 'saved' | 'error' | 'guest';
		dragWorkspaceTarget: number | null;
		onAppUsed: (appId: string) => void;
		onLock: () => void;
		onRestart: () => void;
		onLogout: () => void;
	}

	let {
		store,
		session,
		apiOnline,
		updateAvailable,
		releaseVersion,
		catalogUpdate,
		layoutStatus,
		dragWorkspaceTarget,
		onAppUsed,
		onLock,
		onRestart,
		onLogout
	}: Props = $props();

	let now = $state(Date.now());
	let clockFormat = $state<'12h' | '24h'>('12h');
	let clockBusy = $state(false);
	let launcherOpen = $state(false);
	let feedbackOpen = $state(false);
	let feedbackSummary = $state<FeedbackSummary | null>(null);
	let userOpen = $state(false);
	let notificationsOpen = $state(false);
	let changelogOpen = $state(false);
	let changelogEntries = $state<ChangelogEntry[]>([]);
	let changelogLoading = $state(false);
	let changelogError = $state('');
	let lastSeenChangelogId = $state('');
	let catalogQuery = $state('');
	let hardwareFilter = $state<HardwareFilter>('all');
	let premiumOnly = $state(false);
	let trialNoticeSeen = $state(false);
	let searchInput = $state<HTMLInputElement | null>(null);
	let appMenu = $state<{ app: AppDefinition; x: number; y: number } | null>(null);

	onMount(() => {
		trialNoticeSeen = session.premiumTrialNoticeSeen;
		clockFormat = session.clockFormat === '24h' ? '24h' : '12h';
		lastSeenChangelogId = localStorage.getItem('forge.changelog.seen.v1') ?? '';
		void loadChangelog();
		const timer = setInterval(() => {
			now = Date.now();
		}, 1000);
		const stopChangelogPolling = startJitteredPolling(loadChangelog, 60_000, {
			hiddenPause: true
		});
		const stopFeedbackPolling =
			session.user.role === 'admin'
				? startJitteredPolling(loadFeedbackSummary, 30_000, { hiddenPause: true })
				: undefined;
		const onTrialSeen = () => {
			trialNoticeSeen = true;
		};
		window.addEventListener('forge:trial-seen', onTrialSeen);
		const onClockFormat = (event: Event) => {
			const value = (event as CustomEvent<string>).detail;
			if (value === '12h' || value === '24h') clockFormat = value;
		};
		window.addEventListener('forge:clock-format', onClockFormat);
		if (session.user.role === 'admin') void loadFeedbackSummary();
		return () => {
			clearInterval(timer);
			stopChangelogPolling();
			stopFeedbackPolling?.();
			window.removeEventListener('forge:clock-format', onClockFormat);
			window.removeEventListener('forge:trial-seen', onTrialSeen);
		};
	});

	let feedbackNew = $derived(feedbackSummary?.newCount ?? 0);
	let feedbackAttention = $derived(
		feedbackSummary?.attentionCount ?? feedbackSummary?.awaitingAdmin ?? feedbackNew
	);

	let trialEndsAt = $derived(session.premiumTrialEndsAt ?? '');
	let trialActive = $derived(Boolean(trialEndsAt && new Date(trialEndsAt).getTime() > Date.now()));
	let trialUnseen = $derived(trialActive && !trialNoticeSeen);
	let verificationAttention = $derived(
		session.mode === 'account' && !session.emailVerified && trialActive
	);

	let notificationCount = $derived(
		(updateAvailable || catalogUpdate ? 1 : 0) +
			(session.user.role === 'admin' ? feedbackAttention : 0) +
			(trialUnseen ? 1 : 0) +
			(verificationAttention ? 1 : 0)
	);

	let changelogUnread = $derived(
		changelogEntries.length > 0 && changelogEntries[0].id !== lastSeenChangelogId
	);

	async function loadFeedbackSummary() {
		if (session.user.role !== 'admin') return;
		try {
			feedbackSummary = await getAdminFeedbackSummary();
		} catch {
			feedbackSummary = null;
		}
	}

	async function loadChangelog(markSeen = false) {
		if (changelogLoading) return;
		changelogLoading = true;
		changelogError = '';
		try {
			const result = await getChangelog();
			changelogEntries = result.entries;
			const latest = changelogEntries[0]?.id ?? '';
			if (!lastSeenChangelogId && latest) {
				lastSeenChangelogId = latest;
				localStorage.setItem('forge.changelog.seen.v1', latest);
			} else if (latest && (markSeen || changelogOpen)) {
				lastSeenChangelogId = latest;
				localStorage.setItem('forge.changelog.seen.v1', latest);
			}
		} catch (error) {
			changelogError = error instanceof Error ? error.message : 'could not load changelog';
		} finally {
			changelogLoading = false;
		}
	}

	let visibleApps = $derived(
		store.allApps.filter(
			(app) => !app.adminOnly || session.user.role === 'admin' || store.hasCatalogApp(app.id)
		)
	);

	let hardwareOptions = $derived(hardwareFilterOptions(visibleApps));

	let filteredApps = $derived.by(() => {
		const query = catalogQuery.trim().toLowerCase();
		return visibleApps.filter((app) => {
			if (premiumOnly && !app.premium) return false;
			if (!matchesHardwareFilter(app.capabilities, hardwareFilter)) return false;
			if (!query) return true;
			const hardware = hardwareForCapabilities(app.capabilities)
				.flatMap((item) => [item.label, item.short])
				.join(' ');
			const haystack = [
				app.name,
				app.shortName,
				app.category,
				categoryLabel(app.category),
				hardware
			]
				.join(' ')
				.toLowerCase();
			return haystack.includes(query);
		});
	});

	let catalogSections = $derived(groupAppsByCategory(filteredApps));

	let layoutLabel = $derived(
		layoutStatus === 'guest'
			? 'ephemeral'
			: layoutStatus === 'saving'
				? 'saving'
				: layoutStatus === 'error'
					? 'offline'
					: layoutStatus === 'loading'
						? 'loading'
						: 'saved'
	);

	let clock = $derived(
		new Intl.DateTimeFormat(
			undefined,
			clockFormat === '12h'
				? { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }
				: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
		).format(new Date(now))
	);

	let utcClock = $derived(
		new Intl.DateTimeFormat(undefined, {
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23',
			timeZone: 'UTC'
		}).format(new Date(now))
	);

	async function toggleClockFormat() {
		if (clockBusy) return;
		const previous = clockFormat;
		const next = clockFormat === '12h' ? '24h' : '12h';
		clockFormat = next;
		session.clockFormat = next;
		window.dispatchEvent(new CustomEvent('forge:clock-format', { detail: next }));
		if (session.mode !== 'account') return;
		clockBusy = true;
		try {
			const preferences = await getAccountPreferences();
			await saveAccountPreferences({ ...preferences, clockFormat: next });
		} catch {
			clockFormat = previous;
			session.clockFormat = previous;
			window.dispatchEvent(new CustomEvent('forge:clock-format', { detail: previous }));
		} finally {
			clockBusy = false;
		}
	}

	function resetCatalog() {
		catalogQuery = '';
		hardwareFilter = 'all';
	}

	async function toggleLauncher() {
		if (launcherOpen) {
			closeMenus();
			return;
		}
		resetCatalog();
		launcherOpen = true;
		userOpen = false;
		notificationsOpen = false;
		changelogOpen = false;
		appMenu = null;
		await tick();
		searchInput?.focus();
	}

	function openApp(appId: string) {
		if (appId === 'credits') creditsTarget.set(null);
		const opened = store.openApp(appId);
		if (opened) onAppUsed(appId);
		closeMenus();
	}

	function openCredits(appId?: string) {
		openApp('credits');
		creditsTarget.set(appId ?? null);
	}

	function openAppMenu(event: MouseEvent, app: AppDefinition) {
		event.preventDefault();
		event.stopPropagation();
		appMenu = { app, x: event.clientX, y: event.clientY };
	}

	function openFromMenu(app: AppDefinition, newWindow: boolean) {
		appMenu = null;
		if (newWindow) {
			openAppWindow(app.id);
			closeMenus();
			return;
		}
		openApp(app.id);
	}

	function openCurrentMenu(newWindow: boolean) {
		const menu = appMenu;
		if (!menu) return;
		openFromMenu(menu.app, newWindow);
	}

	function toggleUser() {
		userOpen = !userOpen;
		launcherOpen = false;
		notificationsOpen = false;
		changelogOpen = false;
		appMenu = null;
		resetCatalog();
	}

	function toggleNotifications() {
		notificationsOpen = !notificationsOpen;
		launcherOpen = false;
		userOpen = false;
		changelogOpen = false;
		appMenu = null;
		resetCatalog();
	}

	async function toggleChangelog() {
		if (changelogOpen) {
			changelogOpen = false;
			return;
		}
		changelogOpen = true;
		launcherOpen = false;
		userOpen = false;
		notificationsOpen = false;
		appMenu = null;
		resetCatalog();
		await loadChangelog(true);
	}

	function openFeedback() {
		closeMenus();
		feedbackOpen = true;
	}

	function openPremiumTrial() {
		closeMenus();
		window.dispatchEvent(new CustomEvent('forge:open-premium-trial'));
	}

	function openSettingsSection(section: string) {
		closeMenus();
		sessionStorage.setItem('forge.settings.section', section);
		openApp('settings');
		window.dispatchEvent(new CustomEvent('forge:settings-section', { detail: section }));
	}

	function openAdminFeedback() {
		sessionStorage.setItem('forge.admin.section', 'feedback');
		openApp('admin');
		window.dispatchEvent(new CustomEvent('forge:admin-section', { detail: 'feedback' }));
	}

	function closeMenus() {
		launcherOpen = false;
		feedbackOpen = false;
		userOpen = false;
		notificationsOpen = false;
		changelogOpen = false;
		appMenu = null;
		resetCatalog();
	}

	function changelogKindLabel(kind: ChangelogEntry['kind']) {
		if (kind === 'new_app') return 'new app';
		if (kind === 'app_update') return 'app update';
		return 'shell';
	}

	function onSearchKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			if (!catalogQuery.trim()) return;
			const top = catalogSections[0]?.apps[0];
			if (top) openApp(top.id);
			return;
		}
		if (event.key !== 'Escape') return;
		event.preventDefault();
		if (catalogQuery) {
			catalogQuery = '';
			return;
		}
		closeMenus();
	}
</script>

<header class="topbar mono">
	<div class="topbar-left">
		<button
			class="forge-button"
			onclick={toggleLauncher}
			aria-expanded={launcherOpen}
			aria-haspopup="menu"
		>
			<span class="forge-icon"><Icon name="wave" size={14} /></span>
			<span class="forge-name">SPECTRUM</span>
			<Icon name="chevron" size={12} />
		</button>

		<nav class="workspaces" aria-label="Workspaces">
			{#each [1, 2, 3, 4, 5, 6, 7, 8, 9] as id (id)}
				<button
					class:active={store.activeWorkspace === id}
					class:has-windows={store.workspaceWindowCount(id) > 0}
					class:drop-target={dragWorkspaceTarget === id}
					class="workspace"
					data-workspace-id={id}
					onclick={() => store.setWorkspace(id)}
					aria-current={store.activeWorkspace === id ? 'page' : undefined}
					title={`Workspace ${id}`}
				>
					{id}
					{#if store.workspaceWindowCount(id) > 0}
						<span class="window-dot"></span>
					{/if}
				</button>
			{/each}
		</nav>
	</div>

	<div class="topbar-center">
		{#if store.activeWindow}
			<span class="active-app">
				<Icon name={store.activeWindow.icon} size={12} />
				{store.activeWindow.title}
			</span>
		{:else}
			<span class="active-app dim">workspace {store.activeWorkspace} / empty</span>
		{/if}
	</div>

	<div class="topbar-right">
		<button
			class:windowed={store.mode === 'windowed'}
			class="mode-toggle"
			onclick={() => store.toggleWorkspaceMode()}
			title="Toggle tiling / windowed mode"
		>
			<span class="bracket">[</span>
			{store.mode === 'tiling' ? 'TILING' : 'WINDOWED'}
			<span class="bracket">]</span>
		</button>

		<button
			class="icon-button"
			onclick={() => void toggleChangelog()}
			title="Changelog"
			aria-label="Changelog"
			aria-expanded={changelogOpen}
		>
			<Icon name="history" size={14} />
			{#if changelogUnread}<span class="notify-dot changelog-dot"></span>{/if}
		</button>

		<button
			class="icon-button"
			onclick={toggleNotifications}
			title="Notifications"
			aria-expanded={notificationsOpen}
		>
			<Icon name="bell" size={14} />
			{#if updateAvailable || catalogUpdate || feedbackAttention > 0}<span class="notify-dot"
				></span>{/if}
		</button>

		<button
			class="clock"
			onclick={toggleClockFormat}
			disabled={clockBusy}
			title={`Switch to ${clockFormat === '12h' ? '24-hour' : '12-hour'} time`}
			aria-label={`Local time ${clock}; switch to ${clockFormat === '12h' ? '24-hour' : '12-hour'} time`}
		>
			{clock}
		</button>
		<span class="clock-utc mono" title="Coordinated Universal Time">{utcClock} UTC</span>

		<button class="user-button" onclick={toggleUser} aria-expanded={userOpen} aria-haspopup="menu">
			<span class="avatar">{session.user.name.slice(0, 1).toUpperCase()}</span>
			<span class="user-name">{session.user.name}</span>
			<Icon name="chevron" size={12} />
		</button>
	</div>
</header>

{#if launcherOpen}
	<button class="menu-backdrop" onclick={closeMenus} aria-label="Close launcher"></button>
	<section class="launcher-panel" aria-label="Application launcher">
		<div class="panel-head mono">
			<span>[ application catalog ]</span>
			<span class="dim">{filteredApps.length} of {visibleApps.length} apps</span>
		</div>
		<div class="catalog-tools">
			<label class="catalog-search">
				<span class="mono">[ find ]</span>
				<input
					bind:this={searchInput}
					bind:value={catalogQuery}
					onkeydown={onSearchKeydown}
					type="search"
					placeholder="search apps, hardware, or category"
					aria-label="Search application catalog"
					spellcheck="false"
				/>
			</label>
			<div class="hardware-filters" role="group" aria-label="Filter apps by hardware">
				{#each hardwareOptions as option (option.id)}
					<button
						class="filter-chip mono"
						class:active={hardwareFilter === option.id}
						aria-pressed={hardwareFilter === option.id}
						onclick={() => (hardwareFilter = option.id)}
					>
						{option.label}
					</button>
				{/each}
				<button
					class="filter-chip mono premium-filter"
					class:active={premiumOnly}
					aria-pressed={premiumOnly}
					onclick={() => (premiumOnly = !premiumOnly)}
				>
					premium
				</button>
			</div>
		</div>
		<div class="catalog-scroll">
			{#each catalogSections as section (section.category)}
				<div class="app-section">
					<div class="app-section-head mono">
						<span>[ {section.label} ]</span>
						<span>{section.description}</span>
						<strong>{section.apps.length}</strong>
					</div>
					{#each section.apps as app (app.id)}
						<button
							class="app-tile"
							onclick={() => openApp(app.id)}
							oncontextmenu={(event) => openAppMenu(event, app)}
						>
							<span class="app-icon" style={`--accent:${app.accent}`}>
								<Icon name={app.icon} size={18} />
								{#if app.premium || app.dev}
									<span class="app-badges">
										{#if app.premium}<span class="premium-badge mono">premium</span>{/if}
										{#if app.dev}<span class="dev-badge mono">dev</span>{/if}
									</span>
								{/if}
							</span>
							<span class="app-meta">
								<strong>{app.shortName}</strong>
								<span class="app-subline">
									<span class="app-desc">
										{app.description ??
											(app.name === app.shortName
												? APP_CATEGORY_META[app.category].description
												: app.name)}
									</span>
									{#each hardwareForCapabilities(app.capabilities) as hardware (hardware.id)}
										<span
											class={`hardware-badge ${hardware.tone} mono`}
											title={hardware.id === 'iqbus'
												? `IQ Bus ${iqBusRoleForCapabilities(app.capabilities) ?? 'app'}`
												: hardware.label}
										>
											{hardware.short}
										</span>
									{/each}
								</span>
							</span>
							<span class="app-open mono">[ open ]</span>
						</button>
					{/each}
				</div>
			{:else}
				<p class="catalog-empty mono">[ no matching apps ]</p>
			{/each}
		</div>
		<div class="panel-foot mono">
			<span>right-click = new window</span>
			<span>drag titlebar to a workspace</span>
			<span>workspace {store.activeWorkspace}</span>
		</div>
	</section>
{/if}

{#if userOpen}
	<button class="menu-backdrop" onclick={closeMenus} aria-label="Close account menu"></button>
	<section class="user-panel" aria-label="Account">
		<div class="user-head">
			<span class="avatar large">{session.user.name.slice(0, 1).toUpperCase()}</span>
			<div>
				<strong>{session.user.name}</strong>
				{#if session.user.email}
					<span class="mono email">{session.user.email}</span>
				{/if}
				<span class="mono">{session.user.role} / {session.mode}</span>
			</div>
		</div>
		<div class="user-row mono">
			<span class="dim">session</span>
			<span class:ok={session.mode === 'account'}>
				{session.mode === 'account' ? 'persistent' : 'ephemeral'}
			</span>
		</div>
		<div class="user-row mono">
			<span class="dim">api</span>
			<span class:ok={apiOnline}>{apiOnline ? 'connected' : 'offline'}</span>
		</div>
		<div class="user-row mono">
			<span class="dim">layout</span>
			<span class:ok={layoutStatus === 'saved'} class:bad={layoutStatus === 'error'}>
				{layoutLabel}
			</span>
		</div>
		{#if session.mode === 'account'}
			<button class="menu-item mono" onclick={openFeedback}>
				<Icon name="mail" size={13} /> feedback / report a bug
			</button>
			<button class="menu-item mono" onclick={() => openApp('event-viewer')}>
				<Icon name="history" size={13} /> event history
			</button>
			<button class="menu-item mono" onclick={() => openCredits()}>
				<Icon name="shield" size={13} /> credits &amp; licenses
			</button>
			{#if trialActive}
				<button class="menu-item mono" onclick={openPremiumTrial}>
					<Icon name="shield" size={13} /> premium trial
					<span class="menu-item-meta mono">ends {new Date(trialEndsAt).toLocaleDateString()}</span>
				</button>
			{/if}
			{#if session.mode === 'account' && !session.emailVerified}
				<button class="menu-item mono" onclick={() => openSettingsSection('account')}>
					<Icon name="mail" size={13} /> verify email
					<span class="menu-item-meta warn mono">not verified</span>
				</button>
			{/if}
			<button
				class="menu-item mono"
				onclick={() => {
					closeMenus();
					onLock();
				}}
			>
				<Icon name="lock" size={13} /> lock desktop
			</button>
		{/if}
		<button
			class="menu-item mono"
			onclick={() => {
				store.resetLayout();
				closeMenus();
			}}
		>
			<Icon name="grid" size={13} /> reset layout
		</button>
		<button class="menu-item danger mono" onclick={onLogout}>
			<Icon name="power" size={13} /> sign out
		</button>
	</section>
{/if}

{#if notificationsOpen}
	<button class="menu-backdrop" onclick={closeMenus} aria-label="Close notifications"></button>
	<section class="notify-panel" aria-label="Notifications">
		<div class="panel-head mono">
			<span>[ notifications ]</span><span>{notificationCount}</span>
		</div>
		{#if session.user.role === 'admin' && feedbackAttention > 0}
			<div class="notify-item">
				<span class="notify-mark pink"></span>
				<div>
					<strong>
						{feedbackAttention} feedback item{feedbackAttention === 1 ? '' : 's'} need attention
					</strong>
					<p>New reports or reporter replies are waiting in the admin inbox.</p>
				</div>
			</div>
			<button class="restart-button mono" onclick={openAdminFeedback}>
				[ open feedback inbox ]
			</button>
		{/if}
		{#if trialUnseen}
			<div class="notify-item">
				<span class="notify-mark violet"></span>
				<div>
					<strong>Your 7-day Premium trial is active</strong>
					<p>See what is unlocked and make the desktop yours.</p>
				</div>
			</div>
			<button class="restart-button mono" onclick={openPremiumTrial}>[ view trial ]</button>
		{/if}
		{#if verificationAttention}
			<div class="notify-item">
				<span class="notify-mark amber"></span>
				<div>
					<strong>Verify your email</strong>
					<p>Add a recovery address before your trial ends.</p>
				</div>
			</div>
			<button class="restart-button mono" onclick={() => openSettingsSection('account')}>
				[ verify email ]
			</button>
		{/if}
		{#if updateAvailable}
			<div class="notify-item">
				<span class="notify-mark pink"></span>
				<div>
					<strong>System update ready</strong>
					<p>Release {releaseVersion} is available. Restart SpectrumDesktop to load it.</p>
				</div>
			</div>
			<button class="restart-button mono" onclick={onRestart}>[ restart now ]</button>
		{:else if catalogUpdate}
			<div class="notify-item">
				<span class="notify-mark ok"></span>
				<div>
					<strong>App update ready</strong>
					<p>
						{catalogUpdate.name}
						{catalogUpdate.version} is live. Restart SpectrumDesktop to refresh the catalog.
					</p>
				</div>
			</div>
			<button class="restart-button mono" onclick={onRestart}>[ restart now ]</button>
		{:else if !(session.user.role === 'admin' && feedbackAttention > 0) && !trialUnseen && !verificationAttention}
			<div class="notify-item">
				<span class="notify-mark ok"></span>
				<div>
					<strong>System up to date</strong>
					<p>No updates are waiting.</p>
				</div>
			</div>
		{/if}
		<div class="panel-foot mono">
			<span>release {releaseVersion}</span><span>{apiOnline ? 'api online' : 'api offline'}</span>
		</div>
	</section>
{/if}

{#if changelogOpen}
	<button class="menu-backdrop" onclick={closeMenus} aria-label="Close changelog"></button>
	<section class="changelog-panel" aria-label="Public changelog">
		<div class="panel-head mono">
			<span>[ changelog ]</span><span>{changelogEntries.length}</span>
		</div>
		<div class="changelog-list">
			{#if changelogLoading && !changelogEntries.length}
				<p class="changelog-empty mono">[ loading ]</p>
			{:else if changelogError && !changelogEntries.length}
				<p class="changelog-empty mono">[ changelog unavailable ]</p>
			{:else if changelogEntries.length}
				{#each changelogEntries as entry (entry.id)}
					<article class="changelog-entry">
						<div class="changelog-meta mono">
							<span>
								{new Date(entry.publishedAt).toLocaleDateString(undefined, {
									month: 'short',
									day: '2-digit',
									year: 'numeric'
								})}
							</span>
							<span class="changelog-kind">{changelogKindLabel(entry.kind)}</span>
							<span>{entry.version}</span>
						</div>
						<strong>{entry.title}</strong>
						<ul>
							{#each entry.bullets as bullet, index (index)}
								<li>{bullet}</li>
							{/each}
						</ul>
					</article>
				{/each}
			{:else}
				<p class="changelog-empty mono">[ no public updates yet ]</p>
			{/if}
		</div>
		<div class="panel-foot mono">
			<span>public updates only</span><span>release {releaseVersion}</span>
		</div>
	</section>
{/if}

{#if feedbackOpen}
	<FeedbackDialog {store} {session} {releaseVersion} onClose={() => (feedbackOpen = false)} />
{/if}

{#if appMenu}
	<AppContextMenu
		app={appMenu.app}
		x={appMenu.x}
		y={appMenu.y}
		onOpen={() => openCurrentMenu(false)}
		onOpenNew={() => openCurrentMenu(true)}
		onCredits={() => openCredits(appMenu?.app.id)}
		onClose={() => (appMenu = null)}
	/>
{/if}

<style>
	.topbar {
		position: relative;
		z-index: 30;
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		height: var(--forge-topbar);
		padding: 0 8px;
		border-bottom: 1px solid var(--forge-border);
		background: var(--forge-header);
		font-size: 11px;
		color: var(--forge-text-dim);
		user-select: none;
	}

	.topbar-left,
	.topbar-right {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}

	.topbar-right {
		justify-content: flex-end;
	}

	.topbar-center {
		display: flex;
		justify-content: center;
		min-width: 0;
		padding: 0 12px;
	}

	.active-app {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		max-width: 360px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--forge-text);
	}

	.forge-button,
	.workspace,
	.mode-toggle,
	.icon-button,
	.user-button,
	.menu-item {
		border: 1px solid transparent;
		background: transparent;
		color: inherit;
		font-family: var(--forge-font-mono);
	}

	.forge-button {
		display: flex;
		align-items: center;
		gap: 7px;
		height: 24px;
		padding: 0 6px;
		color: var(--forge-white);
	}

	.forge-button:hover {
		border-color: var(--forge-border);
		background: var(--forge-pane);
	}

	.forge-icon {
		display: grid;
		place-items: center;
		width: 19px;
		height: 19px;
		border: 1px solid rgba(34, 211, 238, 0.35);
		color: var(--forge-cyan);
	}

	.forge-name {
		font-weight: 700;
		letter-spacing: 0.12em;
		font-size: 10px;
	}

	.workspaces {
		display: flex;
		align-items: center;
		gap: 2px;
		margin-left: 6px;
	}

	.workspace {
		position: relative;
		width: 23px;
		height: 23px;
		padding: 0;
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.workspace:hover {
		color: var(--forge-white);
		background: var(--forge-pane);
	}

	.workspace.active {
		background: var(--forge-cyan);
		color: #041014;
		font-weight: 700;
	}

	.window-dot {
		position: absolute;
		left: 50%;
		bottom: 1px;
		width: 3px;
		height: 3px;
		transform: translateX(-50%);
		background: var(--forge-cyan);
		border-radius: 50%;
	}

	.workspace.active .window-dot {
		background: #041014;
	}

	.mode-toggle {
		height: 22px;
		padding: 0 8px;
		color: var(--forge-cyan);
		font-size: 10px;
		letter-spacing: 0.08em;
	}

	.mode-toggle:hover {
		background: rgba(34, 211, 238, 0.1);
		border-color: rgba(34, 211, 238, 0.35);
	}

	.mode-toggle.windowed {
		color: var(--forge-green);
	}

	.mode-toggle.windowed:hover {
		background: rgba(52, 211, 153, 0.1);
		border-color: rgba(52, 211, 153, 0.35);
	}

	.bracket {
		opacity: 0.55;
	}

	.icon-button {
		position: relative;
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		color: var(--forge-text-dim);
	}

	.icon-button:hover {
		color: var(--forge-white);
		background: var(--forge-pane);
	}

	.notify-dot {
		position: absolute;
		top: 4px;
		right: 4px;
		width: 4px;
		height: 4px;
		background: var(--forge-pink);
		border-radius: 50%;
	}

	.clock {
		min-width: 38px;
		padding: 0;
		border: 0;
		background: none;
		text-align: center;
		color: var(--forge-text);
		font-size: 10px;
		cursor: pointer;
	}

	.clock:hover:not(:disabled) {
		color: var(--forge-white);
	}

	.clock:disabled {
		cursor: wait;
		opacity: 0.7;
	}

	.clock-utc {
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.04em;
		opacity: 0.8;
		white-space: nowrap;
	}

	.user-button {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 24px;
		padding: 0 5px;
		color: var(--forge-text);
	}

	.user-button:hover {
		border-color: var(--forge-border);
		background: var(--forge-pane);
	}

	.avatar {
		display: grid;
		place-items: center;
		width: 18px;
		height: 18px;
		background: rgba(236, 72, 153, 0.16);
		border: 1px solid rgba(236, 72, 153, 0.4);
		color: var(--forge-pink);
		font-size: 10px;
		font-weight: 700;
	}

	.avatar.large {
		width: 34px;
		height: 34px;
		font-size: 16px;
	}

	.user-name {
		max-width: 72px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.menu-backdrop {
		position: fixed;
		inset: var(--forge-topbar) 0 0;
		z-index: 38;
		border: 0;
		background: rgba(0, 0, 0, 0.18);
		cursor: default;
	}

	.launcher-panel,
	.user-panel,
	.notify-panel,
	.changelog-panel {
		position: fixed;
		top: calc(var(--forge-topbar) + 6px);
		z-index: 40;
		border: 1px solid var(--forge-border);
		background: rgba(16, 19, 24, 0.98);
		box-shadow: var(--forge-shadow);
	}

	.launcher-panel {
		left: 8px;
		display: flex;
		flex-direction: column;
		width: min(500px, calc(100vw - 16px));
		max-height: min(560px, calc(100vh - var(--forge-topbar) - 20px));
	}

	.user-panel {
		right: 8px;
		width: 260px;
	}

	.notify-panel {
		right: 132px;
		width: min(340px, calc(100vw - 16px));
	}

	.changelog-panel {
		right: 164px;
		display: flex;
		flex-direction: column;
		width: min(390px, calc(100vw - 16px));
		max-height: min(560px, calc(100vh - var(--forge-topbar) - 20px));
	}

	.changelog-dot {
		background: var(--forge-cyan);
	}

	.changelog-list {
		overflow: auto;
	}

	.changelog-entry {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 11px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.changelog-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 7px;
		color: var(--forge-text-dim);
		font-size: 8px;
	}

	.changelog-kind {
		padding: 1px 4px;
		border: 1px solid rgba(34, 211, 238, 0.35);
		color: var(--forge-cyan);
		text-transform: uppercase;
	}

	.changelog-entry strong {
		color: var(--forge-white);
		font-size: 11px;
		font-weight: 500;
	}

	.changelog-entry ul {
		margin: 0;
		padding-left: 15px;
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 9px;
		line-height: 1.55;
	}

	.changelog-empty {
		padding: 18px 12px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.panel-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 28px;
		padding: 0 10px;
		border-bottom: 1px solid var(--forge-border);
		background: var(--forge-header);
		font-size: 10px;
		color: var(--forge-text-dim);
	}

	.catalog-tools {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 7px;
		border-bottom: 1px solid var(--forge-border-soft);
		background: rgba(10, 12, 15, 0.45);
	}

	.catalog-search {
		display: flex;
		align-items: center;
		gap: 7px;
	}

	.catalog-search > span {
		color: var(--forge-text-dim);
		font-size: 9px;
		white-space: nowrap;
	}

	.catalog-search input {
		flex: 1;
		min-width: 0;
		height: 28px;
		padding: 0 8px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 9px;
		outline: none;
	}

	.catalog-search input:focus {
		border-color: var(--forge-cyan);
	}

	.catalog-search input::placeholder {
		color: var(--forge-text-dim);
	}

	.hardware-filters {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.filter-chip {
		padding: 3px 6px;
		border: 1px solid var(--forge-border);
		background: transparent;
		color: var(--forge-text-dim);
		font-size: 8px;
	}

	.filter-chip:hover {
		border-color: var(--forge-text-dim);
		color: var(--forge-white);
	}

	.filter-chip.active {
		border-color: rgba(34, 211, 238, 0.55);
		background: rgba(34, 211, 238, 0.09);
		color: var(--forge-cyan);
	}

	.catalog-scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 4px 6px 6px;
	}

	.app-section + .app-section {
		margin-top: 5px;
		border-top: 1px solid var(--forge-border-soft);
	}

	.app-section-head {
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 5px 3px 4px;
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.app-section-head > span:first-child {
		color: var(--forge-cyan);
	}

	.app-section-head > span:nth-child(2) {
		overflow: hidden;
		flex: 1;
		color: var(--forge-text-dim);
		font-size: 7px;
		letter-spacing: 0;
		text-overflow: ellipsis;
		text-transform: none;
		white-space: nowrap;
	}

	.app-section-head strong {
		color: var(--forge-text-dim);
		font-weight: 500;
	}

	.catalog-empty {
		padding: 18px 8px;
		color: var(--forge-text-dim);
		font-size: 9px;
		text-align: center;
	}

	.app-tile {
		display: grid;
		grid-template-columns: 34px 1fr auto;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 9px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--forge-text);
		text-align: left;
	}

	.app-tile:hover {
		border-color: var(--forge-border);
		background: var(--forge-pane-raised);
	}

	.app-icon {
		position: relative;
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--accent, var(--forge-pink));
	}

	.app-badges {
		position: absolute;
		top: -6px;
		left: -8px;
		z-index: 1;
		display: flex;
		gap: 2px;
	}

	.premium-badge,
	.dev-badge {
		padding: 1px 4px;
		font-size: 6px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		white-space: nowrap;
	}

	.premium-badge {
		border: 1px solid rgba(129, 140, 248, 0.75);
		background: #3f3c99;
		color: #eef2ff;
	}

	.dev-badge {
		border: 1px solid rgba(251, 191, 36, 0.75);
		background: #713f12;
		color: #fef3c7;
	}

	.app-meta {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.app-meta strong {
		font-size: 12px;
		color: var(--forge-white);
		font-weight: 500;
	}

	.app-subline {
		display: flex;
		align-items: center;
		gap: 4px;
		min-width: 0;
	}

	.app-desc {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--forge-font-mono);
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.hardware-badge {
		flex: 0 0 auto;
		padding: 1px 4px;
		border: 1px solid var(--forge-border);
		font-size: 7px;
		letter-spacing: 0.04em;
	}

	.hardware-badge.cyan {
		border-color: rgba(34, 211, 238, 0.35);
		color: var(--forge-cyan);
	}

	.hardware-badge.violet {
		border-color: rgba(129, 140, 248, 0.45);
		color: #a5b4fc;
	}

	.hardware-badge.amber {
		border-color: rgba(251, 191, 36, 0.35);
		color: var(--forge-amber);
	}

	.hardware-badge.green {
		border-color: rgba(52, 211, 153, 0.35);
		color: var(--forge-green);
	}

	.hardware-badge.slate {
		color: var(--forge-text-dim);
	}

	.app-open {
		font-size: 9px;
		color: var(--forge-pink);
		opacity: 0;
	}

	.app-tile:hover .app-open {
		opacity: 1;
	}

	.panel-foot {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding: 7px 10px;
		border-top: 1px solid var(--forge-border);
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.user-head {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 12px;
		border-bottom: 1px solid var(--forge-border);
	}

	.user-head div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.user-head strong {
		color: var(--forge-white);
		font-size: 13px;
		font-weight: 500;
	}

	.user-head span {
		font-size: 10px;
		color: var(--forge-text-dim);
	}

	.user-row {
		display: flex;
		justify-content: space-between;
		padding: 6px 12px;
		font-size: 10px;
	}

	.user-row .ok {
		color: var(--forge-green);
	}

	.user-row .bad {
		color: var(--forge-red);
	}

	.menu-item {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 9px 12px;
		border-top: 1px solid var(--forge-border-soft);
		font-size: 11px;
		text-align: left;
	}

	.menu-item:hover {
		background: var(--forge-pane-raised);
		color: var(--forge-white);
	}

	.menu-item.danger:hover {
		color: var(--forge-red);
		background: rgba(239, 68, 68, 0.08);
	}

	.notify-item {
		display: flex;
		gap: 10px;
		padding: 11px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.notify-item div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.notify-item strong {
		color: var(--forge-white);
		font-size: 11px;
		font-weight: 500;
	}

	.notify-item p {
		font-family: var(--forge-font-mono);
		font-size: 9px;
		line-height: 1.5;
		color: var(--forge-text-dim);
	}

	.notify-mark {
		flex: 0 0 auto;
		width: 6px;
		height: 6px;
		margin-top: 4px;
		border-radius: 50%;
	}

	.notify-mark.pink {
		background: var(--forge-pink);
	}

	.notify-mark.ok {
		background: var(--forge-green);
		box-shadow: 0 0 8px rgba(16, 185, 129, 0.4);
	}

	.restart-button {
		width: calc(100% - 24px);
		margin: 10px 12px 12px;
		padding: 8px;
		border: 1px solid rgba(236, 72, 153, 0.4);
		background: rgba(236, 72, 153, 0.08);
		color: var(--forge-pink);
		font-size: 9px;
		letter-spacing: 0.08em;
	}

	@media (max-width: 900px) {
		.topbar {
			grid-template-columns: 1fr auto;
		}

		.topbar-center {
			display: none;
		}

		.workspaces {
			display: none;
		}

		.user-name {
			display: none;
		}

		.notify-panel,
		.changelog-panel {
			right: 8px;
		}
	}
</style>
