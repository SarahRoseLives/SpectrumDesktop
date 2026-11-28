<script lang="ts">
	import { getContext, onDestroy, onMount } from 'svelte';
	import type { CatalogApp, Session } from '../api';
	import {
		DeviceBroker,
		DEVICE_BROKER_CONTEXT,
		type AirspyLease,
		type PlutoLease,
		type HackrfLease,
		type RtlLease,
		type TncLease
	} from '../devices/device-broker';

	interface Props {
		app: CatalogApp;
		session: Session;
	}

	type SdrKind = 'rtl' | 'hackrf' | 'airspy' | 'pluto';

	type TncOptions =
		| {
				transport: 'serial';
				baudRate: number;
				dataBits?: 7 | 8;
				stopBits?: 1 | 2;
				parity?: 'none' | 'even' | 'odd';
				flowControl?: 'none' | 'hardware';
		  }
		| {
				transport: 'bluetooth';
				serviceUuid: string;
				txUuid: string;
				rxUuid: string;
		  };

	interface StreamOptions {
		kind?: SdrKind;
		frequencyHz: number;
		sampleRateHz: number;
		ppm?: number;
		autoGain?: boolean;
		gainDb?: number;
		biasTee?: boolean;
		lnaGain?: number;
		vgaGain?: number;
		amp?: boolean;
		antenna?: boolean;
		blockBytes?: number;
	}

	let { app, session }: Props = $props();
	const broker = getContext<DeviceBroker>(DEVICE_BROKER_CONTEXT);
	let frame = $state<HTMLIFrameElement | null>(null);
	let ready = $state(false);
	let appPort: MessagePort | null = null;
	let lease: RtlLease | HackrfLease | AirspyLease | PlutoLease | null = null;
	let streaming = false;
	let deviceRequest = $state<SdrKind | null>(null);
	let pendingStream: StreamOptions | null = null;
	let tncRequest = $state<TncOptions | null>(null);
	let tncLease: TncLease | null = null;
	let resolvedBase = $state<string | null>(null);
	let usingFallback = $state(false);
	let readyDeadline: ReturnType<typeof setTimeout> | undefined;
	let resolving = false;

	let appOrigin = $derived(new URL(resolvedBase ?? app.assetBase).origin);
	let lastAppBase: string | null = null;

	$effect(() => {
		const nextBase = app.assetBase;
		if (lastAppBase === null) {
			lastAppBase = nextBase;
			return;
		}
		if (nextBase === lastAppBase) return;
		lastAppBase = nextBase;
		if (session.user.role !== 'admin') return;
		void reloadForCandidate();
	});

	async function reloadForCandidate() {
		if (readyDeadline) clearTimeout(readyDeadline);
		await stopStream();
		await stopTnc();
		ready = false;
		pendingStream = null;
		deviceRequest = null;
		tncRequest = null;
		appPort?.close();
		appPort = null;
		resolvedBase = null;
		usingFallback = false;
		resolving = false;
		void resolveBase();
	}

	function fallbackBase() {
		// URL is parsed once for an origin fallback, not reactive state.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const fallback = new URL(app.assetBase);
		if (window.location.protocol === 'https:' && window.location.port === '') {
			fallback.protocol = 'https:';
			fallback.hostname = window.location.hostname;
			fallback.port = '8443';
		} else {
			fallback.protocol = window.location.protocol;
			fallback.host = window.location.host;
		}
		return fallback.toString();
	}

	let sameOriginFallback = $derived(
		usingFallback &&
			resolvedBase !== null &&
			new URL(resolvedBase).origin === window.location.origin
	);

	async function resolveBase() {
		if (resolving) return;
		resolving = true;
		const primary = app.assetBase;
		try {
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), 3000);
			try {
				await fetch(`${primary}${app.entry}`, {
					mode: 'no-cors',
					cache: 'no-store',
					signal: controller.signal
				});
			} finally {
				clearTimeout(timeout);
			}
			resolvedBase = primary;
			usingFallback = false;
		} catch {
			usingFallback = true;
			resolvedBase = fallbackBase();
		} finally {
			resolving = false;
			startReadyDeadline();
		}
	}

	function useFallback() {
		if (usingFallback) return;
		usingFallback = true;
		resolvedBase = fallbackBase();
	}

	function postTarget() {
		return sameOriginFallback ? '*' : appOrigin;
	}

	function startReadyDeadline() {
		if (readyDeadline) clearTimeout(readyDeadline);
		readyDeadline = setTimeout(() => {
			if (!ready && !usingFallback) useFallback();
		}, 5000);
	}

	function acceptsEvent(event: MessageEvent) {
		if (sameOriginFallback) return !frame || event.source === frame.contentWindow;
		return event.origin === appOrigin;
	}

	function sendError(message: string) {
		appPort?.postMessage({ type: 'forge:sdr:error', message });
	}

	function sendInit() {
		frame?.contentWindow?.postMessage(
			{
				type: 'forge:init',
				app: { id: app.id, version: app.version, capabilities: [...app.capabilities] },
				apiBase: window.location.origin,
				session: {
					id: session.user.id,
					name: session.user.name,
					role: session.user.role,
					email: session.user.email,
					mode: session.mode,
					expiresAt: session.expiresAt
				}
			},
			postTarget()
		);
	}

	function attachPort() {
		if (!frame?.contentWindow) return;
		appPort?.close();
		const channel = new MessageChannel();
		appPort = channel.port1;
		appPort.onmessage = (event: MessageEvent) => {
			const data = event.data as {
				type?: string;
				options?: StreamOptions | TncOptions;
				frequencyHz?: number;
				kind?: string;
				enabled?: boolean;
				data?: ArrayBuffer;
			};
			if (data?.type === 'forge:sdr:start' && data.options)
				void startStream(data.options as StreamOptions);
			else if (data?.type === 'forge:sdr:stop') void stopStream();
			else if (data?.type === 'forge:sdr:request-device') {
				const kind =
					data.kind === 'hackrf'
						? 'hackrf'
						: data.kind === 'airspy'
							? 'airspy'
							: data.kind === 'pluto'
								? 'pluto'
								: 'rtl';
				deviceRequest = kind;
			} else if (data?.type === 'forge:tnc:start' && data.options) {
				void requestTnc(data.options as TncOptions);
			} else if (data?.type === 'forge:tnc:stop') {
				void stopTnc();
			} else if (data?.type === 'forge:tnc:write' && data.data instanceof ArrayBuffer) {
				void writeTnc(data.data);
			} else if (data?.type === 'forge:sdr:tune' && typeof data.frequencyHz === 'number') {
				if (lease?.kind === 'rtl') {
					void lease.driver.setCenterFrequency(data.frequencyHz).catch((error) => {
						sendError(error instanceof Error ? error.message : String(error));
					});
				} else if (lease?.kind === 'hackrf') {
					void lease.driver.tune(data.frequencyHz).catch((error) => {
						sendError(error instanceof Error ? error.message : String(error));
					});
				} else if (lease?.kind === 'airspy') {
					void lease.driver.tune(data.frequencyHz).catch((error) => {
						sendError(error instanceof Error ? error.message : String(error));
					});
				} else if (lease?.kind === 'pluto') {
					void lease.driver.tune(data.frequencyHz).catch((error) => {
						sendError(error instanceof Error ? error.message : String(error));
					});
				}
			} else if (data?.type === 'forge:sdr:bias-tee' && typeof data.enabled === 'boolean') {
				if (lease?.kind !== 'rtl' && lease?.kind !== 'airspy') {
					appPort?.postMessage({
						type: 'forge:sdr:bias-tee',
						enabled: false,
						error: 'bias tee control requires an active RTL-SDR or Airspy'
					});
					return;
				}
				void lease.driver
					.setBiasTee(data.enabled)
					.then(() => {
						appPort?.postMessage({ type: 'forge:sdr:bias-tee', enabled: data.enabled });
					})
					.catch((error) => {
						appPort?.postMessage({
							type: 'forge:sdr:bias-tee',
							enabled: false,
							error: error instanceof Error ? error.message : String(error)
						});
					});
			}
		};
		frame.contentWindow.postMessage({ type: 'forge:port' }, postTarget(), [channel.port2]);
	}

	function handshake() {
		if (!resolvedBase) return;
		sendInit();
		attachPort();
		startReadyDeadline();
	}

	function tncError(message: string) {
		appPort?.postMessage({ type: 'forge:tnc:error', message });
	}

	async function requestTnc(options: TncOptions) {
		const capability = options.transport === 'serial' ? 'serial' : 'bluetooth';
		if (!app.capabilities.includes(capability)) {
			tncError(`app is not granted the ${capability} capability`);
			return;
		}
		await stopTnc();
		tncRequest = options;
	}

	async function allowTnc() {
		const options = tncRequest;
		tncRequest = null;
		if (!options) return;
		try {
			const lease =
				options.transport === 'serial'
					? await broker.openSerialTnc(options)
					: await broker.openBluetoothTnc(options);
			tncLease = lease;
			lease.onData((data) => {
				const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
				appPort?.postMessage({ type: 'forge:tnc:data', data: buffer }, [buffer]);
			});
			lease.onClose((message) => {
				if (tncLease === lease) tncLease = null;
				appPort?.postMessage({ type: 'forge:tnc:closed', message });
			});
			appPort?.postMessage({ type: 'forge:tnc:opened', info: lease.info });
		} catch (error) {
			tncError(error instanceof Error ? error.message : String(error));
		}
	}

	function cancelTnc() {
		tncRequest = null;
		tncError('TNC permission request was cancelled');
	}

	async function writeTnc(data: ArrayBuffer) {
		if (!tncLease) {
			tncError('TNC is not connected');
			return;
		}
		try {
			await tncLease.write(new Uint8Array(data));
		} catch (error) {
			tncError(error instanceof Error ? error.message : String(error));
		}
	}

	async function stopTnc() {
		const current = tncLease;
		tncLease = null;
		tncRequest = null;
		if (current) await current.close().catch(() => undefined);
		appPort?.postMessage({ type: 'forge:tnc:stopped' });
	}

	async function startStream(options: StreamOptions) {
		if (streaming) return;
		const kind: SdrKind = options.kind ?? (app.capabilities.includes('sdr.rtl') ? 'rtl' : 'hackrf');
		if (!app.capabilities.includes(`sdr.${kind}`)) {
			sendError(`app is not granted the sdr.${kind} capability`);
			return;
		}
		const device = broker.list(kind)[0];
		if (!device) {
			pendingStream = options;
			deviceRequest = kind;
			return;
		}
		streaming = true;
		try {
			if (kind === 'rtl') {
				lease = await broker.openRtl(device.key, {
					ppm: options.ppm ?? 0,
					gain: options.autoGain === false ? (options.gainDb ?? 20) : null,
					biasTee: options.biasTee
				});
				appPort?.postMessage({
					type: 'forge:sdr:started',
					kind: 'rtl',
					info: lease.info,
					sampleFormat: 'u8',
					sampleRateHz: options.sampleRateHz,
					biasTee: options.biasTee === true
				});
				void lease.driver
					.startReceive(
						(data) => {
							const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
							appPort?.postMessage({ type: 'forge:sdr:iq', data: buffer }, [buffer]);
						},
						{
							frequencyHz: options.frequencyHz,
							sampleRateHz: options.sampleRateHz,
							blockBytes: options.blockBytes ?? 8192
						}
					)
					.catch((error) => {
						if (streaming) sendError(error instanceof Error ? error.message : String(error));
					})
					.finally(() => {
						streaming = false;
						void closeLease();
						appPort?.postMessage({ type: 'forge:sdr:stopped' });
					});
			} else if (kind === 'airspy') {
				lease = await broker.openAirspy(device.key);
				const sampleRateHz = lease.info.sampleRates.includes(options.sampleRateHz)
					? options.sampleRateHz
					: lease.info.sampleRates[0];
				appPort?.postMessage({
					type: 'forge:sdr:started',
					kind: 'airspy',
					info: lease.info,
					sampleFormat: 'u16le12',
					sampleRateHz,
					sampleRates: lease.info.sampleRates,
					model: lease.info.model,
					biasTee: options.biasTee === true
				});
				void lease.driver
					.startReceive(
						(data) => {
							const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
							appPort?.postMessage({ type: 'forge:sdr:iq', data: buffer }, [buffer]);
						},
						{
							frequencyHz: options.frequencyHz,
							sampleRateHz,
							gain: options.gainDb ?? 10,
							biasTee: options.biasTee === true,
							blockBytes: options.blockBytes ?? 262144
						}
					)
					.catch((error) => {
						if (streaming) sendError(error instanceof Error ? error.message : String(error));
					})
					.finally(() => {
						streaming = false;
						void closeLease();
						appPort?.postMessage({ type: 'forge:sdr:stopped' });
					});
			} else if (kind === 'pluto') {
				lease = await broker.openPluto(device.key);
				appPort?.postMessage({
					type: 'forge:sdr:started',
					kind: 'pluto',
					info: lease.info,
					sampleFormat: 'i16le12',
					sampleRateHz: options.sampleRateHz,
					sampleRates: lease.info.sampleRates,
					model: lease.info.model
				});
				void lease.driver
					.startReceive(
						(data) => {
							const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
							appPort?.postMessage({ type: 'forge:sdr:iq', data: buffer }, [buffer]);
						},
						{
							frequencyHz: options.frequencyHz,
							sampleRateHz: options.sampleRateHz,
							gain: options.gainDb ?? 40,
							blockBytes: options.blockBytes ?? 262144
						}
					)
					.catch((error) => {
						if (streaming) sendError(error instanceof Error ? error.message : String(error));
					})
					.finally(() => {
						streaming = false;
						void closeLease();
						appPort?.postMessage({ type: 'forge:sdr:stopped' });
					});
			} else {
				lease = await broker.openHackrf(device.key);
				appPort?.postMessage({
					type: 'forge:sdr:started',
					kind: 'hackrf',
					info: lease.info,
					sampleFormat: 'i8',
					sampleRateHz: options.sampleRateHz
				});
				void lease.driver
					.startReceive(
						(data) => {
							const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
							appPort?.postMessage({ type: 'forge:sdr:iq', data: buffer }, [buffer]);
						},
						{
							frequencyHz: options.frequencyHz,
							sampleRateHz: options.sampleRateHz,
							lnaGain: options.lnaGain ?? 32,
							vgaGain: options.vgaGain ?? 20,
							amp: options.amp ?? false,
							antenna: options.antenna ?? false,
							blockBytes: options.blockBytes ?? 8192
						}
					)
					.catch((error) => {
						if (streaming) sendError(error instanceof Error ? error.message : String(error));
					})
					.finally(() => {
						streaming = false;
						void closeLease();
						appPort?.postMessage({ type: 'forge:sdr:stopped' });
					});
			}
		} catch (error) {
			streaming = false;
			await closeLease();
			sendError(error instanceof Error ? error.message : String(error));
		}
	}

	async function stopStream() {
		streaming = false;
		pendingStream = null;
		deviceRequest = null;
		if (lease) await lease.driver.stopReceive().catch(() => undefined);
		await closeLease();
		appPort?.postMessage({ type: 'forge:sdr:stopped' });
	}

	async function grantDevice() {
		if (!deviceRequest) return;
		const kind = deviceRequest;
		const retry = pendingStream;
		try {
			const info = await broker.requestDevice(kind);
			deviceRequest = null;
			pendingStream = null;
			appPort?.postMessage({ type: 'forge:sdr:device-granted', kind, info });
			if (retry) await startStream(retry);
		} catch (error) {
			deviceRequest = null;
			pendingStream = null;
			sendError(error instanceof Error ? error.message : String(error));
		}
	}

	function cancelDevice() {
		deviceRequest = null;
		pendingStream = null;
		sendError('device permission request was cancelled');
	}

	async function closeLease() {
		if (!lease) return;
		const current = lease;
		lease = null;
		await current.close().catch(() => undefined);
	}

	onMount(() => {
		const onMessage = (event: MessageEvent) => {
			if (!acceptsEvent(event)) return;
			const data = event.data as { type?: unknown } | null;
			if (data?.type === 'forge:ready') {
				ready = true;
				if (readyDeadline) clearTimeout(readyDeadline);
				sendInit();
				attachPort();
			}
		};
		window.addEventListener('message', onMessage);
		void resolveBase();
		const initTimer = setInterval(() => {
			if (!ready && resolvedBase) sendInit();
		}, 500);
		const portTimer = setTimeout(() => {
			if (!ready) attachPort();
		}, 1200);
		return () => {
			window.removeEventListener('message', onMessage);
			clearInterval(initTimer);
			clearTimeout(portTimer);
			if (readyDeadline) clearTimeout(readyDeadline);
		};
	});

	onDestroy(() => {
		void stopStream();
		void stopTnc();
		appPort?.close();
	});
</script>

<div class="dynamic-app">
	{#if !ready}
		<div class="loading mono">[ loading {app.name} ]</div>
	{/if}
	{#if deviceRequest}
		<div class="device-prompt">
			<div>
				<p>[ device permission ]</p>
				<strong>{app.name} is requesting access to a {deviceRequest} SDR.</strong>
				<span>Choose the device in your browser permission dialog.</span>
			</div>
			<div class="device-actions">
				<button onclick={grantDevice}>[ allow device ]</button>
				<button onclick={cancelDevice}>[ cancel ]</button>
			</div>
		</div>
	{/if}
	{#if tncRequest}
		<div class="device-prompt tnc-prompt">
			<div>
				<p>[ TNC permission ]</p>
				<strong>
					{app.name} is requesting access to a
					{tncRequest.transport === 'serial' ? 'serial' : 'Bluetooth LE'} TNC.
				</strong>
				<span>Choose the device in your browser permission dialog.</span>
			</div>
			<div class="device-actions">
				<button onclick={allowTnc}>[ allow ]</button>
				<button onclick={cancelTnc}>[ cancel ]</button>
			</div>
		</div>
	{/if}
	{#if resolvedBase}
		<iframe
			bind:this={frame}
			src={`${resolvedBase}${app.entry}`}
			title={app.name}
			sandbox={sameOriginFallback
				? 'allow-scripts allow-forms'
				: 'allow-scripts allow-same-origin allow-forms'}
			onload={handshake}
		></iframe>
	{/if}
</div>

<style>
	.dynamic-app {
		position: relative;
		height: 100%;
		min-height: 0;
		background: #0a0c0f;
	}

	iframe {
		display: block;
		width: 100%;
		height: 100%;
		border: 0;
		background: #0a0c0f;
	}

	.device-prompt {
		position: absolute;
		inset: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 22px;
		padding: 24px;
		background: rgba(5, 10, 14, 0.9);
		color: var(--forge-text);
	}

	.device-prompt div {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-width: 440px;
	}

	.device-prompt p {
		color: var(--forge-cyan);
		font-size: 10px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	.device-prompt strong {
		color: var(--forge-white);
		font-family: var(--forge-font-sans);
		font-size: 15px;
		font-weight: 600;
	}

	.device-prompt span {
		color: var(--forge-text-dim);
		font-size: 10px;
	}

	.device-actions {
		flex-direction: row !important;
		gap: 8px !important;
	}

	.device-actions button {
		padding: 7px 9px;
		border: 1px solid var(--forge-cyan);
		background: var(--forge-header);
		color: var(--forge-cyan);
		font-family: var(--forge-font-mono);
		font-size: 9px;
	}

	.device-actions button:hover {
		color: var(--forge-white);
	}

	.loading {
		position: absolute;
		top: 8px;
		left: 10px;
		z-index: 1;
		padding: 3px 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 9px;
		pointer-events: none;
	}
</style>
