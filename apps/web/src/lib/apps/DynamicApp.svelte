<script lang="ts">
	import { getContext, onDestroy, onMount } from 'svelte';
	import { AirspyIqConverter } from '../sdr/airspy-iq';
	import { rememberLibraryRecord, takeLibraryRecord } from './library-record';
	import {
		appendEventLog,
		clearEventLog,
		createSignalLibraryEntry,
		deleteAppSettings,
		deleteSignalLibraryEntry,
		getAppSettings,
		getEventLogEvent,
		listEventLog,
		listSignalLibrary,
		saveAppSettings,
		updateSignalLibraryEntry,
		type CatalogApp,
		type EventLogAppendInput,
		type EventLogQuery,
		type Session,
		type SignalLibraryCreateInput,
		type SignalLibraryEntry,
		type SignalLibraryQuery
	} from '../api';
	import {
		DeviceBroker,
		DEVICE_BROKER_CONTEXT,
		type AirspyLease,
		type PlutoLease,
		type HackrfLease,
		type RtlLease,
		type SerialLease,
		type TncLease
	} from '../devices/device-broker';
	import { IqBusBroker, IQ_BUS_CONTEXT } from '../devices/iq-bus-broker';
	import type { SerialOptions, SerialSignals } from '../devices/tnc';

	interface Props {
		app: CatalogApp;
		session: Session;
		onOpen: (appId: string) => void;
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
		gainMode?: 'sensitive' | 'linear' | 'free';
		mixerGain?: number;
		biasTee?: boolean;
		lnaGain?: number;
		vgaGain?: number;
		amp?: boolean;
		antenna?: boolean;
		blockBytes?: number;
		bandwidthHz?: number;
	}

	interface TxOptions {
		kind?: SdrKind;
		frequencyHz: number;
		sampleRateHz: number;
		vgaGain?: number;
		amp?: boolean;
		antenna?: boolean;
		basebandFilterHz?: number;
		attenuationDb?: number;
		bandwidthHz?: number;
	}

	interface LibraryCandidate extends Omit<
		SignalLibraryCreateInput,
		'sourceAppId' | 'sourceAppVersion'
	> {
		requestId?: string;
		sourceAppId?: string;
		sourceAppVersion?: string;
	}

	interface SaveRequest {
		id: string;
		suggestedName: string;
		description?: string;
		mime?: string;
		extensions?: string[];
	}

	interface FilePatch {
		position: number;
		data: ArrayBuffer | Uint8Array;
	}

	type FileCommand =
		| { type: 'write'; data: ArrayBuffer }
		| { type: 'finish'; patches: FilePatch[] }
		| { type: 'cancel' };

	interface WritableLike {
		write(
			data: BufferSource | { type: 'write'; position?: number; data: BufferSource }
		): Promise<void>;
		seek?(offset: number): Promise<void>;
		close(): Promise<void>;
		abort?(): Promise<void>;
	}

	interface SaveHandleLike {
		name: string;
		createWritable(): Promise<WritableLike>;
	}

	interface FileSink {
		id: string;
		name: string;
		writable: WritableLike;
		queue: FileCommand[];
		queuedBytes: number;
		bytes: number;
		writing: boolean;
	}

	type PickerWindow = Window & {
		showSaveFilePicker?: (options: {
			suggestedName: string;
			types: Array<{ description: string; accept: Record<string, string[]> }>;
		}) => Promise<SaveHandleLike>;
	};

	let { app, session, onOpen }: Props = $props();
	const broker = getContext<DeviceBroker>(DEVICE_BROKER_CONTEXT);
	const iqBus = getContext<IqBusBroker>(IQ_BUS_CONTEXT);
	const iqBusOwnerId =
		globalThis.crypto?.randomUUID?.() ??
		`iqbus-${Date.now()}-${Math.random().toString(36).slice(2)}`;
	let frame = $state<HTMLIFrameElement | null>(null);
	let ready = $state(false);
	let appPort: MessagePort | null = null;
	let appPortFrame: Window | null = null;
	let lease: RtlLease | HackrfLease | AirspyLease | PlutoLease | null = null;
	let streaming = false;
	let transmitting = false;
	let lastStreamOptions: StreamOptions | null = null;
	let airspyRetuneTimer = 0;
	let airspyRetuneTarget = 0;
	let airspyRetuneRunning = false;
	let txWriteChain = Promise.resolve();
	let deviceRequest = $state<SdrKind | null>(null);
	let pendingStream: StreamOptions | null = null;
	let pendingTx: TxOptions | null = null;
	let tncRequest = $state<TncOptions | null>(null);
	let tncLease: TncLease | null = null;
	let serialRequest = $state<SerialOptions | null>(null);
	let serialLease: SerialLease | null = null;
	let fileRequest = $state<SaveRequest | null>(null);
	let fileSink: FileSink | null = null;
	let libraryCandidate = $state<LibraryCandidate | null>(null);
	let libraryTitle = $state('');
	let libraryNotes = $state('');
	let libraryTags = $state('');
	let librarySaving = $state(false);
	let librarySaveError = $state('');
	let pendingLibraryRecord: SignalLibraryEntry | null = null;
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
		await stopTx();
		await stopTnc();
		await stopSerial();
		void abortFileSink();
		ready = false;
		pendingStream = null;
		deviceRequest = null;
		tncRequest = null;
		serialRequest = null;
		fileRequest = null;
		iqBus.releaseOwner(iqBusOwnerId);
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
		if (!frame || event.source !== frame.contentWindow) return false;
		return sameOriginFallback || event.origin === appOrigin;
	}

	function settingsError(requestId: string, message: string) {
		appPort?.postMessage({ type: 'forge:settings:error', requestId, message });
	}

	function settingsUnavailable(requestId: string) {
		appPort?.postMessage({ type: 'forge:settings:state', requestId, sync: false, settings: null });
	}

	async function loadAppSettings(requestId: string) {
		if (!session.premium) {
			settingsUnavailable(requestId);
			return;
		}
		try {
			const settings = await getAppSettings(app.id);
			appPort?.postMessage({
				type: 'forge:settings:state',
				requestId,
				sync: true,
				settings
			});
		} catch (error) {
			settingsError(
				requestId,
				error instanceof Error ? error.message : 'could not load app settings'
			);
		}
	}

	async function saveAppSettingsForApp(
		requestId: string,
		schemaVersion: number,
		data: Record<string, unknown>
	) {
		if (!session.premium) {
			settingsUnavailable(requestId);
			return;
		}
		try {
			const settings = await saveAppSettings(app.id, data, schemaVersion);
			appPort?.postMessage({ type: 'forge:settings:saved', requestId, settings });
		} catch (error) {
			settingsError(
				requestId,
				error instanceof Error ? error.message : 'could not save app settings'
			);
		}
	}

	async function deleteAppSettingsForApp(requestId: string) {
		if (!session.premium) {
			settingsUnavailable(requestId);
			return;
		}
		try {
			await deleteAppSettings(app.id);
			appPort?.postMessage({ type: 'forge:settings:deleted', requestId });
		} catch (error) {
			settingsError(
				requestId,
				error instanceof Error ? error.message : 'could not delete app settings'
			);
		}
	}

	function eventLogError(requestId: string | undefined, message: string) {
		appPort?.postMessage({ type: 'forge:eventlog:error', requestId, message });
	}

	function requireEventLogCapability(
		capability: 'eventlog' | 'eventlog.write',
		requestId: string | undefined
	) {
		if (!app.capabilities.includes(capability)) {
			eventLogError(requestId, `app is not granted the ${capability} capability`);
			return false;
		}
		return true;
	}

	async function eventLogAppend(requestId: string | undefined, entries: EventLogAppendInput[]) {
		if (!requireEventLogCapability('eventlog.write', requestId)) return;
		try {
			const events = entries.slice(0, 50).map((entry) => ({
				...entry,
				sourceAppId: app.id,
				sourceAppVersion: app.version,
				observedAt: entry.observedAt ?? new Date().toISOString()
			}));
			const result = await appendEventLog(events);
			appPort?.postMessage({
				type: 'forge:eventlog:appended',
				requestId,
				accepted: result.accepted
			});
		} catch (error) {
			eventLogError(
				requestId,
				error instanceof Error ? error.message : 'could not append event log entries'
			);
		}
	}

	async function eventLogList(requestId: string | undefined, query: EventLogQuery) {
		if (!requireEventLogCapability('eventlog', requestId)) return;
		try {
			const result = await listEventLog(query);
			appPort?.postMessage({ type: 'forge:eventlog:state', requestId, ...result });
		} catch (error) {
			eventLogError(requestId, error instanceof Error ? error.message : 'could not load event log');
		}
	}

	async function eventLogGet(requestId: string | undefined, eventId: string) {
		if (!requireEventLogCapability('eventlog', requestId)) return;
		try {
			const event = await getEventLogEvent(eventId);
			appPort?.postMessage({ type: 'forge:eventlog:detail', requestId, event });
		} catch (error) {
			eventLogError(
				requestId,
				error instanceof Error ? error.message : 'could not load event log entry'
			);
		}
	}

	async function eventLogClear(requestId: string | undefined) {
		if (!requireEventLogCapability('eventlog', requestId)) return;
		try {
			const deleted = await clearEventLog();
			appPort?.postMessage({ type: 'forge:eventlog:cleared', requestId, deleted });
		} catch (error) {
			eventLogError(
				requestId,
				error instanceof Error ? error.message : 'could not clear event log'
			);
		}
	}

	async function eventLogQuickSave(requestId: string | undefined, eventId: string) {
		if (!requireEventLogCapability('eventlog', requestId)) return;
		if (!requireLibrary(requestId)) return;
		try {
			const event = await getEventLogEvent(eventId);
			const frequencyHz = event.frequencyHz ?? event.centerHz;
			if (!frequencyHz) {
				libraryError(requestId, 'event has no frequency to save in Signal Library');
				return;
			}
			const entry = await createSignalLibraryEntry({
				sourceAppId: event.sourceAppId,
				sourceAppVersion: event.sourceAppVersion,
				observedAt: event.observedAt,
				frequencyHz,
				centerHz: event.centerHz,
				signalType: event.eventType,
				modulation: event.protocol,
				title: event.summary || event.eventType,
				notes: `${event.eventType} from ${event.sourceAppName || event.sourceAppId}`,
				tags: event.protocol ? [event.protocol] : [],
				metadata: {
					eventId: event.id,
					eventType: event.eventType,
					sourceAppId: event.sourceAppId,
					sourceAppName: event.sourceAppName,
					sourceAppVersion: event.sourceAppVersion,
					channel: event.channel,
					protocol: event.protocol,
					raw: event.raw,
					data: event.data
				}
			});
			appPort?.postMessage({ type: 'forge:eventlog:quick-saved', requestId, entry });
		} catch (error) {
			libraryError(
				requestId,
				error instanceof Error ? error.message : 'could not save event to Signal Library'
			);
		}
	}

	async function eventLogSave(
		requestId: string | undefined,
		eventId: string,
		input: { title: string; notes: string; tags: string[] }
	) {
		if (!requireEventLogCapability('eventlog', requestId)) return;
		if (!requireLibrary(requestId)) return;
		try {
			const event = await getEventLogEvent(eventId);
			const frequencyHz = event.frequencyHz ?? event.centerHz;
			if (!frequencyHz) {
				libraryError(requestId, 'event has no frequency to save in Signal Library');
				return;
			}
			openLibrarySave(
				{
					title: input.title || event.summary || event.eventType,
					notes: input.notes,
					tags: input.tags,
					observedAt: event.observedAt,
					frequencyHz,
					centerHz: event.centerHz,
					signalType: event.eventType,
					modulation: event.protocol,
					metadata: {
						eventId: event.id,
						eventType: event.eventType,
						sourceAppId: event.sourceAppId,
						sourceAppName: event.sourceAppName,
						sourceAppVersion: event.sourceAppVersion,
						channel: event.channel,
						protocol: event.protocol,
						raw: event.raw,
						data: event.data
					}
				},
				requestId,
				{ id: event.sourceAppId, version: event.sourceAppVersion }
			);
		} catch (error) {
			eventLogError(
				requestId,
				error instanceof Error ? error.message : 'could not prepare event for Signal Library'
			);
		}
	}

	function sendError(message: string) {
		appPort?.postMessage({ type: 'forge:sdr:error', message });
	}

	function sendInit() {
		const libraryRecord = pendingLibraryRecord;
		pendingLibraryRecord = null;
		if (libraryRecord) takeLibraryRecord(app.id);
		frame?.contentWindow?.postMessage(
			{
				type: 'forge:init',
				app: { id: app.id, version: app.version, capabilities: [...app.capabilities] },
				apiBase: window.location.origin,
				features: {
					appSettingsSync: session.premium,
					signalLibrary: app.capabilities.includes('library'),
					iqBus: app.capabilities.includes('iqbus') || app.capabilities.includes('iqbus.publish'),
					iqBusRole: app.capabilities.includes('iqbus.publish')
						? 'publish'
						: app.capabilities.includes('iqbus')
							? 'consume'
							: null,
					eventLog: app.capabilities.includes('eventlog'),
					eventLogWrite: app.capabilities.includes('eventlog.write')
				},
				libraryRecord,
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

	function iqBusError(requestId: string | undefined, message: string) {
		appPort?.postMessage({ type: 'forge:iqbus:error', requestId, message });
	}

	function registerIqBus() {
		iqBus.registerOwner(
			{
				ownerId: iqBusOwnerId,
				appId: app.id,
				appVersion: app.version,
				capabilities: [...app.capabilities]
			},
			(event) => appPort?.postMessage(event)
		);
	}

	function iqBusPublish(requestId: string | undefined, descriptor: Record<string, unknown>) {
		try {
			const result = iqBus.publish(iqBusOwnerId, descriptor);
			appPort?.postMessage(
				{
					type: 'forge:iqbus:published',
					requestId,
					channelId: result.channel.id,
					channel: result.channel,
					port: result.port
				},
				[result.port]
			);
		} catch (error) {
			iqBusError(requestId, error instanceof Error ? error.message : String(error));
		}
	}

	function iqBusUpdate(
		requestId: string | undefined,
		channelId: string,
		descriptor: Record<string, unknown>
	) {
		try {
			const channel = iqBus.update(iqBusOwnerId, channelId, descriptor);
			appPort?.postMessage({ type: 'forge:iqbus:updated', requestId, channelId, channel });
		} catch (error) {
			iqBusError(requestId, error instanceof Error ? error.message : String(error));
		}
	}

	function iqBusStop(requestId: string | undefined, channelId: string) {
		try {
			iqBus.stop(iqBusOwnerId, channelId);
			appPort?.postMessage({ type: 'forge:iqbus:stopped', requestId, channelId });
		} catch (error) {
			iqBusError(requestId, error instanceof Error ? error.message : String(error));
		}
	}

	function iqBusList(requestId: string | undefined) {
		try {
			const channels = iqBus.list(iqBusOwnerId);
			appPort?.postMessage({ type: 'forge:iqbus:state', requestId, channels });
		} catch (error) {
			iqBusError(requestId, error instanceof Error ? error.message : String(error));
		}
	}

	function iqBusSubscribe(requestId: string | undefined, channelId: string) {
		try {
			const result = iqBus.subscribe(iqBusOwnerId, channelId);
			appPort?.postMessage(
				{
					type: 'forge:iqbus:subscribed',
					requestId,
					channelId,
					channel: result.channel,
					port: result.port
				},
				[result.port]
			);
		} catch (error) {
			iqBusError(requestId, error instanceof Error ? error.message : String(error));
		}
	}

	function iqBusUnsubscribe(requestId: string | undefined, channelId: string) {
		try {
			iqBus.unsubscribe(iqBusOwnerId, channelId);
			appPort?.postMessage({ type: 'forge:iqbus:unsubscribed', requestId, channelId });
		} catch (error) {
			iqBusError(requestId, error instanceof Error ? error.message : String(error));
		}
	}

	function attachPort() {
		const target = frame?.contentWindow;
		if (!target) return;
		if (appPort && appPortFrame === target) return;
		iqBus.releaseOwner(iqBusOwnerId);
		appPort?.close();
		appPortFrame = target;
		const channel = new MessageChannel();
		appPort = channel.port1;
		appPort.onmessage = (event: MessageEvent) => {
			const data = event.data as {
				type?: string;
				appId?: string;
				launch?: Record<string, unknown>;
				options?: StreamOptions | TncOptions;
				frequencyHz?: number;
				kind?: string;
				enabled?: boolean;
				data?: ArrayBuffer;
				id?: string;
				suggestedName?: string;
				description?: string;
				mime?: string;
				extensions?: string[];
				patches?: FilePatch[];
				requestId?: string;
				schemaVersion?: number;
				settings?: Record<string, unknown>;
				settingsData?: unknown;
				descriptor?: Record<string, unknown>;
				channelId?: string;
				candidate?: LibraryCandidate;
				query?: SignalLibraryQuery;
				entry?: SignalLibraryEntry;
				events?: EventLogAppendInput[];
				eventLogQuery?: EventLogQuery;
				eventLogId?: string;
				title?: string;
				notes?: string;
				tags?: string[];
				signals?: SerialSignals;
			};
			if (data?.type === 'forge:settings:get' && typeof data.requestId === 'string') {
				void loadAppSettings(data.requestId);
			} else if (
				data?.type === 'forge:settings:put' &&
				typeof data.requestId === 'string' &&
				typeof data.schemaVersion === 'number' &&
				data.data &&
				typeof data.data === 'object' &&
				!Array.isArray(data.data)
			) {
				void saveAppSettingsForApp(
					data.requestId,
					data.schemaVersion,
					data.data as unknown as Record<string, unknown>
				);
			} else if (data?.type === 'forge:open-premium') {
				onOpen('premium');
			} else if (data?.type === 'forge:settings:delete' && typeof data.requestId === 'string') {
				void deleteAppSettingsForApp(data.requestId);
			} else if (data?.type === 'forge:iqbus:publish' && data.descriptor) {
				iqBusPublish(data.requestId, data.descriptor);
			} else if (
				data?.type === 'forge:iqbus:update' &&
				typeof data.channelId === 'string' &&
				data.descriptor
			) {
				iqBusUpdate(data.requestId, data.channelId, data.descriptor);
			} else if (data?.type === 'forge:iqbus:stop' && typeof data.channelId === 'string') {
				iqBusStop(data.requestId, data.channelId);
			} else if (data?.type === 'forge:iqbus:list') {
				iqBusList(data.requestId);
			} else if (data?.type === 'forge:iqbus:subscribe' && typeof data.channelId === 'string') {
				iqBusSubscribe(data.requestId, data.channelId);
			} else if (data?.type === 'forge:iqbus:unsubscribe' && typeof data.channelId === 'string') {
				iqBusUnsubscribe(data.requestId, data.channelId);
			} else if (data?.type === 'forge:sdr:start' && data.options)
				void startStream(data.options as StreamOptions);
			else if (data?.type === 'forge:sdr:stop') void stopStream();
			else if (data?.type === 'forge:sdr:tx:start' && data.options)
				void startTx(data.options as TxOptions);
			else if (data?.type === 'forge:sdr:tx:write' && data.data instanceof ArrayBuffer)
				void writeTx(data.data);
			else if (data?.type === 'forge:sdr:tx:stop') void stopTx();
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
			} else if (data?.type === 'forge:serial:start' && data.options) {
				void requestSerialDevice(data.options as SerialOptions);
			} else if (data?.type === 'forge:serial:stop') {
				void stopSerial();
			} else if (data?.type === 'forge:serial:write' && data.data instanceof ArrayBuffer) {
				void writeSerial(data.data);
			} else if (data?.type === 'forge:serial:signals' && data.signals) {
				void setSerialSignals(data.signals);
			} else if (data?.type === 'forge:library:save' && data.candidate) {
				openLibrarySave(data.candidate, data.requestId);
			} else if (data?.type === 'forge:library:list' && typeof data.requestId === 'string') {
				void libraryList(data.requestId, data.query ?? {});
			} else if (
				data?.type === 'forge:library:update' &&
				typeof data.requestId === 'string' &&
				typeof data.id === 'string'
			) {
				void libraryUpdate(
					data.requestId,
					data.id,
					String(data.title ?? ''),
					String(data.notes ?? ''),
					Array.isArray(data.tags) ? data.tags.map(String) : []
				);
			} else if (
				data?.type === 'forge:library:delete' &&
				typeof data.requestId === 'string' &&
				typeof data.id === 'string'
			) {
				void libraryDelete(data.requestId, data.id);
			} else if (data?.type === 'forge:library:open' && data.entry) {
				openLibraryEntry(data.entry);
			} else if (data?.type === 'forge:eventlog:append' && Array.isArray(data.events)) {
				void eventLogAppend(data.requestId, data.events);
			} else if (data?.type === 'forge:eventlog:list') {
				void eventLogList(data.requestId, data.eventLogQuery ?? {});
			} else if (data?.type === 'forge:eventlog:get' && typeof data.eventLogId === 'string') {
				void eventLogGet(data.requestId, data.eventLogId);
			} else if (data?.type === 'forge:eventlog:clear') {
				void eventLogClear(data.requestId);
			} else if (data?.type === 'forge:eventlog:save' && typeof data.eventLogId === 'string') {
				void eventLogSave(data.requestId, data.eventLogId, {
					title: String(data.title ?? ''),
					notes: String(data.notes ?? ''),
					tags: Array.isArray(data.tags) ? data.tags.map(String) : []
				});
			} else if (
				data?.type === 'forge:eventlog:quick-save' &&
				typeof data.eventLogId === 'string'
			) {
				void eventLogQuickSave(data.requestId, data.eventLogId);
			} else if (data?.type === 'forge:open-app' && typeof data.appId === 'string') {
				window.dispatchEvent(new CustomEvent('forge:open-app', { detail: { appId: data.appId } }));
			} else if (
				data?.type === 'forge:file:save' &&
				typeof data.id === 'string' &&
				typeof data.suggestedName === 'string'
			) {
				requestFileSave({
					id: data.id,
					suggestedName: data.suggestedName,
					description: data.description,
					mime: data.mime,
					extensions: data.extensions
				});
			} else if (data?.type === 'forge:file:write' && data.id && data.data instanceof ArrayBuffer) {
				writeFileSink(data.id, data.data);
			} else if (data?.type === 'forge:file:finish' && data.id && Array.isArray(data.patches)) {
				finishFileSink(data.id, data.patches);
			} else if (data?.type === 'forge:file:cancel' && data.id) {
				cancelFileSink(data.id);
			} else if (data?.type === 'forge:sdr:tune' && typeof data.frequencyHz === 'number') {
				const tuned = (actualFrequencyHz?: number) => {
					appPort?.postMessage({
						type: 'forge:sdr:tuned',
						frequencyHz: data.frequencyHz,
						actualFrequencyHz
					});
				};
				if (lease?.kind === 'rtl') {
					void lease.driver
						.setCenterFrequency(data.frequencyHz)
						.then(tuned)
						.catch((error) => {
							sendError(error instanceof Error ? error.message : String(error));
						});
				} else if (lease?.kind === 'hackrf') {
					void lease.driver
						.tune(data.frequencyHz)
						.then(() => tuned())
						.catch((error) => {
							sendError(error instanceof Error ? error.message : String(error));
						});
				} else if (lease?.kind === 'airspy') {
					if (app.id === 'spectrum-sdr') {
						airspyRetuneTarget = data.frequencyHz;
						if (!airspyRetuneRunning) {
							if (airspyRetuneTimer) clearTimeout(airspyRetuneTimer);
							airspyRetuneTimer = window.setTimeout(() => void restartAirspyStream(), 180);
						}
					} else {
						void lease.driver
							.tune(data.frequencyHz)
							.then(() => tuned())
							.catch((error) => {
								sendError(error instanceof Error ? error.message : String(error));
							});
					}
				} else if (lease?.kind === 'pluto') {
					void lease.driver
						.tune(data.frequencyHz)
						.then(() => tuned())
						.catch((error) => {
							sendError(error instanceof Error ? error.message : String(error));
						});
				} else {
					sendError('no active SDR stream to tune');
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
		registerIqBus();
		target.postMessage({ type: 'forge:port' }, postTarget(), [channel.port2]);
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

	function libraryError(requestId: string | undefined, message: string) {
		appPort?.postMessage({ type: 'forge:library:error', requestId, message });
	}

	function requireLibrary(requestId: string | undefined) {
		if (!app.capabilities.includes('library')) {
			libraryError(requestId, 'app is not granted the library capability');
			return false;
		}
		return true;
	}

	function openLibrarySave(
		candidate: LibraryCandidate,
		requestId: string | undefined,
		source?: { id: string; version: string }
	) {
		if (!requireLibrary(requestId)) return;
		libraryCandidate = {
			...candidate,
			requestId,
			sourceAppId: source?.id,
			sourceAppVersion: source?.version
		};
		libraryTitle = candidate.title ?? '';
		libraryNotes = candidate.notes ?? '';
		libraryTags = (candidate.tags ?? []).join(', ');
		librarySaveError = '';
		librarySaving = false;
	}

	async function saveLibraryEntry() {
		const candidate = libraryCandidate;
		if (!candidate) return;
		librarySaving = true;
		librarySaveError = '';
		try {
			const entry = await createSignalLibraryEntry({
				...candidate,
				sourceAppId: candidate.sourceAppId ?? app.id,
				sourceAppVersion: candidate.sourceAppVersion ?? app.version,
				observedAt: candidate.observedAt ?? new Date().toISOString(),
				title: libraryTitle,
				notes: libraryNotes,
				tags: libraryTags
					.split(',')
					.map((tag) => tag.trim())
					.filter(Boolean)
			});
			appPort?.postMessage({
				type: 'forge:library:saved',
				requestId: candidate.requestId,
				entry
			});
			libraryCandidate = null;
		} catch (error) {
			librarySaveError = error instanceof Error ? error.message : 'could not save discovery';
		} finally {
			librarySaving = false;
		}
	}

	function cancelLibrarySave() {
		const candidate = libraryCandidate;
		libraryCandidate = null;
		librarySaveError = '';
		appPort?.postMessage({ type: 'forge:library:cancelled', requestId: candidate?.requestId });
	}

	async function libraryList(requestId: string, query: SignalLibraryQuery) {
		if (!requireLibrary(requestId)) return;
		try {
			const result = await listSignalLibrary(query);
			appPort?.postMessage({ type: 'forge:library:state', requestId, ...result });
		} catch (error) {
			libraryError(
				requestId,
				error instanceof Error ? error.message : 'could not load signal library'
			);
		}
	}

	async function libraryUpdate(
		requestId: string,
		id: string,
		title: string,
		notes: string,
		tags: string[]
	) {
		if (!requireLibrary(requestId)) return;
		try {
			const entry = await updateSignalLibraryEntry(id, { title, notes, tags });
			appPort?.postMessage({ type: 'forge:library:updated', requestId, entry });
		} catch (error) {
			libraryError(
				requestId,
				error instanceof Error ? error.message : 'could not update discovery'
			);
		}
	}

	async function libraryDelete(requestId: string, id: string) {
		if (!requireLibrary(requestId)) return;
		try {
			await deleteSignalLibraryEntry(id);
			appPort?.postMessage({ type: 'forge:library:deleted', requestId, id });
		} catch (error) {
			libraryError(
				requestId,
				error instanceof Error ? error.message : 'could not delete discovery'
			);
		}
	}

	function openLibraryEntry(entry: SignalLibraryEntry) {
		if (!entry.sourceAppId) return;
		rememberLibraryRecord(entry);
		onOpen(entry.sourceAppId);
		window.dispatchEvent(
			new CustomEvent('forge:library-record', {
				detail: { appId: entry.sourceAppId, entry }
			})
		);
	}

	function formatLibraryFrequency(hz: number | undefined) {
		if (!hz) return 'unknown frequency';
		if (hz >= 1e9) return `${(hz / 1e9).toFixed(4)} GHz`;
		if (hz >= 1e6) return `${(hz / 1e6).toFixed(4)} MHz`;
		return `${(hz / 1e3).toFixed(1)} kHz`;
	}

	function serialError(message: string) {
		appPort?.postMessage({ type: 'forge:serial:error', message });
	}

	async function requestSerialDevice(options: SerialOptions) {
		if (!app.capabilities.includes('serial')) {
			serialError('app is not granted the serial capability');
			return;
		}
		await stopSerial();
		serialRequest = options;
	}

	async function allowSerial() {
		const options = serialRequest;
		serialRequest = null;
		if (!options) return;
		try {
			const lease = await broker.openSerial(options);
			serialLease = lease;
			lease.onData((data) => {
				const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
				appPort?.postMessage({ type: 'forge:serial:data', data: buffer }, [buffer]);
			});
			lease.onClose((message) => {
				if (serialLease === lease) serialLease = null;
				appPort?.postMessage({ type: 'forge:serial:closed', message });
			});
			appPort?.postMessage({ type: 'forge:serial:opened', info: lease.info });
		} catch (error) {
			serialError(error instanceof Error ? error.message : String(error));
		}
	}

	function cancelSerial() {
		serialRequest = null;
		serialError('serial permission request was cancelled');
	}

	async function writeSerial(data: ArrayBuffer) {
		if (!serialLease) {
			serialError('serial device is not connected');
			return;
		}
		try {
			await serialLease.write(new Uint8Array(data));
		} catch (error) {
			serialError(error instanceof Error ? error.message : String(error));
		}
	}

	async function setSerialSignals(signals: SerialSignals) {
		if (!serialLease) {
			serialError('serial device is not connected');
			return;
		}
		if (!serialLease.setSignals) {
			serialError('serial device does not support control signals');
			return;
		}
		try {
			await serialLease.setSignals(signals);
		} catch (error) {
			serialError(error instanceof Error ? error.message : String(error));
		}
	}

	async function stopSerial() {
		const current = serialLease;
		serialLease = null;
		serialRequest = null;
		if (current) await current.close().catch(() => undefined);
		appPort?.postMessage({ type: 'forge:serial:stopped' });
	}

	function fileError(message: string, id?: string) {
		appPort?.postMessage({ type: 'forge:file:error', id, message });
	}

	function requestFileSave(request: SaveRequest) {
		if (!app.capabilities.includes('files')) {
			fileError('app is not granted the files capability', request.id);
			return;
		}
		if (fileRequest || fileSink) {
			fileError('another local file save is already active', request.id);
			return;
		}
		fileRequest = request;
	}

	async function allowFile() {
		const request = fileRequest;
		fileRequest = null;
		if (!request) return;
		const picker = (window as PickerWindow).showSaveFilePicker;
		if (!picker) {
			fileError('direct local file saving requires a Chromium browser', request.id);
			return;
		}
		try {
			const handle = await picker.call(window, {
				suggestedName: request.suggestedName,
				types: [
					{
						description: request.description ?? 'IQ recording',
						accept: { [request.mime ?? 'application/octet-stream']: request.extensions ?? ['.wav'] }
					}
				]
			});
			const writable = await handle.createWritable();
			fileSink = {
				id: request.id,
				name: handle.name,
				writable,
				queue: [],
				queuedBytes: 0,
				bytes: 0,
				writing: false
			};
			appPort?.postMessage({ type: 'forge:file:opened', id: request.id, name: handle.name });
		} catch (error) {
			if (error instanceof DOMException && error.name === 'AbortError') {
				appPort?.postMessage({ type: 'forge:file:cancelled', id: request.id });
				return;
			}
			fileError(error instanceof Error ? error.message : String(error), request.id);
		}
	}

	function cancelFile() {
		const request = fileRequest;
		fileRequest = null;
		if (request) appPort?.postMessage({ type: 'forge:file:cancelled', id: request.id });
	}

	async function abortFileSink(message?: string, id?: string) {
		const sink = fileSink;
		fileSink = null;
		if (sink) {
			await sink.writable.abort?.().catch(() => undefined);
			if (message) fileError(message, id ?? sink.id);
		}
	}

	function writeFileSink(id: string, data: ArrayBuffer) {
		if (!fileSink || fileSink.id !== id) {
			fileError('local file sink is not open', id);
			return;
		}
		const maxQueued = 64 * 1024 * 1024;
		if (fileSink.queuedBytes + data.byteLength > maxQueued) {
			void abortFileSink('local disk writes fell behind; recording stopped', id);
			return;
		}
		fileSink.queue.push({ type: 'write', data });
		fileSink.queuedBytes += data.byteLength;
		void pumpFile();
	}

	function finishFileSink(id: string, patches: FilePatch[]) {
		if (!fileSink || fileSink.id !== id) {
			fileError('local file sink is not open', id);
			return;
		}
		if (!Array.isArray(patches)) {
			void abortFileSink('invalid WAV patch request', id);
			return;
		}
		const valid = patches.every(
			(patch) =>
				patch &&
				Number.isInteger(patch.position) &&
				patch.position >= 0 &&
				(patch.data instanceof ArrayBuffer || ArrayBuffer.isView(patch.data)) &&
				patch.data.byteLength <= 64 * 1024
		);
		if (!valid) {
			void abortFileSink('invalid WAV patch request', id);
			return;
		}
		fileSink.queue.push({ type: 'finish', patches });
		void pumpFile();
	}

	function cancelFileSink(id: string) {
		if (fileRequest?.id === id) {
			fileRequest = null;
			appPort?.postMessage({ type: 'forge:file:cancelled', id });
			return;
		}
		if (!fileSink || fileSink.id !== id) return;
		void abortFileSink(undefined, id);
		appPort?.postMessage({ type: 'forge:file:cancelled', id });
	}

	async function pumpFile() {
		const sink = fileSink;
		if (!sink || sink.writing) return;
		sink.writing = true;
		while (fileSink === sink && sink.queue.length > 0) {
			const command = sink.queue.shift();
			if (!command) break;
			if (command.type === 'write') {
				sink.queuedBytes = Math.max(0, sink.queuedBytes - command.data.byteLength);
				try {
					await sink.writable.write(command.data);
					sink.bytes += command.data.byteLength;
					appPort?.postMessage({
						type: 'forge:file:written',
						id: sink.id,
						bytes: command.data.byteLength
					});
				} catch (error) {
					await abortFileSink(error instanceof Error ? error.message : String(error), sink.id);
					return;
				}
			} else if (command.type === 'finish') {
				try {
					if (!sink.writable.seek) throw new Error('local file writer cannot patch WAV metadata');
					for (const patch of command.patches) {
						await sink.writable.seek(patch.position);
						await sink.writable.write(patch.data as BufferSource);
					}
					await sink.writable.close();
					if (fileSink === sink) fileSink = null;
					appPort?.postMessage({
						type: 'forge:file:closed',
						id: sink.id,
						name: sink.name,
						bytes: sink.bytes
					});
				} catch (error) {
					await abortFileSink(error instanceof Error ? error.message : String(error), sink.id);
				}
				return;
			} else if (command.type === 'cancel') {
				await abortFileSink(undefined, sink.id);
				appPort?.postMessage({ type: 'forge:file:cancelled', id: sink.id });
				return;
			}
		}
		sink.writing = false;
	}

	async function startStream(options: StreamOptions) {
		if (streaming || transmitting) return;
		const kind: SdrKind = options.kind ?? (app.capabilities.includes('sdr.rtl') ? 'rtl' : 'hackrf');
		if (!app.capabilities.includes(`sdr.${kind}`)) {
			sendError(`app is not granted the sdr.${kind} capability`);
			return;
		}
		const device = broker.list(kind)[0];
		if (!device) {
			pendingStream = options;
			pendingTx = null;
			deviceRequest = kind;
			return;
		}
		streaming = true;
		lastStreamOptions = { ...options };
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
						(data: Uint8Array) => {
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
				const airspyLease = await broker.openAirspy(device.key);
				const airspyConverter = new AirspyIqConverter();
				lease = airspyLease;
				const sampleRateHz = airspyLease.info.sampleRates.reduce((best, rate) =>
					Math.abs(rate - options.sampleRateHz) < Math.abs(best - options.sampleRateHz)
						? rate
						: best
				);
				appPort?.postMessage({
					type: 'forge:sdr:started',
					kind: 'airspy',
					info: airspyLease.info,
					sampleFormat: 'u8',
					sampleRateHz,
					sampleRates: airspyLease.info.sampleRates,
					model: airspyLease.info.model,
					biasTee: options.biasTee === true
				});
				let firstBlock = true;
				void airspyLease.driver
					.startReceive(
						(data: Uint8Array) => {
							const iq = airspyConverter.process(data);
							if (!iq.length) return;
							const buffer = iq.buffer.slice(iq.byteOffset, iq.byteOffset + iq.byteLength);
							appPort?.postMessage({ type: 'forge:sdr:iq', data: buffer }, [buffer]);
							if (firstBlock) {
								firstBlock = false;
								void airspyLease.driver
									.tune(options.frequencyHz)
									.catch((error) =>
										sendError(error instanceof Error ? error.message : String(error))
									);
							}
						},
						{
							frequencyHz: options.frequencyHz,
							sampleRateHz,
							gain: options.gainDb ?? 10,
							gainMode: options.gainMode ?? 'linear',
							lnaGain: options.lnaGain,
							mixerGain: options.mixerGain,
							vgaGain: options.vgaGain,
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

	async function startTx(options: TxOptions) {
		if (transmitting) return;
		const kind = options.kind ?? 'hackrf';
		if (streaming) {
			if (kind !== 'pluto') return;
			await stopStream();
		}
		const capability = kind === 'pluto' ? 'sdr.pluto.tx' : 'sdr.hackrf.tx';
		if (!app.capabilities.includes(capability)) {
			sendError(`app is not granted the ${capability} capability`);
			return;
		}
		const device = broker.list(kind)[0];
		if (!device) {
			pendingTx = options;
			pendingStream = null;
			deviceRequest = kind;
			return;
		}
		transmitting = true;
		try {
			if (kind === 'pluto') {
				lease = await broker.openPluto(device.key);
				await lease.driver.startTransmit({
					frequencyHz: options.frequencyHz,
					sampleRateHz: options.sampleRateHz,
					attenuationDb: options.attenuationDb ?? 10,
					bandwidthHz: options.bandwidthHz ?? 200_000
				});
				appPort?.postMessage({
					type: 'forge:sdr:tx:started',
					kind: 'pluto',
					info: lease.info,
					sampleFormat: 'i16le12',
					sampleRateHz: options.sampleRateHz,
					frequencyHz: options.frequencyHz
				});
			} else {
				lease = await broker.openHackrf(device.key);
				const actualRate = await lease.driver.startTransmit({
					frequencyHz: options.frequencyHz,
					sampleRateHz: options.sampleRateHz,
					vgaGain: options.vgaGain ?? 20,
					amp: options.amp === true,
					antenna: options.antenna === true,
					basebandFilterHz: options.basebandFilterHz ?? options.sampleRateHz
				});
				appPort?.postMessage({
					type: 'forge:sdr:tx:started',
					kind: 'hackrf',
					info: lease.info,
					sampleFormat: 'i8',
					sampleRateHz: actualRate,
					frequencyHz: options.frequencyHz
				});
			}
		} catch (error) {
			transmitting = false;
			await closeLease();
			sendError(error instanceof Error ? error.message : String(error));
			appPort?.postMessage({ type: 'forge:sdr:tx:stopped' });
		}
	}

	async function writeTx(data: ArrayBuffer) {
		if (!transmitting || (lease?.kind !== 'hackrf' && lease?.kind !== 'pluto')) {
			sendError('transmitter is not running');
			return;
		}
		txWriteChain = txWriteChain
			.then(async () => {
				if (!transmitting || (lease?.kind !== 'hackrf' && lease?.kind !== 'pluto')) return;
				await lease.driver.writeTransmit(data);
				appPort?.postMessage({ type: 'forge:sdr:tx:written', bytes: data.byteLength });
			})
			.catch(async (error) => {
				if (!transmitting) return;
				transmitting = false;
				await closeLease();
				sendError(error instanceof Error ? error.message : String(error));
				appPort?.postMessage({ type: 'forge:sdr:tx:stopped' });
			});
		await txWriteChain;
	}

	async function stopTx() {
		if (!transmitting && lease?.kind !== 'hackrf' && lease?.kind !== 'pluto') return;
		transmitting = false;
		if (lease?.kind === 'hackrf') await lease.driver.stopTransmit().catch(() => undefined);
		await closeLease();
		appPort?.postMessage({ type: 'forge:sdr:tx:stopped' });
	}

	async function restartAirspyStream() {
		if (airspyRetuneRunning || !lastStreamOptions) return;
		airspyRetuneRunning = true;
		airspyRetuneTimer = 0;
		try {
			let target = airspyRetuneTarget;
			airspyRetuneTarget = 0;
			if (!target) return;
			await stopStream();
			if (!lastStreamOptions) return;
			await startStream({ ...lastStreamOptions, frequencyHz: target });
			if (airspyRetuneTarget && lastStreamOptions) {
				target = airspyRetuneTarget;
				airspyRetuneTarget = 0;
				await stopStream();
				await startStream({ ...lastStreamOptions, frequencyHz: target });
			}
		} catch (error) {
			if (streaming) sendError(error instanceof Error ? error.message : String(error));
		} finally {
			airspyRetuneRunning = false;
		}
	}

	async function stopStream() {
		if (transmitting) {
			await stopTx();
			return;
		}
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
		const retryTx = pendingTx;
		try {
			const info = await broker.requestDevice(kind);
			deviceRequest = null;
			pendingStream = null;
			pendingTx = null;
			appPort?.postMessage({ type: 'forge:sdr:device-granted', kind, info });
			if (retryTx) await startTx(retryTx);
			else if (retry) await startStream(retry);
		} catch (error) {
			deviceRequest = null;
			pendingStream = null;
			pendingTx = null;
			sendError(error instanceof Error ? error.message : String(error));
		}
	}

	function cancelDevice() {
		deviceRequest = null;
		pendingStream = null;
		pendingTx = null;
		sendError('device permission request was cancelled');
	}

	async function closeLease() {
		if (!lease) return;
		const current = lease;
		lease = null;
		await current.close().catch(() => undefined);
	}

	onMount(() => {
		pendingLibraryRecord = takeLibraryRecord(app.id);
		const onLibraryRecord = (event: Event) => {
			const detail = (event as CustomEvent<{ appId?: string; entry?: SignalLibraryEntry }>).detail;
			if (detail?.appId !== app.id || !detail.entry) return;
			takeLibraryRecord(app.id);
			if (appPort) {
				appPort.postMessage({ type: 'forge:library:record', entry: detail.entry });
			} else {
				pendingLibraryRecord = detail.entry;
			}
		};
		window.addEventListener('forge:library-record', onLibraryRecord);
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
			window.removeEventListener('forge:library-record', onLibraryRecord);
			clearInterval(initTimer);
			clearTimeout(portTimer);
			if (readyDeadline) clearTimeout(readyDeadline);
		};
	});

	onDestroy(() => {
		iqBus.releaseOwner(iqBusOwnerId);
		void stopStream();
		void stopTnc();
		void stopSerial();
		void abortFileSink();
		fileRequest = null;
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
	{#if serialRequest}
		<div class="device-prompt serial-prompt">
			<div>
				<p>[ serial permission ]</p>
				<strong>{app.name} is requesting access to a serial device.</strong>
				<span>Choose the device in your browser permission dialog.</span>
			</div>
			<div class="device-actions">
				<button onclick={allowSerial}>[ allow ]</button>
				<button onclick={cancelSerial}>[ cancel ]</button>
			</div>
		</div>
	{/if}
	{#if libraryCandidate}
		<div class="device-prompt library-prompt">
			<div class="library-form">
				<p>[ save discovery ]</p>
				<strong>{formatLibraryFrequency(libraryCandidate.frequencyHz)} · {app.name}</strong>
				<label>
					<span>Title</span>
					<input
						id="library-title"
						bind:value={libraryTitle}
						maxlength="160"
						placeholder="Signal discovery"
					/>
				</label>
				<label>
					<span>Notes</span>
					<textarea id="library-notes" bind:value={libraryNotes} maxlength="4000" rows="3"
					></textarea>
				</label>
				<label>
					<span>Tags (comma separated)</span>
					<input id="library-tags" bind:value={libraryTags} placeholder="airband, acars" />
				</label>
				{#if librarySaveError}<span class="library-error">{librarySaveError}</span>{/if}
			</div>
			<div class="device-actions">
				<button onclick={saveLibraryEntry} disabled={librarySaving}>
					{librarySaving ? '[ saving ]' : '[ save ]'}
				</button>
				<button onclick={cancelLibrarySave} disabled={librarySaving}>[ cancel ]</button>
			</div>
		</div>
	{/if}
	{#if fileRequest}
		<div class="device-prompt file-prompt">
			<div>
				<p>[ local file save ]</p>
				<strong>{app.name} wants to write a file to your computer.</strong>
				<span>
					Suggested name: <code>{fileRequest.suggestedName}</code>. Nothing is uploaded to the
					server.
				</span>
			</div>
			<div class="device-actions">
				<button onclick={allowFile}>[ choose location ]</button>
				<button onclick={cancelFile}>[ cancel ]</button>
			</div>
		</div>
	{/if}
	{#if resolvedBase}
		<iframe
			bind:this={frame}
			src={`${resolvedBase}${app.entry}`}
			title={app.name}
			allow={[
				app.capabilities.includes('camera') ? 'camera' : '',
				app.capabilities.includes('audio') ? 'microphone' : ''
			]
				.filter(Boolean)
				.join('; ') || undefined}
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

	.device-prompt code {
		color: var(--forge-cyan);
		font-size: 9px;
		word-break: break-all;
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

	.library-prompt {
		align-items: center;
	}

	.library-prompt .device-actions {
		align-self: center;
		align-items: center;
	}

	.library-form {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 280px;
	}

	.library-form label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		color: var(--forge-text-dim);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}

	.library-form input,
	.library-form textarea {
		width: 100%;
		border: 1px solid var(--forge-border);
		background: var(--forge-pane);
		color: var(--forge-white);
		padding: 7px 8px;
		font: inherit;
		resize: vertical;
	}

	.library-error {
		color: var(--forge-red);
		font-family: var(--forge-font-mono);
		font-size: 10px;
	}
</style>
