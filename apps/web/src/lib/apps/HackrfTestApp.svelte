<script lang="ts">
	import { getContext, onDestroy, onMount } from 'svelte';
	import {
		DeviceBroker,
		DEVICE_BROKER_CONTEXT,
		type BrokerDeviceInfo,
		type HackrfLease
	} from '../devices/device-broker';
	import type { HackrfInfo, HackrfTestResult } from '../sdr/hackrf';
	import Icon from '../components/Icon.svelte';

	interface LogLine {
		id: number;
		time: string;
		message: string;
		tone: 'normal' | 'ok' | 'warn' | 'error';
	}

	const broker = getContext<DeviceBroker>(DEVICE_BROKER_CONTEXT);
	let usbSupported = broker.available;
	let device = $state<BrokerDeviceInfo | null>(null);
	let info = $state<HackrfInfo | null>(null);
	let busy = $state(false);
	let status = $state<'idle' | 'running' | 'passed' | 'failed'>('idle');
	let error = $state('');
	let logs = $state<LogLine[]>([]);
	let result = $state<HackrfTestResult | null>(null);
	let logEl = $state<HTMLDivElement | null>(null);
	let frequencyMHz = $state('100.000');
	let sampleRate = $state('2048000');
	let lnaGain = $state('16');
	let vgaGain = $state('16');
	let amp = $state(false);
	let antenna = $state(false);
	let progress = $state('');
	let logId = 0;
	let lease: HackrfLease | null = null;

	onMount(() => {
		append(
			usbSupported
				? 'WebUSB available. Select a HackRF to begin.'
				: 'WebUSB is not exposed by this browser. Use Chromium or Edge.',
			usbSupported ? 'normal' : 'warn'
		);
	});

	onDestroy(() => {
		void closeDevice();
	});

	$effect(() => {
		if (logEl) logEl.scrollTop = logEl.scrollHeight;
	});

	function append(message: string, tone: LogLine['tone'] = 'normal') {
		const time = new Date().toLocaleTimeString(undefined, { hour12: false });
		logs = [...logs.slice(-199), { id: ++logId, time, message, tone }];
	}

	function errorMessage(err: unknown): string {
		return err instanceof Error ? err.message : String(err);
	}

	async function closeDevice() {
		if (!lease) return;
		await lease.close().catch(() => undefined);
		lease = null;
	}

	async function selectDevice() {
		if (busy || !usbSupported) return;
		error = '';
		try {
			append('opening the WebUSB device picker');
			const selected = await broker.requestDevice('hackrf');
			device = selected;
			info = {
				...selected,
				boardId: 0,
				boardName: 'HackRF',
				firmware: 'read on test',
				apiVersion: 'unknown',
				partId: 'unknown'
			};
			result = null;
			status = 'idle';
			append(`selected ${info.name} (${hex(info.vendorId)}:${hex(info.productId)})`, 'ok');
		} catch (err) {
			error = errorMessage(err);
			append(`device selection failed: ${error}`, 'error');
		}
	}

	async function runTest() {
		if (busy || !usbSupported) return;
		busy = true;
		status = 'running';
		error = '';
		result = null;
		progress = 'opening device';
		try {
			await closeDevice();
			if (!device) {
				append('no device selected; opening the WebUSB picker');
				device = await broker.requestDevice('hackrf');
				append(`selected ${device.name || 'HackRF'}`, 'ok');
			}
			const frequency = clamp(Number(frequencyMHz), 1, 7250) * 1e6;
			const rate = clamp(Number(sampleRate), 2000000, 20000000);
			const lna = clamp(Number(lnaGain), 0, 40);
			const vga = clamp(Number(vgaGain), 0, 62);
			append('opening HackRF and claiming USB interface 0');
			lease = await broker.openHackrf(device.key);
			info = lease.info;
			append(
				`${info.boardName}, firmware ${info.firmware || 'unknown'}, API ${info.apiVersion}`,
				'ok'
			);
			append(`serial ${info.serialNumber} / part ${info.partId}`);
			const test = await lease.driver.runTest({
				frequencyHz: frequency,
				sampleRateHz: rate,
				durationMs: 600,
				lnaGain: lna,
				vgaGain: vga,
				amp,
				antenna,
				onProgress: (value) => (progress = value)
			});
			result = test;
			status = test.samples > 0 ? 'passed' : 'failed';
			append(
				`${test.samples.toLocaleString()} IQ samples in ${(test.durationMs / 1000).toFixed(2)}s`,
				status === 'passed' ? 'ok' : 'error'
			);
			append(
				`non-zero samples ${((test.nonZero / Math.max(1, test.samples)) * 100).toFixed(2)}%`,
				test.nonZero > 0 ? 'ok' : 'warn'
			);
			progress = '';
		} catch (err) {
			error = errorMessage(err);
			status = 'failed';
			progress = '';
			append(`test failed: ${error}`, 'error');
		} finally {
			await closeDevice();
			busy = false;
		}
	}

	function hex(value: number): string {
		return value.toString(16).padStart(4, '0');
	}

	function formatHz(value: number): string {
		if (value >= 1000000) return `${(value / 1000000).toFixed(3)} MHz`;
		if (value >= 1000) return `${(value / 1000).toFixed(1)} kHz`;
		return `${Math.round(value)} Hz`;
	}

	function clamp(value: number, min: number, max: number): number {
		if (!Number.isFinite(value)) return min;
		return Math.min(max, Math.max(min, value));
	}
</script>

<div class="hackrf-test">
	<header class="app-head">
		<div>
			<p class="eyebrow mono">[ hackrf test ]</p>
			<h2>HackRF WebUSB diagnostic</h2>
		</div>
		<span class:ready={status === 'passed'} class:bad={status === 'failed'} class="state mono">
			[{status}]
		</span>
	</header>

	<div class="toolbar mono">
		<button class="action" disabled={busy || !usbSupported} onclick={selectDevice}>
			<Icon name="radio" size={14} /> select hackrf
		</button>
		<button class="action primary" disabled={busy || !usbSupported} onclick={runTest}>
			<Icon name="wave" size={14} /> run test
		</button>
		{#if busy}<span class="progress">[ {progress || 'working'} ]</span>{/if}
	</div>

	{#if !usbSupported}
		<div class="notice bad mono">
			WebUSB is unavailable. HackRF hardware requires Chromium or Edge on localhost or HTTPS.
		</div>
	{:else if !device}
		<div class="notice mono">
			Connect a HackRF One and use <strong>select hackrf</strong>. The browser asks for USB
			permission. No driver install is required.
		</div>
	{:else}
		<section class="device">
			<div class="device-title">
				<span class="signal"><Icon name="radio" size={16} /></span>
				<div>
					<strong>{info?.boardName ?? info?.name}</strong>
					<span class="mono">
						{info?.manufacturer} / {hex(info?.vendorId ?? 0)}:{hex(info?.productId ?? 0)}
					</span>
				</div>
			</div>
			<div class="device-grid mono">
				<div><span>serial</span><strong>{info?.serialNumber}</strong></div>
				<div><span>firmware</span><strong>{info?.firmware}</strong></div>
				<div><span>api</span><strong>{info?.apiVersion}</strong></div>
				<div><span>part id</span><strong>{info?.partId}</strong></div>
			</div>
		</section>

		<div class="controls mono">
			<label>
				<span>sample rate</span>
				<select bind:value={sampleRate} disabled={busy}>
					<option value="2048000">2.048 MS/s</option>
					<option value="2400000">2.4 MS/s</option>
					<option value="5000000">5 MS/s</option>
					<option value="10000000">10 MS/s</option>
					<option value="20000000">20 MS/s</option>
				</select>
			</label>
			<label>
				<span>center MHz</span>
				<input
					bind:value={frequencyMHz}
					type="number"
					min="1"
					max="7250"
					step="0.001"
					disabled={busy}
				/>
			</label>
			<label>
				<span>lna</span>
				<select bind:value={lnaGain} disabled={busy}>
					{#each [0, 8, 16, 24, 32, 40] as gain (gain)}
						<option value={String(gain)}>{gain} dB</option>
					{/each}
				</select>
			</label>
			<label>
				<span>vga</span>
				<select bind:value={vgaGain} disabled={busy}>
					{#each [0, 8, 16, 24, 32, 40, 48, 56, 62] as gain (gain)}
						<option value={String(gain)}>{gain} dB</option>
					{/each}
				</select>
			</label>
			<label><input bind:checked={amp} type="checkbox" disabled={busy} /> amp</label>
			<label><input bind:checked={antenna} type="checkbox" disabled={busy} /> bias tee</label>
			<button class="action" disabled={busy} onclick={selectDevice}>[ reselect ]</button>
		</div>
	{/if}

	{#if error}
		<div class="notice bad mono" role="alert">{error}</div>
	{/if}

	{#if result}
		<section class="result">
			<div class="result-grid mono">
				<div><span>iq samples</span><strong>{result.samples.toLocaleString()}</strong></div>
				<div><span>duration</span><strong>{(result.durationMs / 1000).toFixed(2)} s</strong></div>
				<div><span>bytes</span><strong>{result.bytes.toLocaleString()}</strong></div>
				<div><span>throughput</span><strong>{formatHz(result.actualSampleRate)}</strong></div>
				<div><span>I range</span><strong>{result.minI} – {result.maxI}</strong></div>
				<div><span>Q range</span><strong>{result.minQ} – {result.maxQ}</strong></div>
				<div><span>I mean</span><strong>{result.meanI.toFixed(1)}</strong></div>
				<div><span>Q mean</span><strong>{result.meanQ.toFixed(1)}</strong></div>
				<div>
					<span>non-zero</span><strong>
						{((result.nonZero / Math.max(1, result.samples)) * 100).toFixed(2)}%
					</strong>
				</div>
				<div><span>center</span><strong>{formatHz(result.actualFrequency)}</strong></div>
			</div>
		</section>
	{/if}

	<div class="log-head mono">
		<span>[ usb log ]</span><span>{logs.length} lines</span>
	</div>
	<div class="log mono" bind:this={logEl}>
		{#each logs as line (line.id)}
			<div
				class:ok={line.tone === 'ok'}
				class:warn={line.tone === 'warn'}
				class:error={line.tone === 'error'}
			>
				<span class="time">{line.time}</span>
				<span>{line.message}</span>
			</div>
		{/each}
	</div>
	<p class="notice mono">
		Driver adapted from
		<a href="https://github.com/mildsunrise/hackrf.js" target="_blank" rel="noreferrer">
			hackrf.js
		</a>
		(MIT).
	</p>
</div>

<style>
	.hackrf-test {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background:
			linear-gradient(180deg, rgba(245, 158, 11, 0.035), transparent 30%), var(--forge-pane);
		color: var(--forge-text);
		overflow: auto;
	}

	.app-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		padding: 18px 20px 12px;
		border-bottom: 1px solid var(--forge-border-soft);
	}

	.eyebrow {
		color: var(--forge-amber);
		font-size: 9px;
		letter-spacing: 0.12em;
	}

	h2 {
		margin-top: 4px;
		font-size: 20px;
		font-weight: 600;
		color: var(--forge-white);
	}

	.state {
		padding: 3px 6px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 9px;
		letter-spacing: 0.08em;
	}

	.state.ready {
		color: var(--forge-green);
		border-color: rgba(16, 185, 129, 0.35);
	}

	.state.bad {
		color: var(--forge-red);
		border-color: rgba(239, 68, 68, 0.35);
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
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.controls input,
	.controls select {
		height: 27px;
		padding: 0 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text);
		font-family: var(--forge-font-mono);
		font-size: 10px;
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
		border-color: var(--forge-amber);
		color: var(--forge-white);
	}

	.action.primary {
		border-color: rgba(245, 158, 11, 0.4);
		background: rgba(245, 158, 11, 0.08);
		color: var(--forge-amber);
	}

	.action:disabled {
		opacity: 0.4;
	}

	.progress {
		color: var(--forge-cyan);
		font-size: 9px;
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

	.notice strong {
		color: var(--forge-white);
		font-weight: 500;
	}

	.notice.bad {
		border-color: rgba(239, 68, 68, 0.35);
		color: var(--forge-red);
	}

	.device {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 14px;
		margin: 14px 20px 0;
		padding: 12px;
		border: 1px solid var(--forge-border-soft);
		background: rgba(10, 12, 15, 0.42);
	}

	.device-title {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}

	.signal {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border: 1px solid rgba(245, 158, 11, 0.35);
		background: rgba(245, 158, 11, 0.06);
		color: var(--forge-amber);
	}

	.device-title div {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.device-title strong {
		font-size: 13px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.device-title span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 9px;
		color: var(--forge-text-dim);
	}

	.device-grid,
	.result-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(128px, 1fr));
		gap: 8px;
	}

	.device-grid div,
	.result-grid div {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.device-grid span,
	.result-grid span {
		font-size: 8px;
		letter-spacing: 0.08em;
		color: var(--forge-text-dim);
		text-transform: uppercase;
	}

	.device-grid strong,
	.result-grid strong {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 10px;
		font-weight: 500;
		color: var(--forge-white);
	}

	.result {
		margin: 14px 20px 0;
		padding: 12px;
		border: 1px solid rgba(16, 185, 129, 0.28);
		background: rgba(16, 185, 129, 0.04);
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
		min-height: 100px;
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

	.notice a {
		color: var(--forge-cyan);
	}
</style>
