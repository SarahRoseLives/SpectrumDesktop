<script lang="ts">
	import { getContext, onDestroy, onMount } from 'svelte';
	import { DeviceBroker, DEVICE_BROKER_CONTEXT, type TncLease } from '../devices/device-broker';
	import {
		KissDecoder,
		decodeAx25Info,
		encodeAx25UiFrame,
		encodeKissFrame,
		formatAddress,
		formatAx25Path,
		parseAddress,
		kissTypeName,
		parseAx25,
		toHex,
		type KissFrame
	} from '../tnc/kiss';
	import Icon from '../components/Icon.svelte';

	interface LogEntry {
		id: number;
		time: string;
		direction: 'rx' | 'tx' | 'kiss' | 'system';
		text: string;
		detail: string;
	}

	const broker = getContext<DeviceBroker>(DEVICE_BROKER_CONTEXT);
	const serialAvailable = broker.serialAvailable;
	const bluetoothAvailable = broker.bluetoothAvailable;
	let transport = $state<'serial' | 'bluetooth'>('serial');
	let baudRate = $state('9600');
	let dataBits = $state('8');
	let stopBits = $state('1');
	let parity = $state<'none' | 'even' | 'odd'>('none');
	let flowControl = $state<'none' | 'hardware'>('none');
	let serviceUuid = $state('6e400001-b5a3-f393-e0a9-e50e24dcca9e');
	let txUuid = $state('6e400002-b5a3-f393-e0a9-e50e24dcca9e');
	let rxUuid = $state('6e400003-b5a3-f393-e0a9-e50e24dcca9e');
	let source = $state('N0CALL-1');
	let destination = $state('APRS');
	let path = $state('');
	let kissPort = $state('0');
	let payload = $state('hello from SpectrumDesktop');
	let status = $state<'idle' | 'connecting' | 'connected' | 'error'>('idle');
	let error = $state('');
	let logs = $state<LogEntry[]>([]);
	let logEl = $state<HTMLDivElement | null>(null);
	let lease = $state<TncLease | null>(null);
	let logId = 0;
	let decoder: KissDecoder;

	const available = $derived(transport === 'serial' ? serialAvailable : bluetoothAvailable);

	onMount(() => {
		decoder = new KissDecoder(onKissFrame);
		append('system', 'KISS console ready. Select a TNC transport and connect.', '');
		if (!serialAvailable && !bluetoothAvailable) {
			append('system', 'Web Serial and Web Bluetooth are unavailable in this browser.', '');
		}
	});

	onDestroy(() => {
		void disconnect();
	});

	$effect(() => {
		if (logEl) logEl.scrollTop = logEl.scrollHeight;
	});

	function append(direction: LogEntry['direction'], text: string, detail: string) {
		logs = [
			...logs.slice(-499),
			{
				id: ++logId,
				time: new Date().toLocaleTimeString(undefined, { hour12: false }),
				direction,
				text,
				detail
			}
		];
	}

	function onKissFrame(frame: KissFrame) {
		if (frame.command !== 0) {
			append(
				'kiss',
				`KISS ${kissTypeName(frame.command)} port ${frame.port} len=${frame.data.length}`,
				toHex(frame.data)
			);
			return;
		}
		const ax25 = parseAx25(frame.data);
		if (!ax25) {
			append(
				'rx',
				`KISS data / port ${frame.port} / ${frame.data.length} bytes`,
				toHex(frame.data)
			);
			return;
		}
		const route = `${formatAddress(ax25.source)} → ${formatAddress(ax25.destination)}`;
		const via = formatAx25Path(ax25);
		const info = decodeAx25Info(ax25);
		append(
			'rx',
			`${route}${via ? ` via ${via}` : ''}${info ? `: ${info}` : ''}`,
			toHex(frame.data)
		);
	}

	async function connect() {
		if (!available) return;
		await disconnect();
		error = '';
		status = 'connecting';
		try {
			const next =
				transport === 'serial'
					? await broker.openSerialTnc({
							baudRate: Number(baudRate),
							dataBits: Number(dataBits) as 7 | 8,
							stopBits: Number(stopBits) as 1 | 2,
							parity,
							flowControl
						})
					: await broker.openBluetoothTnc({
							serviceUuid: serviceUuid.trim(),
							txUuid: txUuid.trim(),
							rxUuid: rxUuid.trim()
						});
			lease = next;
			next.onData((data) => decoder.push(data));
			next.onClose((message) => {
				if (lease !== next) return;
				lease = null;
				status = 'error';
				error = message;
				append('system', message, '');
				void next.close().catch(() => undefined);
			});
			status = 'connected';
			append('system', `connected: ${next.info.name} / ${next.info.detail}`, next.info.key);
		} catch (err) {
			status = 'error';
			const message = err instanceof Error ? err.message : String(err);
			error =
				transport === 'serial' && /failed to open|open serial port/i.test(message)
					? `${message}. Close any other program using the port. For a Bluetooth Classic TNC, pair it in the OS and expose it as a serial port (Linux: bind an rfcomm device) before selecting it here. If pairing worked before, remove and re-pair the device; a stale Bluetooth link key also closes the serial port.`
					: message;
			append('system', `connect failed: ${error}`, '');
		}
	}

	async function disconnect() {
		if (lease) {
			const current = lease;
			lease = null;
			await current.close().catch(() => undefined);
			append('system', 'disconnected', '');
		}
		if (status !== 'error') status = 'idle';
	}

	async function send() {
		if (!lease) {
			error = 'connect a TNC before sending';
			return;
		}
		error = '';
		try {
			const frame = encodeAx25UiFrame({
				source,
				destination,
				path: path
					.split(',')
					.map((item) => item.trim())
					.filter(Boolean),
				info: payload
			});
			const command = (Number(kissPort) & 0x0f) << 4;
			const packet = encodeKissFrame(command, frame);
			await lease.write(packet);
			append(
				'tx',
				`${formatAddress(parseAddress(source))} → ${formatAddress(parseAddress(destination))}: ${payload}`,
				toHex(frame)
			);
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
			append('system', `send failed: ${error}`, '');
		}
	}

	function clearLog() {
		logs = [];
	}

	function exportLog() {
		const body = logs
			.map(
				(entry) =>
					`${entry.time} ${entry.direction.toUpperCase()} ${entry.text}${entry.detail ? ` [${entry.detail}]` : ''}`
			)
			.join('\n');
		const blob = new Blob([`${body}\n`], { type: 'text/plain' });
		const link = document.createElement('a');
		link.href = URL.createObjectURL(blob);
		link.download = `kiss-console-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	}
</script>

<div class="kiss-console">
	<header class="kiss-head">
		<div>
			<p class="eyebrow mono">[ kiss console ]</p>
			<h2>AX.25 over KISS</h2>
			<p class="sub">Web Serial or Bluetooth LE TNC bridge.</p>
		</div>
		<span
			class:connected={status === 'connected'}
			class:bad={status === 'error'}
			class="state mono"
		>
			[{status}]
		</span>
	</header>

	<div class="connection-bar mono">
		<div class="transport-toggle">
			<button class:selected={transport === 'serial'} onclick={() => (transport = 'serial')}>
				serial
			</button>
			<button class:selected={transport === 'bluetooth'} onclick={() => (transport = 'bluetooth')}>
				bluetooth LE
			</button>
		</div>
		{#if transport === 'serial'}
			<label>
				baud
				<select bind:value={baudRate}>
					{#each ['1200', '2400', '4800', '9600', '19200', '38400', '57600', '115200'] as rate (rate)}
						<option value={rate}>{rate}</option>
					{/each}
				</select>
			</label>
			<label>
				data
				<select bind:value={dataBits}>
					<option value="7">7</option>
					<option value="8">8</option>
				</select>
			</label>
			<label>
				stop
				<select bind:value={stopBits}>
					<option value="1">1</option>
					<option value="2">2</option>
				</select>
			</label>
			<label>
				parity
				<select bind:value={parity}>
					<option value="none">none</option>
					<option value="even">even</option>
					<option value="odd">odd</option>
				</select>
			</label>
			<label>
				flow
				<select bind:value={flowControl}>
					<option value="none">none</option>
					<option value="hardware">hardware</option>
				</select>
			</label>
		{:else}
			<label class="wide">
				service
				<input bind:value={serviceUuid} spellcheck="false" />
			</label>
			<label class="wide">
				write
				<input bind:value={txUuid} spellcheck="false" />
			</label>
			<label class="wide">
				notify
				<input bind:value={rxUuid} spellcheck="false" />
			</label>
		{/if}
		<button
			id="kiss-connect"
			class="action primary"
			disabled={status === 'connecting' || !available}
			onclick={connect}
		>
			[ connect ]
		</button>
		<button id="kiss-disconnect" class="action" disabled={!lease} onclick={disconnect}>
			[ disconnect ]
		</button>
	</div>

	{#if !available}
		<div class="notice bad mono">
			{transport === 'serial'
				? 'Web Serial is not available in this browser.'
				: 'Web Bluetooth is not available in this browser.'}
			Use Chromium or Edge on localhost or HTTPS.
		</div>
	{:else if transport === 'bluetooth'}
		<div class="notice mono">
			BLE UART defaults to the Nordic UART service. Bluetooth Classic SPP TNCs must appear as an OS
			serial port and use the serial transport.
		</div>
	{:else}
		<div class="notice mono">
			The browser asks for a serial port. USB serial TNCs appear directly. Bluetooth Classic SPP
			TNCs must first be paired and exposed as an OS serial port; Web Serial cannot open SPP
			directly.
		</div>
		<details class="serial-help mono">
			<summary>[ Linux Bluetooth SPP setup ]</summary>
			<p>Install the deprecated BlueZ tools, find the SPP channel, and bind an rfcomm device:</p>
			<code>sudo pacman -S bluez-deprecated-tools</code>
			<code>sudo sdptool browse &lt;MAC&gt;</code>
			<code>sudo rfcomm bind 0 &lt;MAC&gt; &lt;channel&gt;</code>
			<p>
				Then choose <strong>/dev/rfcomm0</strong> in the port picker. On Windows/macOS, the paired TNC
				should appear as a normal serial port. A USB serial cable is the simplest fallback.
			</p>
		</details>
	{/if}

	{#if error}<div class="error mono" role="alert">{error}</div>{/if}

	<main class="kiss-main">
		<section class="panel compose">
			<div class="panel-head mono"><span>[ transmit ]</span><span>AX.25 UI frame</span></div>
			<div class="fields mono">
				<label>
					<span>source</span><input id="kiss-source" bind:value={source} spellcheck="false" />
				</label>
				<label>
					<span>destination</span><input
						id="kiss-destination"
						bind:value={destination}
						spellcheck="false"
					/>
				</label>
				<label class="wide">
					<span>digipeater path</span><input
						bind:value={path}
						placeholder="WIDE1-1,WIDE2-1"
						spellcheck="false"
					/>
				</label>
				<label class="port">
					<span>kiss port</span><input type="number" min="0" max="15" bind:value={kissPort} />
				</label>
			</div>
			<label class="payload mono">
				<span>info / payload</span>
				<textarea id="kiss-payload" bind:value={payload} rows="4" spellcheck="true"></textarea>
			</label>
			<div class="compose-foot">
				<span class="mono">control 0x03 · pid 0xf0 · kiss type 0x00</span>
				<button id="kiss-send" class="action primary" disabled={!lease} onclick={send}>
					<Icon name="terminal" size={13} /> [ send frame ]
				</button>
			</div>
		</section>

		<section class="panel log-panel">
			<div class="panel-head mono">
				<span>[ frames ]</span>
				<span>{logs.length} lines</span>
				<div class="log-actions">
					<button class="mini" onclick={clearLog}>clear</button>
					<button class="mini" onclick={exportLog}>export</button>
				</div>
			</div>
			<div id="kiss-log" class="log mono" bind:this={logEl}>
				{#each logs as entry (entry.id)}
					<div class={`entry ${entry.direction}`} title={entry.detail}>
						<span class="time">{entry.time}</span>
						<strong>{entry.direction}</strong>
						<span class="text">{entry.text}</span>
					</div>
				{:else}
					<p class="empty">connect a TNC to receive AX.25 frames</p>
				{/each}
			</div>
		</section>
	</main>
</div>

<style>
	.kiss-console {
		display: flex;
		flex-direction: column;
		gap: 8px;
		height: 100%;
		min-height: 0;
		padding: 12px;
		overflow: auto;
		background: var(--forge-pane);
		color: var(--forge-text);
	}

	.kiss-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}

	.eyebrow {
		margin: 0 0 4px;
		color: var(--forge-amber);
		font-size: 9px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h2 {
		margin: 0;
		color: var(--forge-white);
		font-size: 22px;
		font-weight: 600;
	}

	.sub {
		margin: 4px 0 0;
		color: var(--forge-text-dim);
		font-size: 11px;
	}

	.state {
		padding: 4px 7px;
		border: 1px solid var(--forge-border);
		color: var(--forge-text-dim);
		font-size: 9px;
		white-space: nowrap;
	}

	.state.connected {
		border-color: rgba(52, 211, 153, 0.45);
		color: var(--forge-green);
	}

	.state.bad {
		border-color: rgba(251, 113, 133, 0.45);
		color: var(--forge-red);
	}

	.connection-bar {
		display: flex;
		align-items: end;
		flex-wrap: wrap;
		gap: 7px;
		padding: 8px;
		border: 1px solid var(--forge-border);
		background: var(--forge-header);
	}

	.transport-toggle {
		display: flex;
		border: 1px solid var(--forge-border);
	}

	.transport-toggle button {
		padding: 7px 8px;
		border: 0;
		border-right: 1px solid var(--forge-border);
		background: transparent;
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 8px;
		text-transform: uppercase;
	}

	.transport-toggle button:last-child {
		border-right: 0;
	}

	.transport-toggle button.selected {
		background: rgba(34, 211, 238, 0.1);
		color: var(--forge-cyan);
	}

	label {
		display: flex;
		flex-direction: column;
		gap: 3px;
		color: var(--forge-text-dim);
		font-size: 8px;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	label.wide {
		flex: 1 1 180px;
		min-width: 150px;
	}

	input,
	select,
	textarea {
		height: 26px;
		padding: 0 6px;
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
		color: var(--forge-white);
		font-family: var(--forge-font-mono);
		font-size: 9px;
		outline: none;
	}

	input:focus,
	select:focus,
	textarea:focus {
		border-color: var(--forge-cyan);
	}

	.action,
	.mini {
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
		color: var(--forge-text);
		font-family: var(--forge-font-mono);
		font-size: 8px;
	}

	.action {
		height: 27px;
		padding: 0 8px;
	}

	.action.primary {
		border-color: rgba(34, 211, 238, 0.45);
		color: var(--forge-cyan);
		background: rgba(34, 211, 238, 0.08);
	}

	.action:disabled {
		opacity: 0.4;
	}

	.mini {
		padding: 2px 6px;
		color: var(--forge-text-dim);
	}

	.notice,
	.error {
		padding: 6px 8px;
		border: 1px solid var(--forge-border-soft);
		background: rgba(10, 12, 15, 0.4);
		color: var(--forge-text-dim);
		font-size: 9px;
		line-height: 1.5;
	}

	.serial-help {
		padding: 6px 8px;
		border: 1px solid var(--forge-border-soft);
		background: rgba(10, 12, 15, 0.25);
		color: var(--forge-text-dim);
		font-size: 8px;
		line-height: 1.6;
	}

	.serial-help summary {
		cursor: pointer;
		color: var(--forge-cyan);
	}

	.serial-help p {
		margin: 6px 0;
	}

	.serial-help code {
		display: block;
		margin: 3px 0;
		padding: 4px 6px;
		background: var(--forge-bg);
		color: var(--forge-text);
	}

	.notice.bad,
	.error {
		border-color: rgba(251, 113, 133, 0.3);
		color: var(--forge-red);
	}

	.kiss-main {
		display: grid;
		grid-template-columns: minmax(300px, 0.8fr) minmax(0, 1.2fr);
		gap: 8px;
		flex: 1;
		min-height: 0;
	}

	.panel {
		display: flex;
		flex-direction: column;
		min-height: 0;
		border: 1px solid var(--forge-border);
		background: var(--forge-panel);
	}

	.panel-head {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 27px;
		padding: 4px 8px;
		border-bottom: 1px solid var(--forge-border);
		background: var(--forge-header);
		color: var(--forge-text-dim);
		font-size: 8px;
		text-transform: uppercase;
	}

	.panel-head > span:first-child {
		color: var(--forge-cyan);
	}

	.panel-head > span:nth-child(2) {
		color: var(--forge-text-dim);
		text-transform: none;
	}

	.log-actions {
		display: flex;
		gap: 4px;
		margin-left: auto;
	}

	.fields {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 7px;
		padding: 8px;
	}

	.fields .port {
		grid-column: 1 / -1;
	}

	.fields .wide {
		grid-column: 1 / -1;
	}

	.fields label span,
	.payload > span {
		color: var(--forge-text-dim);
		font-size: 8px;
	}

	.payload {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 0 8px 8px;
	}

	textarea {
		height: auto;
		min-height: 84px;
		padding: 7px;
		resize: vertical;
		line-height: 1.5;
	}

	.compose-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-top: auto;
		padding: 8px;
		border-top: 1px solid var(--forge-border-soft);
	}

	.compose-foot > span {
		color: var(--forge-text-dim);
		font-size: 7px;
	}

	.log-panel {
		min-height: 160px;
	}

	.log {
		flex: 1;
		min-height: 0;
		padding: 4px 0;
		overflow: auto;
		font-size: 9px;
		line-height: 1.55;
	}

	.entry {
		display: grid;
		grid-template-columns: 62px 42px minmax(0, 1fr);
		gap: 6px;
		padding: 2px 8px;
		border-left: 2px solid var(--forge-border);
	}

	.entry.rx {
		border-left-color: var(--forge-green);
	}

	.entry.tx {
		border-left-color: var(--forge-cyan);
	}

	.entry.kiss {
		border-left-color: var(--forge-amber);
	}

	.entry.system {
		border-left-color: var(--forge-violet);
	}

	.entry .time {
		color: var(--forge-text-dim);
	}

	.entry strong {
		color: var(--forge-text-dim);
		font-size: 8px;
		text-transform: uppercase;
	}

	.entry.rx strong {
		color: var(--forge-green);
	}

	.entry.tx strong {
		color: var(--forge-cyan);
	}

	.entry.kiss strong {
		color: var(--forge-amber);
	}

	.entry .text {
		overflow: hidden;
		color: var(--forge-text);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.empty {
		padding: 18px 8px;
		color: var(--forge-text-dim);
		font-size: 9px;
	}

	@media (max-width: 800px) {
		.kiss-main {
			grid-template-columns: 1fr;
		}
	}
</style>
