<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import SpectrumEmblem from '../../lib/components/SpectrumEmblem.svelte';
	import Icon from '../../lib/components/Icon.svelte';

	type CapabilityStatus = 'checking' | 'supported' | 'partial' | 'unsupported' | 'unknown';

	interface Check {
		id: string;
		label: string;
		detail: string;
		status: CapabilityStatus;
	}

	interface UsbDeviceInfo {
		vendorId: number;
		productId: number;
		productName?: string;
		manufacturerName?: string;
	}

	interface SerialPortInfo {
		getInfo(): { usbVendorId?: number; usbProductId?: number };
	}

	interface CapabilityNavigator {
		userAgent: string;
		userAgentData?: {
			brands?: Array<{ brand: string; version: string }>;
			platform?: string;
			mobile?: boolean;
		};
		usb?: {
			requestDevice(options?: { filters?: Array<Record<string, unknown>> }): Promise<UsbDeviceInfo>;
		};
		serial?: {
			requestPort(): Promise<SerialPortInfo>;
		};
		gpu?: {
			requestAdapter(): Promise<object | null>;
		};
		storage?: {
			getDirectory?: () => Promise<unknown>;
		};
		locks?: unknown;
	}

	let checks = $state<Check[]>([
		{ id: 'secure-context', label: 'Secure context', detail: 'checking', status: 'checking' },
		{ id: 'webusb', label: 'WebUSB', detail: 'checking', status: 'checking' },
		{ id: 'webserial', label: 'WebSerial', detail: 'checking', status: 'checking' },
		{ id: 'webgpu', label: 'WebGPU', detail: 'checking', status: 'checking' },
		{
			id: 'shared-array-buffer',
			label: 'SharedArrayBuffer',
			detail: 'checking',
			status: 'checking'
		},
		{
			id: 'cross-origin-isolation',
			label: 'Cross-origin isolation',
			detail: 'checking',
			status: 'checking'
		},
		{ id: 'web-locks', label: 'Web Locks', detail: 'checking', status: 'checking' },
		{ id: 'opfs', label: 'Origin Private File System', detail: 'checking', status: 'checking' },
		{ id: 'webassembly', label: 'WebAssembly', detail: 'checking', status: 'checking' }
	]);

	let browser = $state('detecting...');
	let userAgent = $state('');
	let usbResult = $state('');
	let serialResult = $state('');
	let error = $state('');
	let copied = $state(false);
	let running = $state(false);

	function setCheck(id: string, status: CapabilityStatus, detail: string) {
		checks = checks.map((check) => (check.id === id ? { ...check, status, detail } : check));
	}

	function browserName(nav: CapabilityNavigator): string {
		const brands = nav.userAgentData?.brands ?? [];
		const preferred = brands.find(
			(item) =>
				item.brand.includes('Chromium') ||
				item.brand.includes('Chrome') ||
				item.brand.includes('Edge')
		);
		if (preferred) return `${preferred.brand} ${preferred.version}`;
		const ua = nav.userAgent;
		if (ua.includes('Firefox/'))
			return `Firefox ${ua.split('Firefox/')[1]?.split(' ')[0] ?? ''}`.trim();
		if (ua.includes('Chrome/'))
			return `Chrome ${ua.split('Chrome/')[1]?.split(' ')[0] ?? ''}`.trim();
		if (ua.includes('Safari/')) return 'Safari';
		return 'unknown browser';
	}

	async function refresh() {
		running = true;
		copied = false;
		error = '';
		const nav = navigator as unknown as CapabilityNavigator;
		browser = browserName(nav);
		userAgent = nav.userAgent;

		setCheck(
			'secure-context',
			window.isSecureContext ? 'supported' : 'unsupported',
			window.isSecureContext ? 'HTTPS or localhost' : 'requires HTTPS or localhost'
		);
		setCheck(
			'webusb',
			nav.usb ? 'supported' : 'unsupported',
			nav.usb ? 'navigator.usb is present' : 'navigator.usb is not exposed'
		);
		setCheck(
			'webserial',
			nav.serial ? 'supported' : 'unsupported',
			nav.serial ? 'navigator.serial is present' : 'navigator.serial is not exposed'
		);
		setCheck(
			'shared-array-buffer',
			typeof SharedArrayBuffer === 'undefined'
				? 'unsupported'
				: window.crossOriginIsolated
					? 'supported'
					: 'partial',
			typeof SharedArrayBuffer === 'undefined'
				? 'SharedArrayBuffer is not available'
				: window.crossOriginIsolated
					? 'available in an isolated context'
					: 'constructor exists but cross-origin isolation is required for transfer'
		);
		setCheck(
			'cross-origin-isolation',
			window.crossOriginIsolated ? 'supported' : 'unsupported',
			window.crossOriginIsolated ? 'COOP/COEP active' : 'COOP/COEP headers are not active'
		);
		setCheck(
			'web-locks',
			nav.locks ? 'supported' : 'unsupported',
			nav.locks ? 'navigator.locks is present' : 'navigator.locks is not exposed'
		);
		setCheck(
			'opfs',
			typeof nav.storage?.getDirectory === 'function' ? 'supported' : 'unsupported',
			typeof nav.storage?.getDirectory === 'function'
				? 'navigator.storage.getDirectory is present'
				: 'OPFS is not exposed'
		);
		setCheck(
			'webassembly',
			typeof WebAssembly === 'object' ? 'supported' : 'unsupported',
			typeof WebAssembly === 'object' ? 'WebAssembly is present' : 'WebAssembly is not available'
		);

		if (!nav.gpu) {
			setCheck('webgpu', 'unsupported', 'navigator.gpu is not exposed');
		} else {
			setCheck('webgpu', 'checking', 'requesting adapter...');
			try {
				const adapter = await nav.gpu.requestAdapter();
				setCheck(
					'webgpu',
					adapter ? 'supported' : 'unsupported',
					adapter ? 'GPU adapter available' : 'no adapter returned'
				);
			} catch (err) {
				setCheck(
					'webgpu',
					'unsupported',
					err instanceof Error ? err.message : 'adapter request failed'
				);
			}
		}

		running = false;
	}

	async function requestUsb() {
		error = '';
		const nav = navigator as unknown as CapabilityNavigator;
		if (!nav.usb) return;
		try {
			const device = await nav.usb.requestDevice({ filters: [] });
			const vendor = device.vendorId.toString(16).padStart(4, '0');
			const product = device.productId.toString(16).padStart(4, '0');
			usbResult = `${device.manufacturerName ?? 'unknown vendor'} / ${device.productName ?? 'unnamed device'} (${vendor}:${product})`;
		} catch (err) {
			error = err instanceof Error ? err.message : 'USB device request failed';
		}
	}

	async function requestSerial() {
		error = '';
		const nav = navigator as unknown as CapabilityNavigator;
		if (!nav.serial) return;
		try {
			const port = await nav.serial.requestPort();
			const info = port.getInfo();
			const vendor = info.usbVendorId?.toString(16).padStart(4, '0') ?? 'unknown';
			const product = info.usbProductId?.toString(16).padStart(4, '0') ?? 'unknown';
			serialResult = `serial port selected (${vendor}:${product})`;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Serial port request failed';
		}
	}

	async function copyReport() {
		const report = {
			browser,
			userAgent,
			secureContext: window.isSecureContext,
			crossOriginIsolated: window.crossOriginIsolated,
			checks,
			usbResult,
			serialResult
		};
		try {
			await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
			copied = true;
			setTimeout(() => (copied = false), 1800);
		} catch {
			error = 'Clipboard access was denied';
		}
	}

	onMount(() => {
		void refresh();
	});
</script>

<svelte:head>
	<title>Capability Probe // SpectrumDesktop</title>
</svelte:head>

<main class="caps">
	<div class="caps-bg" aria-hidden="true"></div>

	<header class="caps-head mono">
		<a href={resolve('/')} class="back">[ back to spectrum ]</a>
		<span class="dim">spectrum.capability-probe / local</span>
	</header>

	<section class="caps-hero">
		<div class="hero-emblem"><SpectrumEmblem size={92} /></div>
		<div>
			<p class="eyebrow mono">[ phase 0 / browser matrix ]</p>
			<h1>System capability probe</h1>
			<p>
				Run this page in every target browser. It reports the APIs SpectrumDesktop needs for the
				desktop, SDR, and device broker. Nothing is uploaded; results stay in this tab until you
				copy them.
			</p>
		</div>
	</section>

	<section class="browser-card">
		<div>
			<span class="mono dim">browser</span>
			<strong>{browser}</strong>
		</div>
		<div class="ua mono">{userAgent || 'detecting user agent...'}</div>
		<div class="browser-actions">
			<button class="action mono" onclick={() => refresh()} disabled={running}>
				{running ? 'probing...' : '[ refresh ]'}
			</button>
			<button class="action mono" onclick={copyReport}>[ copy report ]</button>
			{#if copied}<span class="copied mono">copied</span>{/if}
		</div>
	</section>

	<section class="check-grid" aria-label="Capability results">
		{#each checks as check (check.id)}
			<article class="check-card" data-testid={`capability-${check.id}`} data-status={check.status}>
				<div class="check-top">
					<span class="status-dot {check.status}"></span>
					<strong>{check.label}</strong>
					<span class="status mono">{check.status}</span>
				</div>
				<p class="mono">{check.detail}</p>
			</article>
		{/each}
	</section>

	<section class="device-grid">
		<div class="device-card">
			<div class="device-title">
				<Icon name="radio" size={18} />
				<strong>WebUSB probe</strong>
			</div>
			<p class="mono">
				Requests a USB device from the browser. Use this with an RTL-SDR or HackRF attached.
			</p>
			<button
				class="action mono"
				onclick={requestUsb}
				disabled={checks.find((check) => check.id === 'webusb')?.status !== 'supported'}
			>
				[ request usb device ]
			</button>
			{#if usbResult}<p class="result mono">{usbResult}</p>{/if}
		</div>

		<div class="device-card">
			<div class="device-title">
				<Icon name="terminal" size={18} />
				<strong>WebSerial probe</strong>
			</div>
			<p class="mono">
				Requests a serial port from the browser. Use this with a CHIRP-compatible radio or a USB
				serial adapter.
			</p>
			<button
				class="action mono"
				onclick={requestSerial}
				disabled={checks.find((check) => check.id === 'webserial')?.status !== 'supported'}
			>
				[ request serial port ]
			</button>
			{#if serialResult}<p class="result mono">{serialResult}</p>{/if}
		</div>
	</section>

	{#if error}
		<p class="error mono">[ error ] {error}</p>
	{/if}

	<footer class="caps-foot mono">
		<span>SpectrumDesktop capability probe v0.1</span>
		<span class="dim">no data leaves this browser tab</span>
	</footer>
</main>

<style>
	.caps {
		position: fixed;
		inset: 0;
		overflow: auto;
		padding: 0 clamp(16px, 4vw, 56px) 24px;
		background:
			radial-gradient(circle at 18% 10%, rgba(34, 211, 238, 0.08), transparent 29%),
			radial-gradient(circle at 84% 82%, rgba(52, 211, 153, 0.055), transparent 31%),
			var(--forge-bg);
	}

	.caps-bg {
		position: fixed;
		inset: 0;
		background-image:
			linear-gradient(rgba(44, 49, 60, 0.18) 1px, transparent 1px),
			linear-gradient(90deg, rgba(44, 49, 60, 0.18) 1px, transparent 1px);
		background-size: 54px 54px;
		mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.65), transparent 75%);
		pointer-events: none;
	}

	.caps-head,
	.caps-hero,
	.browser-card,
	.check-grid,
	.device-grid,
	.caps-foot,
	.error {
		position: relative;
		z-index: 1;
		width: min(1180px, 100%);
		margin-left: auto;
		margin-right: auto;
	}

	.caps-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		height: 38px;
		border-bottom: 1px solid var(--forge-border-soft);
		font-size: 10px;
		color: var(--forge-text-dim);
	}

	.back {
		color: var(--forge-cyan);
	}

	.back:hover {
		color: var(--forge-white);
	}

	.caps-hero {
		display: flex;
		align-items: center;
		gap: 18px;
		padding: 26px 0 22px;
	}

	.hero-emblem {
		flex: 0 0 auto;
		width: 110px;
	}

	.eyebrow {
		margin-bottom: 6px;
		color: var(--forge-cyan);
		font-size: 10px;
		letter-spacing: 0.14em;
		text-transform: uppercase;
	}

	.caps-hero h1 {
		font-size: clamp(26px, 3.4vw, 42px);
		font-weight: 600;
		letter-spacing: -0.03em;
		color: var(--forge-white);
	}

	.caps-hero p {
		max-width: 760px;
		margin-top: 8px;
		font-size: 12px;
		line-height: 1.6;
		color: var(--forge-text);
	}

	.browser-card {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 10px 12px;
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
	}

	.browser-card > div:first-child {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 10px;
		white-space: nowrap;
	}

	.browser-card strong {
		color: var(--forge-white);
		font-size: 12px;
		font-weight: 500;
	}

	.ua {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.browser-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.action {
		padding: 6px 8px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-size: 9px;
		letter-spacing: 0.06em;
	}

	.action:hover:not(:disabled) {
		border-color: var(--forge-cyan);
		color: var(--forge-white);
	}

	.action:disabled {
		cursor: not-allowed;
		opacity: 0.45;
	}

	.copied {
		color: var(--forge-green);
		font-size: 9px;
	}

	.check-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		margin-top: 12px;
	}

	.check-card {
		padding: 11px 12px;
		border: 1px solid var(--forge-border-soft);
		background: rgba(22, 25, 31, 0.72);
	}

	.check-top {
		display: flex;
		align-items: center;
		gap: 7px;
	}

	.check-top strong {
		flex: 1;
		font-size: 12px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.status {
		font-size: 8px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--forge-text-dim);
	}

	.status-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--forge-text-dim);
	}

	.status-dot.supported {
		background: var(--forge-green);
		box-shadow: 0 0 8px rgba(16, 185, 129, 0.5);
	}

	.status-dot.partial {
		background: var(--forge-amber);
		box-shadow: 0 0 8px rgba(245, 158, 11, 0.45);
	}

	.status-dot.unsupported {
		background: var(--forge-red);
		box-shadow: 0 0 8px rgba(239, 68, 68, 0.4);
	}

	.status-dot.checking {
		background: var(--forge-pink);
		animation: forge-pulse 1s ease-in-out infinite;
	}

	.check-card p {
		margin-top: 7px;
		font-size: 9px;
		line-height: 1.5;
		color: var(--forge-text-dim);
	}

	.device-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
		margin-top: 12px;
	}

	.device-card {
		padding: 12px;
		border: 1px solid var(--forge-border);
		background: rgba(10, 12, 15, 0.45);
	}

	.device-title {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--forge-cyan);
	}

	.device-title strong {
		font-size: 12px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.device-card p {
		margin: 8px 0 10px;
		font-size: 9px;
		line-height: 1.5;
		color: var(--forge-text-dim);
	}

	.result {
		margin-top: 10px !important;
		padding: 7px;
		border: 1px solid rgba(16, 185, 129, 0.3);
		color: var(--forge-green) !important;
	}

	.error {
		margin-top: 12px;
		padding: 8px 10px;
		border: 1px solid rgba(239, 68, 68, 0.4);
		color: var(--forge-red);
		font-size: 10px;
	}

	.caps-foot {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		margin-top: 18px;
		padding-top: 10px;
		border-top: 1px solid var(--forge-border-soft);
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	@media (max-width: 900px) {
		.check-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.device-grid {
			grid-template-columns: 1fr;
		}

		.ua {
			display: none;
		}
	}

	@media (max-width: 620px) {
		.caps-hero {
			align-items: flex-start;
		}

		.hero-emblem {
			display: none;
		}

		.check-grid {
			grid-template-columns: 1fr;
		}

		.browser-card {
			flex-wrap: wrap;
		}

		.browser-actions {
			width: 100%;
		}

		.caps-foot {
			flex-direction: column;
		}
	}
</style>
