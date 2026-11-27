<script lang="ts">
	import { onMount } from 'svelte';
	import {
		cancelCustomerBilling,
		createAdminInvite,
		createSupportPasswordReset,
		getAdminApps,
		getAdminAudit,
		getCatalog,
		getAdminInvites,
		getAdminOverview,
		getAdminUsers,
		getSystemVersion,
		resumeCustomerBilling,
		syncCustomerBilling,
		revokeUserSessions,
		setAppEnabled,
		setUserBillingExempt,
		setUserGrace,
		setUserSuspension,
		setReleaseVersion,
		updateAppRelease,
		updateUserRole,
		type AdminCatalogApp,
		type AdminInvite,
		type AdminOverview,
		type AdminUser,
		type AuditEvent,
		type Session,
		type SystemVersion
	} from '../api';
	import Icon from '../components/Icon.svelte';
	import type { DesktopStore } from '../desktop/desktop.svelte';
	import { APP_LIST } from '../desktop/apps';

	interface Props {
		session: Session;
		store: DesktopStore;
		onOpen: (appId: string) => void;
	}

	let { session, store, onOpen }: Props = $props();
	let overview = $state<AdminOverview | null>(null);
	let users = $state<AdminUser[]>([]);
	let catalogApps = $state<AdminCatalogApp[]>([]);
	let events = $state<AuditEvent[]>([]);
	let invites = $state<AdminInvite[]>([]);
	let inviteUrl = $state('');
	let inviteCopied = $state(false);
	let release = $state<SystemVersion | null>(null);
	let releaseInput = $state('');
	let customerQuery = $state('');
	let customerFilter = $state<'all' | 'active' | 'past_due' | 'inactive'>('all');
	let error = $state('');
	let message = $state('');
	let busy = $state('');
	let loading = $state(true);
	let expandedUser = $state<string | null>(null);
	let supportLink = $state('');
	let supportEmail = $state('');
	let supportCopied = $state(false);

	onMount(() => {
		void load();
	});

	let admins = $derived(users.filter((user) => user.role === 'admin'));
	let customers = $derived(users.filter((user) => user.role === 'member'));
	let filteredCustomers = $derived.by(() => {
		const query = customerQuery.trim().toLowerCase();
		return customers.filter((user) => {
			if (query && !`${user.name} ${user.email}`.toLowerCase().includes(query)) return false;
			if (customerFilter === 'all') return true;
			return customerState(user) === customerFilter;
		});
	});

	function customerState(user: AdminUser): 'active' | 'past_due' | 'inactive' {
		if (user.billingExempt) return 'active';
		if (user.subscriptionStatus === 'active' || user.subscriptionStatus === 'trialing')
			return 'active';
		if (user.subscriptionStatus === 'past_due') return 'past_due';
		return 'inactive';
	}

	function customerLabel(user: AdminUser) {
		return user.billingExempt ? 'complimentary' : customerState(user);
	}

	function customerDate(value?: string) {
		return value ? new Date(value).toLocaleDateString() : 'not synced';
	}

	function customerLastSeen(value?: string) {
		return value ? new Date(value).toLocaleString() : 'never';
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

	async function load() {
		if (session.user.role !== 'admin') return;
		loading = true;
		error = '';
		try {
			[overview, users, invites, catalogApps, events, release] = await Promise.all([
				getAdminOverview(),
				getAdminUsers(),
				getAdminInvites(),
				getAdminApps(),
				getAdminAudit(50),
				getSystemVersion()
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
		<div class="admin-head">
			<div>
				<p class="eyebrow mono">[ admin console ]</p>
				<h2>System control</h2>
			</div>
			<button class="action mono" onclick={() => load()} disabled={loading}>
				{loading ? 'loading...' : '[ refresh ]'}
			</button>
		</div>

		{#if error}<p class="notice error mono">[ error ] {error}</p>{/if}
		{#if message}<p class="notice ok mono">[ ok ] {message}</p>{/if}

		<section class="stats">
			<div class="stat">
				<span class="mono">users</span><strong>{overview?.users ?? '-'}</strong>
			</div>
			<div class="stat">
				<span class="mono">admins</span><strong>{overview?.admins ?? '-'}</strong>
			</div>
			<div class="stat">
				<span class="mono">customers</span><strong>{overview?.customers ?? '-'}</strong>
			</div>
			<div class="stat">
				<span class="mono">active</span><strong>{overview?.activeCustomers ?? '-'}</strong>
			</div>
			<div class="stat">
				<span class="mono">past due</span><strong>{overview?.pastDue ?? '-'}</strong>
			</div>
			<div class="stat">
				<span class="mono">sessions</span><strong>{overview?.sessions ?? '-'}</strong>
			</div>
			<div class="stat">
				<span class="mono">guests</span><strong>{overview?.guests ?? '-'}</strong>
			</div>
			<div class="stat">
				<span class="mono">audit</span><strong>{overview?.auditEvents ?? '-'}</strong>
			</div>
		</section>

		<section class="panel">
			<div class="panel-head mono">
				<span>[ customers ]</span><span>{filteredCustomers.length} / {customers.length}</span>
			</div>
			<div class="customer-controls">
				<input
					class="customer-search mono"
					bind:value={customerQuery}
					placeholder="search name or email"
					spellcheck="false"
				/>
				<select class="customer-filter mono" bind:value={customerFilter}>
					<option value="all">all plans</option>
					<option value="active">active</option>
					<option value="past_due">past due</option>
					<option value="inactive">inactive</option>
				</select>
			</div>
			<div class="customer-list">
				{#each filteredCustomers as user (user.id)}
					<div class="customer-row">
						<span class="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
						<div class="user-meta">
							<strong>{user.name}</strong>
							<span class="mono">{user.email}</span>
						</div>
						<span class="plan-status mono {customerState(user)}">{customerLabel(user)}</span>
						<span class="plan-meta mono">
							{user.cancelAtPeriodEnd ? 'cancels' : 'renews'}
							{customerDate(user.currentPeriodEnd)}
						</span>
						<span class="sessions mono">
							{user.sessionCount} sess · {customerLastSeen(user.lastSeenAt)}
						</span>
						<div class="user-actions">
							{#if user.billingExempt}
								<span class="mono unavailable">billing-free</span>
							{:else if user.stripeLinked}
								<button
									class="action mono"
									disabled={busy === user.id}
									onclick={() => customerAction(user, 'sync')}
								>
									[ sync ]
								</button>
								{#if user.cancelAtPeriodEnd}
									<button
										class="action mono"
										disabled={busy === user.id}
										onclick={() => customerAction(user, 'resume')}
									>
										[ resume ]
									</button>
								{:else if customerState(user) === 'active'}
									<button
										class="action danger mono"
										disabled={busy === user.id}
										onclick={() => customerAction(user, 'cancel')}
									>
										[ cancel ]
									</button>
								{/if}
							{:else}
								<span class="mono unavailable">no stripe</span>
							{/if}
							<button
								class="action danger mono"
								disabled={busy === user.id}
								onclick={() => revoke(user)}
							>
								[ revoke sessions ]
							</button>
							<button
								class="action mono"
								disabled={busy === user.id}
								onclick={() => (expandedUser = expandedUser === user.id ? null : user.id)}
							>
								{expandedUser === user.id ? '[ close ]' : '[ details ]'}
							</button>
						</div>
					</div>
					{#if expandedUser === user.id}
						<div class="customer-detail">
							<div class="detail-state">
								<span class="mono">email {user.emailVerified ? 'verified' : 'unverified'}</span>
								<span class="mono">suspended {user.suspendedAt ? 'yes' : 'no'}</span>
								<span class="mono">
									grace {user.graceUntil ? customerDate(user.graceUntil) : 'none'}
								</span>
							</div>
							{#if user.suspendedReason}
								<p class="mono detail-note">reason: {user.suspendedReason}</p>
							{/if}
							<div class="detail-actions">
								{#if user.suspendedAt}
									<button
										class="action mono"
										disabled={busy === user.id}
										onclick={() => accountAction(user, 'restore')}
									>
										[ restore ]
									</button>
								{:else}
									<button
										class="action danger mono"
										disabled={busy === user.id}
										onclick={() => accountAction(user, 'suspend')}
									>
										[ suspend ]
									</button>
								{/if}
								<button
									class="action mono"
									disabled={busy === user.id}
									onclick={() => accountAction(user, user.billingExempt ? 'uncomp' : 'comp')}
								>
									{user.billingExempt ? '[ remove comp ]' : '[ make comp ]'}
								</button>
								<button
									class="action mono"
									disabled={busy === user.id}
									onclick={() => accountAction(user, 'grace')}
								>
									[ +7d grace ]
								</button>
								{#if user.graceUntil}
									<button
										class="action mono"
										disabled={busy === user.id}
										onclick={() => accountAction(user, 'clear-grace')}
									>
										[ clear grace ]
									</button>
								{/if}
								<button
									class="action mono"
									disabled={busy === user.id}
									onclick={() => accountAction(user, 'reset')}
								>
									[ create reset link ]
								</button>
							</div>
							{#if supportLink && supportEmail === user.email}
								<div class="support-link">
									<span class="mono">reset link for {supportEmail}</span>
									<code>{supportLink}</code>
									<button class="action mono" onclick={copySupportLink}>
										{supportCopied ? '[ copied ]' : '[ copy ]'}
									</button>
								</div>
							{/if}
						</div>
					{/if}
				{:else}
					<p class="empty mono">no matching customers</p>
				{/each}
			</div>
		</section>

		<section class="panel">
			<div class="panel-head mono"><span>[ admins ]</span><span>{admins.length}</span></div>
			<div class="user-list">
				{#each admins as user (user.id)}
					<div class="user-row">
						<span class="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
						<div class="user-meta">
							<strong>{user.name}{user.id === session.user.id ? ' (you)' : ''}</strong>
							<span class="mono">{user.email}</span>
						</div>
						<span class="role privileged mono">admin</span>
						<span class="sessions mono">{user.sessionCount} sess</span>
						<div class="user-actions">
							<button
								class="action mono"
								disabled={busy === user.id || user.id === session.user.id}
								onclick={() => changeRole(user, 'member')}
							>
								[ demote ]
							</button>
							<button
								class="action danger mono"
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

		<section class="panel">
			<div class="panel-head mono">
				<span>[ app catalog ]</span><span>{catalogApps.length}</span>
			</div>
			<div class="catalog-note mono">
				New versions publish as admin-only candidates. The current LIVE release stays public while
				you open and test the candidate, then publish it live.
			</div>
			<div class="app-list">
				{#each catalogApps as app (app.id)}
					<div class="app-row">
						<div class="app-info">
							<strong>{app.name}</strong>
							<span class="mono">{app.id} / {app.enabled ? 'enabled' : 'disabled'}</span>
						</div>
						<button class="action mono" disabled={busy === app.id} onclick={() => toggleApp(app)}>
							{app.enabled ? '[ disable ]' : '[ enable ]'}
						</button>
						<div class="release-list">
							{#each app.releases as release (release.version)}
								<div class="release-row">
									<span class="mono version">{release.version}</span>
									<span
										class:privileged={release.visibility === 'admin'}
										class="mono visibility"
										title={release.visibility === 'admin'
											? 'Admin-only candidate; live users stay on the current LIVE release'
											: `Live for ${release.rolloutPercent}% of eligible users`}
									>
										{releaseLabel(app, release)}
									</span>
									<span class="mono status {release.status}">{release.status}</span>
									<div class="release-actions">
										{#if release.visibility === 'admin'}
											{#if isLatestCandidate(app, release.version) && release.status === 'published'}
												<button
													class="action mono"
													disabled={busy === app.id}
													onclick={() => testCandidate(app)}
												>
													[ open candidate ]
												</button>
											{/if}
											<button
												class="action mono"
												disabled={busy === app.id}
												onclick={() => promoteRelease(app, release.version)}
											>
												[ publish live ]
											</button>
										{:else}
											<button
												class="action mono"
												disabled={busy === app.id}
												onclick={() => restrictRelease(app, release.version)}
											>
												[ withdraw ]
											</button>
										{/if}
										{#if release.status === 'published'}
											<button
												class="action danger mono"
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
												[ disable ]
											</button>
										{:else}
											<button
												class="action mono"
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
												[ enable ]
											</button>
										{/if}
									</div>
								</div>
							{:else}
								<span class="empty mono">no releases</span>
							{/each}
						</div>
					</div>
				{:else}
					<p class="empty mono">no published apps</p>
				{/each}
			</div>
		</section>

		<section class="panel">
			<div class="panel-head mono">
				<span>[ built-in apps ]</span><span>{APP_LIST.length}</span>
			</div>
			<div class="builtin-note mono">
				Built-in apps ship with the shell. Their visibility is controlled in code.
			</div>
			<div class="builtin-list">
				{#each APP_LIST as app (app.id)}
					<div class="builtin-row">
						<div class="app-info">
							<strong>{app.name}</strong>
							<span class="mono">{app.id}</span>
						</div>
						<span
							class:privileged={builtinRestricted(app.id, app.adminOnly)}
							class="mono visibility"
						>
							{builtinVisibility(app.id, app.adminOnly)}
						</span>
					</div>
				{/each}
			</div>
		</section>

		<section class="panel">
			<div class="panel-head mono">
				<span>[ invites ]</span><span>{invites.length}</span>
			</div>
			<div class="invite-body">
				<p class="mono invite-copy">
					Generate a one-time link for a billing-free customer account. The link expires in 7 days
					and can be used once.
				</p>
				<button class="action mono" onclick={generateInvite} disabled={busy === 'invite'}>
					{busy === 'invite' ? '[ generating ]' : '[ generate one-time invite ]'}
				</button>
				{#if inviteUrl}
					<div class="invite-link">
						<code>{inviteUrl}</code>
						<button class="action mono" onclick={copyInvite}>
							{inviteCopied ? '[ copied ]' : '[ copy ]'}
						</button>
					</div>
				{/if}
				<div class="invite-list">
					{#each invites as invite (invite.id)}
						<div class="invite-row mono">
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
						<p class="empty mono">no invites generated</p>
					{/each}
				</div>
			</div>
		</section>

		<div class="two-col">
			<section class="panel">
				<div class="panel-head mono"><span>[ audit log ]</span><span>{events.length}</span></div>
				<div class="audit-list">
					{#each events as event (event.id)}
						<div class="audit-row">
							<span class="mono time">{new Date(event.createdAt).toLocaleString()}</span>
							<span class="mono action-name">{event.action}</span>
							<span class="mono subject">{event.actorEmail} -&gt; {event.subject}</span>
						</div>
					{:else}
						<p class="empty mono">no audit events</p>
					{/each}
				</div>
			</section>

			<section class="panel release-panel">
				<div class="panel-head mono">
					<span>[ release ]</span><span>{release?.version ?? '-'}</span>
				</div>
				<div class="release-body">
					<p class="mono">
						Deploy new assets first, then publish a release notice. Connected clients poll this
						version and show a restart prompt when it changes.
					</p>
					<label class="field">
						<span class="mono">version</span>
						<input bind:value={releaseInput} placeholder="20261126-1" spellcheck="false" />
					</label>
					<button class="action mono" onclick={publishRelease} disabled={busy === 'release'}>
						[ publish update notice ]
					</button>
					{#if release}
						<p class="release-meta mono">updated {new Date(release.updatedAt).toLocaleString()}</p>
					{/if}
				</div>
			</section>
		</div>
	</div>
{/if}

<style>
	.admin {
		height: 100%;
		overflow: auto;
		padding: 16px;
		background: var(--forge-pane);
		container-type: inline-size;
	}

	.admin-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 14px;
	}

	.eyebrow {
		margin-bottom: 5px;
		font-size: 9px;
		letter-spacing: 0.13em;
		text-transform: uppercase;
		color: var(--forge-violet);
	}

	h2 {
		font-size: 22px;
		font-weight: 600;
		color: var(--forge-white);
	}

	.action {
		padding: 6px 8px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-size: 9px;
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

	.notice {
		margin-bottom: 10px;
		padding: 7px 9px;
		border: 1px solid var(--forge-border);
		font-size: 10px;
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
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 7px;
		margin-bottom: 10px;
	}

	.stat {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 10px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
	}

	.stat span {
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.stat strong {
		font-size: 20px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.panel {
		border: 1px solid var(--forge-border);
		background: rgba(10, 12, 15, 0.32);
		margin-bottom: 10px;
	}

	.panel-head {
		display: flex;
		justify-content: space-between;
		padding: 7px 9px;
		border-bottom: 1px solid var(--forge-border-soft);
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.user-list,
	.audit-list,
	.customer-list {
		display: flex;
		flex-direction: column;
	}

	.customer-controls {
		display: grid;
		grid-template-columns: minmax(180px, 1fr) 130px;
		gap: 7px;
		padding: 8px 9px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.customer-search,
	.customer-filter {
		height: 27px;
		padding: 4px 7px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-text);
		font-size: 9px;
	}

	.customer-search:focus,
	.customer-filter:focus {
		outline: none;
		border-color: var(--forge-cyan);
	}

	.customer-detail {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 14px;
		border-top: 1px solid var(--forge-border-soft);
		background: rgba(10, 12, 15, 0.45);
	}

	.detail-state,
	.detail-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 14px;
		align-items: center;
	}

	.detail-state span,
	.detail-note {
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.support-link {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
		padding-top: 8px;
		border-top: 1px solid var(--forge-border-soft);
	}

	.support-link span {
		color: var(--forge-text-dim);
		font-size: 9px;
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

	.customer-row {
		display: grid;
		grid-template-columns: 28px minmax(150px, 1.2fr) 70px 92px minmax(110px, 1fr) auto;
		align-items: center;
		gap: 9px;
		padding: 8px 9px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.customer-row:last-child {
		border-bottom: 0;
	}

	.plan-status {
		padding: 3px 5px;
		border: 1px solid var(--forge-border);
		font-size: 8px;
		text-transform: uppercase;
		text-align: center;
	}

	.plan-status.active {
		border-color: rgba(16, 185, 129, 0.4);
		color: var(--forge-green);
	}

	.plan-status.past_due {
		border-color: rgba(251, 191, 36, 0.4);
		color: var(--forge-amber);
	}

	.plan-status.inactive {
		border-color: rgba(239, 68, 68, 0.4);
		color: var(--forge-red);
	}

	.plan-meta {
		font-size: 8px;
		color: var(--forge-text-dim);
	}

	.unavailable {
		font-size: 8px;
		color: var(--forge-text-dim);
	}

	.user-row {
		display: grid;
		grid-template-columns: 28px minmax(140px, 1fr) 60px 60px auto;
		align-items: center;
		gap: 9px;
		padding: 8px 9px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.user-row:last-child {
		border-bottom: 0;
	}

	.avatar {
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border: 1px solid rgba(139, 92, 246, 0.35);
		background: rgba(139, 92, 246, 0.07);
		color: var(--forge-violet);
		font-size: 12px;
	}

	.user-meta {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.user-meta strong {
		font-size: 11px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.user-meta span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.role,
	.sessions {
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.role.privileged {
		color: var(--forge-violet);
	}

	.user-actions {
		display: flex;
		gap: 4px;
		justify-content: flex-end;
	}

	.catalog-note {
		padding: 9px 14px;
		border-bottom: 1px solid var(--forge-border-soft);
		color: var(--forge-text-dim);
		font-size: 9px;
		line-height: 1.5;
	}

	.app-list {
		display: flex;
		flex-direction: column;
	}

	.app-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 8px 12px;
		padding: 9px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.app-row:last-child {
		border-bottom: 0;
	}

	.app-info {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.app-info strong {
		font-size: 11px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.app-info span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.release-list {
		display: flex;
		flex-direction: column;
		gap: 4px;
		grid-column: 1 / -1;
	}

	.release-row {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		padding: 5px 7px;
		border: 1px solid var(--forge-border-soft);
		background: rgba(22, 25, 31, 0.5);
		font-size: 9px;
	}

	.version {
		flex: 0 0 auto;
		color: var(--forge-white);
		white-space: nowrap;
	}

	.visibility {
		flex: 0 0 auto;
		color: var(--forge-green);
		white-space: nowrap;
	}

	.visibility.privileged {
		color: var(--forge-amber);
	}

	.status {
		flex: 0 0 auto;
		color: var(--forge-green);
		white-space: nowrap;
	}

	.status.disabled {
		color: var(--forge-red);
	}

	.release-actions {
		display: flex;
		gap: 4px;
		margin-left: auto;
	}

	.builtin-note {
		padding: 7px 9px;
		border-bottom: 1px solid var(--forge-border-soft);
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.builtin-list {
		display: flex;
		flex-direction: column;
	}

	.builtin-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 8px 9px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.two-col {
		display: grid;
		grid-template-columns: minmax(0, 1.4fr) minmax(260px, 0.6fr);
		gap: 10px;
	}

	.audit-row {
		display: grid;
		grid-template-columns: 120px 130px minmax(0, 1fr);
		gap: 8px;
		padding: 6px 9px;
		border-bottom: 1px solid var(--forge-border-soft);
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
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--forge-text);
	}

	.empty {
		padding: 12px;
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.release-body {
		display: flex;
		flex-direction: column;
		gap: 9px;
		padding: 10px;
	}

	.release-body p {
		font-size: 9px;
		line-height: 1.6;
		color: var(--forge-text-dim);
	}

	.invite-body {
		display: flex;
		flex-direction: column;
		gap: 9px;
		padding: 10px;
	}

	.invite-copy {
		font-size: 9px;
		line-height: 1.5;
		color: var(--forge-text-dim);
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
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		flex: 1;
		color: var(--forge-cyan);
		font-family: var(--forge-font-mono);
		font-size: 9px;
	}

	.invite-list {
		display: flex;
		flex-direction: column;
		border-top: 1px solid var(--forge-border-soft);
	}

	.invite-row {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--forge-border-soft);
		font-size: 8px;
		color: var(--forge-text-dim);
	}

	.invite-row .used {
		color: var(--forge-green);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.field span {
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.field input {
		padding: 7px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.field input:focus {
		outline: none;
		border-color: var(--forge-violet);
	}

	.release-meta {
		font-size: 8px;
		color: var(--forge-text-dim);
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
		font-size: 11px;
		color: var(--forge-text-dim);
	}

	@container (max-width: 760px) {
		.stats {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.builtin-note {
			padding: 7px 9px;
			border-bottom: 1px solid var(--forge-border-soft);
			color: var(--forge-text-dim);
			font-size: 9px;
		}

		.builtin-list {
			display: flex;
			flex-direction: column;
		}

		.builtin-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: 10px;
			padding: 8px 9px;
			border-bottom: 1px solid var(--forge-border-soft);
		}

		.two-col {
			grid-template-columns: 1fr;
		}

		.user-row {
			grid-template-columns: 28px minmax(0, 1fr) auto;
		}

		.role,
		.sessions {
			display: none;
		}

		.user-actions {
			grid-column: 1 / -1;
			justify-content: flex-start;
		}

		.audit-row {
			grid-template-columns: 110px minmax(0, 1fr);
		}

		.audit-row .subject {
			grid-column: 1 / -1;
		}
	}

	@media (max-width: 760px) {
		.stats {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.builtin-note {
			padding: 7px 9px;
			border-bottom: 1px solid var(--forge-border-soft);
			color: var(--forge-text-dim);
			font-size: 9px;
		}

		.builtin-list {
			display: flex;
			flex-direction: column;
		}

		.builtin-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: 10px;
			padding: 8px 9px;
			border-bottom: 1px solid var(--forge-border-soft);
		}

		.two-col {
			grid-template-columns: 1fr;
		}

		.user-row {
			grid-template-columns: 28px minmax(0, 1fr) auto;
		}

		.role,
		.sessions {
			display: none;
		}

		.user-actions {
			grid-column: 1 / -1;
			justify-content: flex-start;
		}
	}
</style>
