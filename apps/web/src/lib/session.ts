import {
	authenticate,
	getSession,
	logout,
	type AuthInput,
	type AuthResult,
	type Session
} from './api';

export interface SessionRestoreResult {
	session: Session | null;
	error?: string;
}

export async function restoreSessionResult(): Promise<SessionRestoreResult> {
	try {
		return { session: await getSession() };
	} catch (error) {
		return {
			session: null,
			error: error instanceof Error ? error.message : 'session restore failed'
		};
	}
}

export async function restoreSession(): Promise<Session | null> {
	return (await restoreSessionResult()).session;
}

export async function authenticateSession(input: AuthInput): Promise<AuthResult> {
	return authenticate(input);
}

export async function logoutSession(): Promise<void> {
	await logout().catch(() => undefined);
}
