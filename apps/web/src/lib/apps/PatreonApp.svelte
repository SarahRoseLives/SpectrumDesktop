<script lang="ts">
	import { onMount } from 'svelte';
	import {
		disconnectPatreon,
		ensureAdminPatreonWebhook,
		findAdminPatreonCampaigns,
		getAdminPatreon,
		getPatreonStatus,
		patreonStartUrl,
		refreshAdminPatreonTiers,
		saveAdminPatreonTiers,
		syncAdminPatreonMembers,
		syncPatreon,
		updateAdminPatreon,
		type PatreonAdminSettings,
		type PatreonCampaign,
		type PatreonStatus,
		type Session
	} from '../api';
	import Icon from '../components/Icon.svelte';

	interface Props {
		session: Session;
	}

	let { session }: Props = $props();
	let status = $state<PatreonStatus | null>(null);
	let admin = $state<PatreonAdminSettings | null>(null);
	let loading = $state(true);
	let busy = $state('');
	let error = $state('');
	let message = $state('');
	let clientId = $state('');
	let clientSecret = $state('');
	let campaignId = $state('');
	let creatorAccessToken = $state('');
	let creatorRefreshToken = $state('');
	let selectedTiers = $state<string[]>([]);
	let campaigns = $state<PatreonCampaign[]>([]);
	let copying = $state('');

	onMount(() => {
		void load();
	});

	async function load() {
		loading = true;
		error = '';
		try {
			status = await getPatreonStatus();
			if (session.user.role === 'admin') await loadAdmin();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not load Patreon status';
		} finally {
			loading = false;
		}
	}

	async function loadAdmin() {
		admin = await getAdminPatreon();
		clientId = admin.clientId;
		campaignId = admin.campaignId;
		selectedTiers = [...admin.tierIds];
	}

	function connect() {
		window.location.assign(patreonStartUrl('/'));
	}

	async function disconnect() {
		if (!window.confirm('Disconnect this Patreon account from SpectrumDesktop?')) return;
		busy = 'disconnect';
		error = '';
		message = '';
		try {
			await disconnectPatreon();
			status = await getPatreonStatus();
			message = 'Patreon disconnected.';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not disconnect Patreon';
		} finally {
			busy = '';
		}
	}

	async function sync() {
		busy = 'sync';
		error = '';
		message = '';
		try {
			status = await syncPatreon();
			message = status.active
				? 'Patreon membership verified; premium is active.'
				: 'Patreon checked; no selected tier is currently active.';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not sync Patreon';
		} finally {
			busy = '';
		}
	}

	async function saveAdmin() {
		busy = 'save';
		error = '';
		message = '';
		if (
			!clientId.trim() ||
			!campaignId.trim() ||
			(!admin?.clientSecretSet && !clientSecret.trim())
		) {
			error = 'enter the Patreon client ID, client secret, and campaign ID';
			busy = '';
			return;
		}
		try {
			admin = await updateAdminPatreon({
				clientId: clientId.trim(),
				clientSecret: clientSecret.trim(),
				campaignId: campaignId.trim(),
				creatorAccessToken: creatorAccessToken.trim(),
				creatorRefreshToken: creatorRefreshToken.trim()
			});
			clientSecret = '';
			creatorAccessToken = '';
			creatorRefreshToken = '';
			selectedTiers = [...admin.tierIds];
			message = 'Patreon settings saved.';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not save Patreon settings';
		} finally {
			busy = '';
		}
	}

	async function findCampaign() {
		busy = 'campaign';
		error = '';
		message = '';
		try {
			campaigns = await findAdminPatreonCampaigns(creatorAccessToken.trim());
			campaignId = campaigns[0].id;
			message =
				campaigns.length === 1
					? `Found campaign: ${campaigns[0].name}. Save the credentials to continue.`
					: 'Multiple campaigns found; select the one to use.';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not find Patreon campaign';
		} finally {
			busy = '';
		}
	}

	async function refreshTiers() {
		busy = 'tiers';
		error = '';
		message = '';
		try {
			admin = await refreshAdminPatreonTiers();
			selectedTiers = [...admin.tierIds];
			message = `Loaded ${admin.tiers.length} campaign tiers.`;
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not load Patreon tiers';
		} finally {
			busy = '';
		}
	}

	function toggleTier(id: string) {
		selectedTiers = selectedTiers.includes(id)
			? selectedTiers.filter((item) => item !== id)
			: [...selectedTiers, id];
	}

	async function saveTiers() {
		busy = 'save-tiers';
		error = '';
		message = '';
		try {
			admin = await saveAdminPatreonTiers(selectedTiers);
			message = 'Tier selection saved. Linked members will be reconciled on the next sync.';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not save Patreon tiers';
		} finally {
			busy = '';
		}
	}

	async function ensureWebhook() {
		busy = 'webhook';
		error = '';
		message = '';
		try {
			admin = await ensureAdminPatreonWebhook();
			message = 'Patreon webhook configured.';
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not configure Patreon webhook';
		} finally {
			busy = '';
		}
	}

	async function syncMembers() {
		busy = 'sync-members';
		error = '';
		message = '';
		try {
			const result = await syncAdminPatreonMembers();
			admin = await getAdminPatreon();
			message = `Synced ${result.linked} linked accounts; ${result.active} active.`;
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not sync Patreon members';
		} finally {
			busy = '';
		}
	}

	async function copy(value: string, key: string) {
		if (!value) return;
		await navigator.clipboard.writeText(value);
		copying = key;
		setTimeout(() => (copying = ''), 1200);
	}

	function when(value?: string) {
		return value ? new Date(value).toLocaleString() : 'never';
	}

	function money(cents: number) {
		return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(
			cents / 100
		);
	}
</script>

<div class="patreon-app">
	<header class="head">
		<div>
			<p class="eyebrow mono">[ patreon / supporter access ]</p>
			<h2>Patreon</h2>
		</div>
		<span class:active={status?.active} class="status mono">
			{status?.active ? 'PREMIUM ACTIVE' : status?.linked ? 'LINKED' : 'NOT LINKED'}
		</span>
	</header>

	{#if loading}
		<p class="state mono">[ loading Patreon status ]</p>
	{:else}
		{#if error}<p class="notice error mono">[ error ] {error}</p>{/if}
		{#if message}<p class="notice ok mono">[ ok ] {message}</p>{/if}

		<section class="account-card">
			<div class="card-head">
				<span class="mark"><Icon name="shield" size={20} /></span>
				<div>
					<p class="mono card-label">[ supporter access ]</p>
					<strong>
						{status?.active
							? 'Premium included through Patreon'
							: status?.linked
								? 'Your Patreon account is linked'
								: 'Connect your Patreon account'}
					</strong>
				</div>
			</div>

			{#if !status?.configured}
				<p class="copy">
					Patreon linking is not configured yet. An administrator must add Patreon credentials and
					choose which tiers receive premium access.
				</p>
			{:else if status?.active}
				<p class="copy">
					Your active Patreon membership includes SpectrumDesktop premium. Selected tiers:
					{status.tierNames.length ? status.tierNames.join(', ') : 'active tier'}.
				</p>
				<div class="meta-grid mono">
					<span>supporter</span><strong>{status.patreonName || 'Patreon supporter'}</strong>
					<span>last checked</span><strong>{when(status.lastVerifiedAt)}</strong>
					<span>status</span><strong>{status.patronStatus || 'active'}</strong>
				</div>
				<div class="actions">
					<button class="action mono" onclick={sync} disabled={busy !== ''}>
						{busy === 'sync' ? '[ checking ]' : '[ refresh access ]'}
					</button>
					<button class="action danger mono" onclick={disconnect} disabled={busy !== ''}>
						[ disconnect ]
					</button>
				</div>
			{:else if status?.linked}
				<p class="copy">
					Your Patreon account is linked, but none of its active tiers currently grant premium. If
					you upgrade on Patreon, refresh access below.
				</p>
				<div class="meta-grid mono">
					<span>supporter</span><strong>{status.patreonName || 'Patreon account'}</strong>
					<span>last checked</span><strong>{when(status.lastVerifiedAt)}</strong>
					<span>status</span><strong>{status.patronStatus || 'no active tier'}</strong>
				</div>
				<div class="actions">
					<button class="action mono" onclick={sync} disabled={busy !== ''}>
						{busy === 'sync' ? '[ checking ]' : '[ refresh access ]'}
					</button>
					<button class="action danger mono" onclick={disconnect} disabled={busy !== ''}>
						[ disconnect ]
					</button>
				</div>
			{:else}
				<p class="copy">
					Link your Patreon account to SpectrumDesktop. Active members at a qualifying tier receive
					premium access included with their existing Patreon support.
				</p>
				<button class="action primary mono" onclick={connect}>[ connect Patreon ]</button>
			{/if}
		</section>
	{/if}

	{#if session.user.role === 'admin'}
		<section class="admin-panel">
			<div class="panel-head">
				<div>
					<p class="eyebrow mono">[ admin / patreon configuration ]</p>
					<h3>Patreon configuration</h3>
				</div>
				<span class:configured={admin?.configured} class="status mono">
					{admin?.configured ? 'CONNECTED' : 'NOT CONFIGURED'}
				</span>
			</div>

			<form
				class="settings-form"
				onsubmit={(event) => {
					event.preventDefault();
					void saveAdmin();
				}}
			>
				<div class="two">
					<label class="field">
						<span class="mono">client id</span>
						<input
							bind:value={clientId}
							placeholder="Patreon client id"
							autocomplete="off"
							required
						/>
					</label>
					<label class="field">
						<span class="mono">campaign id</span>
						<div class="endpoint-row">
							<input
								bind:value={campaignId}
								placeholder="Patreon campaign id"
								autocomplete="off"
								required
							/>
							<button
								class="action mono"
								type="button"
								onclick={findCampaign}
								disabled={busy !== '' || (!creatorAccessToken.trim() && !admin?.creatorTokenSet)}
							>
								{busy === 'campaign' ? '[ finding ]' : '[ find campaign ]'}
							</button>
						</div>
						<small class="mono">
							Patreon does not show campaign ids. Find it with the creator access token.
						</small>
					</label>
				</div>
				{#if campaigns.length > 1}
					<label class="field">
						<span class="mono">campaign</span>
						<select bind:value={campaignId}>
							{#each campaigns as campaign (campaign.id)}
								<option value={campaign.id}>{campaign.name} — {campaign.id}</option>
							{/each}
						</select>
					</label>
				{/if}
				<label class="field">
					<span class="mono">client secret {admin?.clientSecretSet ? '(configured)' : ''}</span>
					<input
						bind:value={clientSecret}
						type="password"
						placeholder="enter a new client secret to replace"
						autocomplete="new-password"
					/>
					<small class="mono">Encrypted at rest and never returned to the browser.</small>
				</label>
				<label class="field">
					<span class="mono">
						creator access token {admin?.creatorTokenSet ? '(configured)' : ''}
					</span>
					<input
						bind:value={creatorAccessToken}
						type="password"
						placeholder="creator access token"
						autocomplete="new-password"
					/>
				</label>
				<label class="field">
					<span class="mono">
						creator refresh token {admin?.creatorRefreshSet ? '(configured)' : ''}
					</span>
					<input
						bind:value={creatorRefreshToken}
						type="password"
						placeholder="creator refresh token"
						autocomplete="new-password"
					/>
				</label>
				<div class="actions">
					<button class="action primary mono" type="submit" disabled={busy !== ''}>
						{busy === 'save' ? '[ saving ]' : '[ save credentials ]'}
					</button>
					<button
						class="action mono"
						type="button"
						onclick={refreshTiers}
						disabled={busy !== '' || !admin?.configured || !admin?.creatorTokenSet}
					>
						{busy === 'tiers' ? '[ loading ]' : '[ load tiers ]'}
					</button>
				</div>
			</form>

			<div class="endpoint-block">
				<span class="mono">oauth redirect uri</span>
				<div class="endpoint-row">
					<input readonly value={admin?.redirectUri ?? ''} />
					<button
						class="action mono"
						type="button"
						onclick={() => copy(admin?.redirectUri ?? '', 'redirect')}
					>
						{copying === 'redirect' ? '[ copied ]' : '[ copy ]'}
					</button>
				</div>
				<span class="mono">webhook endpoint</span>
				<div class="endpoint-row">
					<input readonly value={admin?.webhookUrl ?? ''} />
					<button
						class="action mono"
						type="button"
						onclick={() => copy(admin?.webhookUrl ?? '', 'webhook')}
					>
						{copying === 'webhook' ? '[ copied ]' : '[ copy ]'}
					</button>
				</div>
				<small class="mono">Register the redirect URI in the Patreon developer portal.</small>
			</div>

			{#if admin?.tiers.length}
				<div class="tier-block">
					<div class="block-head">
						<span class="mono">[ tiers that grant premium ]</span>
						<button class="action mono" type="button" onclick={saveTiers} disabled={busy !== ''}>
							{busy === 'save-tiers' ? '[ saving ]' : '[ save tier selection ]'}
						</button>
					</div>
					{#each admin.tiers as tier (tier.id)}
						<label class="tier-row">
							<input
								type="checkbox"
								checked={selectedTiers.includes(tier.id)}
								onchange={() => toggleTier(tier.id)}
							/>
							<span><strong>{tier.title}</strong><small>{tier.id}</small></span>
							<em class="mono">{money(tier.amountCents)}</em>
						</label>
					{/each}
				</div>
			{/if}

			<div class="sync-block">
				<div>
					<span class="mono">last sync</span>
					<strong class="mono">{when(admin?.lastSyncAt)}</strong>
					{#if admin?.lastSyncError}<span class="sync-error mono">{admin.lastSyncError}</span>{/if}
				</div>
				<div class="actions">
					<button
						class="action mono"
						type="button"
						onclick={ensureWebhook}
						disabled={busy !== '' || !admin?.configured || !admin?.creatorTokenSet}
					>
						{busy === 'webhook' ? '[ configuring ]' : '[ configure webhook ]'}
					</button>
					<button
						class="action mono"
						type="button"
						onclick={syncMembers}
						disabled={busy !== '' || !admin?.configured || !admin?.creatorTokenSet}
					>
						{busy === 'sync-members' ? '[ syncing ]' : '[ sync members ]'}
					</button>
				</div>
			</div>
		</section>
	{/if}
</div>

<style>
	.patreon-app {
		display: flex;
		flex-direction: column;
		gap: 14px;
		height: 100%;
		overflow: auto;
		padding: 18px;
		background:
			radial-gradient(circle at 15% 8%, rgba(129, 140, 248, 0.12), transparent 32%),
			var(--forge-pane);
	}

	.head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 14px;
	}

	.eyebrow,
	.card-label,
	.field span,
	.endpoint-block > span,
	.block-head,
	.admin-panel small,
	.state {
		font-family: var(--forge-font-mono);
	}

	.eyebrow {
		color: var(--forge-violet);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h2,
	h3 {
		margin-top: 4px;
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-weight: 650;
		letter-spacing: -0.03em;
	}

	h2 {
		font-size: 25px;
	}
	h3 {
		font-size: 18px;
	}

	.status {
		padding: 4px 7px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.05em;
	}

	.status.active,
	.status.configured {
		border-color: rgba(52, 211, 153, 0.45);
		color: var(--forge-green);
	}

	.state {
		padding: 10px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.notice {
		padding: 8px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.notice.error {
		border-color: rgba(248, 113, 113, 0.4);
		color: var(--forge-red);
	}

	.notice.ok {
		border-color: rgba(52, 211, 153, 0.35);
		color: var(--forge-green);
	}

	.account-card,
	.admin-panel {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px;
		border: 1px solid var(--forge-border);
		background: rgba(10, 14, 20, 0.42);
	}

	.card-head {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.mark {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border: 1px solid rgba(129, 140, 248, 0.5);
		background: rgba(129, 140, 248, 0.1);
		color: var(--forge-violet);
	}

	.card-label {
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}

	.card-head strong {
		display: block;
		margin-top: 3px;
		color: var(--forge-white);
		font-size: 12px;
		font-weight: 500;
	}

	.copy {
		color: var(--forge-text-dim);
		font-size: 11px;
		line-height: 1.55;
	}

	.meta-grid {
		display: grid;
		grid-template-columns: 95px minmax(0, 1fr);
		gap: 5px 10px;
		padding: 9px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.meta-grid strong {
		color: var(--forge-white);
		font-weight: 500;
		overflow-wrap: anywhere;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.action {
		padding: 7px 9px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-size: 9px;
	}

	.action:hover:not(:disabled) {
		border-color: var(--forge-cyan);
		color: var(--forge-white);
	}

	.action.primary {
		border-color: rgba(129, 140, 248, 0.6);
		background: rgba(129, 140, 248, 0.14);
		color: #e0e7ff;
	}

	.action.danger {
		color: var(--forge-red);
	}
	.action:disabled {
		opacity: 0.45;
		cursor: wait;
	}

	.admin-panel {
		border-color: rgba(129, 140, 248, 0.32);
	}

	.panel-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		padding-bottom: 10px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.settings-form,
	.tier-block,
	.sync-block,
	.endpoint-block {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.field > span {
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.field small,
	.endpoint-block small {
		color: var(--forge-text-dim);
		font-size: 8px;
		line-height: 1.4;
	}

	input {
		width: 100%;
		height: 30px;
		padding: 5px 7px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	input:focus {
		outline: none;
		border-color: var(--forge-violet);
	}

	input[type='checkbox'] {
		width: auto;
		height: auto;
		accent-color: var(--forge-violet);
	}

	.endpoint-row {
		display: flex;
		gap: 5px;
	}

	.endpoint-row input {
		flex: 1;
		min-width: 0;
	}

	.tier-block {
		padding-top: 10px;
		border-top: 1px solid var(--forge-border-soft);
	}

	.block-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.tier-row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 9px;
		padding: 7px 8px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
	}

	.tier-row span {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.tier-row strong {
		color: var(--forge-white);
		font-size: 11px;
		font-weight: 500;
	}

	.tier-row small {
		overflow: hidden;
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 8px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tier-row em {
		color: var(--forge-green);
		font-size: 9px;
		font-style: normal;
	}

	.sync-block {
		flex-direction: row;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding-top: 10px;
		border-top: 1px solid var(--forge-border-soft);
	}

	.sync-block > div:first-child {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.sync-block span {
		color: var(--forge-text-dim);
		font-size: 8px;
		text-transform: uppercase;
	}

	.sync-block strong {
		color: var(--forge-white);
		font-size: 9px;
	}
	.sync-error {
		color: var(--forge-red) !important;
		text-transform: none !important;
	}

	@media (max-width: 600px) {
		.two {
			grid-template-columns: 1fr;
		}
		.sync-block {
			flex-direction: column;
			align-items: flex-start;
		}
		.block-head {
			flex-direction: column;
			align-items: flex-start;
		}
	}
</style>
