<script lang="ts">
	import { onMount } from 'svelte';
	import {
		cancelCustomerBilling,
		createAdminInvite,
		createSupportPasswordReset,
		getAdminApps,
		getAdminChangelog,
		getAdminConnectReports,
		getAdminFeedback,
		getAdminAudit,
		getCatalog,
		getAdminInvites,
		getAdminActivityOverview,
		getAdminOverview,
		getAdminUsers,
		getSystemVersion,
		resumeCustomerBilling,
		resolveAdminConnectReport,
		syncCustomerBilling,
		revokeUserSessions,
		setAppCategory,
		setAppEnabled,
		setAppPremium,
		setUserBillingExempt,
		setUserGrace,
		setUserSuspension,
		setReleaseVersion,
		updateAdminFeedback,
		updateAppRelease,
		updateUserRole,
		archiveAdminConnectGroup,
		deleteAdminConnectMessage,
		deleteAdminChangelog,
		setAdminChangelogHidden,
		sendAdminFeedbackMessage,
		type AdminCatalogApp,
		type AdminConnectReport,
		type AdminFeedbackReport,
		type ChangelogEntry,
		type FeedbackStatus,
		type AdminInvite,
		type AdminActivityOverview,
		type AdminOverview,
		type AdminUser,
		type AuditEvent,
		type Session,
		type SystemVersion
	} from '../api';
	import Icon from '../components/Icon.svelte';
	import type { DesktopStore } from '../desktop/desktop.svelte';
	import { APP_LIST } from '../desktop/apps';
	import {
		APP_CATEGORY_META,
		APP_CATEGORY_ORDER,
		hardwareForCapabilities,
		iqBusRoleForCapabilities,
		type AppCategory
	} from '../desktop/app-catalog';

	type FeedbackEditorReport = AdminFeedbackReport & {
		internalNote: string;
	};

	interface Props {
		session: Session;
		store: DesktopStore;
		onOpen: (appId: string) => void;
	}

	let { session, store, onOpen }: Props = $props();
	let overview = $state<AdminOverview | null>(null);
	let activityOverview = $state<AdminActivityOverview | null>(null);
	let users = $state<AdminUser[]>([]);
	let catalogApps = $state<AdminCatalogApp[]>([]);
	let connectReports = $state<AdminConnectReport[]>([]);
	let feedbackReports = $state<FeedbackEditorReport[]>([]);
	let feedbackFilter = $state<'all' | FeedbackStatus>('all');
	let feedbackKindFilter = $state<'all' | 'bug' | 'suggestion'>('all');
	let feedbackAwaitingOnly = $state(false);
	let feedbackMessageBusy = $state('');
	let feedbackDrafts = $state<Record<string, string>>({});
	let changelogEntries = $state<ChangelogEntry[]>([]);
	let events = $state<AuditEvent[]>([]);
	let invites = $state<AdminInvite[]>([]);
	let inviteUrl = $state('');
	let inviteCopied = $state(false);
	let release = $state<SystemVersion | null>(null);
	let releaseInput = $state('');
	let customerQuery = $state('');
	let customerFilter = $state<'all' | 'premium' | 'free' | 'past_due'>('all');
	let error = $state('');
	let message = $state('');
	let busy = $state('');
	let loading = $state(true);
	let expandedUser = $state<string | null>(null);
	let supportLink = $state('');
	let supportEmail = $state('');
	let supportCopied = $state(false);
	let section = $state<
		'overview' | 'customers' | 'apps' | 'connect' | 'feedback' | 'changelog' | 'operations'
	>('overview');
	let expandedAppReleases = $state<string | null>(null);
	const feedbackStatusFilters = ['all', 'new', 'triaged', 'planned', 'resolved', 'closed'] as const;
	const adminSections = [
		{ id: 'overview' as const, label: 'overview' },
		{ id: 'customers' as const, label: 'customers' },
		{ id: 'apps' as const, label: 'apps' },
		{ id: 'connect' as const, label: 'connect' },
		{ id: 'feedback' as const, label: 'feedback' },
		{ id: 'changelog' as const, label: 'changelog' },
		{ id: 'operations' as const, label: 'operations' }
	];

	onMount(() => {
		void load();
		const requested = sessionStorage.getItem('forge.admin.section');
		if (requested === 'feedback') {
			section = 'feedback';
			sessionStorage.removeItem('forge.admin.section');
		}
		const onSection = (event: Event) => {
			if ((event as CustomEvent<string>).detail === 'feedback') section = 'feedback';
		};
		window.addEventListener('forge:admin-section', onSection);
		return () => window.removeEventListener('forge:admin-section', onSection);
	});

	let admins = $derived(users.filter((user) => user.role === 'admin'));
	let customers = $derived(users.filter((user) => user.role === 'member'));
	let premiumCustomers = $derived(customers.filter((user) => user.premium).length);
	let freeCustomers = $derived(customers.filter((user) => !user.premium).length);
	let compCustomers = $derived(customers.filter((user) => user.billingExempt).length);
	let recentEvents = $derived(events.slice(0, 10));
	let filteredCustomers = $derived.by(() => {
		const query = customerQuery.trim().toLowerCase();
		return customers.filter((user) => {
			if (query && !`${user.name} ${user.email}`.toLowerCase().includes(query)) return false;
			if (customerFilter === 'all') return true;
			return customerState(user) === customerFilter;
		});
	});

	let filteredFeedback = $derived(
		feedbackReports.filter((report) => {
			if (feedbackAwaitingOnly && !report.awaitingAdmin) return false;
			if (feedbackFilter !== 'all' && report.status !== feedbackFilter) return false;
			if (feedbackKindFilter !== 'all' && report.kind !== feedbackKindFilter) return false;
			return true;
		})
	);
	let feedbackAwaiting = $derived(feedbackReports.filter((report) => report.awaitingAdmin).length);

	function customerState(user: AdminUser): 'premium' | 'free' | 'past_due' {
		if (user.premium) return 'premium';
		if (user.subscriptionStatus === 'past_due') return 'past_due';
		return 'free';
	}

	function customerLabel(user: AdminUser) {
		if (user.billingExempt) return 'premium · comp';
		if (user.patreonActive) return 'premium · patreon';
		if (user.premiumTrialEndsAt && new Date(user.premiumTrialEndsAt).getTime() > Date.now()) {
			return 'premium · trial';
		}
		if (user.graceUntil && new Date(user.graceUntil).getTime() > Date.now()) {
			return 'premium · grace';
		}
		if (user.premium && user.stripeLinked) return 'premium · stripe';
		return customerState(user);
	}

	function customerDate(value?: string) {
		return value ? new Date(value).toLocaleDateString() : 'not synced';
	}

	function customerLastSeen(value?: string) {
		return value
			? new Date(value).toLocaleString(undefined, {
					month: 'short',
					day: 'numeric',
					hour: '2-digit',
					minute: '2-digit'
				})
			: 'never';
	}

	function customerRenewal(user: AdminUser) {
		if (!user.currentPeriodEnd) return 'not synced';
		return `${user.cancelAtPeriodEnd ? 'cancels' : 'renews'} ${customerDate(user.currentPeriodEnd)}`;
	}

	async function customerAction(user: AdminUser, action: 'sync' | 'cancel' | 'resume') {
		if (action === 'cancel' && !window.confirm(`Cancel ${user.email}'s plan at period end?`)) {
			return;
		}
		busy = user.id;
		error = '';
		message = '';
		try {
			if (action === 'sync') {
				await syncCustomerBilling(user.id);
				message = `synced ${user.email} from Stripe`;
			} else if (action === 'cancel') {
				await cancelCustomerBilling(user.id);
				message = `${user.email} will cancel at period end`;
			} else {
				await resumeCustomerBilling(user.id);
				message = `${user.email} will resume automatic renewal`;
			}
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not update customer';
		} finally {
			busy = '';
		}
	}

	async function accountAction(
		user: AdminUser,
		action: 'suspend' | 'restore' | 'comp' | 'uncomp' | 'grace' | 'clear-grace' | 'reset'
	) {
		busy = user.id;
		error = '';
		message = '';
		supportLink = '';
		supportEmail = '';
		try {
			if (action === 'suspend') {
				const reason = window.prompt(`Reason for suspending ${user.email}?`, 'support hold') ?? '';
				await setUserSuspension(user.id, true, reason);
				message = `${user.email} is suspended`;
			} else if (action === 'restore') {
				await setUserSuspension(user.id, false);
				message = `${user.email} is restored`;
			} else if (action === 'comp') {
				await setUserBillingExempt(user.id, true);
				message = `${user.email} now has complimentary access`;
			} else if (action === 'uncomp') {
				await setUserBillingExempt(user.id, false);
				message = `${user.email} no longer has complimentary access`;
			} else if (action === 'grace') {
				await setUserGrace(user.id, 7);
				message = `${user.email} has 7 days of grace access`;
			} else if (action === 'clear-grace') {
				await setUserGrace(user.id, 0);
				message = `${user.email} grace access cleared`;
			} else {
				const result = await createSupportPasswordReset(user.id);
				supportLink = result.url;
				supportEmail = result.email;
				message = `reset link created for ${result.email}`;
			}
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not update account';
		} finally {
			busy = '';
		}
	}

	async function copySupportLink() {
		if (!supportLink) return;
		try {
			await navigator.clipboard.writeText(supportLink);
			supportCopied = true;
			setTimeout(() => (supportCopied = false), 1800);
		} catch {
			error = 'clipboard access was denied';
		}
	}

	async function generateInvite() {
		busy = 'invite';
		error = '';
		message = '';
		inviteUrl = '';
		try {
			const result = await createAdminInvite();
			inviteUrl = result.url;
			message = 'one-time invite created';
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not create invite';
		} finally {
			busy = '';
		}
	}

	async function copyInvite() {
		if (!inviteUrl) return;
		try {
			await navigator.clipboard.writeText(inviteUrl);
			inviteCopied = true;
			setTimeout(() => (inviteCopied = false), 1800);
		} catch {
			error = 'clipboard access was denied';
		}
	}

	function visibleReleases(app: AdminCatalogApp) {
		if (expandedAppReleases === app.id) return app.releases;
		const latest = app.releases[0];
		const live = app.releases.find((release) => release.visibility === 'all');
		return [latest, live].filter(
			(release, index, releases): release is AdminCatalogApp['releases'][number] =>
				!!release && releases.findIndex((item) => item?.version === release.version) === index
		);
	}

	function hiddenReleaseCount(app: AdminCatalogApp) {
		return Math.max(0, app.releases.length - visibleReleases(app).length);
	}

	function isLatestCandidate(app: AdminCatalogApp, version: string) {
		const index = app.releases.findIndex((release) => release.version === version);
		return index === 0;
	}

	function releaseLabel(app: AdminCatalogApp, release: AdminCatalogApp['releases'][number]) {
		if (release.visibility === 'all') return `LIVE / ${release.rolloutPercent}%`;
		return isLatestCandidate(app, release.version) ? 'CANDIDATE' : 'PREVIOUS';
	}

	async function testCandidate(app: AdminCatalogApp) {
		busy = app.id;
		error = '';
		message = '';
		try {
			const apps = await getCatalog();
			store.setCatalogApps(apps);
			onOpen(app.id);
			message = `testing the latest candidate for ${app.name}`;
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not open candidate release';
		} finally {
			busy = '';
		}
	}

	function builtinRelease(appId: string) {
		return catalogApps.find((app) => app.id === appId)?.releases[0] ?? null;
	}

	function builtinVisibility(appId: string, adminOnly?: boolean) {
		const release = builtinRelease(appId);
		if (release) {
			if (release.status === 'disabled') return 'DISABLED';
			return release.visibility === 'admin'
				? 'ADMIN ONLY'
				: `ALL USERS / ${release.rolloutPercent}%`;
		}
		return adminOnly ? 'ADMIN ONLY' : 'ALL USERS';
	}

	function builtinRestricted(appId: string, adminOnly?: boolean) {
		const release = builtinRelease(appId);
		if (release) return release.visibility === 'admin' || release.status === 'disabled';
		return adminOnly === true;
	}

	async function resolveConnectReport(
		report: AdminConnectReport,
		status: 'resolved' | 'dismissed'
	) {
		try {
			await resolveAdminConnectReport(report.id, status);
			message = `connect report ${status}`;
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not resolve report';
		}
	}

	async function removeConnectMessage(report: AdminConnectReport) {
		if (!window.confirm('Remove this Connect message?')) return;
		try {
			await deleteAdminConnectMessage(report.targetId);
			await resolveAdminConnectReport(report.id, 'resolved');
			message = 'connect message removed';
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not remove message';
		}
	}

	async function archiveConnectGroup(report: AdminConnectReport) {
		if (!window.confirm('Archive this Connect group?')) return;
		try {
			await archiveAdminConnectGroup(report.targetId);
			await resolveAdminConnectReport(report.id, 'resolved');
			message = 'connect group archived';
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not archive group';
		}
	}

	async function toggleChangelogEntry(entry: ChangelogEntry) {
		busy = entry.id;
		error = '';
		message = '';
		try {
			await setAdminChangelogHidden(entry.id, !entry.hidden);
			message = entry.hidden ? 'changelog entry restored' : 'changelog entry hidden';
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not update changelog entry';
		} finally {
			busy = '';
		}
	}

	async function deleteChangelogEntry(entry: ChangelogEntry) {
		if (!window.confirm('Delete this changelog entry permanently?')) return;
		busy = entry.id;
		error = '';
		message = '';
		try {
			await deleteAdminChangelog(entry.id);
			message = 'changelog entry deleted';
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not delete changelog entry';
		} finally {
			busy = '';
		}
	}

	function normalizeFeedback(reports: AdminFeedbackReport[]): FeedbackEditorReport[] {
		return reports.map((report) => ({
			...report,
			messages: report.messages ?? [],
			internalNote: report.internalNote ?? ''
		}));
	}

	async function loadFeedback() {
		feedbackReports = normalizeFeedback(await getAdminFeedback());
	}

	async function saveFeedback(report: FeedbackEditorReport) {
		busy = report.id;
		error = '';
		message = '';
		try {
			await updateAdminFeedback(report.id, {
				status: report.status,
				priority: report.priority,
				internalNote: report.internalNote
			});
			message = 'feedback updated';
			await loadFeedback();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not update feedback';
		} finally {
			busy = '';
		}
	}

	async function sendFeedbackMessage(event: SubmitEvent, report: FeedbackEditorReport) {
		event.preventDefault();
		const body = (feedbackDrafts[report.id] ?? '').trim();
		if (!body) return;
		feedbackMessageBusy = report.id;
		error = '';
		message = '';
		try {
			await sendAdminFeedbackMessage(report.id, body);
			feedbackDrafts[report.id] = '';
			message = 'reply sent';
			await loadFeedback();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not send feedback reply';
		} finally {
			feedbackMessageBusy = '';
		}
	}

	async function load() {
		if (session.user.role !== 'admin') return;
		loading = true;
		error = '';
		try {
			[
				overview,
				activityOverview,
				users,
				invites,
				catalogApps,
				events,
				release,
				connectReports,
				changelogEntries,
				feedbackReports
			] = await Promise.all([
				getAdminOverview(),
				getAdminActivityOverview(),
				getAdminUsers(),
				getAdminInvites(),
				getAdminApps(),
				getAdminAudit(50),
				getSystemVersion(),
				getAdminConnectReports(),
				getAdminChangelog(),
				getAdminFeedback().then(normalizeFeedback)
			]);
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not load admin data';
		} finally {
			loading = false;
		}
	}

	async function changeRole(user: AdminUser, role: 'admin' | 'member') {
		busy = user.id;
		error = '';
		message = '';
		try {
			await updateUserRole(user.id, role);
			message = `${user.email} is now ${role}`;
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not update role';
		} finally {
			busy = '';
		}
	}

	async function revoke(user: AdminUser) {
		busy = user.id;
		error = '';
		message = '';
		try {
			const count = await revokeUserSessions(user.id);
			message = `revoked ${count} session(s) for ${user.email}`;
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not revoke sessions';
		} finally {
			busy = '';
		}
	}

	async function promoteRelease(app: AdminCatalogApp, version: string) {
		busy = app.id;
		error = '';
		message = '';
		try {
			await updateAppRelease(app.id, version, {
				visibility: 'all',
				rolloutPercent: 100,
				status: 'published'
			});
			message = `${app.id}@${version} is live for all users`;
			window.dispatchEvent(new CustomEvent('forge:catalog-updated'));
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not promote release';
		} finally {
			busy = '';
		}
	}

	async function restrictRelease(app: AdminCatalogApp, version: string) {
		busy = app.id;
		error = '';
		message = '';
		try {
			await updateAppRelease(app.id, version, {
				visibility: 'admin',
				rolloutPercent: 0,
				status: 'published'
			});
			message = `${app.id}@${version} is withdrawn from users`;
			window.dispatchEvent(new CustomEvent('forge:catalog-updated'));
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not restrict release';
		} finally {
			busy = '';
		}
	}

	async function toggleRelease(
		app: AdminCatalogApp,
		version: string,
		status: 'published' | 'disabled',
		visibility: 'admin' | 'all',
		rolloutPercent: number
	) {
		busy = app.id;
		error = '';
		message = '';
		try {
			await updateAppRelease(app.id, version, { visibility, rolloutPercent, status });
			message = `${app.id}@${version} is ${status}`;
			window.dispatchEvent(new CustomEvent('forge:catalog-updated'));
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not update release';
		} finally {
			busy = '';
		}
	}

	async function changeCategory(app: AdminCatalogApp, category: AppCategory) {
		if (app.category === category) return;
		busy = app.id;
		error = '';
		message = '';
		try {
			await setAppCategory(app.id, category);
			message = `${app.id} moved to ${APP_CATEGORY_META[category].label}`;
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not update app category';
		} finally {
			busy = '';
		}
	}

	async function togglePremium(app: AdminCatalogApp) {
		busy = app.id;
		error = '';
		message = '';
		try {
			await setAppPremium(app.id, !app.premium);
			message = `${app.id} is ${app.premium ? 'now standard' : 'now premium'}`;
			window.dispatchEvent(new CustomEvent('forge:catalog-updated'));
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not update app access';
		} finally {
			busy = '';
		}
	}

	async function toggleApp(app: AdminCatalogApp) {
		busy = app.id;
		error = '';
		message = '';
		try {
			await setAppEnabled(app.id, !app.enabled);
			message = `${app.id} is ${app.enabled ? 'disabled' : 'enabled'}`;
			window.dispatchEvent(new CustomEvent('forge:catalog-updated'));
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not update app';
		} finally {
			busy = '';
		}
	}

	async function publishRelease() {
		busy = 'release';
		error = '';
		message = '';
		try {
			release = await setReleaseVersion(releaseInput.trim());
			releaseInput = '';
			message = `release notice set to ${release.version}; clients will be prompted to restart`;
			window.dispatchEvent(new CustomEvent('forge:release-published'));
			await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not publish release';
		} finally {
			busy = '';
		}
	}
</script>

{#if session.user.role !== 'admin'}
	<div class="no-access">
		<Icon name="shield" size={28} />
		<h2>Admin access required</h2>
		<p>This account is a {session.user.role}.</p>
	</div>
{:else}
	<div class="admin">
		<header class="admin-head">
			<div class="title-block">
				<p class="eyebrow mono">[ admin console ]</p>
				<div class="title-row">
					<h2>System control</h2>
					<span class="release-chip mono">release {release?.version ?? 'loading'}</span>
				</div>
				<p class="admin-sub">Accounts, premium access, app releases, and audit history.</p>
			</div>
			<button class="action" onclick={() => load()} disabled={loading}>
				{loading ? 'loading...' : '[ refresh ]'}
			</button>
		</header>

		<nav class="admin-tabs mono" aria-label="Admin sections">
			{#each adminSections as item (item.id)}
				<button
					class:active={section === item.id}
					onclick={() => (section = item.id)}
					aria-current={section === item.id ? 'page' : undefined}
				>
					{item.label}
					{#if item.id === 'customers'}<span>{customers.length}</span>{/if}
					{#if item.id === 'apps'}<span>{catalogApps.length}</span>{/if}
					{#if item.id === 'connect'}<span>{connectReports.length}</span>{/if}
					{#if item.id === 'feedback'}
						<span>{feedbackAwaiting}</span>
					{/if}
					{#if item.id === 'changelog'}<span>{changelogEntries.length}</span>{/if}
					{#if item.id === 'operations'}<span>{invites.length}</span>{/if}
				</button>
			{/each}
		</nav>

		{#if error}<p class="notice error mono">[ error ] {error}</p>{/if}
		{#if message}<p class="notice ok mono">[ ok ] {message}</p>{/if}

		{#if section === 'overview'}
			<section class="stats" aria-label="System overview">
				<div class="stat"><span>users</span><strong>{overview?.users ?? '-'}</strong></div>
				<div class="stat"><span>customers</span><strong>{customers.length}</strong></div>
				<div class="stat"><span>premium</span><strong>{premiumCustomers}</strong></div>
				<div class="stat"><span>free</span><strong>{freeCustomers}</strong></div>
				<div class="stat">
					<span>online now</span><strong>{activityOverview?.onlineUsers ?? '-'}</strong>
				</div>
				<div class="stat">
					<span>active today</span><strong>{activityOverview?.activeToday ?? '-'}</strong>
				</div>
				<div class="stat"><span>sessions</span><strong>{overview?.sessions ?? '-'}</strong></div>
				<div class="stat"><span>apps</span><strong>{catalogApps.length}</strong></div>
			</section>

			<div class="overview-grid">
				<section class="panel">
					<div class="panel-head mono">
						<span>recent activity</span><span>latest {recentEvents.length}</span>
					</div>
					<div class="audit-list">
						{#each recentEvents as event (event.id)}
							<div class="audit-row">
								<span class="time mono">{new Date(event.createdAt).toLocaleString()}</span>
								<span class="action-name mono">{event.action}</span>
								<span class="subject">{event.actorEmail || 'system'} → {event.subject}</span>
							</div>
						{:else}
							<p class="empty">No audit activity yet.</p>
						{/each}
					</div>
				</section>

				<section class="panel">
					<div class="panel-head mono">
						<span>system state</span><span>{release?.version ?? '-'}</span>
					</div>
					<dl class="fact-list">
						<div>
							<dt>admins</dt>
							<dd>{admins.length}</dd>
						</div>
						<div>
							<dt>active 7d</dt>
							<dd>{activityOverview?.active7d ?? '-'}</dd>
						</div>
						<div>
							<dt>complimentary</dt>
							<dd>{compCustomers}</dd>
						</div>
						<div>
							<dt>past due</dt>
							<dd>{overview?.pastDue ?? '-'}</dd>
						</div>
						<div>
							<dt>audit events</dt>
							<dd>{overview?.auditEvents ?? '-'}</dd>
						</div>
						<div>
							<dt>current release</dt>
							<dd>{release?.version ?? '-'}</dd>
						</div>
					</dl>
					<button class="action" onclick={() => onOpen('taskmanager')}>
						[ open task manager ]
					</button>
				</section>
			</div>
		{:else if section === 'customers'}
			<section class="panel">
				<div class="panel-head mono">
					<span>customers</span><span>{filteredCustomers.length} of {customers.length}</span>
				</div>
				<div class="customer-controls">
					<label class="filter-field">
						<span class="mono">search</span>
						<input
							class="customer-search"
							bind:value={customerQuery}
							placeholder="name or email"
							spellcheck="false"
						/>
					</label>
					<label class="filter-field compact">
						<span class="mono">plan</span>
						<select class="customer-filter" bind:value={customerFilter}>
							<option value="all">all plans</option>
							<option value="premium">premium</option>
							<option value="free">free</option>
							<option value="past_due">past due</option>
						</select>
					</label>
				</div>
				<div class="customer-list">
					{#each filteredCustomers as user (user.id)}
						<div class="customer-row">
							<span class="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
							<div class="customer-identity">
								<div class="customer-name">
									<strong>{user.name}</strong>
									<span class="plan-status {customerState(user)}">{customerLabel(user)}</span>
								</div>
								<span class="email mono">{user.email}</span>
							</div>
							<div class="customer-meta">
								<span>{customerRenewal(user)}</span>
								<span>{user.sessionCount} {user.sessionCount === 1 ? 'session' : 'sessions'}</span>
								<span>last seen {customerLastSeen(user.lastSeenAt)}</span>
							</div>
							<button
								class="action details-button"
								disabled={busy === user.id}
								onclick={() => (expandedUser = expandedUser === user.id ? null : user.id)}
							>
								{expandedUser === user.id ? '[ close ]' : '[ details ]'}
							</button>
						</div>
						{#if expandedUser === user.id}
							<div class="customer-detail">
								<div class="detail-block">
									<p class="detail-title mono">account</p>
									<div class="detail-state">
										<span>email {user.emailVerified ? 'verified' : 'unverified'}</span>
										<span>suspended {user.suspendedAt ? 'yes' : 'no'}</span>
										<span>grace {user.graceUntil ? customerDate(user.graceUntil) : 'none'}</span>
									</div>
									{#if user.suspendedReason}
										<p class="detail-note">reason: {user.suspendedReason}</p>
									{/if}
									<div class="actions-row">
										{#if user.suspendedAt}
											<button
												class="action"
												disabled={busy === user.id}
												onclick={() => accountAction(user, 'restore')}
											>
												[ restore ]
											</button>
										{:else}
											<button
												class="action danger"
												disabled={busy === user.id}
												onclick={() => accountAction(user, 'suspend')}
											>
												[ suspend ]
											</button>
										{/if}
										<button
											class="action"
											disabled={busy === user.id}
											onclick={() => accountAction(user, user.billingExempt ? 'uncomp' : 'comp')}
										>
											{user.billingExempt ? '[ remove comp ]' : '[ make comp ]'}
										</button>
										<button
											class="action"
											disabled={busy === user.id}
											onclick={() => accountAction(user, 'grace')}
										>
											[ +7d grace ]
										</button>
										{#if user.graceUntil}
											<button
												class="action"
												disabled={busy === user.id}
												onclick={() => accountAction(user, 'clear-grace')}
											>
												[ clear grace ]
											</button>
										{/if}
										<button
											class="action"
											disabled={busy === user.id}
											onclick={() => accountAction(user, 'reset')}
										>
											[ create reset link ]
										</button>
										<button
											class="action danger"
											disabled={busy === user.id}
											onclick={() => revoke(user)}
										>
											[ revoke sessions ]
										</button>
									</div>
								</div>

								<div class="detail-block">
									<p class="detail-title mono">billing</p>
									<div class="detail-state">
										<span>{customerRenewal(user)}</span>
										{#if user.billingExempt}<span>complimentary access</span>{/if}
										{#if user.patreonActive}<span>
												Patreon premium
											</span>{:else if user.patreonLinked}<span>Patreon linked</span>{/if}
										{#if user.stripeLinked}<span>stripe linked</span>{:else}<span>
												no stripe account
											</span>{/if}
									</div>
									{#if user.stripeLinked && !user.billingExempt}
										<div class="actions-row">
											<button
												class="action"
												disabled={busy === user.id}
												onclick={() => customerAction(user, 'sync')}
											>
												[ sync ]
											</button>
											{#if user.cancelAtPeriodEnd}
												<button
													class="action"
													disabled={busy === user.id}
													onclick={() => customerAction(user, 'resume')}
												>
													[ resume ]
												</button>
											{:else if customerState(user) === 'premium'}
												<button
													class="action danger"
													disabled={busy === user.id}
													onclick={() => customerAction(user, 'cancel')}
												>
													[ cancel plan ]
												</button>
											{/if}
										</div>
									{/if}
								</div>

								{#if supportLink && supportEmail === user.email}
									<div class="support-link">
										<span class="mono">reset link for {supportEmail}</span>
										<code>{supportLink}</code>
										<button class="action" onclick={copySupportLink}>
											{supportCopied ? '[ copied ]' : '[ copy ]'}
										</button>
									</div>
								{/if}
							</div>
						{/if}
					{:else}
						<p class="empty">No matching customers.</p>
					{/each}
				</div>
			</section>

			<section class="panel">
				<div class="panel-head mono"><span>administrators</span><span>{admins.length}</span></div>
				<div class="admin-list">
					{#each admins as user (user.id)}
						<div class="admin-row">
							<span class="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
							<div class="customer-identity">
								<div class="customer-name">
									<strong>{user.name}{user.id === session.user.id ? ' (you)' : ''}</strong>
									<span class="plan-status premium">admin</span>
								</div>
								<span class="email mono">{user.email}</span>
							</div>
							<span class="admin-meta">
								{user.sessionCount}
								{user.sessionCount === 1 ? 'session' : 'sessions'}
							</span>
							<div class="actions-row">
								<button
									class="action"
									disabled={busy === user.id || user.id === session.user.id}
									onclick={() => changeRole(user, 'member')}
								>
									[ demote ]
								</button>
								<button
									class="action danger"
									disabled={busy === user.id}
									onclick={() => revoke(user)}
								>
									[ revoke sessions ]
								</button>
							</div>
						</div>
					{/each}
				</div>
			</section>
		{:else if section === 'apps'}
			<section class="panel">
				<div class="panel-head mono"><span>app catalog</span><span>{catalogApps.length}</span></div>
				<p class="catalog-note">
					New versions publish as admin-only candidates. LIVE stays public while you test the
					candidate, then publish it live.
				</p>
				<div class="app-list">
					{#each catalogApps as app (app.id)}
						<article class="app-row">
							<div class="app-header">
								<div class="app-info">
									<div class="app-title">
										<strong>{app.name}</strong>
										<span class="status-pill" class:off={!app.enabled}>
											{app.enabled ? 'enabled' : 'disabled'}
										</span>
										<span class="status-pill premium-pill" class:standard={!app.premium}>
											{app.premium ? 'premium' : 'standard'}
										</span>
										<span class="status-pill category-pill">
											{APP_CATEGORY_META[app.category].label}
										</span>
										{#each hardwareForCapabilities(app.capabilities) as hardware (hardware.id)}
											<span
												class={`status-pill hardware-pill ${hardware.tone}`}
												title={hardware.id === 'iqbus'
													? `IQ Bus ${iqBusRoleForCapabilities(app.capabilities) ?? 'app'}`
													: hardware.label}
											>
												{hardware.short}
											</span>
										{/each}
									</div>
									<span class="app-id mono">{app.id}</span>
								</div>
								<div class="app-actions">
									<label class="category-control mono">
										<span>category</span>
										<select
											value={app.category}
											disabled={busy === app.id}
											onchange={(event) =>
												changeCategory(app, event.currentTarget.value as AppCategory)}
										>
											{#each APP_CATEGORY_ORDER as category (category)}
												<option value={category}>{APP_CATEGORY_META[category].label}</option>
											{/each}
										</select>
									</label>
									<button
										class="action"
										disabled={busy === app.id}
										onclick={() => togglePremium(app)}
									>
										{app.premium ? '[ make standard ]' : '[ make premium ]'}
									</button>
									<button
										class="action danger"
										disabled={busy === app.id}
										onclick={() => toggleApp(app)}
									>
										{app.enabled ? '[ disable app ]' : '[ enable app ]'}
									</button>
								</div>
							</div>
							<div class="release-list">
								<div class="release-row release-header mono">
									<span>version</span><span>channel</span><span>status</span><span>actions</span>
								</div>
								{#each visibleReleases(app) as release (release.version)}
									<div class="release-row">
										<span class="version">{release.version}</span>
										<span
											class="visibility"
											class:privileged={release.visibility === 'admin'}
											title={release.visibility === 'admin'
												? 'Admin-only candidate; live users stay on LIVE'
												: `Live for ${release.rolloutPercent}% of eligible users`}
										>
											{releaseLabel(app, release)}
										</span>
										<span class="status {release.status}">{release.status}</span>
										<div class="release-actions">
											{#if release.visibility === 'admin'}
												{#if isLatestCandidate(app, release.version) && release.status === 'published'}
													<button
														class="action"
														disabled={busy === app.id}
														onclick={() => testCandidate(app)}
													>
														[ open candidate ]
													</button>
												{/if}
												<button
													class="action"
													disabled={busy === app.id}
													onclick={() => promoteRelease(app, release.version)}
												>
													[ publish live ]
												</button>
											{:else}
												<button
													class="action"
													disabled={busy === app.id}
													onclick={() => restrictRelease(app, release.version)}
												>
													[ withdraw ]
												</button>
											{/if}
											{#if release.status === 'published'}
												<button
													class="action danger"
													disabled={busy === app.id}
													onclick={() =>
														toggleRelease(
															app,
															release.version,
															'disabled',
															release.visibility,
															release.rolloutPercent
														)}
												>
													[ disable release ]
												</button>
											{:else}
												<button
													class="action"
													disabled={busy === app.id}
													onclick={() =>
														toggleRelease(
															app,
															release.version,
															'published',
															release.visibility,
															release.rolloutPercent
														)}
												>
													[ enable release ]
												</button>
											{/if}
										</div>
									</div>
								{:else}
									<p class="empty">No releases.</p>
								{/each}
								{#if hiddenReleaseCount(app) > 0}
									<button
										class="release-toggle"
										onclick={() =>
											(expandedAppReleases = expandedAppReleases === app.id ? null : app.id)}
									>
										{expandedAppReleases === app.id
											? '[ hide previous releases ]'
											: `[ show ${hiddenReleaseCount(app)} previous ]`}
									</button>
								{/if}
							</div>
						</article>
					{:else}
						<p class="empty">No published apps.</p>
					{/each}
				</div>
			</section>

			<section class="panel">
				<div class="panel-head mono"><span>built-in apps</span><span>{APP_LIST.length}</span></div>
				<p class="catalog-note">
					Built-in apps ship with the shell. Their visibility is controlled in code.
				</p>
				<div class="builtin-list">
					{#each APP_LIST as app (app.id)}
						<div class="builtin-row">
							<div class="app-info">
								<strong>{app.name}</strong>
								<span class="app-id mono">
									{APP_CATEGORY_META[app.category].label}
									{#each hardwareForCapabilities(app.capabilities) as hardware (hardware.id)}
										· {hardware.short}
									{/each}
									· {app.id}
								</span>
							</div>
							<span class="status-pill" class:off={builtinRestricted(app.id, app.adminOnly)}>
								{builtinVisibility(app.id, app.adminOnly)}
							</span>
						</div>
					{/each}
				</div>
			</section>
		{:else if section === 'connect'}
			<section class="panel">
				<div class="panel-head mono">
					<span>connect reports</span><span>{connectReports.length}</span>
				</div>
				<p class="catalog-note">
					Open reports from the Connect community. Removing a message or archiving a group is
					auditable and does not delete the reporter.
				</p>
				<div class="app-list">
					{#each connectReports as report (report.id)}
						<article class="app-row">
							<div class="app-header">
								<div class="app-info">
									<div class="app-title">
										<strong>{report.reason}</strong>
										<span class="status-pill">{report.targetType}</span>
										<span class="status-pill">{report.reporter}</span>
									</div>
									<span class="app-id mono">{report.targetId}</span>
									{#if report.details}<span class="app-summary">{report.details}</span>{/if}
								</div>
								<div class="app-actions">
									{#if report.targetType === 'message'}
										<button class="action danger" onclick={() => removeConnectMessage(report)}>
											[ remove message ]
										</button>
									{/if}
									{#if report.targetType === 'group'}
										<button class="action danger" onclick={() => archiveConnectGroup(report)}>
											[ archive group ]
										</button>
									{/if}
									<button class="action" onclick={() => resolveConnectReport(report, 'resolved')}>
										[ resolve ]
									</button>
									<button class="action" onclick={() => resolveConnectReport(report, 'dismissed')}>
										[ dismiss ]
									</button>
								</div>
							</div>
						</article>
					{:else}
						<p class="empty">No open Connect reports.</p>
					{/each}
				</div>
			</section>
		{:else if section === 'feedback'}
			<section class="panel">
				<div class="panel-head mono">
					<span>feedback inbox</span><span>
						{filteredFeedback.length} of {feedbackReports.length}
					</span>
				</div>
				<p class="catalog-note">
					Bug reports and suggestions from accounts. Replies are visible to the reporter; internal
					notes are not.
				</p>
				<div class="feedback-controls">
					<div class="feedback-filter-row" role="group" aria-label="Filter feedback by status">
						<button
							class="feedback-filter mono"
							class:active={feedbackAwaitingOnly}
							aria-pressed={feedbackAwaitingOnly}
							onclick={() => (feedbackAwaitingOnly = !feedbackAwaitingOnly)}
						>
							needs reply ({feedbackAwaiting})
						</button>
						{#each feedbackStatusFilters as status (status)}
							<button
								class="feedback-filter mono"
								class:active={feedbackFilter === status}
								aria-pressed={feedbackFilter === status}
								onclick={() => (feedbackFilter = status)}
							>
								{status}
							</button>
						{/each}
					</div>
					<label class="feedback-kind-filter mono">
						kind
						<select bind:value={feedbackKindFilter}>
							<option value="all">all</option>
							<option value="bug">bugs</option>
							<option value="suggestion">suggestions</option>
						</select>
					</label>
				</div>
				<div class="app-list">
					{#each filteredFeedback as report (report.id)}
						<article class="app-row feedback-row">
							<div class="app-info">
								<div class="app-title">
									<strong>{report.title}</strong>
									<span class="status-pill">{report.kind}</span>
									<span class={`status-pill feedback-status-${report.status}`}>
										{report.status}
									</span>
									<span class="status-pill">{report.priority}</span>
									{#if report.awaitingAdmin}
										<span class="status-pill feedback-awaiting-pill">needs reply</span>
									{/if}
								</div>
								<span class="app-id mono">
									{new Date(report.createdAt).toLocaleString()} · {report.reporterName}
									({report.reporterEmail})
								</span>
								<span class="app-id mono">
									{report.context.appName || 'desktop shell'}
									{#if report.context.appVersion}· {report.context.appVersion}{/if}
									{#if report.context.workspace}· workspace {report.context.workspace}{/if}
									{#if report.context.releaseVersion}
										· release {report.context.releaseVersion}
									{/if}
								</span>
								<span class="app-id mono feedback-browser" title={report.context.userAgent}>
									{report.context.viewport || 'viewport unknown'} ·
									{report.context.userAgent || 'browser not captured'}
								</span>
								{#if report.context.webusb !== undefined}
									<span class="app-id mono">
										webusb {report.context.webusb ? 'yes' : 'no'} · webserial
										{report.context.webserial ? 'yes' : 'no'} · webgpu
										{report.context.webgpu ? 'yes' : 'no'} · webassembly
										{report.context.webassembly ? 'yes' : 'no'}
									</span>
									<span class="app-id mono">
										sharedarraybuffer {report.context.sharedArrayBuffer ? 'yes' : 'no'} · cross-origin
										isolated {report.context.crossOriginIsolated ? 'yes' : 'no'} · secure context
										{report.context.secureContext ? 'yes' : 'no'}
									</span>
								{/if}
								<p class="feedback-details">{report.details}</p>
								{#if report.messages.length}
									<div class="feedback-thread">
										{#each report.messages as reply (reply.id)}
											<div class={`feedback-message ${reply.authorRole}`}>
												<div class="feedback-message-meta mono">
													<span>{reply.authorRole === 'admin' ? 'admin' : 'reporter'}</span>
													<span>{new Date(reply.createdAt).toLocaleString()}</span>
												</div>
												<p>{reply.body}</p>
											</div>
										{/each}
									</div>
								{/if}
								<div class="feedback-editor">
									<div class="feedback-inline">
										<label class="feedback-field mono">
											status
											<select bind:value={report.status}>
												{#each feedbackStatusFilters.slice(1) as status (status)}
													<option value={status}>{status}</option>
												{/each}
											</select>
										</label>
										<label class="feedback-field mono">
											priority
											<select bind:value={report.priority}>
												<option value="low">low</option>
												<option value="normal">normal</option>
												<option value="high">high</option>
											</select>
										</label>
									</div>
									<label class="feedback-field mono">
										internal note
										<textarea bind:value={report.internalNote} rows="2" maxlength="4000"></textarea>
									</label>
									<div class="feedback-save">
										<button
											class="action"
											disabled={busy === report.id}
											onclick={() => saveFeedback(report)}
										>
											{busy === report.id ? '[ saving ]' : '[ save ]'}
										</button>
									</div>
								</div>
								{#if report.status === 'closed'}
									<p class="feedback-closed-note mono">
										[ closed ] this ticket no longer accepts replies
									</p>
								{:else}
									<form
										class="feedback-reply-form"
										onsubmit={(event) => sendFeedbackMessage(event, report)}
									>
										<textarea
											bind:value={feedbackDrafts[report.id]}
											rows="2"
											maxlength="4000"
											placeholder="Reply to the reporter..."></textarea>
										<button
											class="action"
											type="submit"
											disabled={feedbackMessageBusy === report.id ||
												!(feedbackDrafts[report.id] ?? '').trim()}
										>
											{feedbackMessageBusy === report.id ? '[ sending ]' : '[ send reply ]'}
										</button>
									</form>
								{/if}
							</div>
						</article>
					{:else}
						<p class="empty">No feedback reports match this filter.</p>
					{/each}
				</div>
			</section>
		{:else if section === 'changelog'}
			<section class="panel">
				<div class="panel-head mono">
					<span>public changelog</span><span>{changelogEntries.length}</span>
				</div>
				<p class="catalog-note">
					Entries are generated automatically from public shell releases and app promotions to all
					users. Hide or delete an entry only to correct a bad public event.
				</p>
				<div class="app-list">
					{#each changelogEntries as entry (entry.id)}
						<article class="app-row changelog-row" class:hidden-entry={entry.hidden}>
							<div class="app-header">
								<div class="app-info">
									<div class="app-title">
										<strong>{entry.title}</strong>
										<span class="status-pill">{entry.kind}</span>
										<span class="status-pill">{entry.version}</span>
										{#if entry.hidden}<span class="status-pill off">hidden</span>{/if}
									</div>
									<span class="app-id mono">
										{new Date(entry.publishedAt).toLocaleString()}
										{#if entry.appId}
											· {entry.appId}{/if}
									</span>
									<ul class="changelog-bullets">
										{#each entry.bullets as bullet, index (index)}<li>{bullet}</li>{/each}
									</ul>
								</div>
								<div class="app-actions">
									<button
										class="action"
										disabled={busy === entry.id}
										onclick={() => toggleChangelogEntry(entry)}
									>
										{entry.hidden ? '[ restore ]' : '[ hide ]'}
									</button>
									<button
										class="action danger"
										disabled={busy === entry.id}
										onclick={() => deleteChangelogEntry(entry)}
									>
										[ delete ]
									</button>
								</div>
							</div>
						</article>
					{:else}
						<p class="empty">No changelog entries generated yet.</p>
					{/each}
				</div>
			</section>
		{:else if section === 'operations'}
			<div class="operations-grid">
				<section class="panel release-panel">
					<div class="panel-head mono">
						<span>release notice</span><span>{release?.version ?? '-'}</span>
					</div>
					<div class="release-body">
						<p>
							Deploy new assets first, then publish a release notice. Clients poll this version and
							show a restart prompt when it changes.
						</p>
						<label class="field">
							<span class="mono">version</span>
							<input bind:value={releaseInput} placeholder="20261126-1" spellcheck="false" />
						</label>
						<button
							class="action primary-action"
							onclick={publishRelease}
							disabled={busy === 'release'}
						>
							{busy === 'release' ? '[ publishing ]' : '[ publish update notice ]'}
						</button>
						{#if release}
							<p class="release-meta">updated {new Date(release.updatedAt).toLocaleString()}</p>
						{/if}
					</div>
				</section>

				<section class="panel">
					<div class="panel-head mono"><span>invites</span><span>{invites.length}</span></div>
					<div class="invite-body">
						<p class="invite-copy">
							Generate a one-time link for a billing-free premium account. It expires in seven days
							and can be used once.
						</p>
						<button
							class="action primary-action"
							onclick={generateInvite}
							disabled={busy === 'invite'}
						>
							{busy === 'invite' ? '[ generating ]' : '[ generate one-time invite ]'}
						</button>
						{#if inviteUrl}
							<div class="invite-link">
								<code>{inviteUrl}</code>
								<button class="action" onclick={copyInvite}>
									{inviteCopied ? '[ copied ]' : '[ copy ]'}
								</button>
							</div>
						{/if}
						<div class="invite-list">
							{#each invites as invite (invite.id)}
								<div class="invite-row">
									<span>{new Date(invite.createdAt).toLocaleDateString()}</span>
									<span class:used={!!invite.usedAt}>
										{invite.usedAt
											? `used by ${invite.usedBy || 'account'}`
											: new Date(invite.expiresAt) < new Date()
												? 'expired'
												: 'unused'}
									</span>
								</div>
							{:else}
								<p class="empty">No invites generated.</p>
							{/each}
						</div>
					</div>
				</section>
			</div>

			<section class="panel">
				<div class="panel-head mono"><span>audit log</span><span>{events.length}</span></div>
				<div class="audit-list">
					{#each events as event (event.id)}
						<div class="audit-row">
							<span class="time mono">{new Date(event.createdAt).toLocaleString()}</span>
							<span class="action-name mono">{event.action}</span>
							<span class="subject">{event.actorEmail || 'system'} → {event.subject}</span>
						</div>
					{:else}
						<p class="empty">No audit events.</p>
					{/each}
				</div>
			</section>
		{/if}
	</div>
{/if}

<style>
	.admin {
		height: 100%;
		overflow: auto;
		padding: 20px clamp(16px, 3vw, 30px) 28px;
		background: var(--forge-pane);
		container-type: inline-size;
	}

	.admin-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 16px;
	}

	.eyebrow {
		margin-bottom: 6px;
		color: var(--forge-cyan);
		font-size: 10px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	.title-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 12px;
	}

	h2 {
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: 28px;
		font-weight: 600;
		letter-spacing: -0.03em;
	}

	.admin-sub {
		margin-top: 6px;
		color: var(--forge-text-dim);
		font-size: 12px;
	}

	.release-chip {
		padding: 4px 7px;
		border: 1px solid rgba(34, 211, 238, 0.28);
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.04em;
	}

	.admin-tabs {
		display: flex;
		gap: 2px;
		margin: 0 0 16px;
		border-bottom: 1px solid var(--forge-border);
	}

	.admin-tabs button {
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 9px 11px;
		border: 0;
		border-bottom: 2px solid transparent;
		background: transparent;
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.admin-tabs button:hover {
		color: var(--forge-white);
	}

	.admin-tabs button.active {
		border-bottom-color: var(--forge-cyan);
		color: var(--forge-cyan);
	}

	.admin-tabs button span {
		padding: 1px 4px;
		border: 1px solid var(--forge-border);
		font-size: 8px;
	}

	.action {
		min-height: 30px;
		padding: 6px 9px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-family: var(--forge-font-mono);
		font-size: 10px;
		white-space: nowrap;
	}

	.action:hover:not(:disabled) {
		border-color: var(--forge-cyan);
		color: var(--forge-white);
	}

	.action:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.action.danger {
		color: var(--forge-amber);
	}

	.action.primary-action {
		border-color: rgba(34, 211, 238, 0.5);
		background: rgba(34, 211, 238, 0.08);
	}

	.notice {
		margin-bottom: 12px;
		padding: 9px 11px;
		border: 1px solid var(--forge-border);
		font-size: 11px;
		line-height: 1.5;
	}

	.notice.error {
		border-color: rgba(239, 68, 68, 0.4);
		color: var(--forge-red);
	}

	.notice.ok {
		border-color: rgba(16, 185, 129, 0.35);
		color: var(--forge-green);
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		gap: 8px;
		margin-bottom: 16px;
	}

	.stat {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 12px 13px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
	}

	.stat span {
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 9px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.stat strong {
		color: var(--forge-white);
		font-size: 24px;
		font-weight: 500;
		line-height: 1;
	}

	.panel {
		margin-bottom: 14px;
		border: 1px solid var(--forge-border);
		background: rgba(10, 12, 15, 0.32);
	}

	.panel-head {
		display: flex;
		justify-content: space-between;
		padding: 9px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.overview-grid {
		display: grid;
		grid-template-columns: minmax(0, 1.5fr) minmax(240px, 0.5fr);
		gap: 14px;
	}

	.fact-list {
		display: flex;
		flex-direction: column;
		gap: 0;
		margin: 0;
		padding: 4px 12px 10px;
	}

	.fact-list div {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 8px 0;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.fact-list div:last-child {
		border-bottom: 0;
	}

	.fact-list dt {
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.fact-list dd {
		margin: 0;
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.customer-controls {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		padding: 10px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.filter-field {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 4px;
	}

	.filter-field.compact {
		flex: 0 0 150px;
	}

	.filter-field span {
		color: var(--forge-text-dim);
		font-size: 9px;
		text-transform: uppercase;
	}

	.customer-search,
	.customer-filter {
		height: 34px;
		padding: 6px 9px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-text);
		font-family: var(--forge-font-sans);
		font-size: 12px;
	}

	.customer-search:focus,
	.customer-filter:focus {
		outline: none;
		border-color: var(--forge-cyan);
	}

	.customer-list,
	.admin-list {
		display: flex;
		flex-direction: column;
	}

	.customer-row {
		display: grid;
		grid-template-columns: 32px minmax(180px, 1.1fr) minmax(230px, 1.4fr) auto;
		align-items: center;
		gap: 12px;
		padding: 12px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.customer-row:last-child,
	.admin-row:last-child {
		border-bottom: 0;
	}

	.avatar {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border: 1px solid rgba(34, 211, 238, 0.35);
		background: rgba(34, 211, 238, 0.07);
		color: var(--forge-cyan);
		font-size: 13px;
	}

	.customer-identity {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	.customer-name {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 7px;
	}

	.customer-name strong {
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: 13px;
		font-weight: 600;
	}

	.email {
		overflow: hidden;
		color: var(--forge-text-dim);
		font-size: 10px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.customer-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.plan-status {
		padding: 2px 6px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 8px;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	.plan-status.premium {
		border-color: rgba(129, 140, 248, 0.5);
		color: #c7d2fe;
	}

	.plan-status.free {
		border-color: rgba(148, 163, 184, 0.35);
		color: var(--forge-text-dim);
	}

	.plan-status.past_due {
		border-color: rgba(251, 191, 36, 0.4);
		color: var(--forge-amber);
	}

	.details-button {
		justify-self: end;
	}

	.customer-detail {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px;
		padding: 14px 16px;
		border-bottom: 1px solid var(--forge-border-soft);
		background: rgba(10, 12, 15, 0.5);
	}

	.detail-block {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.detail-title {
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}

	.detail-state {
		display: flex;
		flex-wrap: wrap;
		gap: 5px 14px;
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.detail-note {
		color: var(--forge-amber);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.actions-row {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.support-link {
		grid-column: 1 / -1;
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		padding-top: 10px;
		border-top: 1px solid var(--forge-border-soft);
	}

	.support-link span {
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.support-link code {
		flex: 1;
		min-width: 240px;
		padding: 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-size: 9px;
		overflow-wrap: anywhere;
	}

	.admin-row {
		display: grid;
		grid-template-columns: 32px minmax(180px, 1fr) auto auto;
		align-items: center;
		gap: 12px;
		padding: 12px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.admin-meta {
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.feedback-controls {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 8px;
		padding: 9px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.feedback-filter-row {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.feedback-filter {
		padding: 4px 7px;
		border: 1px solid var(--forge-border);
		background: transparent;
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.feedback-filter:hover,
	.feedback-filter.active {
		border-color: rgba(34, 211, 238, 0.4);
		color: var(--forge-cyan);
	}

	.feedback-kind-filter {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--forge-text-dim);
		font-size: 9px;
		text-transform: uppercase;
	}

	.feedback-kind-filter select,
	.feedback-field select,
	.feedback-field textarea {
		padding: 5px 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.feedback-kind-filter select:focus,
	.feedback-field select:focus,
	.feedback-field textarea:focus {
		outline: none;
		border-color: var(--forge-cyan);
	}

	.feedback-row .app-info {
		gap: 7px;
		width: 100%;
	}

	.feedback-browser {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 100%;
	}

	.feedback-details {
		color: var(--forge-text);
		font-size: 11px;
		line-height: 1.55;
		white-space: pre-wrap;
	}

	.feedback-editor {
		display: flex;
		flex-direction: column;
		gap: 7px;
		margin-top: 4px;
		padding: 9px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-bg);
	}

	.feedback-inline {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.feedback-field {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 4px;
		min-width: 120px;
		color: var(--forge-text-dim);
		font-size: 8px;
		text-transform: uppercase;
	}

	.feedback-field textarea {
		resize: vertical;
		line-height: 1.45;
	}

	.feedback-save {
		display: flex;
		justify-content: flex-end;
	}

	.feedback-awaiting-pill {
		border-color: rgba(129, 140, 248, 0.55);
		color: #c7d2fe;
		background: rgba(129, 140, 248, 0.1);
	}

	.feedback-thread {
		display: flex;
		flex-direction: column;
		gap: 7px;
		margin-top: 4px;
	}

	.feedback-message {
		padding: 8px 9px;
		border-left: 2px solid var(--forge-border);
		background: rgba(255, 255, 255, 0.02);
	}

	.feedback-message.admin {
		border-left-color: var(--forge-cyan);
		background: rgba(34, 211, 238, 0.05);
	}

	.feedback-message.reporter {
		border-left-color: var(--forge-violet);
	}

	.feedback-message-meta {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		color: var(--forge-text-dim);
		font-size: 8px;
		text-transform: uppercase;
	}

	.feedback-message.admin .feedback-message-meta span:first-child {
		color: var(--forge-cyan);
	}

	.feedback-message.reporter .feedback-message-meta span:first-child {
		color: var(--forge-violet);
	}

	.feedback-message p {
		margin-top: 4px;
		color: var(--forge-white);
		font-size: 11px;
		line-height: 1.5;
		white-space: pre-wrap;
	}

	.feedback-reply-form {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 7px;
		margin-top: 4px;
		padding: 9px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-bg);
	}

	.feedback-reply-form textarea {
		width: 100%;
		resize: vertical;
		padding: 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 10px;
		line-height: 1.45;
	}

	.feedback-reply-form textarea:focus {
		outline: none;
		border-color: var(--forge-cyan);
	}

	.feedback-closed-note {
		margin-top: 4px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.feedback-status-new {
		border-color: rgba(251, 191, 36, 0.4);
		color: var(--forge-amber);
	}

	.feedback-status-triaged,
	.feedback-status-planned {
		border-color: rgba(34, 211, 238, 0.35);
		color: var(--forge-cyan);
	}

	.feedback-status-resolved {
		border-color: rgba(52, 211, 153, 0.35);
		color: var(--forge-green);
	}

	.feedback-status-closed {
		border-color: var(--forge-border);
		color: var(--forge-text-dim);
	}

	.catalog-note {
		margin: 0;
		padding: 10px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
		color: var(--forge-text-dim);
		font-size: 11px;
		line-height: 1.55;
	}

	.app-row {
		padding: 14px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.app-row:last-child {
		border-bottom: 0;
	}

	.app-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}

	.app-info {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}

	.app-title {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 7px;
	}

	.app-title strong {
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: 14px;
		font-weight: 600;
	}

	.changelog-bullets {
		margin: 5px 0 0;
		padding-left: 16px;
		color: var(--forge-text-dim);
		font-size: 11px;
		line-height: 1.5;
	}

	.changelog-row.hidden-entry {
		opacity: 0.6;
	}

	.app-summary {
		color: var(--forge-text-dim);
		font-size: 11px;
	}

	.app-id {
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.category-control {
		display: flex;
		align-items: center;
		gap: 5px;
		color: var(--forge-text-dim);
		font-size: 8px;
		text-transform: uppercase;
	}

	.category-control select {
		height: 24px;
		padding: 0 4px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text);
		font-family: var(--forge-font-mono);
		font-size: 8px;
		outline: none;
	}

	.category-control select:focus {
		border-color: var(--forge-cyan);
	}

	.category-pill {
		border-color: rgba(34, 211, 238, 0.3);
		color: var(--forge-cyan);
	}

	.hardware-pill.cyan {
		border-color: rgba(34, 211, 238, 0.35);
		color: var(--forge-cyan);
	}

	.hardware-pill.violet {
		border-color: rgba(129, 140, 248, 0.45);
		color: #a5b4fc;
	}

	.hardware-pill.amber {
		border-color: rgba(251, 191, 36, 0.35);
		color: var(--forge-amber);
	}

	.hardware-pill.green {
		border-color: rgba(52, 211, 153, 0.35);
		color: var(--forge-green);
	}

	.hardware-pill.slate {
		border-color: var(--forge-border);
		color: var(--forge-text-dim);
	}

	.status-pill {
		padding: 2px 6px;
		border: 1px solid rgba(16, 185, 129, 0.35);
		color: var(--forge-green);
		font-family: var(--forge-font-mono);
		font-size: 8px;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.status-pill.off {
		border-color: rgba(239, 68, 68, 0.35);
		color: var(--forge-red);
	}

	.status-pill.premium-pill {
		border-color: rgba(129, 140, 248, 0.5);
		color: #c7d2fe;
	}

	.status-pill.premium-pill.standard {
		border-color: var(--forge-border);
		color: var(--forge-text-dim);
	}

	.app-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		justify-content: flex-end;
	}

	.release-list {
		margin-top: 12px;
		border: 1px solid var(--forge-border-soft);
	}

	.release-row {
		display: grid;
		grid-template-columns: 80px 110px 90px minmax(0, 1fr);
		align-items: center;
		gap: 10px;
		padding: 7px 9px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.release-row:last-child {
		border-bottom: 0;
	}

	.release-header {
		color: var(--forge-text-dim);
		background: rgba(22, 25, 31, 0.45);
		font-size: 8px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.version {
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 11px;
	}

	.visibility,
	.status {
		font-family: var(--forge-font-mono);
		font-size: 9px;
	}

	.visibility {
		color: var(--forge-green);
	}

	.visibility.privileged {
		color: var(--forge-amber);
	}

	.status {
		color: var(--forge-green);
	}

	.status.disabled {
		color: var(--forge-red);
	}

	.release-toggle {
		width: 100%;
		padding: 7px 9px;
		border: 0;
		border-top: 1px solid var(--forge-border-soft);
		background: rgba(22, 25, 31, 0.35);
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 9px;
		text-align: left;
	}

	.release-toggle:hover {
		color: var(--forge-cyan);
	}

	.release-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 5px;
	}

	.builtin-list {
		display: flex;
		flex-direction: column;
	}

	.builtin-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.builtin-row:last-child {
		border-bottom: 0;
	}

	.builtin-row .app-info strong {
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: 12px;
		font-weight: 500;
	}

	.operations-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px;
	}

	.release-body,
	.invite-body {
		display: flex;
		flex-direction: column;
		gap: 11px;
		padding: 13px;
	}

	.release-body p,
	.invite-copy {
		color: var(--forge-text-dim);
		font-size: 11px;
		line-height: 1.6;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.field span {
		color: var(--forge-text-dim);
		font-size: 9px;
		text-transform: uppercase;
	}

	.field input {
		padding: 9px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 12px;
	}

	.field input:focus {
		outline: none;
		border-color: var(--forge-cyan);
	}

	.release-meta {
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 9px;
	}

	.invite-link {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 7px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-bg);
	}

	.invite-link code {
		flex: 1;
		overflow: hidden;
		color: var(--forge-cyan);
		font-family: var(--forge-font-mono);
		font-size: 10px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.invite-list {
		border-top: 1px solid var(--forge-border-soft);
	}

	.invite-row {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding: 7px 0;
		border-bottom: 1px solid var(--forge-border-soft);
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.invite-row .used {
		color: var(--forge-green);
	}

	.audit-row {
		display: grid;
		grid-template-columns: 155px 220px minmax(0, 1fr);
		gap: 10px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
		font-size: 10px;
	}

	.audit-row:last-child {
		border-bottom: 0;
	}

	.time,
	.action-name {
		font-family: var(--forge-font-mono);
		font-size: 9px;
	}

	.time {
		color: var(--forge-text-dim);
	}

	.action-name {
		color: var(--forge-cyan);
	}

	.subject {
		overflow: hidden;
		color: var(--forge-text);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.empty {
		margin: 0;
		padding: 14px 12px;
		color: var(--forge-text-dim);
		font-size: 11px;
	}

	.no-access {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 10px;
		height: 100%;
		color: var(--forge-violet);
	}

	.no-access h2 {
		font-size: 18px;
	}

	.no-access p {
		color: var(--forge-text-dim);
		font-size: 12px;
	}

	@container (max-width: 900px) {
		.stats {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}

		.overview-grid,
		.operations-grid {
			grid-template-columns: 1fr;
		}

		.customer-row {
			grid-template-columns: 32px minmax(0, 1fr) auto;
		}

		.customer-meta {
			grid-column: 2 / -1;
		}

		.customer-detail {
			grid-template-columns: 1fr;
		}

		.app-header {
			flex-direction: column;
		}

		.app-actions {
			justify-content: flex-start;
		}
	}

	@container (max-width: 640px) {
		.stats {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.admin-head {
			flex-direction: column;
		}

		.admin-tabs {
			overflow-x: auto;
		}

		.admin-tabs button {
			flex: 0 0 auto;
		}

		.customer-row,
		.admin-row {
			grid-template-columns: 32px minmax(0, 1fr);
		}

		.customer-meta,
		.admin-meta,
		.details-button,
		.admin-row .actions-row {
			grid-column: 2;
		}

		.customer-detail {
			padding: 12px;
		}

		.release-row {
			grid-template-columns: 1fr 1fr;
		}

		.release-row.release-header {
			display: none;
		}

		.release-actions {
			grid-column: 1 / -1;
			justify-content: flex-start;
		}

		.audit-row {
			grid-template-columns: 1fr;
			gap: 3px;
		}

		.audit-row .subject {
			white-space: normal;
		}
	}
</style>
