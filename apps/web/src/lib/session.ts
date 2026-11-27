import {
	authenticate,
	getSession,
	logout,
	startGuestSession,
	type AuthInput,
	type AuthResult,
	type Session
} from './api';

export async function restoreSession(): Promise<Session | null> {
	try {
		return await getSession();
	} catch {
		return null;
	}
}

export async function authenticateSession(input: AuthInput): Promise<AuthResult> {
	return authenticate(input);
}

export async function startGuest(): Promise<Session> {
	return startGuestSession();
}

export async function logoutSession(): Promise<void> {
	await logout().catch(() => undefined);
}
