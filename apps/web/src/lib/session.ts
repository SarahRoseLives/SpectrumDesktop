import {
	authenticate,
	getSession,
	logout,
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

export async function logoutSession(): Promise<void> {
	await logout().catch(() => undefined);
}
