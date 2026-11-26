<script lang="ts">
	import { getContext, onDestroy, onMount } from 'svelte';
	import {
		DeviceBroker,
		DEVICE_BROKER_CONTEXT,
		type BrokerDeviceInfo,
		type HackrfLease
	} from '../devices/device-broker';
	import { loadDectCore, readDectStats, type DectModule, type DectStats } from '../dect/dect-core';
	import Icon from '../components/Icon.svelte';

	const US_CHANNELS = [
		[1921.536, 'US-0'],
		[1923.264, 'US-1'],
		[1924.992, 'US-2'],
		[1926.72, 'US-3'],
		[1928.448, 'US-4'],
		[1930.176, 'US-5'],
		[1931.904, 'US-6'],
		[1933.632, 'US-7'],
		[1935.36, 'US-8'],
		[1937.088, 'US-9']
	] as const;
	const EU_CHANNELS = [
		[1897.344, 'EU-0'],
		[1895.616, 'EU-1'],
		[1893.888, 'EU-2'],
		[1892.16, 'EU-3'],
		[1890.432, 'EU-4'],
		[1888.704, 'EU-5'],
		[1886.976, 'EU-6'],
		[1885.248, 'EU-7'],
		[1883.52, 'EU-8'],
		[1881.792, 'EU-9']
	] as const;
	const BLOCK_BYTES = 262144;

	const broker = getContext<DeviceBroker>(DEVICE_BROKER_CONTEXT);
	let usbSupported = broker.available;
	let core = $state<DectModule | null>(null);
	let device = $state<BrokerDeviceInfo | null>(null);
	let lease: HackrfLease | null = null;
	let running = $state(false);
	let loading = $state(false);
	let error = $state('');
	let status = $state('idle');
	let band = $state<'US' | 'EU'>('US');
	let channel = $state('0');
	let stats = $state<DectStats>({ packets: 0, active: 0, voice: 0, voiceFrames: 0, pcm: 0 });
	let logs = $state<{ id: number; time: string; text: string; tone: string }[]>([]);
	let logId = 0;
	let bufferPtr = 0;
	let stopRequested = false;
	let pcmRead = 0;
	let audio = $state<AudioContext | null>(null);
	let audioNode: ScriptProcessorNode | null = null;
	let audioCallbackLogged = false;
	const audioRing = new Float32Array(32768);
	let audioRead = 0;
	let audioWrite = 0;
	let audioPrimed = false;
	let lastAudioSample = 0;
	let audioUnderruns = 0;
	let audioDrops = 0;
	let voiceLostAt = 0;
	let audioState = $state('off');
	let audioGain = $state(8);
	let audioLogged = false;
	let autoScan = $state(true);
	let scanning = $state(false);
	let scanIndex = $state(0);
	let scanToken = 0;

	onMount(() => {
		append(
			usbSupported
				? 'WebUSB available. Load the decoder and start.'
				: 'WebUSB unavailable; use Chromium or Edge.',
			usbSupported ? 'normal' : 'warn'
		);
		void load();
	});

	onDestroy(() => {
		void stop();
		void audio?.close().catch(() => undefined);
	});

	function append(text: string, tone = 'normal') {
		const time = new Date().toLocaleTimeString(undefined, { hour12: false });
		logs = [...logs.slice(-120), { id: ++logId, time, text, tone }];
	}

	async function load() {
		if (loading || core) return;
		loading = true;
		try {
			core = await loadDectCore();
			append(`decoder loaded (${core ? 'wasm' : 'unknown'})`, 'ok');
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
			append(`decoder load failed: ${error}`, 'error');
		} finally {
			loading = false;
		}
	}

	async function selectDevice() {
		if (!usbSupported || running) return;
		error = '';
		try {
			device = await broker.requestDevice('hackrf');
			append(`selected ${device.name} (${device.serialNumber})`, 'ok');
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
			append(`device selection failed: ${error}`, 'error');
		}
	}

	async function start() {
		if (running || loading) return;
		error = '';
		try {
			unlockAudio();
			await load();
			if (!core) throw new Error('decoder is not loaded');
			if (!device) await selectDevice();
			if (!device) return;
			stopRequested = false;
			stats = { packets: 0, active: 0, voice: 0, voiceFrames: 0, pcm: 0 };
			core._nb_reset();
			pcmRead = 0;
			audioRead = 0;
			audioWrite = 0;
			audioPrimed = false;
			lastAudioSample = 0;
			audioUnderruns = 0;
			audioDrops = 0;
			voiceLostAt = 0;
			bufferPtr = core._malloc(BLOCK_BYTES);
			if (!bufferPtr) throw new Error('could not allocate the IQ buffer');
			lease = await broker.openHackrf(device.key);
			const [mhz] = (band === 'US' ? US_CHANNELS : EU_CHANNELS)[Number(channel)];
			append(`starting ${band}-${channel} at ${mhz.toFixed(3)} MHz / 4.608 MS/s`, 'normal');
			running = true;
			status = autoScan ? 'scanning' : 'running';
			if (autoScan) void runAutoScan(++scanToken);
			void lease.driver
				.startReceive(
					(data) => {
						if (!core || stopRequested) return;
						core.HEAP8.set(data, bufferPtr);
						core._nb_feed(bufferPtr, data.byteLength);
						stats = readDectStats(core);
						playNewPcm();
						if (stats.voice > 0) {
							voiceLostAt = 0;
							status = 'voice';
						} else if (autoScan && !scanning && running) {
							const now = performance.now();
							if (!voiceLostAt) {
								voiceLostAt = now;
							} else if (now - voiceLostAt > 1500) {
								voiceLostAt = 0;
								append('voice lost; rescanning', 'warn');
								void runAutoScan(++scanToken);
							}
						}
					},
					{
						frequencyHz: mhz * 1e6,
						sampleRateHz: 4608000,
						lnaGain: 32,
						vgaGain: 20,
						amp: false,
						antenna: false,
						blockBytes: 131072
					}
				)
				.catch((err) => {
					if (!stopRequested) {
						error = err instanceof Error ? err.message : String(err);
						append(`capture failed: ${error}`, 'error');
					}
				})
				.finally(() => {
					running = false;
					status = 'idle';
					if (bufferPtr && core) {
						core._free(bufferPtr);
						bufferPtr = 0;
					}
					void releaseLease();
				});
			append('capture started', 'ok');
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
			append(`start failed: ${error}`, 'error');
			running = false;
			status = 'idle';
			if (bufferPtr && core) {
				core._free(bufferPtr);
				bufferPtr = 0;
			}
			await releaseLease();
		}
	}

	async function stop() {
		stopRequested = true;
		scanToken += 1;
		scanning = false;
		if (lease) await lease.driver.stopReceive().catch(() => undefined);
		await releaseLease();
		running = false;
		status = 'idle';
		pcmRead = 0;
		audioRead = 0;
		audioWrite = 0;
		audioPrimed = false;
		lastAudioSample = 0;
		voiceLostAt = 0;
		append(`capture stopped (audio underruns ${audioUnderruns}, drops ${audioDrops})`);
	}

	function unlockAudio() {
		if (!audio) {
			audio = new AudioContext({ sampleRate: 8000 });
			audio.onstatechange = () => {
				audioState = audio?.state ?? 'off';
			};
			audioState = audio.state;
			audioNode = audio.createScriptProcessor(1024, 0, 1);
			audioNode.onaudioprocess = (event) => {
				if (!audioCallbackLogged) {
					audioCallbackLogged = true;
					append(`audio callback running at ${audio?.sampleRate ?? 0} Hz`, 'ok');
				}
				const out = event.outputBuffer.getChannelData(0);
				if (audioWrite - audioRead >= 1600) audioPrimed = true;
				for (let i = 0; i < out.length; i += 1) {
					if (audioPrimed && audioRead < audioWrite) {
						lastAudioSample = audioRing[audioRead & (audioRing.length - 1)];
						out[i] = lastAudioSample;
						audioRead += 1;
					} else {
						if (audioPrimed) audioUnderruns += 1;
						lastAudioSample *= 0.999;
						out[i] = lastAudioSample;
					}
				}
			};
			audioNode.connect(audio.destination);
		}
		if (audio.state !== 'running') {
			void audio
				.resume()
				.then(() => {
					audioState = audio?.state ?? 'off';
					append(`audio output enabled at ${audio?.sampleRate ?? 0} Hz`, 'ok');
				})
				.catch((err) =>
					append(`audio resume failed: ${err instanceof Error ? err.message : String(err)}`, 'warn')
				);
		}
	}

	function playNewPcm() {
		if (!core || !audio) return;
		const total = core._nb_pcm_count();
		if (total <= pcmRead) return;
		const ptr = core._nb_pcm_ptr();
		const count = total - pcmRead;
		if (ptr && count > 0) {
			const samples = new Int16Array(core.HEAP16.buffer, ptr + pcmRead * 2, count);
			if (!audioLogged) {
				audioLogged = true;
				let peak = 0;
				for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
				append(`audio ${audio.state}; first PCM ${count} samples peak ${peak}`, 'ok');
			}
			for (let i = 0; i < samples.length; i += 1) {
				const next = audioWrite + 1;
				if (next - audioRead > audioRing.length) {
					audioRead += 1;
					audioDrops += 1;
				}
				audioRing[audioWrite & (audioRing.length - 1)] = Math.tanh((samples[i] / 32768) * 32);
				audioWrite = next;
			}
		}
		pcmRead = total;
	}

	function sleep(ms: number) {
		return new Promise<void>((resolve) => setTimeout(resolve, ms));
	}

	async function runAutoScan(token: number) {
		if (!lease || !core) return;
		scanning = true;
		while (!stopRequested && running && token === scanToken) {
			const channels = band === 'US' ? US_CHANNELS : EU_CHANNELS;
			const current = scanIndex % channels.length;
			const [mhz, label] = channels[current];
			await lease.driver.tune(mhz * 1e6).catch(() => undefined);
			core._nb_reset();
			pcmRead = 0;
			stats = { packets: 0, active: 0, voice: 0, voiceFrames: 0, pcm: 0 };
			status = 'scanning';
			append(`scan ${label} / ${mhz.toFixed(3)} MHz`);
			await sleep(1200);
			if (stopRequested || token !== scanToken) break;
			stats = readDectStats(core);
			if (stats.voice > 0) {
				status = 'voice';
				scanning = false;
				append(`voice parts found on ${label}`, 'ok');
				return;
			}
			if (stats.voiceFrames > 0) {
				append(`${label}: voice frames without a voice part; continuing scan`, 'warn');
			}
			scanIndex = (current + 1) % channels.length;
		}
		scanning = false;
	}

	async function releaseLease() {
		if (!lease) return;
		const current = lease;
		lease = null;
		await current.close().catch(() => undefined);
	}

	function channelLabel(value: string) {
		const channels = band === 'US' ? US_CHANNELS : EU_CHANNELS;
		const row = channels[Number(value)];
		return row ? `${row[1]} / ${row[0].toFixed(3)} MHz` : value;
	}

	function setBand(next: 'US' | 'EU') {
		if (running) return;
		band = next;
		channel = '0';
	}
</script>

<div class="dect-test">
	<header class="app-head">
		<div>
			<p class="mono eyebrow">[ dedective ]</p>
			<h2>DeDECTive narrowband probe</h2>
			<p class="sub">G.721 DECT decoder over shell-owned HackRF WebUSB.</p>
		</div>
		<span class:ready={status === 'voice'} class:running={status === 'running'} class="state mono">
			[{status}]
		</span>
	</header>

	<div class="toolbar mono">
		<button class="action" disabled={running || !usbSupported} onclick={selectDevice}>
			<Icon name="radio" size={14} /> select hackrf
		</button>
		<button class="action primary" disabled={running || !usbSupported || loading} onclick={start}>
			<Icon name="wave" size={14} /> start capture
		</button>
		<button class="action" disabled={!running} onclick={stop}>[ stop ]</button>
		<button class="action" disabled={loading} onclick={load}>
			{core ? '[ reload ]' : '[ load decoder ]'}
		</button>
	</div>

	{#if !usbSupported}
		<div class="notice bad mono">
			WebUSB is unavailable. Use Chromium or Edge on localhost or HTTPS.
		</div>
	{:else if !device}
		<div class="notice mono">
			Select a HackRF, choose a DECT channel, then start. A call should be active on the phones.
		</div>
	{:else}
		<div class="notice mono">
			Voice parts appear only during an active call between a handset and the base. Idle
			registration and beacons have packets but no voice. Use auto scan unless you know the call
			channel. Encrypted DECT calls can produce frames but no intelligible audio; disable handset
			encryption for lab decoding.
		</div>
		<div class="device mono">
			<span><Icon name="radio" size={13} /> {device.name}</span>
			<span>{device.serialNumber}</span>
			<span>{device.manufacturer}</span>
		</div>
	{/if}

	<div class="controls mono">
		<label class="check">
			<input bind:checked={autoScan} type="checkbox" disabled={running} />
			auto scan
		</label>
		<label>
			band
			<select bind:value={band} onchange={() => setBand(band)} disabled={running}>
				<option value="US">US 1920</option>
				<option value="EU">EU 1880</option>
			</select>
		</label>
		<label>
			channel
			<select bind:value={channel} disabled={running}>
				{#each band === 'US' ? US_CHANNELS : EU_CHANNELS as row, index (row[1])}
					<option value={String(index)}>{channelLabel(String(index))}</option>
				{/each}
			</select>
		</label>
		<label class="gain">
			gain
			<input bind:value={audioGain} type="range" min="1" max="32" step="1" />
			<span>{audioGain}×</span>
		</label>
		<span class="hint">
			sample rate 4.608 MS/s · {scanning
				? `scanning channel ${scanIndex + 1}/10`
				: 'narrowband core'}
		</span>
	</div>

	{#if error}<div class="notice bad mono" role="alert">{error}</div>{/if}

	<section class="stats">
		<div>
			<span class="mono">packets</span><strong data-metric="packets">{stats.packets}</strong>
		</div>
		<div><span class="mono">parts</span><strong data-metric="active">{stats.active}</strong></div>
		<div>
			<span class="mono">voice parts</span><strong data-metric="voice">{stats.voice}</strong>
		</div>
		<div>
			<span class="mono">voice frames</span><strong data-metric="voiceFrames">
				{stats.voiceFrames}
			</strong>
		</div>
		<div><span class="mono">pcm samples</span><strong>{stats.pcm}</strong></div>
		<div>
			<span class="mono">core</span><strong>
				{core ? 'loaded' : loading ? 'loading' : 'not loaded'}
			</strong>
		</div>
		<div><span class="mono">audio</span><strong>{audioState}</strong></div>
	</section>

	<div class="log-head mono"><span>[ decoder log ]</span><span>{logs.length} lines</span></div>
	<div class="log mono">
		{#each logs as line (line.id)}
			<div
				class:ok={line.tone === 'ok'}
				class:warn={line.tone === 'warn'}
				class:error={line.tone === 'error'}
			>
				<span class="time">{line.time}</span><span>{line.text}</span>
			</div>
		{/each}
	</div>
</div>

<style>
	.dect-test {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		overflow: auto;
		background:
			linear-gradient(180deg, rgba(139, 92, 246, 0.05), transparent 34%), var(--forge-pane);
		color: var(--forge-text);
	}
	.app-head {
		display: flex;
		justify-content: space-between;
		gap: 16px;
		padding: 18px 20px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
	}
	.eyebrow {
		color: var(--forge-violet);
		font-size: 9px;
		letter-spacing: 0.12em;
	}
	h2 {
		margin-top: 4px;
		color: var(--forge-white);
		font-size: 20px;
		font-weight: 600;
	}
	.sub {
		margin-top: 3px;
		color: var(--forge-text-dim);
		font-size: 10px;
	}
	.state {
		align-self: flex-start;
		padding: 3px 6px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 9px;
		letter-spacing: 0.08em;
	}
	.state.running {
		color: var(--forge-cyan);
		border-color: rgba(6, 182, 212, 0.35);
	}
	.state.ready {
		color: var(--forge-green);
		border-color: rgba(16, 185, 129, 0.35);
	}
	.toolbar,
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 10px 20px;
		border-bottom: 1px solid var(--forge-border-soft);
	}
	.controls label {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.controls select {
		height: 27px;
		padding: 0 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}
	.hint {
		color: var(--forge-text-dim);
		font-size: 9px;
	}
	.action {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 28px;
		padding: 0 9px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text);
		font-family: var(--forge-font-mono);
		font-size: 9px;
		letter-spacing: 0.06em;
	}
	.action:hover:not(:disabled) {
		border-color: var(--forge-violet);
		color: var(--forge-white);
	}
	.action.primary {
		border-color: rgba(139, 92, 246, 0.45);
		background: rgba(139, 92, 246, 0.1);
		color: var(--forge-violet);
	}
	.action:disabled {
		opacity: 0.4;
	}
	.device {
		display: flex;
		gap: 14px;
		margin: 12px 20px 0;
		padding: 9px 10px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 10px;
	}
	.device span:first-child {
		color: var(--forge-white);
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
		gap: 8px;
		margin: 14px 20px 0;
		padding: 12px;
		border: 1px solid rgba(139, 92, 246, 0.25);
		background: rgba(139, 92, 246, 0.04);
	}
	.stats div {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.stats span {
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.stats strong {
		color: var(--forge-white);
		font-size: 16px;
		font-weight: 500;
	}
	.notice {
		margin: 12px 20px 0;
		padding: 9px 10px;
		border: 1px solid var(--forge-border-soft);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 10px;
		line-height: 1.5;
	}
	.notice.bad {
		border-color: rgba(239, 68, 68, 0.35);
		color: var(--forge-red);
	}
	.log-head {
		display: flex;
		justify-content: space-between;
		padding: 12px 20px 6px;
		color: var(--forge-text-dim);
		font-size: 9px;
		letter-spacing: 0.08em;
	}
	.log {
		flex: 1;
		min-height: 90px;
		margin: 0 20px 18px;
		padding: 9px;
		overflow: auto;
		border: 1px solid var(--forge-border-soft);
		background: #080a0d;
		color: var(--forge-text-dim);
		font-size: 10px;
		line-height: 1.65;
	}
	.log div {
		display: flex;
		gap: 8px;
	}
	.log .time {
		flex: 0 0 auto;
		color: var(--forge-border);
	}
	.log .ok {
		color: var(--forge-green);
	}
	.log .warn {
		color: var(--forge-amber);
	}
	.log .error {
		color: var(--forge-red);
	}
</style>
