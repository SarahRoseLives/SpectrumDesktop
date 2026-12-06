<script lang="ts">
	import { onMount } from 'svelte';
	import {
		changePassword,
		createWorkspacePreset,
		deleteAccountBackground,
		deleteWorkspacePreset,
		getAccountPreferences,
		getAccountSessions,
		getAppSettingsList,
		getWorkspacePreset,
		getWorkspacePresets,
		resendEmailVerification,
		revokeAccountSession,
		revokeOtherAccountSessions,
		saveAccountPreferences,
		uploadAccountBackground,
		type AccountSession,
		type AppSettings,
		type WorkspacePresetSummary,
		type Session
	} from '../api';
	import type { DesktopStore } from '../desktop/desktop.svelte';
	import Icon from '../components/Icon.svelte';
	import { applyUiScale, UI_SCALE_OPTIONS } from '../accessibility';
	import { DESKTOP_THEMES, applyThemeVars, themeById } from '../desktop/themes';
	import BillingPanel from '../components/BillingPanel.svelte';

	interface Props {
		store: DesktopStore;
		session: Session;
		onOpen: (appId: string) => void;
	}

	let { store, session, onOpen }: Props = $props();
	const sections = ['desktop', 'customize', 'accessibility', 'devices', 'plan', 'account'] as const;
	let section = $state<(typeof sections)[number]>('desktop');
	let webusb = $state(false);
	let webserial = $state(false);
	let webgpu = $state(false);
	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');
	let passwordBusy = $state(false);
	let passwordMessage = $state('');
	let passwordError = $state('');
	let clockFormat = $state<'12h' | '24h'>('12h');
	let clockBusy = $state(false);
	let clockError = $state('');
	let customizeMode = $state<'tiling' | 'windowed'>('tiling');
	let customizeGap = $state(20);
	let customizeAccent = $state('#22d3ee');
	let customizeTheme = $state('spectrum');
	let customizeWindowOpacity = $state(100);
	let customizeBackgroundUrl = $state('');
	let backgroundBusy = $state(false);
	let backgroundMessage = $state('');
	let backgroundError = $state('');
	let workspacePresets = $state<WorkspacePresetSummary[]>([]);
	let presetName = $state('');
	let presetBusy = $state('');
	let presetMessage = $state('');
	let presetError = $state('');
	let accessibilityScale = $state(100);
	let accessibilityBusy = $state(false);
	let accessibilityMessage = $state('');
	let accessibilityError = $state('');
	let customizeBusy = $state(false);
	let customizeMessage = $state('');
	let customizeError = $state('');
	let sessions = $state<AccountSession[]>([]);
	let appSettings = $state<AppSettings[]>([]);
	let appSettingsError = $state('');
	let sessionBusy = $state('');
	let sessionMessage = $state('');
	let sessionError = $state('');
	let verificationMessage = $state('');
	let verificationError = $state('');
	const accentOptions = ['#22d3ee', '#34d399', '#fbbf24', '#f472b6', '#818cf8'];

	onMount(() => {
		const nav = navigator as unknown as { usb?: unknown; serial?: unknown; gpu?: unknown };
		webusb = Boolean(nav.usb);
		webserial = Boolean(nav.serial);
		webgpu = Boolean(nav.gpu);
		customizeMode = session.desktopMode === 'windowed' ? 'windowed' : 'tiling';
		customizeGap = session.desktopGap ?? 10;
		customizeAccent = session.accent || '#22d3ee';
		customizeTheme = 'spectrum';
		accessibilityScale = session.uiScale ?? 100;
		clockFormat = session.clockFormat === '24h' ? '24h' : '12h';
		const onClockFormat = (event: Event) => {
			const value = (event as CustomEvent<string>).detail;
			if (value === '12h' || value === '24h') clockFormat = value;
		};
		window.addEventListener('forge:clock-format', onClockFormat);
		const requested = sessionStorage.getItem('forge.settings.section');
		if (requested && sections.includes(requested as (typeof sections)[number])) {
			section = requested as (typeof sections)[number];
			sessionStorage.removeItem('forge.settings.section');
		}
		const onSettingsSection = (event: Event) => {
			const value = (event as CustomEvent<string>).detail;
			if (sections.includes(value as (typeof sections)[number])) {
				section = value as (typeof sections)[number];
			}
		};
		window.addEventListener('forge:settings-section', onSettingsSection);
		const onAppearance = () => {
			void loadCustomization();
		};
		window.addEventListener('forge:appearance-changed', onAppearance);
		if (session.mode === 'account') {
			void loadCustomization();
			void loadSessions();
			if (session.premium) {
				void loadAppSettings();
				void loadWorkspacePresets();
			}
		}
		return () => {
			window.removeEventListener('forge:clock-format', onClockFormat);
			window.removeEventListener('forge:settings-section', onSettingsSection);
			window.removeEventListener('forge:appearance-changed', onAppearance);
		};
	});

	async function loadCustomization() {
		try {
			const preferences = await getAccountPreferences();
			customizeMode = preferences.desktopMode;
			customizeGap = preferences.desktopGap;
			customizeAccent = preferences.accent;
			customizeTheme = preferences.desktopTheme ?? 'spectrum';
			customizeWindowOpacity = preferences.windowOpacity ?? 100;
			customizeBackgroundUrl = preferences.backgroundUrl ?? '';
			accessibilityScale = preferences.uiScale ?? session.uiScale ?? 100;
			clockFormat = preferences.clockFormat === '24h' ? '24h' : '12h';
			applyUiScale(accessibilityScale);
		} catch {
			// Keep the session values when preferences are temporarily unavailable.
		}
	}

	async function chooseClockFormat(value: '12h' | '24h') {
		if (clockBusy || value === clockFormat) return;
		const previous = clockFormat;
		clockFormat = value;
		clockError = '';
		clockBusy = true;
		session.clockFormat = value;
		window.dispatchEvent(new CustomEvent('forge:clock-format', { detail: value }));
		try {
			const preferences = await getAccountPreferences();
			await saveAccountPreferences({ ...preferences, clockFormat: value });
		} catch (err) {
			clockFormat = previous;
			session.clockFormat = previous;
			window.dispatchEvent(new CustomEvent('forge:clock-format', { detail: previous }));
			clockError = err instanceof Error ? err.message : 'could not save clock format';
		} finally {
			clockBusy = false;
		}
	}

	async function saveCustomization() {
		customizeBusy = true;
		customizeError = '';
		customizeMessage = '';
		try {
			await saveAccountPreferences({
				desktopMode: customizeMode,
				desktopGap: customizeGap,
				accent: customizeAccent,
				desktopTheme: customizeTheme,
				uiScale: accessibilityScale,
				clockFormat: session.clockFormat ?? clockFormat,
				windowOpacity: session.premium ? customizeWindowOpacity : 100,
				onboardingCompleted: true
			});
			store.setAllModes(customizeMode);
			store.setGap(customizeGap);
			document.documentElement.style.setProperty('--forge-cyan', customizeAccent);
			applyThemeVars(themeById(customizeTheme));
			document.documentElement.style.setProperty('--forge-cyan', customizeAccent);
			window.dispatchEvent(new CustomEvent('forge:appearance-changed'));
			customizeMessage = 'customization saved';
		} catch (err) {
			customizeError = err instanceof Error ? err.message : 'could not save customization';
		} finally {
			customizeBusy = false;
		}
	}

	async function loadWorkspacePresets() {
		if (!session.premium) return;
		try {
			workspacePresets = await getWorkspacePresets();
		} catch (err) {
			presetError = err instanceof Error ? err.message : 'could not load saved workspaces';
		}
	}

	async function uploadBackground(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		backgroundBusy = true;
		backgroundError = '';
		backgroundMessage = '';
		try {
			const result = await uploadAccountBackground(file);
			customizeBackgroundUrl = result.backgroundUrl;
			backgroundMessage = 'background uploaded';
			window.dispatchEvent(new CustomEvent('forge:appearance-changed'));
		} catch (err) {
			backgroundError = err instanceof Error ? err.message : 'could not upload background';
		} finally {
			backgroundBusy = false;
			input.value = '';
		}
	}

	async function removeBackground() {
		backgroundBusy = true;
		backgroundError = '';
		backgroundMessage = '';
		try {
			await deleteAccountBackground();
			customizeBackgroundUrl = '';
			backgroundMessage = 'background removed';
			window.dispatchEvent(new CustomEvent('forge:appearance-changed'));
		} catch (err) {
			backgroundError = err instanceof Error ? err.message : 'could not remove background';
		} finally {
			backgroundBusy = false;
		}
	}

	async function saveWorkspacePreset() {
		const name = presetName.trim();
		if (!name) {
			presetError = 'give this workspace a name';
			return;
		}
		presetBusy = 'save';
		presetError = '';
		presetMessage = '';
		try {
			await createWorkspacePreset(name, store.serialize());
			presetName = '';
			presetMessage = 'workspace saved';
			await loadWorkspacePresets();
		} catch (err) {
			presetError = err instanceof Error ? err.message : 'could not save workspace';
		} finally {
			presetBusy = '';
		}
	}

	async function applyWorkspacePreset(preset: WorkspacePresetSummary) {
		if (!window.confirm('Apply this saved workspace? Current windows will be replaced.')) return;
		presetBusy = preset.id;
		presetError = '';
		presetMessage = '';
		try {
			const saved = await getWorkspacePreset(preset.id);
			store.restoreLayout(saved.layout, store.bounds);
			presetMessage = `applied ${saved.name}`;
		} catch (err) {
			presetError = err instanceof Error ? err.message : 'could not apply workspace';
		} finally {
			presetBusy = '';
		}
	}

	async function removeWorkspacePreset(preset: WorkspacePresetSummary) {
		if (!window.confirm(`Delete saved workspace “${preset.name}”?`)) return;
		presetBusy = preset.id;
		presetError = '';
		presetMessage = '';
		try {
			await deleteWorkspacePreset(preset.id);
			await loadWorkspacePresets();
			presetMessage = 'workspace deleted';
		} catch (err) {
			presetError = err instanceof Error ? err.message : 'could not delete workspace';
		} finally {
			presetBusy = '';
		}
	}

	function previewWindowOpacity() {
		if (!session.premium) return;
		document.documentElement.style.setProperty(
			'--forge-window-opacity',
			String(customizeWindowOpacity / 100)
		);
	}

	function chooseScale(value: number) {
		accessibilityScale = value;
		accessibilityMessage = '';
		accessibilityError = '';
		applyUiScale(value);
	}

	async function saveAccessibility() {
		accessibilityBusy = true;
		accessibilityMessage = '';
		accessibilityError = '';
		try {
			await saveAccountPreferences({
				desktopMode: customizeMode,
				desktopGap: customizeGap,
				accent: customizeAccent,
				uiScale: accessibilityScale,
				clockFormat: session.clockFormat ?? clockFormat,
				windowOpacity: session.premium ? customizeWindowOpacity : 100,
				onboardingCompleted: true
			});
			applyUiScale(accessibilityScale);
			accessibilityMessage = `display scale saved at ${accessibilityScale}%`;
		} catch (err) {
			accessibilityError =
				err instanceof Error ? err.message : 'could not save accessibility settings';
		} finally {
			accessibilityBusy = false;
		}
	}

	function deviceLabel(userAgent: string) {
		const browser = /Edg\//.test(userAgent)
			? 'Edge'
			: /Chrome\//.test(userAgent)
				? 'Chrome'
				: /Firefox\//.test(userAgent)
					? 'Firefox'
					: /Safari\//.test(userAgent)
						? 'Safari'
						: 'Browser';
		const platform = /Windows/.test(userAgent)
			? 'Windows'
			: /Mac OS/.test(userAgent)
				? 'macOS'
				: /Android/.test(userAgent)
					? 'Android'
					: /Linux/.test(userAgent)
						? 'Linux'
						: 'unknown device';
		return `${browser} on ${platform}`;
	}

	async function loadAppSettings() {
		if (!session.premium) return;
		appSettingsError = '';
		try {
			appSettings = await getAppSettingsList();
		} catch (err) {
			appSettingsError = err instanceof Error ? err.message : 'could not load app sync status';
		}
	}

	async function loadSessions() {
		try {
			sessions = await getAccountSessions();
		} catch (err) {
			sessionError = err instanceof Error ? err.message : 'could not load signed-in devices';
		}
	}

	async function resendVerification() {
		verificationError = '';
		verificationMessage = '';
		try {
			const result = await resendEmailVerification();
			verificationMessage = result.alreadyVerified
				? 'email is already verified'
				: 'verification email sent';
		} catch (err) {
			verificationError = err instanceof Error ? err.message : 'could not send verification email';
		}
	}

	async function revokeSession(id: string, current: boolean) {
		if (sessionBusy) return;
		sessionBusy = id;
		sessionError = '';
		sessionMessage = '';
		try {
			await revokeAccountSession(id);
			if (current) {
				window.location.assign('/');
				return;
			}
			sessionMessage = 'device signed out';
			await loadSessions();
		} catch (err) {
			sessionError = err instanceof Error ? err.message : 'could not revoke session';
		} finally {
			sessionBusy = '';
		}
	}

	async function revokeOthers() {
		if (sessionBusy) return;
		sessionBusy = 'others';
		sessionError = '';
		sessionMessage = '';
		try {
			const revoked = await revokeOtherAccountSessions();
			sessionMessage =
				revoked === 1 ? 'signed out 1 other device' : `signed out ${revoked} other devices`;
			await loadSessions();
		} catch (err) {
			sessionError = err instanceof Error ? err.message : 'could not revoke other sessions';
		} finally {
			sessionBusy = '';
		}
	}

	async function updatePassword() {
		passwordError = '';
		passwordMessage = '';
		if (newPassword.length < 8) {
			passwordError = 'new password must be at least 8 characters';
			return;
		}
		if (newPassword !== confirmPassword) {
			passwordError = 'new password confirmation does not match';
			return;
		}
		passwordBusy = true;
		try {
			await changePassword(currentPassword, newPassword);
			currentPassword = '';
			newPassword = '';
			confirmPassword = '';
			passwordMessage = 'password updated';
		} catch (err) {
			passwordError = err instanceof Error ? err.message : 'could not change password';
		} finally {
			passwordBusy = false;
		}
	}
</script>

<div class="settings-shell">
	<div class="settings">
		<aside class="settings-nav">
			<div class="nav-head mono">[ settings ]</div>
			{#each sections as item (item)}
				{#if (item !== 'plan' || (session.mode === 'account' && session.user.role !== 'admin')) && (item !== 'customize' || session.mode === 'account') && (item !== 'accessibility' || session.mode === 'account')}
					<button
						class:active={section === item}
						class="nav-item mono"
						onclick={() => (section = item)}
					>
						<span class="nav-bracket">[</span>{item}<span class="nav-bracket">]</span>
					</button>
				{/if}
			{/each}
			<div class="nav-foot mono">spectrum 0.3.0</div>
		</aside>

		<section class="settings-body">
			{#if section === 'desktop'}
				<div class="section-head">
					<p class="eyebrow mono">[ desktop ]</p>
					<h2>Workspace behavior</h2>
					<p>These controls change the live desktop state.</p>
				</div>

				<div class="setting-row">
					<div>
						<strong>Layout mode</strong>
						<span>Global tiling or floating windows</span>
					</div>
					<button class="action mono" onclick={() => store.toggleWorkspaceMode()}>
						{store.mode === 'tiling' ? '[ TILING ]' : '[ WINDOWED ]'}
					</button>
				</div>

				<div class="setting-row">
					<div>
						<strong>Workspace</strong>
						<span>{store.activeWorkspace} / 9 active</span>
					</div>
					<span class="value mono">{store.windows.length} windows</span>
				</div>

				{#if session.mode === 'account'}
					<div class="setting-row">
						<div>
							<strong>Top bar clock</strong>
							<span>Local time is 12-hour by default; UTC is always shown beside it</span>
						</div>
						<div class="segmented" role="group" aria-label="Top bar clock format">
							<button
								class="segment mono"
								class:selected={clockFormat === '12h'}
								aria-pressed={clockFormat === '12h'}
								disabled={clockBusy}
								onclick={() => chooseClockFormat('12h')}
							>
								12H
							</button>
							<button
								class="segment mono"
								class:selected={clockFormat === '24h'}
								aria-pressed={clockFormat === '24h'}
								disabled={clockBusy}
								onclick={() => chooseClockFormat('24h')}
							>
								24H
							</button>
						</div>
					</div>
					{#if clockError}<p class="password-error mono">[ error ] {clockError}</p>{/if}
				{/if}

				<div class="setting-row">
					<div>
						<strong>Reset layout</strong>
						<span>Restore the master-stack preset</span>
					</div>
					<button class="action mono" onclick={() => store.resetLayout()}>[ reset ]</button>
				</div>

				{#if session.user.role === 'admin'}
					<div class="setting-row">
						<div>
							<strong>Admin</strong>
							<span>Users, sessions, audit, and release notices</span>
						</div>
						<button class="action mono" onclick={() => onOpen('admin')}>[ open ]</button>
					</div>
				{/if}
			{:else if section === 'customize'}
				<div class="section-head">
					<p class="eyebrow mono">[ customize ]</p>
					<h2>Desktop appearance</h2>
					<p>Choose how your windows and controls look across all workspaces.</p>
				</div>

				<div class="customize-block">
					<div class="setting-row">
						<div>
							<strong>Window layout</strong>
							<span>Applied to every workspace</span>
						</div>
						<div class="segmented">
							<button
								class:selected={customizeMode === 'tiling'}
								class="segment mono"
								onclick={() => (customizeMode = 'tiling')}
							>
								TILED
							</button>
							<button
								class:selected={customizeMode === 'windowed'}
								class="segment mono"
								onclick={() => (customizeMode = 'windowed')}
							>
								WINDOWED
							</button>
						</div>
					</div>

					<div class="setting-row">
						<div>
							<strong>Window gap</strong>
							<span>Space around and between tiled windows</span>
						</div>
						<div class="range-control">
							<input type="range" min="0" max="32" step="1" bind:value={customizeGap} />
							<strong class="value mono">{customizeGap}px</strong>
						</div>
					</div>

					<div class="setting-row">
						<div>
							<strong>Accent color</strong>
							<span>Highlights controls and active surfaces</span>
						</div>
						<div class="accent-controls">
							{#each accentOptions as color (color)}
								<button
									class="accent-swatch"
									class:selected={customizeAccent.toLowerCase() === color}
									style={`--swatch:${color}`}
									title={color}
									aria-label={`Use ${color} accent`}
									onclick={() => (customizeAccent = color)}
								></button>
							{/each}
							<input
								class="accent-picker"
								type="color"
								bind:value={customizeAccent}
								title="Custom accent color"
							/>
						</div>
					</div>
				</div>

				<div class="advanced-customization">
					<div class="advanced-head mono">
						<span>[ advanced customization ]</span>
						<span class="premium-chip">premium</span>
					</div>
					{#if session.premium}
						<div class="theme-gallery">
							<div class="setting-row advanced-row">
								<div>
									<strong>Desktop themes</strong>
									<span>
										One-click ready-made backgrounds; your uploaded image overrides a theme
									</span>
								</div>
							</div>
							<div class="theme-grid">
								{#each DESKTOP_THEMES as theme (theme.id)}
									<button
										class="theme-card"
										class:selected={customizeTheme === theme.id}
										style:--theme-wallpaper={theme.wallpaper}
										onclick={() => {
											customizeTheme = theme.id;
											customizeAccent = theme.accent;
											applyThemeVars(theme);
											document.documentElement.style.setProperty('--forge-cyan', theme.accent);
										}}
									>
										<span class="theme-preview"></span>
										<strong>{theme.label}</strong>
										<span class="mono">{theme.accent}</span>
									</button>
								{/each}
							</div>
						</div>
						<div class="setting-row advanced-row">
							<div>
								<strong>Custom background</strong>
								<span>Private to this account · JPEG or PNG, up to 10 MB</span>
							</div>
							<div class="background-controls">
								<div
									class="background-preview"
									style:background-image={customizeBackgroundUrl
										? `url("${customizeBackgroundUrl}")`
										: 'none'}
								></div>
								<label class="file-action mono">
									{backgroundBusy ? '[ uploading ]' : '[ upload ]'}
									<input
										type="file"
										accept="image/jpeg,image/png"
										disabled={backgroundBusy}
										onchange={uploadBackground}
									/>
								</label>
								{#if customizeBackgroundUrl}
									<button
										class="text-action mono"
										disabled={backgroundBusy}
										onclick={removeBackground}
									>
										[ remove ]
									</button>
								{/if}
							</div>
						</div>
						{#if backgroundError}<p class="password-error mono">[ error ] {backgroundError}</p>{/if}
						{#if backgroundMessage}<p class="password-ok mono">[ ok ] {backgroundMessage}</p>{/if}

						<div class="setting-row advanced-row">
							<div>
								<strong>Window transparency</strong>
								<span>Applies to app windows across the desktop</span>
							</div>
							<div class="range-control">
								<input
									type="range"
									min="70"
									max="100"
									step="1"
									bind:value={customizeWindowOpacity}
									oninput={previewWindowOpacity}
								/>
								<strong class="value mono">{customizeWindowOpacity}%</strong>
							</div>
						</div>

						<div class="saved-workspaces">
							<div class="setting-row advanced-row">
								<div>
									<strong>Saved workspaces</strong>
									<span>Full desktop snapshots · applying replaces current windows</span>
								</div>
							</div>
							<div class="preset-create">
								<input
									bind:value={presetName}
									maxlength="40"
									placeholder="name this workspace"
									spellcheck="false"
								/>
								<button
									class="action mono"
									disabled={presetBusy !== ''}
									onclick={saveWorkspacePreset}
								>
									{presetBusy === 'save' ? '[ saving ]' : '[ save current desktop ]'}
								</button>
							</div>
							<div class="preset-list">
								{#each workspacePresets as preset (preset.id)}
									<div class="preset-row">
										<div>
											<strong>{preset.name}</strong>
											<span class="mono">{new Date(preset.updatedAt).toLocaleString()}</span>
										</div>
										<div class="preset-actions">
											<button
												class="text-action mono"
												disabled={presetBusy !== ''}
												onclick={() => applyWorkspacePreset(preset)}
											>
												[ apply ]
											</button>
											<button
												class="text-action mono"
												disabled={presetBusy !== ''}
												onclick={() => removeWorkspacePreset(preset)}
											>
												[ delete ]
											</button>
										</div>
									</div>
								{:else}
									<p class="device-note">No saved workspaces yet.</p>
								{/each}
							</div>
							{#if presetError}<p class="password-error mono">[ error ] {presetError}</p>{/if}
							{#if presetMessage}<p class="password-ok mono">[ ok ] {presetMessage}</p>{/if}
						</div>
					{:else}
						<div class="premium-lock">
							<p>
								Custom backgrounds, window transparency, and saved named workspaces are Spectrum
								Premium features. Your existing desktop customization remains free.
							</p>
							<button class="cap-link mono" onclick={() => onOpen('premium')}>
								[ unlock advanced customization ]
							</button>
						</div>
					{/if}
				</div>

				{#if customizeError}<p class="password-error mono">[ error ] {customizeError}</p>{/if}
				{#if customizeMessage}<p class="password-ok mono">[ ok ] {customizeMessage}</p>{/if}
				<button class="cap-link mono" onclick={saveCustomization} disabled={customizeBusy}>
					{customizeBusy ? '[ saving ]' : '[ save customization ]'}
				</button>
			{:else if section === 'accessibility'}
				<div class="section-head">
					<p class="eyebrow mono">[ accessibility ]</p>
					<h2>Display scale</h2>
					<p>
						Enlarge text and controls across the desktop. Layout reflows to fit the available space.
					</p>
				</div>

				<div class="customize-block">
					<div class="setting-row accessibility-row">
						<div>
							<strong>Interface scale</strong>
							<span>Text, controls, spacing, and app content</span>
						</div>
						<div class="scale-controls" role="group" aria-label="Interface scale">
							{#each UI_SCALE_OPTIONS as value (value)}
								<button
									class="scale-option mono"
									class:selected={accessibilityScale === value}
									aria-pressed={accessibilityScale === value}
									onclick={() => chooseScale(value)}
								>
									{value}%
								</button>
							{/each}
						</div>
					</div>
				</div>

				<p class="device-note">
					Current scale: <strong class="value mono">{accessibilityScale}%</strong>. Browser page
					zoom can enlarge further. Your choice is saved to this account and applied on your next
					session.
				</p>

				{#if accessibilityError}<p class="password-error mono">
						[ error ] {accessibilityError}
					</p>{/if}
				{#if accessibilityMessage}<p class="password-ok mono">
						[ ok ] {accessibilityMessage}
					</p>{/if}
				<button class="cap-link mono" onclick={saveAccessibility} disabled={accessibilityBusy}>
					{accessibilityBusy ? '[ saving ]' : '[ save accessibility ]'}
				</button>
			{:else if section === 'devices'}
				<div class="section-head">
					<p class="eyebrow mono">[ devices ]</p>
					<h2>Browser hardware support</h2>
					<p>Capabilities are detected from this browser. Hardware access is granted per device.</p>
				</div>

				<div class="device-card">
					<Icon name="radio" size={20} />
					<div>
						<strong>WebUSB</strong>
						<span>{webusb ? 'navigator.usb is available' : 'not exposed by this browser'}</span>
					</div>
					<span class:on={webusb} class="device-state mono">
						{webusb ? 'available' : 'unavailable'}
					</span>
				</div>
				<div class="device-card">
					<Icon name="terminal" size={20} />
					<div>
						<strong>WebSerial</strong>
						<span>
							{webserial ? 'navigator.serial is available' : 'not exposed by this browser'}
						</span>
					</div>
					<span class:on={webserial} class="device-state mono">
						{webserial ? 'available' : 'unavailable'}
					</span>
				</div>
				<div class="device-card">
					<Icon name="cpu" size={20} />
					<div>
						<strong>WebGPU</strong>
						<span>{webgpu ? 'navigator.gpu is available' : 'not exposed by this browser'}</span>
					</div>
					<span class:on={webgpu} class="device-state mono">
						{webgpu ? 'available' : 'unavailable'}
					</span>
				</div>
				<button
					class="cap-link mono"
					onclick={() => window.open('/capabilities', '_blank', 'noopener')}
				>
					[ open full capability probe ]
				</button>
				<p class="device-note mono">
					No SDR driver is installed yet. The capability probe is the real device check.
				</p>
			{:else if section === 'plan'}
				<div class="section-head">
					<p class="eyebrow mono">[ plan ]</p>
					<h2>Subscription</h2>
					<p>Manage your SpectrumDesktop plan and billing.</p>
				</div>
				<BillingPanel admin={session.user.role === 'admin'} />
			{:else}
				<div class="section-head">
					<p class="eyebrow mono">[ account ]</p>
					<h2>{session.user.name}</h2>
					<p>{session.user.role} / {session.mode} session</p>
				</div>
				<div class="account-card">
					<div class="account-avatar">{session.user.name.slice(0, 1).toUpperCase()}</div>
					<div class="account-rows">
						{#if session.user.email}
							<div><span>email</span><strong>{session.user.email}</strong></div>
						{/if}
						<div><span>role</span><strong>{session.user.role}</strong></div>
						<div><span>mode</span><strong>{session.mode}</strong></div>
						<div>
							<span>expires</span><strong>{new Date(session.expiresAt).toLocaleString()}</strong>
						</div>
						<div>
							<span>workspace</span><strong>
								{session.mode === 'guest' ? 'temporary' : 'saved to account'}
							</strong>
						</div>
						{#if session.mode === 'account'}
							<div>
								<span>email</span><strong class:accent-ok={session.emailVerified}>
									{session.emailVerified ? 'verified' : 'not verified'}
								</strong>
							</div>
						{/if}
					</div>
				</div>
				{#if session.mode === 'account' && !session.emailVerified}
					<div class="verification-panel">
						<p class="panel-label mono">[ email verification ]</p>
						<p class="device-note">Verify your email to make account recovery safer.</p>
						{#if verificationError}<p class="password-error mono">
								[ error ] {verificationError}
							</p>{/if}
						{#if verificationMessage}<p class="password-ok mono">
								[ ok ] {verificationMessage}
							</p>{/if}
						<button class="cap-link mono" onclick={resendVerification}>
							[ send verification email ]
						</button>
					</div>
				{/if}
				{#if session.user.role === 'admin'}
					<button class="cap-link mono" onclick={() => onOpen('admin')}>[ open admin ]</button>
				{/if}
				<div class="password-panel">
					<p class="panel-label mono">[ app settings sync ]</p>
					{#if session.premium}
						<p class="device-note">
							App preferences follow this account across devices. Changes sync when an app saves.
						</p>
						{#if appSettingsError}<p class="password-error mono">
								[ error ] {appSettingsError}
							</p>{/if}
						{#if appSettings.length}
							<p class="device-note mono">
								{appSettings.length} app{appSettings.length === 1 ? '' : 's'} · last update
								{new Date(appSettings[0].updatedAt).toLocaleString()}
							</p>
						{:else}
							<p class="device-note">
								No app settings synced yet. Open an app and change a setting.
							</p>
						{/if}
					{:else}
						<p class="device-note">
							Cloud app settings sync is included with Spectrum Premium. Apps continue to save
							locally on free accounts.
						</p>
						<button class="cap-link mono" onclick={() => onOpen('premium')}>
							[ go premium ]
						</button>
					{/if}
				</div>
				<div class="password-panel">
					<p class="panel-label mono">[ change password ]</p>
					<label class="field">
						<span class="mono">current password</span>
						<input bind:value={currentPassword} type="password" autocomplete="current-password" />
					</label>
					<label class="field">
						<span class="mono">new password</span>
						<input bind:value={newPassword} type="password" autocomplete="new-password" />
					</label>
					<label class="field">
						<span class="mono">confirm new password</span>
						<input bind:value={confirmPassword} type="password" autocomplete="new-password" />
					</label>
					{#if passwordError}<p class="password-error mono">[ error ] {passwordError}</p>{/if}
					{#if passwordMessage}<p class="password-ok mono">[ ok ] {passwordMessage}</p>{/if}
					<button class="cap-link mono" onclick={updatePassword} disabled={passwordBusy}>
						{passwordBusy ? '[ updating ]' : '[ update password ]'}
					</button>
				</div>
				<div class="session-panel">
					<div class="session-head">
						<p class="panel-label mono">[ signed-in devices ]</p>
						<button class="text-action mono" onclick={revokeOthers} disabled={sessionBusy !== ''}>
							[ sign out other devices ]
						</button>
					</div>
					{#if sessionError}<p class="password-error mono">[ error ] {sessionError}</p>{/if}
					{#if sessionMessage}<p class="password-ok mono">[ ok ] {sessionMessage}</p>{/if}
					{#each sessions as item (item.id)}
						<div class="session-row">
							<div>
								<strong>{deviceLabel(item.userAgent)}</strong>
								<span>
									last seen {new Date(item.lastSeenAt).toLocaleString()} · expires {new Date(
										item.expiresAt
									).toLocaleDateString()}
								</span>
							</div>
							{#if item.current}
								<span class="session-current mono">[ this device ]</span>
							{:else}
								<button
									class="text-action mono"
									onclick={() => revokeSession(item.id, item.current)}
									disabled={sessionBusy !== ''}
								>
									[ sign out ]
								</button>
							{/if}
						</div>
					{:else}
						<p class="device-note">No active account sessions.</p>
					{/each}
				</div>
				<p class="device-note mono">Passkeys and customer MFA are still pending.</p>
			{/if}
		</section>
	</div>
</div>

<style>
	.settings-shell {
		height: 100%;
		min-height: 0;
		container-type: inline-size;
	}

	.settings {
		display: grid;
		grid-template-columns: 150px minmax(0, 1fr);
		height: 100%;
		min-height: 0;
		background: var(--forge-pane);
	}

	.settings-nav {
		display: flex;
		flex-direction: column;
		border-right: 1px solid var(--forge-border-soft);
		background: rgba(10, 12, 15, 0.3);
	}

	.nav-head {
		padding: 11px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
		font-size: 9px;
		letter-spacing: 0.1em;
		color: var(--forge-text-dim);
	}

	.nav-item {
		padding: 9px 12px;
		border: 0;
		border-left: 2px solid transparent;
		background: transparent;
		color: var(--forge-text-dim);
		font-size: 10px;
		text-align: left;
	}

	.nav-item:hover {
		background: var(--forge-pane-raised);
		color: var(--forge-white);
	}

	.nav-item.active {
		border-left-color: var(--forge-cyan);
		background: rgba(6, 182, 212, 0.07);
		color: var(--forge-cyan);
	}

	.nav-bracket {
		opacity: 0.45;
	}

	.nav-foot {
		margin-top: auto;
		padding: 12px;
		border-top: 1px solid var(--forge-border-soft);
		font-size: 8px;
		color: var(--forge-text-dim);
	}

	.settings-body {
		overflow: auto;
		padding: clamp(16px, 3vw, 28px);
	}

	.section-head {
		margin-bottom: 20px;
	}

	.eyebrow {
		margin-bottom: 6px;
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--forge-cyan);
	}

	.section-head h2 {
		font-size: 22px;
		font-weight: 600;
		color: var(--forge-white);
	}

	.section-head p {
		margin-top: 5px;
		font-size: 11px;
		color: var(--forge-text-dim);
	}

	.setting-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 18px;
		padding: 13px 0;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.setting-row div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.setting-row strong {
		font-size: 12px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.setting-row span {
		font-family: var(--forge-font-mono);
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.value {
		color: var(--forge-text) !important;
	}

	.action {
		padding: 6px 8px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.08em;
		white-space: nowrap;
	}

	.action:hover {
		border-color: var(--forge-cyan);
		color: var(--forge-white);
	}

	.advanced-customization {
		margin-top: 18px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
	}

	.advanced-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 10px;
		border-bottom: 1px solid var(--forge-border-soft);
		color: var(--forge-cyan);
		font-size: 9px;
		text-transform: uppercase;
	}

	.premium-chip {
		padding: 2px 5px;
		border: 1px solid rgba(129, 140, 248, 0.45);
		color: #c7d2fe;
		font-size: 8px;
		letter-spacing: 0.05em;
	}

	.advanced-row {
		padding-left: 10px;
		padding-right: 10px;
	}

	.background-controls {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
		justify-content: flex-end;
	}

	.background-preview {
		width: 82px;
		height: 48px;
		border: 1px solid var(--forge-border);
		background-color: var(--forge-bg);
		background-position: center;
		background-size: cover;
	}

	.file-action {
		position: relative;
		padding: 5px 7px;
		border: 1px solid var(--forge-border);
		color: var(--forge-cyan);
		font-size: 9px;
		cursor: pointer;
	}

	.file-action:hover {
		border-color: var(--forge-cyan);
	}

	.file-action input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
	}

	.saved-workspaces {
		padding-bottom: 8px;
	}

	.preset-create {
		display: flex;
		gap: 6px;
		padding: 0 10px 8px;
	}

	.preset-create input {
		flex: 1;
		min-width: 0;
		padding: 6px 7px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.preset-create input:focus {
		outline: none;
		border-color: var(--forge-cyan);
	}

	.preset-list {
		display: flex;
		flex-direction: column;
		gap: 1px;
		padding: 0 10px;
	}

	.preset-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 7px 0;
		border-top: 1px solid var(--forge-border-soft);
	}

	.preset-row div:first-child {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.preset-row strong {
		color: var(--forge-white);
		font-size: 11px;
		font-weight: 500;
	}

	.preset-row span {
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.preset-actions {
		display: flex;
		gap: 6px;
		flex: 0 0 auto;
	}

	.premium-lock {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 14px;
		padding: 14px 10px;
		color: var(--forge-text-dim);
		font-size: 11px;
		line-height: 1.5;
	}

	.premium-lock p {
		max-width: 430px;
	}

	.theme-gallery {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
	}
	.theme-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 7px;
	}
	.theme-card {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 5px;
		padding: 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-bg);
		color: var(--forge-text-dim);
		text-align: left;
		font-size: 9px;
	}
	.theme-card.selected,
	.theme-card:hover {
		border-color: var(--forge-cyan);
		color: var(--forge-white);
	}
	.theme-preview {
		display: block;
		width: 100%;
		height: 42px;
		background: var(--theme-wallpaper);
		border: 1px solid var(--forge-border-soft);
	}
	.theme-card strong {
		color: var(--forge-white);
		font-size: 10px;
		font-weight: 500;
	}
	.theme-card .mono {
		font-size: 8px;
	}
	@media (max-width: 560px) {
		.theme-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	.customize-block {
		border-top: 1px solid var(--forge-border-soft);
	}

	.segmented {
		display: flex;
		border: 1px solid var(--forge-border);
	}

	.segment {
		padding: 6px 8px;
		border: 0;
		border-right: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 8px;
	}

	.segment:last-child {
		border-right: 0;
	}

	.segment.selected {
		background: color-mix(in srgb, var(--forge-cyan) 12%, var(--forge-header));
		color: var(--forge-cyan);
	}

	.accessibility-row {
		align-items: flex-start;
	}

	.setting-row .scale-controls {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		gap: 4px;
		justify-content: flex-end;
		max-width: 300px;
	}

	.scale-option {
		min-width: 46px;
		padding: 6px 7px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.scale-option:hover {
		border-color: var(--forge-dim);
		color: var(--forge-white);
	}

	.scale-option.selected {
		border-color: var(--forge-cyan);
		background: color-mix(in srgb, var(--forge-cyan) 12%, var(--forge-header));
		color: var(--forge-cyan);
	}

	.range-control {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 180px;
	}

	.range-control input {
		width: 130px;
		accent-color: var(--forge-cyan);
	}

	.accent-controls {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.accent-swatch {
		width: 22px;
		height: 22px;
		padding: 0;
		border: 1px solid var(--forge-border);
		background: var(--swatch);
	}

	.accent-swatch.selected {
		border-color: var(--forge-white);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--swatch) 35%, transparent);
	}

	.accent-picker {
		width: 27px;
		height: 24px;
		padding: 0;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
	}

	.device-card {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 13px;
		margin-bottom: 8px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
		color: var(--forge-cyan);
	}

	.device-card div {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.device-card strong {
		font-size: 12px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.device-card span {
		font-family: var(--forge-font-mono);
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.device-state {
		margin-left: auto;
		padding: 2px 5px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim) !important;
		font-size: 8px;
	}

	.device-state.on {
		border-color: rgba(16, 185, 129, 0.4);
		color: var(--forge-green) !important;
	}

	.device-note {
		margin-top: 14px;
		font-size: 9px;
		line-height: 1.6;
		color: var(--forge-text-dim);
	}

	.cap-link {
		margin-top: 8px;
		padding: 7px 8px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-size: 9px;
	}

	.cap-link:hover {
		border-color: var(--forge-cyan);
		color: var(--forge-white);
	}

	.account-card {
		display: flex;
		gap: 14px;
		padding: 14px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
	}

	.account-avatar {
		display: grid;
		place-items: center;
		width: 48px;
		height: 48px;
		flex: 0 0 48px;
		border: 1px solid rgba(6, 182, 212, 0.4);
		background: rgba(6, 182, 212, 0.08);
		color: var(--forge-cyan);
		font-size: 22px;
	}

	.account-rows {
		display: flex;
		flex-direction: column;
		gap: 6px;
		flex: 1;
	}

	.account-rows div {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		font-family: var(--forge-font-mono);
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.account-rows strong {
		color: var(--forge-text);
		font-weight: 500;
	}

	.account-rows strong.accent-ok {
		color: var(--forge-green);
	}

	.password-panel,
	.verification-panel,
	.session-panel {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-top: 12px;
		padding: 12px;
		border: 1px solid var(--forge-border-soft);
		background: rgba(10, 12, 15, 0.35);
	}

	.session-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}

	.session-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 8px 0;
		border-top: 1px solid var(--forge-border-soft);
	}

	.session-row > div {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.session-row strong {
		color: var(--forge-text);
		font-size: 10px;
		font-weight: 500;
	}

	.session-row span {
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	.session-current {
		color: var(--forge-green);
		white-space: nowrap;
	}

	.text-action {
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--forge-cyan);
		font-size: 9px;
		white-space: nowrap;
	}

	.text-action:hover:not(:disabled) {
		color: var(--forge-white);
		text-decoration: underline;
	}

	.panel-label {
		font-size: 9px;
		letter-spacing: 0.1em;
		color: var(--forge-text-dim);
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
		border-color: var(--forge-cyan);
	}

	.password-error,
	.password-ok {
		padding: 6px 7px;
		border: 1px solid var(--forge-border);
		font-size: 9px;
	}

	.password-error {
		border-color: rgba(239, 68, 68, 0.4);
		color: var(--forge-red);
	}

	.password-ok {
		border-color: rgba(16, 185, 129, 0.35);
		color: var(--forge-green);
	}

	@container (max-width: 620px) {
		.settings {
			grid-template-columns: 1fr;
			grid-template-rows: auto minmax(0, 1fr);
		}

		.settings-nav {
			flex-direction: row;
			overflow-x: auto;
			border-right: 0;
			border-bottom: 1px solid var(--forge-border-soft);
			scrollbar-width: none;
		}

		.settings-nav::-webkit-scrollbar {
			display: none;
		}

		.nav-head,
		.nav-foot {
			display: none;
		}

		.nav-item {
			flex: 0 0 auto;
			padding: 9px 11px;
			border-left: 0;
			border-bottom: 2px solid transparent;
			text-align: center;
			white-space: nowrap;
		}

		.nav-item.active {
			border-left-color: transparent;
			border-bottom-color: var(--forge-cyan);
		}

		.settings-body {
			min-height: 0;
		}
	}
</style>
