<script lang="ts">
	import { getContext, onDestroy, onMount } from 'svelte';
	import type { CatalogApp, Session } from '../api';
	import { DeviceBroker, DEVICE_BROKER_CONTEXT, type HackrfLease } from '../devices/device-broker';

	interface Props {
		app: CatalogApp;
		session: Session;
	}

	interface StreamOptions {
		frequencyHz: number;
		sampleRateHz: number;
		lnaGain: number;
		vgaGain: number;
		amp: boolean;
		antenna: boolean;
		blockBytes?: number;
	}

	let { app, session }: Props = $props();
	const broker = getContext<DeviceBroker>(DEVICE_BROKER_CONTEXT);
	let frame = $state<HTMLIFrameElement | null>(null);
	let ready = $state(false);
	let appPort: MessagePort | null = null;
	let lease: HackrfLease | null = null;
	let streaming = false;

	let appOrigin = $derived(new URL(app.assetBase).origin);

	function sendError(message: string) {
		appPort?.postMessage({ type: 'forge:sdr:error', message });
	}

	function sendInit() {
		frame?.contentWindow?.postMessage(
			{
				type: 'forge:init',
				app: { id: app.id, version: app.version, capabilities: [...app.capabilities] },
				session: {
					id: session.user.id,
					name: session.user.name,
					role: session.user.role,
					email: session.user.email,
					mode: session.mode,
					expiresAt: session.expiresAt
				}
			},
			appOrigin
		);
	}

	function attachPort() {
		if (!frame?.contentWindow) return;
		appPort?.close();
		const channel = new MessageChannel();
		appPort = channel.port1;
		appPort.onmessage = (event: MessageEvent) => {
			const data = event.data as { type?: string; options?: StreamOptions; frequencyHz?: number };
			if (data?.type === 'forge:sdr:start' && data.options) void startStream(data.options);
			else if (data?.type === 'forge:sdr:stop') void stopStream();
			else if (data?.type === 'forge:sdr:tune' && typeof data.frequencyHz === 'number') {
				void lease?.driver.tune(data.frequencyHz).catch((error) => {
					sendError(error instanceof Error ? error.message : String(error));
				});
			}
		};
		frame.contentWindow.postMessage({ type: 'forge:port' }, appOrigin, [channel.port2]);
	}

	function handshake() {
		sendInit();
		attachPort();
	}

	async function startStream(options: StreamOptions) {
		if (streaming) return;
		if (!app.capabilities.includes('sdr.hackrf')) {
			sendError('app is not granted the sdr.hackrf capability');
			return;
		}
		const device = broker.list('hackrf')[0];
		if (!device) {
			sendError('No HackRF is granted. Open HackRF Test once to pair the device.');
			return;
		}
		streaming = true;
		try {
			lease = await broker.openHackrf(device.key);
			appPort?.postMessage({ type: 'forge:sdr:started', info: lease.info });
			void lease.driver
				.startReceive(
					(data) => {
						const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
						appPort?.postMessage({ type: 'forge:sdr:iq', data: buffer }, [buffer]);
					},
					{
						frequencyHz: options.frequencyHz,
						sampleRateHz: options.sampleRateHz,
						lnaGain: options.lnaGain,
						vgaGain: options.vgaGain,
						amp: options.amp,
						antenna: options.antenna,
						blockBytes: options.blockBytes ?? 131072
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
		} catch (error) {
			streaming = false;
			await closeLease();
			sendError(error instanceof Error ? error.message : String(error));
		}
	}

	async function stopStream() {
		streaming = false;
		if (lease) await lease.driver.stopReceive().catch(() => undefined);
		await closeLease();
		appPort?.postMessage({ type: 'forge:sdr:stopped' });
	}

	async function closeLease() {
		if (!lease) return;
		const current = lease;
		lease = null;
		await current.close().catch(() => undefined);
	}

	onMount(() => {
		const onMessage = (event: MessageEvent) => {
			if (event.origin !== appOrigin) return;
			const data = event.data as { type?: unknown } | null;
			if (data?.type === 'forge:ready') {
				ready = true;
				sendInit();
				attachPort();
			}
		};
		window.addEventListener('message', onMessage);
		const initTimer = setInterval(() => {
			if (!ready) sendInit();
		}, 500);
		const portTimer = setTimeout(() => {
			if (!ready) attachPort();
		}, 1200);
		return () => {
			window.removeEventListener('message', onMessage);
			clearInterval(initTimer);
			clearTimeout(portTimer);
		};
	});

	onDestroy(() => {
		void stopStream();
		appPort?.close();
	});
</script>

<div class="dynamic-app">
	{#if !ready}
		<div class="loading mono">[ loading {app.name} ]</div>
	{/if}
	<iframe
		bind:this={frame}
		src={`${app.assetBase}${app.entry}`}
		title={app.name}
		sandbox="allow-scripts allow-same-origin allow-forms"
		onload={handshake}
	></iframe>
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
