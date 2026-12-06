import type { DesktopLayoutPayload } from './desktop/window-types';

export type SessionMode = 'account' | 'guest';
export type AuthMode = 'login' | 'signup';

export interface SessionUser {
	id?: string;
	name: string;
	role: string;
	email?: string;
}

export interface Session {
	user: SessionUser;
	mode: SessionMode;
	subscriptionStatus: string;
	premium: boolean;
	desktopMode: 'tiling' | 'windowed';
	desktopGap: number;
	accent: string;
	uiScale: number;
	clockFormat: '12h' | '24h';
	onboardingCompleted: boolean;
	billingExempt: boolean;
	emailVerified: boolean;
	premiumTrialEndsAt?: string;
	premiumTrialNoticeSeen: boolean;
	expiresAt: string;
	serverNow: string;
}

export interface Health {
	status: string;
	service: string;
	version: string;
	uptime: string;
}

export interface AuthInput {
	mode: AuthMode;
	email: string;
	password: string;
	name?: string;
	inviteToken?: string;
}

export interface CheckoutStart {
	checkoutUrl: string;
	sessionId?: string;
}

export type AuthResult = Session | CheckoutStart;

async function readJSON<T>(response: Response): Promise<T> {
	const body = (await response.json().catch(() => ({}))) as T & { error?: string };
	if (!response.ok) {
		throw new Error(body.error ?? `request failed with ${response.status}`);
	}
	return body;
}

export async function getHealth(): Promise<Health | null> {
	try {
		const response = await fetch('/api/v1/health', { credentials: 'include' });
		if (!response.ok) return null;
		return await readJSON<Health>(response);
	} catch {
		return null;
	}
}

export async function getSession(): Promise<Session | null> {
	const response = await fetch('/api/v1/session', { credentials: 'include' });
	if (response.status === 401) return null;
	if (!response.ok) throw new Error(`session request failed with ${response.status}`);
	return readJSON<Session>(response);
}

export async function markPremiumTrialNoticeSeen(): Promise<string> {
	const response = await fetch('/api/v1/account/premium-trial/seen', {
		method: 'POST',
		credentials: 'include'
	});
	const body = await readJSON<{ seenAt: string }>(response);
	return body.seenAt;
}

export async function authenticate(input: AuthInput): Promise<AuthResult> {
	const endpoint = input.mode === 'signup' ? '/api/v1/auth/signup' : '/api/v1/auth/login';
	const body =
		input.mode === 'signup'
			? {
					email: input.email,
					password: input.password,
					name: input.name ?? '',
					inviteToken: input.inviteToken
				}
			: { email: input.email, password: input.password };
	const response = await fetch(endpoint, {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	return readJSON<AuthResult>(response);
}

export async function completeBillingCheckout(token: string): Promise<Session> {
	const response = await fetch('/api/v1/billing/complete', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ token })
	});
	return readJSON<Session>(response);
}

export async function logout(): Promise<void> {
	await fetch('/api/v1/logout', { method: 'POST', credentials: 'include' });
}

export interface SystemVersion {
	version: string;
	updatedAt: string;
}

export interface BillingSettings {
	configured: boolean;
	publishableKey: string;
	secretKeySet: boolean;
	webhookSecretSet: boolean;
	priceCents: number;
	currency: string;
	webhookUrl: string;
}

export interface BillingSettingsInput {
	secretKey: string;
	publishableKey: string;
	webhookSecret: string;
}

export async function getAdminBilling(): Promise<BillingSettings> {
	const response = await fetch('/api/v1/admin/billing', { credentials: 'include' });
	return readJSON<BillingSettings>(response);
}

export async function updateAdminBilling(input: BillingSettingsInput): Promise<BillingSettings> {
	const response = await fetch('/api/v1/admin/billing', {
		method: 'PUT',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input)
	});
	return readJSON<BillingSettings>(response);
}

export async function testAdminBilling(): Promise<{ ok: boolean; accountId: string }> {
	const response = await fetch('/api/v1/admin/billing/test', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<{ ok: boolean; accountId: string }>(response);
}

export interface EmailSettings {
	configured: boolean;
	apiKeySet: boolean;
	fromEmail: string;
	fromName: string;
	replyTo: string;
}

export interface EmailSettingsInput {
	apiKey: string;
	fromEmail: string;
	fromName: string;
	replyTo: string;
}

export async function getAdminEmail(): Promise<EmailSettings> {
	const response = await fetch('/api/v1/admin/email', { credentials: 'include' });
	return readJSON<EmailSettings>(response);
}

export async function updateAdminEmail(input: EmailSettingsInput): Promise<EmailSettings> {
	const response = await fetch('/api/v1/admin/email', {
		method: 'PUT',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input)
	});
	return readJSON<EmailSettings>(response);
}

export async function testAdminEmail(to: string): Promise<{ ok: boolean }> {
	const response = await fetch('/api/v1/admin/email/test', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ to })
	});
	return readJSON<{ ok: boolean }>(response);
}

export interface AdminOverview {
	users: number;
	admins: number;
	customers: number;
	activeCustomers: number;
	pastDue: number;
	sessions: number;
	guests: number;
	auditEvents: number;
}

export interface AdminUser {
	id: string;
	email: string;
	name: string;
	role: 'admin' | 'member';
	subscriptionStatus: string;
	currentPeriodEnd?: string;
	cancelAtPeriodEnd: boolean;
	stripeLinked: boolean;
	billingExempt: boolean;
	patreonActive: boolean;
	patreonLinked: boolean;
	premium: boolean;
	emailVerified: boolean;
	suspendedAt?: string;
	suspendedReason?: string;
	graceUntil?: string;
	premiumTrialEndsAt?: string;
	createdAt: string;
	lastSeenAt?: string;
	sessionCount: number;
}

export interface AuditEvent {
	id: number;
	actorEmail: string;
	action: string;
	subject: string;
	createdAt: string;
}

export async function getSystemVersion(): Promise<SystemVersion> {
	const response = await fetch('/api/v1/system/version', { credentials: 'include' });
	return readJSON<SystemVersion>(response);
}

export async function getAdminOverview(): Promise<AdminOverview> {
	const response = await fetch('/api/v1/admin/overview', { credentials: 'include' });
	return readJSON<AdminOverview>(response);
}

export async function getAdminUsers(): Promise<AdminUser[]> {
	const response = await fetch('/api/v1/admin/users', { credentials: 'include' });
	const body = await readJSON<{ users: AdminUser[] }>(response);
	return body.users;
}

export async function updateUserRole(userId: string, role: 'admin' | 'member'): Promise<AdminUser> {
	const response = await fetch(`/api/v1/admin/users/${userId}`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ role })
	});
	const body = await readJSON<{ user: AdminUser }>(response);
	return body.user;
}

export async function setUserSuspension(
	userId: string,
	suspended: boolean,
	reason = ''
): Promise<AdminUser> {
	const response = await fetch(`/api/v1/admin/users/${encodeURIComponent(userId)}/suspension`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ suspended, reason })
	});
	const body = await readJSON<{ user: AdminUser }>(response);
	return body.user;
}

export async function setUserBillingExempt(userId: string, exempt: boolean): Promise<AdminUser> {
	const response = await fetch(`/api/v1/admin/users/${encodeURIComponent(userId)}/billing-exempt`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ exempt })
	});
	const body = await readJSON<{ user: AdminUser }>(response);
	return body.user;
}

export async function setUserGrace(userId: string, days: number): Promise<AdminUser> {
	const response = await fetch(`/api/v1/admin/users/${encodeURIComponent(userId)}/grace`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ days })
	});
	const body = await readJSON<{ user: AdminUser }>(response);
	return body.user;
}

export async function createSupportPasswordReset(
	userId: string
): Promise<{ email: string; url: string }> {
	const response = await fetch(`/api/v1/admin/users/${encodeURIComponent(userId)}/password-reset`, {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<{ email: string; url: string }>(response);
}

export async function revokeUserSessions(userId: string): Promise<number> {
	const response = await fetch(`/api/v1/admin/users/${userId}/sessions/revoke`, {
		method: 'POST',
		credentials: 'include'
	});
	const body = await readJSON<{ revoked: number }>(response);
	return body.revoked;
}

export async function getAdminAudit(limit = 50): Promise<AuditEvent[]> {
	const response = await fetch(`/api/v1/admin/audit?limit=${limit}`, { credentials: 'include' });
	const body = await readJSON<{ events: AuditEvent[] }>(response);
	return body.events;
}

export async function setReleaseVersion(version?: string): Promise<SystemVersion> {
	const response = await fetch('/api/v1/admin/release', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ version: version ?? '' })
	});
	return readJSON<SystemVersion>(response);
}

export interface DesktopPreferences {
	desktopMode: 'tiling' | 'windowed';
	desktopGap: number;
	accent: string;
	uiScale: number;
	clockFormat: '12h' | '24h';
	desktopTheme?: string;
	windowOpacity?: number;
	backgroundUrl?: string;
	onboardingCompleted: boolean;
}

export interface AccountBackground {
	contentHash: string;
	contentType: string;
	bytes: number;
	width: number;
	height: number;
	updatedAt: string;
}

export interface WorkspacePresetSummary {
	id: string;
	name: string;
	updatedAt: string;
}

export interface WorkspacePreset extends WorkspacePresetSummary {
	layout: DesktopLayoutPayload;
	createdAt: string;
}

export async function getAccountPreferences(): Promise<DesktopPreferences> {
	const response = await fetch('/api/v1/account/preferences', { credentials: 'include' });
	return readJSON<DesktopPreferences>(response);
}

export async function saveAccountPreferences(
	preferences: DesktopPreferences
): Promise<DesktopPreferences> {
	const response = await fetch('/api/v1/account/preferences', {
		method: 'PUT',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(preferences)
	});
	return readJSON<DesktopPreferences>(response);
}

export async function uploadAccountBackground(file: File): Promise<{
	background: AccountBackground;
	backgroundUrl: string;
}> {
	const form = new FormData();
	form.append('background', file, file.name || 'background.jpg');
	const response = await fetch('/api/v1/account/background', {
		method: 'POST',
		credentials: 'include',
		body: form
	});
	return readJSON<{ background: AccountBackground; backgroundUrl: string }>(response);
}

export async function deleteAccountBackground(): Promise<void> {
	const response = await fetch('/api/v1/account/background', {
		method: 'DELETE',
		credentials: 'include'
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function getWorkspacePresets(): Promise<WorkspacePresetSummary[]> {
	const response = await fetch('/api/v1/account/workspace-presets', { credentials: 'include' });
	const body = await readJSON<{ presets: WorkspacePresetSummary[] }>(response);
	return body.presets;
}

export async function getWorkspacePreset(id: string): Promise<WorkspacePreset> {
	const response = await fetch(`/api/v1/account/workspace-presets/${encodeURIComponent(id)}`, {
		credentials: 'include'
	});
	const body = await readJSON<{ preset: WorkspacePreset }>(response);
	return body.preset;
}

export async function createWorkspacePreset(
	name: string,
	layout: DesktopLayoutPayload
): Promise<WorkspacePreset> {
	const response = await fetch('/api/v1/account/workspace-presets', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ name, layout })
	});
	const body = await readJSON<{ preset: WorkspacePreset }>(response);
	return body.preset;
}

export async function deleteWorkspacePreset(id: string): Promise<void> {
	const response = await fetch(`/api/v1/account/workspace-presets/${encodeURIComponent(id)}`, {
		method: 'DELETE',
		credentials: 'include'
	});
	await readJSON<{ ok: boolean }>(response);
}

export interface AdminInvite {
	id: string;
	createdBy: string;
	usedBy?: string;
	createdAt: string;
	expiresAt: string;
	usedAt?: string;
}

export interface CreatedInvite {
	invite: AdminInvite;
	token: string;
	url: string;
}

export async function getAdminInvites(): Promise<AdminInvite[]> {
	const response = await fetch('/api/v1/admin/invites', { credentials: 'include' });
	const body = await readJSON<{ invites: AdminInvite[] }>(response);
	return body.invites;
}

export async function createAdminInvite(): Promise<CreatedInvite> {
	const response = await fetch('/api/v1/admin/invites', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<CreatedInvite>(response);
}

export interface AccountBilling {
	planName: string;
	priceCents: number;
	currency: string;
	status: string;
	currentPeriodEnd?: string;
	cancelAtPeriodEnd: boolean;
	canManage: boolean;
	billingExempt: boolean;
	patreonLinked: boolean;
	patreonActive: boolean;
	patreonTierNames: string[];
	premium: boolean;
	premiumTrialEndsAt?: string;
	premiumTrialActive: boolean;
}

export interface BillingPortal {
	url: string;
}

export async function getAccountBilling(): Promise<AccountBilling> {
	const response = await fetch('/api/v1/account/billing', { credentials: 'include' });
	return readJSON<AccountBilling>(response);
}

export async function createBillingPortal(): Promise<BillingPortal> {
	const response = await fetch('/api/v1/account/billing/portal', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<BillingPortal>(response);
}

export async function cancelAccountPlan(): Promise<AccountBilling> {
	const response = await fetch('/api/v1/account/billing/cancel', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<AccountBilling>(response);
}

export async function resumeAccountPlan(): Promise<AccountBilling> {
	const response = await fetch('/api/v1/account/billing/resume', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<AccountBilling>(response);
}

export async function reactivateAccount(): Promise<CheckoutStart> {
	const response = await fetch('/api/v1/account/billing/reactivate', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<CheckoutStart>(response);
}

export interface PatreonTier {
	id: string;
	title: string;
	amountCents: number;
	published: boolean;
}

export interface PatreonCampaign {
	id: string;
	name: string;
	vanity?: string;
	patronCount: number;
}

export interface PatreonStatus {
	configured: boolean;
	linked: boolean;
	active: boolean;
	patreonName?: string;
	patreonEmail?: string;
	patronStatus?: string;
	tierIds: string[];
	tierNames: string[];
	lastVerifiedAt?: string;
}

export interface PatreonAdminSettings {
	configured: boolean;
	clientId: string;
	clientSecretSet: boolean;
	campaignId: string;
	creatorTokenSet: boolean;
	creatorRefreshSet: boolean;
	creatorTokenExpiresAt?: string;
	tiers: PatreonTier[];
	tierIds: string[];
	redirectUri: string;
	webhookUrl: string;
	webhookConfigured: boolean;
	webhookId?: string;
	lastSyncAt?: string;
	lastSyncError?: string;
}

export interface PatreonSettingsInput {
	clientId: string;
	clientSecret: string;
	campaignId: string;
	creatorAccessToken: string;
	creatorRefreshToken: string;
}

export interface PatreonSyncResult {
	linked: number;
	active: number;
}

export function patreonStartUrl(returnTo = '/'): string {
	return `/api/v1/account/patreon/start?return=${encodeURIComponent(returnTo)}`;
}

export async function getPatreonStatus(): Promise<PatreonStatus> {
	const response = await fetch('/api/v1/account/patreon', { credentials: 'include' });
	return readJSON<PatreonStatus>(response);
}

export async function disconnectPatreon(): Promise<void> {
	const response = await fetch('/api/v1/account/patreon/disconnect', {
		method: 'POST',
		credentials: 'include'
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function syncPatreon(): Promise<PatreonStatus> {
	const response = await fetch('/api/v1/account/patreon/sync', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<PatreonStatus>(response);
}

export async function getAdminPatreon(): Promise<PatreonAdminSettings> {
	const response = await fetch('/api/v1/admin/patreon', { credentials: 'include' });
	return readJSON<PatreonAdminSettings>(response);
}

export async function updateAdminPatreon(
	input: PatreonSettingsInput
): Promise<PatreonAdminSettings> {
	const response = await fetch('/api/v1/admin/patreon', {
		method: 'PUT',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input)
	});
	return readJSON<PatreonAdminSettings>(response);
}

export async function findAdminPatreonCampaigns(
	creatorAccessToken: string
): Promise<PatreonCampaign[]> {
	const response = await fetch('/api/v1/admin/patreon/campaigns', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ creatorAccessToken })
	});
	return readJSON<PatreonCampaign[]>(response);
}

export async function refreshAdminPatreonTiers(): Promise<PatreonAdminSettings> {
	const response = await fetch('/api/v1/admin/patreon/tiers/refresh', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<PatreonAdminSettings>(response);
}

export async function saveAdminPatreonTiers(tierIds: string[]): Promise<PatreonAdminSettings> {
	const response = await fetch('/api/v1/admin/patreon/tiers', {
		method: 'PUT',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ tierIds })
	});
	return readJSON<PatreonAdminSettings>(response);
}

export async function ensureAdminPatreonWebhook(): Promise<PatreonAdminSettings> {
	const response = await fetch('/api/v1/admin/patreon/webhook', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<PatreonAdminSettings>(response);
}

export async function syncAdminPatreonMembers(): Promise<PatreonSyncResult> {
	const response = await fetch('/api/v1/admin/patreon/sync', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<PatreonSyncResult>(response);
}

export async function syncCustomerBilling(userId: string): Promise<AccountBilling> {
	const response = await fetch(
		`/api/v1/admin/customers/${encodeURIComponent(userId)}/billing/sync`,
		{
			method: 'POST',
			credentials: 'include'
		}
	);
	return readJSON<AccountBilling>(response);
}

export async function cancelCustomerBilling(userId: string): Promise<AccountBilling> {
	const response = await fetch(
		`/api/v1/admin/customers/${encodeURIComponent(userId)}/billing/cancel`,
		{
			method: 'POST',
			credentials: 'include'
		}
	);
	return readJSON<AccountBilling>(response);
}

export async function resumeCustomerBilling(userId: string): Promise<AccountBilling> {
	const response = await fetch(
		`/api/v1/admin/customers/${encodeURIComponent(userId)}/billing/resume`,
		{
			method: 'POST',
			credentials: 'include'
		}
	);
	return readJSON<AccountBilling>(response);
}

export async function getDesktopLayout(): Promise<DesktopLayoutPayload | null> {
	const response = await fetch('/api/v1/account/desktop', { credentials: 'include' });
	if (response.status === 204) return null;
	return readJSON<DesktopLayoutPayload>(response);
}

export async function saveDesktopLayout(
	layout: DesktopLayoutPayload,
	keepalive = false
): Promise<void> {
	const response = await fetch('/api/v1/account/desktop', {
		method: 'PUT',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(layout),
		keepalive
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function requestPasswordReset(email: string): Promise<void> {
	const response = await fetch('/api/v1/auth/password/forgot', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ email })
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
	const response = await fetch('/api/v1/auth/password/reset', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ token, newPassword })
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function verifyEmail(token: string): Promise<void> {
	const response = await fetch('/api/v1/auth/email/verify', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ token })
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function resendEmailVerification(): Promise<{ alreadyVerified?: boolean }> {
	const response = await fetch('/api/v1/account/email/verification', {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<{ ok: boolean; alreadyVerified?: boolean }>(response);
}

export interface AccountSession {
	id: string;
	userAgent: string;
	createdAt: string;
	lastSeenAt: string;
	expiresAt: string;
	current: boolean;
}

export async function getAccountSessions(): Promise<AccountSession[]> {
	const response = await fetch('/api/v1/account/sessions', { credentials: 'include' });
	const body = await readJSON<{ sessions: AccountSession[] }>(response);
	return body.sessions;
}

export async function revokeAccountSession(id: string): Promise<{ current: boolean }> {
	const response = await fetch(`/api/v1/account/sessions/${encodeURIComponent(id)}`, {
		method: 'DELETE',
		credentials: 'include'
	});
	return readJSON<{ ok: boolean; current: boolean }>(response);
}

export async function revokeOtherAccountSessions(): Promise<number> {
	const response = await fetch('/api/v1/account/sessions/revoke-others', {
		method: 'POST',
		credentials: 'include'
	});
	const body = await readJSON<{ ok: boolean; revoked: number }>(response);
	return body.revoked;
}

export interface AppTrialStatus {
	premium: boolean;
	appPremium: boolean;
	allowed: boolean;
	remainingSeconds: number;
	resetsAt: string;
}

export async function startAppTrial(appId: string): Promise<AppTrialStatus> {
	const response = await fetch(`/api/v1/account/apps/${encodeURIComponent(appId)}/trial/start`, {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<AppTrialStatus>(response);
}

export async function stopAppTrial(appId: string): Promise<AppTrialStatus> {
	const response = await fetch(`/api/v1/account/apps/${encodeURIComponent(appId)}/trial/stop`, {
		method: 'POST',
		credentials: 'include'
	});
	return readJSON<AppTrialStatus>(response);
}

export async function unlockSession(password: string): Promise<void> {
	const response = await fetch('/api/v1/account/unlock', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ password })
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
	const response = await fetch('/api/v1/account/password', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ currentPassword, newPassword })
	});
	await readJSON<{ ok: boolean }>(response);
}

export interface CatalogWindowHints {
	defaultWidth: number;
	defaultHeight: number;
	minWidth: number;
	minHeight: number;
	resizable: boolean;
	preferredMode: 'tile' | 'float';
	singleInstance: boolean;
}

export interface CatalogApp {
	id: string;
	name: string;
	summary: string;
	icon: string;
	accent: string;
	category: import('./desktop/app-catalog').AppCategory;
	version: string;
	entry: string;
	assetBase: string;
	premium: boolean;
	capabilities: string[];
	visibility: 'admin' | 'all';
	rolloutPercent: number;
	window: CatalogWindowHints;
}

export interface AppUsage {
	appId: string;
	launchCount: number;
	lastUsedAt: string;
}

export interface AdminAppRelease {
	version: string;
	visibility: 'admin' | 'all';
	rolloutPercent: number;
	status: 'published' | 'disabled';
	publishedAt: string;
}

export interface AdminCatalogApp {
	id: string;
	name: string;
	summary: string;
	icon: string;
	accent: string;
	enabled: boolean;
	premium: boolean;
	category: import('./desktop/app-catalog').AppCategory;
	capabilities: string[];
	releases: AdminAppRelease[];
}

export async function getCatalog(): Promise<CatalogApp[]> {
	const response = await fetch('/api/v1/catalog', { credentials: 'include' });
	const body = await readJSON<{ apps: CatalogApp[] }>(response);
	return body.apps;
}

export interface AppCredit {
	name: string;
	license?: string;
	url?: string;
}

export interface AppCredits {
	id: string;
	name: string;
	version: string;
	license: string;
	copyright?: string;
	sourceUrl?: string;
	licenseUrl?: string;
	noticeUrl?: string;
	notice?: string;
	credits: AppCredit[];
}

export async function getCredits(): Promise<AppCredits[]> {
	const response = await fetch('/api/v1/credits', { credentials: 'include' });
	const body = await readJSON<{ apps: AppCredits[] }>(response);
	return body.apps;
}

export async function getAppUsage(limit = 10): Promise<AppUsage[]> {
	const response = await fetch(`/api/v1/account/app-usage?limit=${limit}`, {
		credentials: 'include'
	});
	const body = await readJSON<{ apps: AppUsage[] }>(response);
	return body.apps;
}

export async function recordAppUsage(appId: string): Promise<void> {
	const response = await fetch(`/api/v1/account/app-usage/${encodeURIComponent(appId)}`, {
		method: 'POST',
		credentials: 'include'
	});
	await readJSON<{ ok: boolean }>(response);
}

export interface ActivityAppWindow {
	windowId: string;
	appId: string;
	workspace: number;
}

export interface ActivityPresence {
	clientId: string;
	firstSeenAt: string;
	lastHeartbeatAt: string;
	lastActiveAt: string;
	visibility: 'visible' | 'hidden';
	workspace: number;
	activeAppId?: string;
	activeWindowId?: string;
	openAppCount: number;
	online: boolean;
}

export interface ActivityOpenApp {
	windowId: string;
	appId: string;
	workspace: number;
	openedAt: string;
	lastSeenAt: string;
	focusedSeconds: number;
	openSeconds: number;
}

export interface ActivityDaily {
	day: string;
	activeSeconds: number;
	launches: number;
}

export interface ActivityAppDaily {
	day: string;
	appId: string;
	launches: number;
	openSeconds: number;
	focusedSeconds: number;
}

export interface AccountActivity {
	presence: ActivityPresence[];
	apps: ActivityOpenApp[];
	daily: ActivityDaily[];
	appDaily: ActivityAppDaily[];
}

export interface ActivityCount {
	appId: string;
	users: number;
	clients: number;
	seconds?: number;
}

export interface AdminActivityOverview {
	onlineUsers: number;
	onlineClients: number;
	activeToday: number;
	active7d: number;
	returning7d: number;
	appSeconds7d: number;
	averageSessionSec: number;
	currentApps: ActivityCount[];
	topApps: ActivityCount[];
}

export interface AdminActivityUser {
	userId: string;
	name: string;
	email: string;
	online: boolean;
	visibility: 'visible' | 'hidden';
	workspace: number;
	activeAppId?: string;
	activeWindowId?: string;
	clientId?: string;
	sessionId?: string;
	sessionStarted?: string;
	lastHeartbeatAt?: string;
	lastActiveAt?: string;
	apps: ActivityOpenApp[];
}

export interface AdminActivityDetail {
	user: AdminActivityUser;
	apps: ActivityOpenApp[];
	appDaily: ActivityAppDaily[];
	daily: ActivityDaily[];
}

export async function getAccountActivity(): Promise<AccountActivity> {
	const response = await fetch('/api/v1/account/activity', { credentials: 'include' });
	return readJSON<AccountActivity>(response);
}

export async function heartbeatActivity(input: {
	clientId: string;
	visibility: 'visible' | 'hidden';
	workspace: number;
	activeAppId?: string;
	activeWindowId?: string;
	apps: ActivityAppWindow[];
}): Promise<void> {
	const response = await fetch('/api/v1/account/activity/heartbeat', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input)
	});
	await readJSON<{ ok: boolean }>(response);
}

export function beaconActivity(input: {
	clientId: string;
	visibility: 'visible' | 'hidden';
	workspace: number;
	activeAppId?: string;
	activeWindowId?: string;
	apps: ActivityAppWindow[];
}): void {
	const body = JSON.stringify(input);
	navigator.sendBeacon?.(
		'/api/v1/account/activity/heartbeat',
		new Blob([body], { type: 'application/json' })
	);
}

export async function getAdminActivityOverview(): Promise<AdminActivityOverview> {
	const response = await fetch('/api/v1/admin/activity/overview', { credentials: 'include' });
	return readJSON<AdminActivityOverview>(response);
}

export interface ActivityAppAdoption {
	appId: string;
	users: number;
	adoptionPct: number;
	launches: number;
	openSeconds: number;
	avgSessionSec: number;
}

export interface ActivityDeviceApp {
	appId: string;
	users: number;
	sharePct: number;
	index: number;
}

export interface ActivityDeviceCohort {
	device: string;
	users: number;
	topApps: ActivityDeviceApp[];
}

export interface ActivityPlanCohort {
	plan: 'free' | 'premium';
	users: number;
	returningUsers: number;
	returningPct: number;
	avgActiveDays: number;
	activeSeconds: number;
}

export interface AdminActivityAnalytics {
	days: number;
	activeUsers: number;
	apps: ActivityAppAdoption[];
	devices: ActivityDeviceCohort[];
	plans: ActivityPlanCohort[];
}

export async function getAdminActivityAnalytics(days = 30): Promise<AdminActivityAnalytics> {
	const response = await fetch(`/api/v1/admin/activity/analytics?days=${days}`, {
		credentials: 'include'
	});
	return readJSON<AdminActivityAnalytics>(response);
}

export async function getAdminActivityUsers(
	onlineOnly = false,
	limit = 100
): Promise<AdminActivityUser[]> {
	const response = await fetch(
		`/api/v1/admin/activity/users?online=${onlineOnly ? '1' : '0'}&limit=${limit}`,
		{ credentials: 'include' }
	);
	const body = await readJSON<{ users: AdminActivityUser[] }>(response);
	return body.users;
}

export async function getAdminActivityUser(id: string): Promise<AdminActivityDetail> {
	const response = await fetch(`/api/v1/admin/activity/users/${encodeURIComponent(id)}`, {
		credentials: 'include'
	});
	return readJSON<AdminActivityDetail>(response);
}

export async function getAdminApps(): Promise<AdminCatalogApp[]> {
	const response = await fetch('/api/v1/admin/apps', { credentials: 'include' });
	const body = await readJSON<{ apps: AdminCatalogApp[] }>(response);
	return body.apps;
}

export async function setAppPremium(appId: string, premium: boolean): Promise<void> {
	const response = await fetch(`/api/v1/admin/apps/${encodeURIComponent(appId)}/premium`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ premium })
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function setAppCategory(
	appId: string,
	category: import('./desktop/app-catalog').AppCategory
): Promise<void> {
	const response = await fetch(`/api/v1/admin/apps/${encodeURIComponent(appId)}/category`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ category })
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function updateAppRelease(
	appId: string,
	version: string,
	input: { visibility: 'admin' | 'all'; rolloutPercent: number; status: 'published' | 'disabled' }
): Promise<void> {
	const response = await fetch(
		`/api/v1/admin/apps/${encodeURIComponent(appId)}/releases/${encodeURIComponent(version)}`,
		{
			method: 'PATCH',
			credentials: 'include',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(input)
		}
	);
	await readJSON<{ ok: boolean }>(response);
}

export async function setAppEnabled(appId: string, enabled: boolean): Promise<void> {
	const response = await fetch(`/api/v1/admin/apps/${encodeURIComponent(appId)}`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ enabled })
	});
	await readJSON<{ ok: boolean }>(response);
}

export interface AdminConnectReport {
	id: string;
	reporterId: string;
	reporter: string;
	targetType: 'message' | 'group' | 'profile';
	targetId: string;
	reason: string;
	details: string;
	status: 'open' | 'resolved' | 'dismissed';
	createdAt: string;
}

export async function getAdminConnectReports(): Promise<AdminConnectReport[]> {
	const response = await fetch('/api/v1/admin/connect/reports?status=open', {
		credentials: 'include'
	});
	const body = await readJSON<{ reports: AdminConnectReport[] }>(response);
	return body.reports;
}

export async function resolveAdminConnectReport(
	id: string,
	status: 'resolved' | 'dismissed'
): Promise<void> {
	const response = await fetch(`/api/v1/admin/connect/reports/${encodeURIComponent(id)}/resolve`, {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ status })
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function deleteAdminConnectMessage(id: string): Promise<void> {
	const response = await fetch(`/api/v1/admin/connect/messages/${encodeURIComponent(id)}`, {
		method: 'DELETE',
		credentials: 'include'
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function archiveAdminConnectGroup(id: string): Promise<void> {
	const response = await fetch(`/api/v1/admin/connect/groups/${encodeURIComponent(id)}/archive`, {
		method: 'POST',
		credentials: 'include'
	});
	await readJSON<{ ok: boolean }>(response);
}

export type FeedbackKind = 'bug' | 'suggestion';
export type FeedbackStatus = 'new' | 'triaged' | 'planned' | 'resolved' | 'closed';
export type FeedbackPriority = 'low' | 'normal' | 'high';

export interface FeedbackContext {
	appId?: string;
	appName?: string;
	appVersion?: string;
	workspace?: number;
	releaseVersion?: string;
	userAgent?: string;
	viewport?: string;
	webusb?: boolean;
	webserial?: boolean;
	webgpu?: boolean;
	webassembly?: boolean;
	sharedArrayBuffer?: boolean;
	crossOriginIsolated?: boolean;
	secureContext?: boolean;
}

export interface FeedbackMessage {
	id: string;
	reportId: string;
	authorRole: 'reporter' | 'admin';
	body: string;
	createdAt: string;
}

export interface FeedbackReport {
	id: string;
	kind: FeedbackKind;
	title: string;
	details: string;
	status: FeedbackStatus;
	priority: FeedbackPriority;
	context: FeedbackContext;
	adminReply?: string;
	adminReplyAt?: string;
	lastMessageAt?: string;
	lastMessageRole?: 'reporter' | 'admin';
	messages: FeedbackMessage[];
	createdAt: string;
	updatedAt: string;
}

export interface AdminFeedbackReport extends FeedbackReport {
	reporterName: string;
	reporterEmail: string;
	internalNote?: string;
	awaitingAdmin: boolean;
}

export interface FeedbackSummary {
	newCount: number;
	openCount: number;
	awaitingAdmin: number;
	attentionCount: number;
	latestAt?: string;
}

export interface CreateFeedbackInput {
	kind: FeedbackKind;
	title: string;
	details: string;
	context: FeedbackContext;
}

export interface UpdateFeedbackInput {
	status?: FeedbackStatus;
	priority?: FeedbackPriority;
	internalNote?: string;
}

export async function createFeedback(input: CreateFeedbackInput): Promise<FeedbackReport> {
	const response = await fetch('/api/v1/account/feedback', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input)
	});
	const body = await readJSON<{ report: FeedbackReport }>(response);
	return body.report;
}

export async function getMyFeedback(): Promise<FeedbackReport[]> {
	const response = await fetch('/api/v1/account/feedback?limit=20', { credentials: 'include' });
	const body = await readJSON<{ reports: FeedbackReport[] }>(response);
	return body.reports;
}

export async function sendMyFeedbackMessage(
	reportId: string,
	body: string
): Promise<FeedbackMessage> {
	const response = await fetch(
		`/api/v1/account/feedback/${encodeURIComponent(reportId)}/messages`,
		{
			method: 'POST',
			credentials: 'include',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ body })
		}
	);
	const payload = await readJSON<{ message: FeedbackMessage }>(response);
	return payload.message;
}

export async function getAdminFeedback(): Promise<AdminFeedbackReport[]> {
	const response = await fetch('/api/v1/admin/feedback?limit=100', { credentials: 'include' });
	const body = await readJSON<{ reports: AdminFeedbackReport[] }>(response);
	return body.reports;
}

export async function getAdminFeedbackSummary(): Promise<FeedbackSummary> {
	const response = await fetch('/api/v1/admin/feedback/summary', { credentials: 'include' });
	const body = await readJSON<{ summary: FeedbackSummary }>(response);
	return body.summary;
}

export async function updateAdminFeedback(
	id: string,
	input: UpdateFeedbackInput
): Promise<AdminFeedbackReport> {
	const response = await fetch(`/api/v1/admin/feedback/${encodeURIComponent(id)}`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input)
	});
	const body = await readJSON<{ report: AdminFeedbackReport }>(response);
	return body.report;
}

export async function sendAdminFeedbackMessage(
	reportId: string,
	body: string
): Promise<FeedbackMessage> {
	const response = await fetch(`/api/v1/admin/feedback/${encodeURIComponent(reportId)}/messages`, {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ body })
	});
	const payload = await readJSON<{ message: FeedbackMessage }>(response);
	return payload.message;
}

export interface AppSettings {
	appId: string;
	schemaVersion: number;
	revision: number;
	data: Record<string, unknown>;
	updatedAt: string;
}

export async function getAppSettings(appId: string): Promise<AppSettings | null> {
	const response = await fetch(`/api/v1/account/app-settings/${encodeURIComponent(appId)}`, {
		credentials: 'include'
	});
	const body = await readJSON<{ settings: AppSettings | null }>(response);
	return body.settings;
}

export async function saveAppSettings(
	appId: string,
	data: Record<string, unknown>,
	schemaVersion = 1
): Promise<AppSettings> {
	const response = await fetch(`/api/v1/account/app-settings/${encodeURIComponent(appId)}`, {
		method: 'PUT',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ schemaVersion, data })
	});
	const body = await readJSON<{ settings: AppSettings }>(response);
	return body.settings;
}

export async function deleteAppSettings(appId: string): Promise<void> {
	const response = await fetch(`/api/v1/account/app-settings/${encodeURIComponent(appId)}`, {
		method: 'DELETE',
		credentials: 'include'
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function getAppSettingsList(): Promise<AppSettings[]> {
	const response = await fetch('/api/v1/account/app-settings', { credentials: 'include' });
	const body = await readJSON<{ settings: AppSettings[] }>(response);
	return body.settings;
}

export interface SignalLibraryEntry {
	id: string;
	schemaVersion: number;
	sourceAppId: string;
	sourceAppVersion: string;
	observedAt: string;
	savedAt: string;
	updatedAt: string;
	frequencyHz: number;
	centerHz?: number;
	signalType: string;
	modulation: string;
	bandwidthHz?: number;
	title: string;
	notes: string;
	tags: string[];
	metadata: Record<string, unknown>;
}

export interface SignalLibraryList {
	entries: SignalLibraryEntry[];
	quota: number;
	total: number;
}

export interface SignalLibraryQuery {
	text?: string;
	appId?: string;
	tag?: string;
	minHz?: number;
	maxHz?: number;
	limit?: number;
}

export interface SignalLibraryCreateInput {
	sourceAppId: string;
	sourceAppVersion: string;
	observedAt?: string;
	frequencyHz: number;
	centerHz?: number;
	signalType?: string;
	modulation?: string;
	bandwidthHz?: number;
	title?: string;
	notes?: string;
	tags?: string[];
	metadata?: Record<string, unknown>;
}

export async function listSignalLibrary(
	query: SignalLibraryQuery = {}
): Promise<SignalLibraryList> {
	const params = new URLSearchParams();
	if (query.text) params.set('q', query.text);
	if (query.appId) params.set('appId', query.appId);
	if (query.tag) params.set('tag', query.tag);
	if (query.minHz !== undefined) params.set('minHz', String(query.minHz));
	if (query.maxHz !== undefined) params.set('maxHz', String(query.maxHz));
	if (query.limit !== undefined) params.set('limit', String(query.limit));
	const response = await fetch(`/api/v1/account/signal-library?${params.toString()}`, {
		credentials: 'include'
	});
	return readJSON<SignalLibraryList>(response);
}

export async function createSignalLibraryEntry(
	input: SignalLibraryCreateInput
): Promise<SignalLibraryEntry> {
	const response = await fetch('/api/v1/account/signal-library', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input)
	});
	const body = await readJSON<{ entry: SignalLibraryEntry }>(response);
	return body.entry;
}

export async function updateSignalLibraryEntry(
	id: string,
	input: { title: string; notes: string; tags: string[] }
): Promise<SignalLibraryEntry> {
	const response = await fetch(`/api/v1/account/signal-library/${encodeURIComponent(id)}`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input)
	});
	const body = await readJSON<{ entry: SignalLibraryEntry }>(response);
	return body.entry;
}

export async function deleteSignalLibraryEntry(id: string): Promise<void> {
	const response = await fetch(`/api/v1/account/signal-library/${encodeURIComponent(id)}`, {
		method: 'DELETE',
		credentials: 'include'
	});
	await readJSON<{ ok: boolean }>(response);
}

export type EventLogLevel = 'info' | 'warning' | 'error';

export interface EventLogEvent {
	id: string;
	schemaVersion: number;
	sourceAppId: string;
	sourceAppName: string;
	sourceAppVersion: string;
	eventType: string;
	level: EventLogLevel;
	observedAt: string;
	receivedAt: string;
	frequencyHz?: number;
	centerHz?: number;
	channel: string;
	protocol: string;
	summary: string;
	data: Record<string, unknown>;
	raw: string;
}

export interface EventLogSource {
	appId: string;
	name: string;
	count: number;
	lastAt: string;
}

export interface EventLogList {
	events: EventLogEvent[];
	sources: EventLogSource[];
	total: number;
	retentionDays: number;
	cap: number;
}

export interface EventLogQuery {
	text?: string;
	appId?: string;
	level?: EventLogLevel | '';
	from?: string;
	to?: string;
	before?: string;
	limit?: number;
}

export interface EventLogAppendInput {
	schemaVersion?: number;
	sourceAppId?: string;
	sourceAppVersion?: string;
	eventType: string;
	level?: EventLogLevel;
	observedAt?: string;
	frequencyHz?: number;
	centerHz?: number;
	channel?: string;
	protocol?: string;
	summary?: string;
	data?: Record<string, unknown>;
	raw?: string;
}

export async function listEventLog(query: EventLogQuery = {}): Promise<EventLogList> {
	const params = new URLSearchParams();
	if (query.text) params.set('q', query.text);
	if (query.appId) params.set('appId', query.appId);
	if (query.level) params.set('level', query.level);
	if (query.from) params.set('from', query.from);
	if (query.to) params.set('to', query.to);
	if (query.before) params.set('before', query.before);
	if (query.limit !== undefined) params.set('limit', String(query.limit));
	const response = await fetch(`/api/v1/account/event-log?${params.toString()}`, {
		credentials: 'include'
	});
	return readJSON<EventLogList>(response);
}

export async function appendEventLog(events: EventLogAppendInput[]): Promise<{ accepted: number }> {
	const response = await fetch('/api/v1/account/event-log', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ events })
	});
	return readJSON<{ accepted: number }>(response);
}

export async function getEventLogEvent(id: string): Promise<EventLogEvent> {
	const response = await fetch(`/api/v1/account/event-log/${encodeURIComponent(id)}`, {
		credentials: 'include'
	});
	const body = await readJSON<{ event: EventLogEvent }>(response);
	return body.event;
}

export async function clearEventLog(): Promise<number> {
	const response = await fetch('/api/v1/account/event-log', {
		method: 'DELETE',
		credentials: 'include'
	});
	const body = await readJSON<{ ok: boolean; deleted: number }>(response);
	return body.deleted;
}

export type ChangelogKind = 'shell_release' | 'new_app' | 'app_update';

export interface ChangelogEntry {
	id: string;
	kind: ChangelogKind;
	appId?: string;
	version: string;
	title: string;
	bullets: string[];
	publishedAt: string;
	hidden?: boolean;
}

export async function getChangelog(before?: string): Promise<{
	entries: ChangelogEntry[];
	nextCursor: string;
}> {
	const params = new URLSearchParams({ limit: '20' });
	if (before) params.set('before', before);
	const response = await fetch(`/api/v1/changelog?${params}`, { credentials: 'include' });
	return readJSON<{ entries: ChangelogEntry[]; nextCursor: string }>(response);
}

export async function getAdminChangelog(): Promise<ChangelogEntry[]> {
	const response = await fetch('/api/v1/admin/changelog', { credentials: 'include' });
	const body = await readJSON<{ entries: ChangelogEntry[] }>(response);
	return body.entries;
}

export async function setAdminChangelogHidden(id: string, hidden: boolean): Promise<void> {
	const response = await fetch(`/api/v1/admin/changelog/${encodeURIComponent(id)}`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ hidden })
	});
	await readJSON<{ ok: boolean }>(response);
}

export async function deleteAdminChangelog(id: string): Promise<void> {
	const response = await fetch(`/api/v1/admin/changelog/${encodeURIComponent(id)}`, {
		method: 'DELETE',
		credentials: 'include'
	});
	await readJSON<{ ok: boolean }>(response);
}
