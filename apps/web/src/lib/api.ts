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
}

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

export async function authenticate(input: AuthInput): Promise<Session> {
	const endpoint = input.mode === 'signup' ? '/api/v1/auth/signup' : '/api/v1/auth/login';
	const body =
		input.mode === 'signup'
			? { email: input.email, password: input.password, name: input.name ?? '' }
			: { email: input.email, password: input.password };
	const response = await fetch(endpoint, {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	return readJSON<Session>(response);
}

export async function startGuestSession(): Promise<Session> {
	const response = await fetch('/api/v1/auth/guest', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: '{}'
	});
	return readJSON<Session>(response);
}

export async function renewGuestSession(): Promise<Session> {
	const response = await fetch('/api/v1/auth/guest/renew', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: '{}'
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

export interface AdminOverview {
	users: number;
	admins: number;
	sessions: number;
	guests: number;
	auditEvents: number;
}

export interface AdminUser {
	id: string;
	email: string;
	name: string;
	role: 'admin' | 'member';
	createdAt: string;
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
	version: string;
	entry: string;
	assetBase: string;
	capabilities: string[];
	visibility: 'admin' | 'all';
	rolloutPercent: number;
	window: CatalogWindowHints;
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
	releases: AdminAppRelease[];
}

export async function getCatalog(): Promise<CatalogApp[]> {
	const response = await fetch('/api/v1/catalog', { credentials: 'include' });
	const body = await readJSON<{ apps: CatalogApp[] }>(response);
	return body.apps;
}

export async function getAdminApps(): Promise<AdminCatalogApp[]> {
	const response = await fetch('/api/v1/admin/apps', { credentials: 'include' });
	const body = await readJSON<{ apps: AdminCatalogApp[] }>(response);
	return body.apps;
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
