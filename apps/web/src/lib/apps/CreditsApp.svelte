<script lang="ts">
	import { onMount } from 'svelte';
	import { getCredits, type AppCredits } from '../api';
	import { creditsTarget } from '../desktop/credits.svelte';

	type Tab = 'platform' | 'apps' | 'third-party';

	const platformCredits = [
		{ name: 'SvelteKit', license: 'MIT', url: 'https://svelte.dev' },
		{ name: 'Svelte', license: 'MIT', url: 'https://svelte.dev' },
		{ name: 'Vite', license: 'MIT', url: 'https://vite.dev' },
		{ name: 'TypeScript', license: 'Apache-2.0', url: 'https://www.typescriptlang.org' },
		{ name: 'Playwright', license: 'Apache-2.0', url: 'https://playwright.dev' },
		{ name: 'Go', license: 'BSD-3-Clause', url: 'https://go.dev' },
		{ name: 'pgx', license: 'MIT', url: 'https://github.com/jackc/pgx' },
		{
			name: 'golang.org/x/crypto',
			license: 'BSD-3-Clause',
			url: 'https://pkg.go.dev/golang.org/x/crypto'
		},
		{ name: 'PostgreSQL', license: 'PostgreSQL License', url: 'https://www.postgresql.org' },
		{
			name: 'SpectrumDesktop source',
			license: 'GPL-3.0-only',
			url: 'https://github.com/SarahRoseLives/ForgeDesktop'
		}
	];

	let apps = $state<AppCredits[]>([]);
	let loading = $state(true);
	let error = $state('');
	let tab = $state<Tab>('apps');
	let activeAppId = $state<string | null>(null);
	let search = $state('');

	let selectedApp = $derived(
		activeAppId ? (apps.find((app) => app.id === activeAppId) ?? null) : null
	);

	let visibleApps = $derived.by(() => {
		if (selectedApp) return [selectedApp];
		const query = search.trim().toLowerCase();
		if (!query) return apps;
		return apps.filter((app) => {
			const haystack = [
				app.name,
				app.id,
				app.license,
				...(app.credits ?? []).map((credit) => `${credit.name} ${credit.license ?? ''}`)
			]
				.join(' ')
				.toLowerCase();
			return haystack.includes(query);
		});
	});

	let thirdParty = $derived.by(() => {
		const seen: { name: string; license: string; url: string; app: string }[] = [];
		for (const app of apps) {
			for (const credit of app.credits ?? []) {
				const key = `${credit.name}\u0000${credit.license ?? ''}`;
				if (!seen.some((item) => `${item.name}\u0000${item.license}` === key)) {
					seen.push({
						name: credit.name,
						license: credit.license ?? '',
						url: credit.url ?? '',
						app: app.name
					});
				}
			}
		}
		return seen.sort((a, b) => a.name.localeCompare(b.name));
	});

	onMount(() => {
		const unsubscribe = creditsTarget.subscribe((target) => {
			activeAppId = target;
			if (target) tab = 'apps';
		});
		void load();
		return unsubscribe;
	});

	async function load() {
		loading = true;
		error = '';
		try {
			apps = await getCredits();
		} catch (err) {
			error = err instanceof Error ? err.message : 'could not load credits';
		} finally {
			loading = false;
		}
	}

	function showAll() {
		activeAppId = null;
		creditsTarget.set(null);
		tab = 'apps';
	}
</script>

<svelte:window onkeydown={(event: KeyboardEvent) => event.key === 'Escape' && showAll()} />

<div class="credits">
	<header class="head">
		<div>
			<p class="eyebrow mono">[ spectrumdesktop / credits ]</p>
			<h1>Credits &amp; licenses</h1>
			<p class="sub mono">
				Platform, catalog apps, third-party work, and the source path for each distributed bundle.
			</p>
		</div>
		{#if selectedApp}
			<button class="action mono" onclick={showAll}>[ all apps ]</button>
		{/if}
	</header>

	<nav class="tabs mono" aria-label="Credit sections">
		<button class:active={tab === 'platform'} onclick={() => (tab = 'platform')}>platform</button>
		<button class:active={tab === 'apps'} onclick={() => (tab = 'apps')}>apps</button>
		<button class:active={tab === 'third-party'} onclick={() => (tab = 'third-party')}>
			third-party
		</button>
	</nav>

	{#if error}
		<p class="notice error mono">[ error ] {error}</p>
	{/if}

	{#if tab === 'platform'}
		<section class="panel">
			<div class="panel-head mono"><span>[ platform ]</span><span>SpectrumDesktop</span></div>
			<div class="platform-card">
				<strong>SpectrumDesktop</strong>
				<p>Copyright (C) 2026 Sarah Rose. Licensed GPL-3.0-only.</p>
				<a
					class="source mono"
					href="https://github.com/SarahRoseLives/ForgeDesktop"
					target="_blank"
					rel="noreferrer"
				>
					[ source code ]
				</a>
			</div>
			<div class="panel-head mono"><span>[ platform dependencies ]</span><span>shipped</span></div>
			<p class="help">
				The shell, API, and browser drivers include the following third-party work. Full notices
				remain in the repository and the relevant app or platform folders.
			</p>
			<div class="credit-list">
				{#each platformCredits as credit (credit.name)}
					<div class="credit-row">
						<span class="credit-name">{credit.name}</span>
						<span class="credit-license mono">{credit.license}</span>
						{#if credit.url}
							<button
								class="link-button"
								type="button"
								onclick={() => credit.url && window.open(credit.url, '_blank', 'noopener')}
							>
								upstream
							</button>
						{/if}
					</div>
				{/each}
			</div>
		</section>
	{/if}

	{#if tab === 'apps'}
		<section class="panel">
			<div class="panel-head mono">
				<span>[ catalog apps ]</span>
				<span>{selectedApp ? selectedApp.name : `${apps.length} apps`}</span>
			</div>
			{#if !selectedApp}
				<label class="search mono">
					<span>search</span>
					<input bind:value={search} placeholder="app, license, or credit" />
				</label>
			{/if}
			{#if loading}
				<p class="empty mono">[ loading ]</p>
			{:else if !visibleApps.length}
				<p class="empty mono">[ no matching apps ]</p>
			{:else}
				<div class="app-list">
					{#each visibleApps as app (app.id)}
						<article class="app-card">
							<div class="app-head">
								<div>
									<strong>{app.name}</strong>
									<span class="mono app-meta">{app.id} · v{app.version}</span>
								</div>
								<span class="license-pill mono">{app.license}</span>
							</div>
							<p class="app-copy">{app.copyright || 'Copyright owner not listed.'}</p>
							<div class="app-links mono">
								{#if app.sourceUrl}
									<button
										class="link-button"
										type="button"
										onclick={() => window.open(app.sourceUrl, '_blank', 'noopener')}
									>
										[ source ]
									</button>
								{/if}
								{#if app.licenseUrl}
									<button
										class="link-button"
										type="button"
										onclick={() => window.open(app.licenseUrl, '_blank', 'noopener')}
									>
										[ license ]
									</button>
								{/if}
								{#if app.noticeUrl}
									<button
										class="link-button"
										type="button"
										onclick={() => window.open(app.noticeUrl, '_blank', 'noopener')}
									>
										[ notice ]
									</button>
								{/if}
							</div>
							{#if app.credits?.length}
								<div class="credit-list compact">
									{#each app.credits as credit (credit.name)}
										<div class="credit-row">
											<span class="credit-name">{credit.name}</span>
											<span class="credit-license mono">
												{credit.license || 'license not listed'}
											</span>
											{#if credit.url}
												<button
													class="link-button"
													type="button"
													onclick={() =>
														credit.url && window.open(credit.url, '_blank', 'noopener')}
												>
													upstream
												</button>
											{/if}
										</div>
									{/each}
								</div>
							{:else}
								<p class="help">No app-specific third-party credit metadata is recorded.</p>
							{/if}
							{#if app.notice}
								<details class="notice-view">
									<summary class="mono">[ readable notice ]</summary>
									<pre>{app.notice}</pre>
								</details>
							{/if}
						</article>
					{/each}
				</div>
			{/if}
		</section>
	{/if}

	{#if tab === 'third-party'}
		<section class="panel">
			<div class="panel-head mono">
				<span>[ third-party ]</span><span>{thirdParty.length} credits</span>
			</div>
			<p class="help">
				Third-party credits recorded by visible catalog apps. Platform dependencies are listed under
				Platform.
			</p>
			{#if thirdParty.length}
				<div class="credit-list">
					{#each thirdParty as credit (credit.name + credit.license)}
						<div class="credit-row">
							<span class="credit-name">{credit.name} <small>· {credit.app}</small></span>
							<span class="credit-license mono">{credit.license || 'license not listed'}</span>
							{#if credit.url}
								<button
									class="link-button"
									type="button"
									onclick={() => credit.url && window.open(credit.url, '_blank', 'noopener')}
								>
									upstream
								</button>
							{/if}
						</div>
					{/each}
				</div>
			{:else}
				<p class="empty mono">[ no app credit metadata ]</p>
			{/if}
		</section>
	{/if}
</div>

<style>
	:global(body) {
		background: var(--forge-bg);
	}

	.credits {
		display: flex;
		flex-direction: column;
		gap: 10px;
		height: 100%;
		overflow: auto;
		padding: 14px;
		color: var(--forge-text);
		background:
			radial-gradient(circle at 10% 0%, rgba(251, 191, 36, 0.06), transparent 32%), var(--forge-bg);
	}

	.head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 14px;
	}

	.eyebrow {
		margin: 0;
		color: var(--forge-amber);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h1 {
		margin: 3px 0 1px;
		color: var(--forge-white);
		font:
			650 24px ui-sans-serif,
			system-ui,
			sans-serif;
		letter-spacing: -0.03em;
	}

	.sub {
		max-width: 70ch;
		margin: 0;
		color: var(--forge-text-dim);
		font-size: 9px;
		line-height: 1.5;
	}

	.tabs {
		display: flex;
		gap: 1px;
		border: 1px solid var(--forge-border);
		background: var(--forge-border);
	}

	.tabs button {
		padding: 7px 10px;
		border: 0;
		background: var(--forge-pane);
		color: var(--forge-text-dim);
		font: inherit;
		font-size: 9px;
		cursor: pointer;
	}

	.tabs button.active,
	.tabs button:hover {
		color: var(--forge-white);
		background: var(--forge-pane-raised);
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: 9px;
		padding: 10px;
		border: 1px solid var(--forge-border);
		background: rgba(12, 19, 27, 0.72);
	}

	.panel-head {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		color: var(--forge-amber);
		font-size: 9px;
	}

	.panel-head span:last-child {
		color: var(--forge-text-dim);
	}

	.platform-card {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 8px 14px;
		padding: 10px;
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
	}

	.platform-card strong {
		color: var(--forge-white);
		font-size: 13px;
	}

	.platform-card p {
		margin: 0;
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	a {
		color: var(--forge-cyan);
		font-size: 9px;
		text-decoration: none;
	}

	a:hover {
		text-decoration: underline;
	}

	.link-button {
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--forge-cyan);
		font: inherit;
		font-size: 9px;
		text-align: left;
		cursor: pointer;
	}

	.link-button:hover {
		text-decoration: underline;
	}

	.help,
	.app-copy {
		margin: 0;
		color: var(--forge-text-dim);
		font-size: 9px;
		line-height: 1.5;
	}

	.search {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--forge-text-dim);
		font-size: 8px;
	}

	.search input {
		flex: 1;
		padding: 6px 7px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-white);
		font: inherit;
		font-size: 10px;
	}

	.search input:focus {
		outline: 1px solid var(--forge-cyan);
	}

	.app-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.app-card {
		display: flex;
		flex-direction: column;
		gap: 7px;
		padding: 10px;
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
	}

	.app-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}

	.app-head strong {
		color: var(--forge-white);
		font-size: 12px;
	}

	.app-meta {
		display: block;
		margin-top: 2px;
		color: var(--forge-text-dim);
		font-size: 8px;
	}

	.license-pill {
		padding: 3px 6px;
		border: 1px solid var(--forge-border);
		color: var(--forge-amber);
		font-size: 8px;
		white-space: nowrap;
	}

	.app-links {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
	}

	.credit-list {
		display: flex;
		flex-direction: column;
		gap: 1px;
		border: 1px solid var(--forge-border);
		background: var(--forge-border);
	}

	.credit-list.compact {
		margin-top: 2px;
	}

	.credit-row {
		display: grid;
		grid-template-columns: minmax(150px, 1fr) auto auto;
		align-items: baseline;
		gap: 12px;
		padding: 6px 8px;
		background: var(--forge-pane);
		font-size: 9px;
	}

	.credit-name {
		color: var(--forge-text);
	}

	.credit-name small {
		color: var(--forge-text-dim);
		font-size: 8px;
	}

	.credit-license {
		color: var(--forge-text-dim);
		font-size: 8px;
	}

	.notice-view {
		margin-top: 2px;
		border-top: 1px solid var(--forge-border-soft);
	}

	.notice-view summary {
		padding: 7px 0 0;
		color: var(--forge-cyan);
		font-size: 8px;
		cursor: pointer;
	}

	.notice-view pre {
		max-height: 220px;
		margin: 7px 0 0;
		padding: 8px;
		overflow: auto;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-text);
		font: 9px/1.5 var(--forge-font-mono);
		white-space: pre-wrap;
	}

	.empty {
		padding: 14px;
		color: var(--forge-text-dim);
		text-align: center;
	}

	.notice.error {
		padding: 8px;
		border: 1px solid rgba(248, 113, 113, 0.4);
		color: var(--forge-red);
	}

	.action {
		padding: 6px 8px;
		border: 1px solid var(--forge-border);
		background: var(--forge-pane-raised);
		color: var(--forge-cyan);
		font: inherit;
		font-size: 9px;
		cursor: pointer;
	}

	@media (max-width: 700px) {
		.credit-row {
			grid-template-columns: 1fr auto;
		}
	}
</style>
