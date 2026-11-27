<script lang="ts">
	import { onMount, tick } from 'svelte';
	import {
		getAdminAudit,
		getAdminOverview,
		getAdminUsers,
		revokeUserSessions,
		setReleaseVersion,
		updateUserRole,
		type AdminUser,
		type Session
	} from '../api';

	interface Props {
		session: Session;
		onOpen: (appId: string) => void;
	}

	type LineKind = 'out' | 'ok' | 'warn' | 'error' | 'pink' | 'dim';
	type Line = { kind: LineKind; text: string };

	let { session, onOpen }: Props = $props();
	let lines = $state<Line[]>([
		{ kind: 'pink', text: 'spectrum-console 0.3.0' },
		{ kind: 'out', text: 'type `help` for commands.' }
	]);
	let input = $state('');
	let busy = $state(false);
	let scroller = $state<HTMLDivElement | null>(null);
	let field = $state<HTMLInputElement | null>(null);

	onMount(() => {
		lines.splice(1, 0, {
			kind: 'dim',
			text: `connected as ${session.user.name} (${session.user.role})`
		});
		field?.focus();
	});

	function write(kind: LineKind, text: string) {
		lines.push({ kind, text });
	}

	async function scrollDown() {
		await tick();
		if (scroller) scroller.scrollTop = scroller.scrollHeight;
	}

	function failure(err: unknown) {
		write('error', err instanceof Error ? err.message : 'request failed');
	}

	async function runAdmin(args: string[]) {
		if (session.user.role !== 'admin') {
			write('error', 'admin access required');
			return;
		}
		const sub = args.shift() ?? '';
		if (sub === 'overview') {
			const overview = await getAdminOverview();
			write(
				'ok',
				`users=${overview.users} admins=${overview.admins} sessions=${overview.sessions} guests=${overview.guests} audit=${overview.auditEvents}`
			);
			return;
		}
		if (sub === 'users') {
			const users = await getAdminUsers();
			for (const user of users) {
				write(
					user.role === 'admin' ? 'pink' : 'out',
					`${user.role.padEnd(6)} ${user.email.padEnd(36)} sessions=${user.sessionCount}`
				);
			}
			return;
		}
		if (sub === 'role') {
			const email = args[0];
			const role = args[1];
			if (!email || (role !== 'admin' && role !== 'member')) {
				write('warn', 'usage: admin role <email> <admin|member>');
				return;
			}
			const user = await findUser(email);
			if (!user) return;
			const updated = await updateUserRole(user.id, role);
			write('ok', `${updated.email} is now ${updated.role}`);
			return;
		}
		if (sub === 'revoke') {
			const email = args[0];
			if (!email) {
				write('warn', 'usage: admin revoke <email>');
				return;
			}
			const user = await findUser(email);
			if (!user) return;
			const revoked = await revokeUserSessions(user.id);
			write('ok', `revoked ${revoked} session(s) for ${user.email}`);
			return;
		}
		if (sub === 'audit') {
			const limit = Number(args[0] ?? 20);
			const events = await getAdminAudit(Number.isFinite(limit) ? limit : 20);
			for (const event of events) {
				write('out', `${event.createdAt} ${event.action} ${event.actorEmail} -> ${event.subject}`);
			}
			return;
		}
		if (sub === 'release') {
			const version = await setReleaseVersion(args[0] ?? '');
			write(
				'ok',
				`release notice set to ${version.version}; connected clients will be prompted to restart`
			);
			return;
		}
		write('warn', 'usage: admin <overview|users|role|revoke|audit|release>');
	}

	async function findUser(email: string): Promise<AdminUser | null> {
		const users = await getAdminUsers();
		const user = users.find((item) => item.email.toLowerCase() === email.toLowerCase());
		if (!user) {
			write('error', `user not found: ${email}`);
			return null;
		}
		return user;
	}

	function capabilities() {
		const nav = navigator as unknown as {
			usb?: unknown;
			serial?: unknown;
			gpu?: unknown;
			locks?: unknown;
			storage?: { getDirectory?: unknown };
		};
		const checks = [
			['secure context', window.isSecureContext],
			['webusb', Boolean(nav.usb)],
			['webserial', Boolean(nav.serial)],
			['webgpu', Boolean(nav.gpu)],
			['shared array buffer', typeof SharedArrayBuffer !== 'undefined'],
			['cross-origin isolated', window.crossOriginIsolated],
			['web locks', Boolean(nav.locks)],
			['opfs', typeof nav.storage?.getDirectory === 'function'],
			['webassembly', typeof WebAssembly === 'object']
		] as const;
		for (const [label, ok] of checks) {
			write(ok ? 'ok' : 'warn', `${ok ? '[ yes ]' : '[ no  ]'} ${label}`);
		}
	}

	async function execute(raw: string) {
		const [command, ...args] = raw.split(/\s+/);
		switch (command) {
			case 'help':
				write('out', 'whoami session capabilities open clear');
				if (session.user.role === 'admin') {
					write(
						'out',
						'admin overview | users | role <email> <admin|member> | revoke <email> | audit [n] | release [version]'
					);
				}
				return;
			case 'whoami':
				write(
					'out',
					`${session.user.name} <${session.user.email ?? 'no email'}> ${session.user.role}`
				);
				return;
			case 'session':
				write(
					'out',
					`mode=${session.mode} role=${session.user.role} expires=${new Date(session.expiresAt).toLocaleString()}`
				);
				return;
			case 'capabilities':
				capabilities();
				return;
			case 'open': {
				const target = args[0];
				if (!target) {
					write('warn', 'usage: open <app-id>');
					return;
				}
				if (target === 'admin' && session.user.role !== 'admin') {
					write('error', 'admin access required');
					return;
				}
				onOpen(target);
				write('ok', `opened ${target}`);
				return;
			}
			case 'admin':
				await runAdmin(args);
				return;
			case 'clear':
				lines = [];
				return;
			default:
				write('warn', `unknown command: ${command}`);
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const raw = input.trim();
		if (!raw || busy) return;
		input = '';
		write('pink', `${session.user.name}@spectrum:~$ ${raw}`);
		busy = true;
		try {
			await execute(raw);
		} catch (err) {
			failure(err);
		} finally {
			busy = false;
			await scrollDown();
			field?.focus();
		}
	}
</script>

<div class="console">
	<div class="console-head mono">
		<span><span class="dot"></span> spectrum-console</span>
		<span class="dim">{session.user.email ?? session.user.name} / {session.user.role}</span>
	</div>
	<div class="console-body mono" bind:this={scroller}>
		{#each lines as line, index (index)}
			<div class="line {line.kind}">{line.text}</div>
		{/each}
		<form onsubmit={submit} class="prompt-line">
			<span class="prompt">{session.user.name}@spectrum:~$</span>
			<input
				bind:this={field}
				bind:value={input}
				class="prompt-input"
				autocomplete="off"
				spellcheck="false"
				disabled={busy}
				aria-label="Spectrum Console input"
			/>
		</form>
	</div>
</div>

<style>
	.console {
		display: grid;
		grid-template-rows: 28px 1fr;
		height: 100%;
		min-height: 0;
		background: #0a0c0f;
	}

	.console-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 10px;
		border-bottom: 1px solid var(--forge-border-soft);
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.dot {
		display: inline-block;
		width: 5px;
		height: 5px;
		margin-right: 6px;
		background: var(--forge-green);
		box-shadow: 0 0 7px rgba(16, 185, 129, 0.5);
	}

	.console-body {
		overflow: auto;
		padding: 12px;
		font-size: 11px;
		line-height: 1.55;
		color: var(--forge-text);
	}

	.line {
		white-space: pre-wrap;
		word-break: break-word;
	}

	.line.ok {
		color: var(--forge-green);
	}

	.line.warn {
		color: var(--forge-amber);
	}

	.line.error {
		color: var(--forge-red);
	}

	.line.pink {
		color: var(--forge-pink);
	}

	.line.dim {
		color: var(--forge-text-dim);
	}

	.prompt-line {
		display: flex;
		align-items: baseline;
		gap: 8px;
		margin-top: 4px;
	}

	.prompt {
		flex: 0 0 auto;
		color: var(--forge-pink);
	}

	.prompt-input {
		flex: 1;
		min-width: 0;
		padding: 0;
		border: 0;
		outline: none;
		background: transparent;
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 11px;
		caret-color: var(--forge-pink);
	}

	.prompt-input:disabled {
		opacity: 0.6;
	}
</style>
