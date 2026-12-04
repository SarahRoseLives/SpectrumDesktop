<script lang="ts">
	import { onMount } from 'svelte';
	import {
		createFeedback,
		getMyFeedback,
		sendMyFeedbackMessage,
		type FeedbackContext,
		type FeedbackKind,
		type FeedbackReport,
		type Session
	} from '../api';
	import type { DesktopStore } from '../desktop/desktop.svelte';
	import Icon from './Icon.svelte';

	interface Props {
		store: DesktopStore;
		session: Session;
		releaseVersion: string;
		onClose: () => void;
	}

	let { store, session, releaseVersion, onClose }: Props = $props();

	let mode = $state<'send' | 'reports'>('send');
	let kind = $state<FeedbackKind>('bug');
	let title = $state('');
	let details = $state('');
	let includeContext = $state(true);
	let reports = $state<FeedbackReport[]>([]);
	let loading = $state(false);
	let submitting = $state(false);
	let messageBusy = $state('');
	let drafts = $state<Record<string, string>>({});
	let error = $state('');
	let notice = $state('');
	let titleInput = $state<HTMLInputElement | null>(null);
	let userAgent = $state('');
	let viewport = $state('');
	let browserCaps = $state({
		webusb: false,
		webserial: false,
		webgpu: false,
		webassembly: false,
		sharedArrayBuffer: false,
		crossOriginIsolated: false,
		secureContext: false
	});

	let activeApp = $derived(store.activeWindow ? store.getApp(store.activeWindow.appId) : null);
	let activeVersion = $derived(
		activeApp ? (store.catalogApps.find((app) => app.id === activeApp?.id)?.version ?? '') : ''
	);

	onMount(() => {
		userAgent = navigator.userAgent;
		viewport = `${window.innerWidth}×${window.innerHeight}`;
		const nav = navigator as Navigator & { usb?: unknown; serial?: unknown; gpu?: unknown };
		browserCaps = {
			webusb: Boolean(nav.usb),
			webserial: Boolean(nav.serial),
			webgpu: Boolean(nav.gpu),
			webassembly: typeof WebAssembly !== 'undefined',
			sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
			crossOriginIsolated: window.crossOriginIsolated,
			secureContext: window.isSecureContext
		};
		titleInput?.focus();
		void loadReports();
	});

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
		}
	}

	async function loadReports() {
		if (session.mode !== 'account') return;
		loading = true;
		error = '';
		try {
			reports = await getMyFeedback();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not load your feedback';
		} finally {
			loading = false;
		}
	}

	function context(): FeedbackContext {
		if (!includeContext) return {};
		return {
			appId: activeApp?.id,
			appName: activeApp?.name,
			appVersion: activeVersion || undefined,
			workspace: store.activeWorkspace,
			releaseVersion,
			userAgent,
			viewport,
			...browserCaps
		};
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		error = '';
		notice = '';
		if (title.trim().length < 4) {
			error = 'give the report a short title';
			return;
		}
		if (details.trim().length < 10) {
			error = 'add a little more detail so it can be reproduced';
			return;
		}
		submitting = true;
		try {
			await createFeedback({ kind, title, details, context: context() });
			title = '';
			details = '';
			notice = 'feedback sent';
			await loadReports();
			mode = 'reports';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not send feedback';
		} finally {
			submitting = false;
		}
	}

	async function sendMessage(event: SubmitEvent, report: FeedbackReport) {
		event.preventDefault();
		const body = (drafts[report.id] ?? '').trim();
		if (!body) return;
		messageBusy = report.id;
		error = '';
		notice = '';
		try {
			await sendMyFeedbackMessage(report.id, body);
			drafts[report.id] = '';
			notice = 'reply sent';
			await loadReports();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not send reply';
		} finally {
			messageBusy = '';
		}
	}

	function yes(value: boolean) {
		return value ? 'yes' : 'no';
	}

	function formatDate(value: string) {
		return new Date(value).toLocaleString(undefined, {
			month: 'short',
			day: '2-digit',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function statusLabel(value: FeedbackReport['status']) {
		return value;
	}
</script>

<svelte:window onkeydown={onKeydown} />

<button class="feedback-backdrop" onclick={onClose} aria-label="Close feedback"></button>
<div
	class="feedback-dialog"
	role="dialog"
	aria-modal="true"
	aria-labelledby="feedback-title"
	tabindex="-1"
>
	<header class="feedback-head">
		<div>
			<p class="eyebrow mono">[ feedback ]</p>
			<h2 id="feedback-title">Tell us what is happening</h2>
			<p>Bug reports and suggestions go straight to the admin inbox.</p>
		</div>
		<button class="close-button" onclick={onClose} aria-label="Close feedback">
			<Icon name="x" size={16} />
		</button>
	</header>

	<nav class="feedback-tabs mono" aria-label="Feedback sections">
		<button class:active={mode === 'send'} onclick={() => (mode = 'send')}> send feedback </button>
		<button class:active={mode === 'reports'} onclick={() => (mode = 'reports')}>
			my reports
			<span>{reports.length}</span>
		</button>
	</nav>

	{#if error}<p class="notice error mono">[ error ] {error}</p>{/if}
	{#if notice}<p class="notice ok mono">[ ok ] {notice}</p>{/if}

	{#if mode === 'send'}
		<form class="feedback-form" onsubmit={submit}>
			<div class="field">
				<span class="field-label mono">type</span>
				<div class="kind-toggle" role="group" aria-label="Feedback type">
					<button
						type="button"
						class:active={kind === 'bug'}
						aria-pressed={kind === 'bug'}
						onclick={() => (kind = 'bug')}
					>
						bug
					</button>
					<button
						type="button"
						class:active={kind === 'suggestion'}
						aria-pressed={kind === 'suggestion'}
						onclick={() => (kind = 'suggestion')}
					>
						suggestion
					</button>
				</div>
			</div>

			<label class="field">
				<span class="field-label mono">title</span>
				<input
					bind:this={titleInput}
					bind:value={title}
					maxlength="120"
					placeholder={kind === 'bug' ? 'what went wrong?' : 'what would help?'}
					spellcheck="false"
				/>
			</label>

			<label class="field">
				<span class="field-label mono">details</span>
				<textarea
					bind:value={details}
					maxlength="4000"
					rows="7"
					placeholder={kind === 'bug'
						? 'What did you do, what happened, and what did you expect?'
						: 'Describe the feature or change you would like to see.'}></textarea>
			</label>

			<label class="context-toggle">
				<input type="checkbox" bind:checked={includeContext} />
				<span>
					include technical details: active app, workspace, release, browser, and viewport
				</span>
			</label>

			{#if includeContext}
				<div class="context-box mono">
					<span>[ attached context ]</span>
					<p>
						{activeApp
							? `${activeApp.name}${activeVersion ? ` ${activeVersion}` : ''}`
							: 'desktop shell'}
						· workspace {store.activeWorkspace}
						· release {releaseVersion}
					</p>
					<p>
						{viewport || 'viewport pending'} · webusb {yes(browserCaps.webusb)} · webserial
						{yes(browserCaps.webserial)} · webgpu {yes(browserCaps.webgpu)}
					</p>
					<p>
						webassembly {yes(browserCaps.webassembly)} · sharedarraybuffer
						{yes(browserCaps.sharedArrayBuffer)} · cross-origin isolated
						{yes(browserCaps.crossOriginIsolated)} · secure context {yes(browserCaps.secureContext)}
					</p>
				</div>
			{/if}

			<div class="form-actions">
				<button class="primary" type="submit" disabled={submitting}>
					{submitting ? '[ sending ]' : '[ send feedback ]'}
				</button>
				<button class="secondary" type="button" onclick={onClose}>[ cancel ]</button>
			</div>
		</form>
	{:else}
		<div class="report-list">
			{#if loading}
				<p class="empty mono">[ loading reports ]</p>
			{:else if reports.length === 0}
				<p class="empty mono">[ no feedback submitted yet ]</p>
			{:else}
				{#each reports as report (report.id)}
					<article class="report-card">
						<div class="report-head">
							<div>
								<div class="report-title">
									<span class="kind-chip mono">{report.kind}</span>
									<strong>{report.title}</strong>
								</div>
								<span class="report-meta mono">
									{formatDate(report.createdAt)}
									{#if report.context.appName}· {report.context.appName}{/if}
								</span>
							</div>
							<span class={`status-chip status-${report.status} mono`}>
								{statusLabel(report.status)}
							</span>
						</div>
						<p class="report-details">{report.details}</p>
						{#if report.messages.length}
							<div class="thread">
								{#each report.messages as message (message.id)}
									<div class={`thread-message ${message.authorRole}`}>
										<div class="thread-meta mono">
											<span>{message.authorRole === 'admin' ? 'admin' : 'you'}</span>
											<span>{formatDate(message.createdAt)}</span>
										</div>
										<p>{message.body}</p>
									</div>
								{/each}
							</div>
						{/if}
						{#if report.status === 'closed'}
							<p class="closed-note mono">[ closed ] this report no longer accepts replies</p>
						{:else}
							<form class="reply-form" onsubmit={(event) => sendMessage(event, report)}>
								<textarea
									bind:value={drafts[report.id]}
									rows="2"
									maxlength="4000"
									placeholder="Reply to the admin team..."></textarea>
								<button
									class="primary mono"
									type="submit"
									disabled={messageBusy === report.id || !(drafts[report.id] ?? '').trim()}
								>
									{messageBusy === report.id ? '[ sending ]' : '[ send reply ]'}
								</button>
							</form>
						{/if}
					</article>
				{/each}
			{/if}
		</div>
	{/if}
</div>

<style>
	.feedback-backdrop {
		position: fixed;
		inset: 0;
		z-index: 70;
		border: 0;
		background: rgba(3, 8, 12, 0.74);
		backdrop-filter: blur(2px);
	}

	.feedback-dialog {
		position: fixed;
		z-index: 71;
		top: 50%;
		left: 50%;
		display: flex;
		flex-direction: column;
		width: min(680px, calc(100vw - 28px));
		max-height: min(780px, calc(100vh - 36px));
		transform: translate(-50%, -50%);
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
		box-shadow: 0 24px 80px rgba(0, 0, 0, 0.48);
		color: var(--forge-text);
		outline: none;
	}

	.feedback-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		padding: 16px 18px 13px;
		border-bottom: 1px solid var(--forge-border);
	}

	.eyebrow {
		margin-bottom: 5px;
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h2 {
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: 21px;
		font-weight: 600;
		letter-spacing: -0.02em;
	}

	.feedback-head p {
		margin-top: 5px;
		color: var(--forge-text-dim);
		font-size: 11px;
	}

	.close-button {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border: 1px solid var(--forge-border);
		background: transparent;
		color: var(--forge-text-dim);
	}

	.close-button:hover {
		color: var(--forge-white);
		background: var(--forge-pane-raised);
	}

	.feedback-tabs {
		display: flex;
		gap: 2px;
		padding: 0 12px;
		border-bottom: 1px solid var(--forge-border);
	}

	.feedback-tabs button {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 9px 7px;
		border: 0;
		border-bottom: 2px solid transparent;
		background: transparent;
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.feedback-tabs button:hover,
	.feedback-tabs button.active {
		color: var(--forge-cyan);
	}

	.feedback-tabs button.active {
		border-bottom-color: var(--forge-cyan);
	}

	.feedback-tabs span {
		padding: 1px 4px;
		border: 1px solid var(--forge-border);
		font-size: 8px;
	}

	.notice {
		margin: 10px 16px 0;
		padding: 7px 9px;
		border: 1px solid var(--forge-border);
		font-size: 10px;
	}

	.notice.error {
		border-color: rgba(239, 68, 68, 0.35);
		color: var(--forge-red);
	}

	.notice.ok {
		border-color: rgba(52, 211, 153, 0.35);
		color: var(--forge-green);
	}

	.feedback-form,
	.report-list {
		overflow: auto;
		padding: 14px 18px 18px;
	}

	.feedback-form {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.field-label {
		color: var(--forge-text-dim);
		font-size: 9px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	input,
	textarea {
		width: 100%;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: 12px;
		padding: 8px 9px;
	}

	input:focus,
	textarea:focus {
		border-color: var(--forge-cyan);
		outline: none;
	}

	textarea {
		resize: vertical;
		min-height: 118px;
		line-height: 1.5;
	}

	.kind-toggle {
		display: flex;
		gap: 6px;
	}

	.kind-toggle button {
		padding: 6px 10px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.kind-toggle button:hover,
	.kind-toggle button.active {
		border-color: var(--forge-cyan);
		color: var(--forge-cyan);
	}

	.context-toggle {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		color: var(--forge-text-dim);
		font-size: 10px;
		line-height: 1.4;
	}

	.context-toggle input {
		width: auto;
		margin-top: 1px;
		accent-color: var(--forge-cyan);
	}

	.context-box {
		padding: 8px 9px;
		border: 1px dashed var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 9px;
		line-height: 1.6;
	}

	.context-box span {
		color: var(--forge-cyan);
	}

	.form-actions {
		display: flex;
		gap: 8px;
		padding-top: 2px;
	}

	.primary,
	.secondary {
		padding: 8px 11px;
		border: 1px solid var(--forge-border);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.primary {
		border-color: rgba(34, 211, 238, 0.45);
		background: rgba(34, 211, 238, 0.1);
		color: var(--forge-cyan);
	}

	.secondary {
		background: transparent;
		color: var(--forge-text-dim);
	}

	.primary:hover:not(:disabled),
	.secondary:hover {
		color: var(--forge-white);
		background: var(--forge-pane-raised);
	}

	.primary:disabled {
		opacity: 0.55;
	}

	.report-list {
		display: flex;
		flex-direction: column;
		gap: 9px;
	}

	.report-card {
		padding: 10px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
	}

	.report-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}

	.report-title {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 7px;
	}

	.report-title strong {
		color: var(--forge-white);
		font-size: 12px;
		font-weight: 500;
	}

	.kind-chip,
	.status-chip {
		padding: 2px 5px;
		border: 1px solid var(--forge-border);
		font-size: 8px;
		letter-spacing: 0.04em;
	}

	.kind-chip {
		color: var(--forge-violet);
	}

	.status-new {
		color: var(--forge-amber);
	}

	.status-triaged,
	.status-planned {
		color: var(--forge-cyan);
	}

	.status-resolved {
		color: var(--forge-green);
	}

	.status-closed {
		color: var(--forge-text-dim);
	}

	.report-meta {
		display: block;
		margin-top: 5px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.report-details {
		margin-top: 8px;
		color: var(--forge-text);
		font-size: 11px;
		line-height: 1.5;
		white-space: pre-wrap;
	}

	.thread {
		display: flex;
		flex-direction: column;
		gap: 7px;
		margin-top: 9px;
	}

	.thread-message {
		padding: 8px 9px;
		border-left: 2px solid var(--forge-border);
		background: rgba(255, 255, 255, 0.02);
	}

	.thread-message.admin {
		border-left-color: var(--forge-cyan);
		background: rgba(34, 211, 238, 0.05);
	}

	.thread-message.reporter {
		border-left-color: var(--forge-violet);
	}

	.thread-meta {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		color: var(--forge-text-dim);
		font-size: 8px;
		text-transform: uppercase;
	}

	.thread-message.admin .thread-meta span:first-child {
		color: var(--forge-cyan);
	}

	.thread-message.reporter .thread-meta span:first-child {
		color: var(--forge-violet);
	}

	.thread-message p {
		margin-top: 4px;
		color: var(--forge-white);
		font-size: 11px;
		line-height: 1.5;
		white-space: pre-wrap;
	}

	.reply-form {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 7px;
		margin-top: 10px;
	}

	.reply-form textarea {
		min-height: 58px;
		font-size: 11px;
	}

	.closed-note {
		margin-top: 9px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.empty {
		padding: 18px 0;
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	@media (max-width: 640px) {
		.feedback-dialog {
			width: calc(100vw - 16px);
			max-height: calc(100vh - 16px);
		}

		.feedback-head,
		.feedback-form,
		.report-list {
			padding-left: 12px;
			padding-right: 12px;
		}
	}
</style>
