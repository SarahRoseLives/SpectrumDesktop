export const IQ_BUS_CONTEXT = Symbol('forge-iq-bus');

export const IQ_BUS_MAX_CHANNELS = 1;
export const IQ_BUS_MAX_SUBSCRIBERS = 8;
export const IQ_BUS_MAX_FRAME_BYTES = 64 * 1024;
export const IQ_BUS_QUEUE_BYTES = 256 * 1024;

export type IqBusState = 'starting' | 'live' | 'stale';

export interface IqBusOwner {
	ownerId: string;
	appId: string;
	appVersion: string;
	capabilities: string[];
}

export interface IqBusDescriptor {
	vfoId: string;
	label: string;
	centerHz: number;
	bandwidthHz: number;
	sampleRateHz: number;
	state: IqBusState;
}

export interface IqBusChannel extends IqBusDescriptor {
	id: string;
	sourceAppId: string;
	sourceAppVersion: string;
	format: 'ci16le';
	subscribers: number;
	updatedAt: number;
}

export interface IqBusFrame {
	type: 'iq';
	channelId: string;
	seq: number;
	capturedAt: number;
	data: ArrayBuffer;
}

export type IqBusEvent =
	| { type: 'forge:iqbus:channel'; channel: IqBusChannel }
	| { type: 'forge:iqbus:closed'; channelId: string }
	| { type: 'forge:iqbus:dropped'; channelId: string; dropped: number };

type Notify = (event: IqBusEvent) => void;

interface Subscriber {
	ownerId: string;
	port: MessagePort;
	queue: Array<Omit<IqBusFrame, 'channelId'>>;
	queuedBytes: number;
	credit: number;
	dropped: number;
	sentBytes: Map<number, number>;
}

interface ChannelRecord {
	channel: IqBusChannel;
	ownerId: string;
	port: MessagePort;
	subscribers: Map<string, Subscriber>;
}

interface OwnerRecord {
	owner: IqBusOwner;
	notify: Notify;
}

export class IqBusError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'IqBusError';
	}
}

function token() {
	return globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10);
}

function finitePositive(value: unknown, name: string, fallback?: number): number {
	const number = Number(value);
	if (Number.isFinite(number) && number > 0) return number;
	if (fallback !== undefined) return fallback;
	throw new IqBusError(`${name} must be a positive number`);
}

function text(value: unknown, name: string, fallback?: string): string {
	const result = typeof value === 'string' ? value.trim() : '';
	if (result) return result.slice(0, 120);
	if (fallback !== undefined) return fallback;
	throw new IqBusError(`${name} is required`);
}

function state(value: unknown): IqBusState {
	return value === 'starting' || value === 'stale' ? value : 'live';
}

function channelCopy(channel: IqBusChannel): IqBusChannel {
	return { ...channel };
}

export class IqBusBroker {
	private readonly owners = new Map<string, OwnerRecord>();
	private readonly channels = new Map<string, ChannelRecord>();

	registerOwner(owner: IqBusOwner, notify: Notify) {
		this.owners.set(owner.ownerId, { owner, notify });
	}

	list(ownerId: string): IqBusChannel[] {
		this.requireCapability(ownerId, 'iqbus');
		return [...this.channels.values()].map((record) => channelCopy(record.channel));
	}

	publish(ownerId: string, descriptor: Record<string, unknown>) {
		const owner = this.requireCapability(ownerId, 'iqbus.publish');
		if (this.channels.size >= IQ_BUS_MAX_CHANNELS) {
			throw new IqBusError('only one IQ Bus channel may be published in V1');
		}
		for (const record of this.channels.values()) {
			if (record.ownerId === ownerId) {
				throw new IqBusError('this app already publishes an IQ Bus channel');
			}
		}
		const normalized = this.normalize(descriptor);
		const channel: IqBusChannel = {
			id: `${owner.appId}:${normalized.vfoId}:${token()}`,
			sourceAppId: owner.appId,
			sourceAppVersion: owner.appVersion,
			...normalized,
			format: 'ci16le',
			subscribers: 0,
			updatedAt: Date.now()
		};
		const channelPort = new MessageChannel();
		const record: ChannelRecord = {
			channel,
			ownerId,
			port: channelPort.port1,
			subscribers: new Map()
		};
		record.port.onmessage = (event: MessageEvent) => this.fromProducer(channel.id, event.data);
		record.port.start?.();
		this.channels.set(channel.id, record);
		this.notifyOwner(ownerId, { type: 'forge:iqbus:channel', channel: channelCopy(channel) });
		return { channel: channelCopy(channel), port: channelPort.port2 };
	}

	update(ownerId: string, channelId: string, descriptor: Record<string, unknown>) {
		this.requireCapability(ownerId, 'iqbus.publish');
		const record = this.requireChannel(channelId);
		if (record.ownerId !== ownerId) throw new IqBusError('channel belongs to another app');
		const normalized = this.normalize(descriptor);
		record.channel = { ...record.channel, ...normalized, updatedAt: Date.now() };
		this.broadcastChannel(record);
		return channelCopy(record.channel);
	}

	stop(ownerId: string, channelId: string) {
		this.requireCapability(ownerId, 'iqbus.publish');
		const record = this.requireChannel(channelId);
		if (record.ownerId !== ownerId) throw new IqBusError('channel belongs to another app');
		this.closeChannel(record);
	}

	subscribe(ownerId: string, channelId: string) {
		this.requireCapability(ownerId, 'iqbus');
		const record = this.requireChannel(channelId);
		let existing: Subscriber | undefined;
		for (const subscriber of record.subscribers.values()) {
			if (subscriber.ownerId === ownerId) existing = subscriber;
		}
		if (existing) throw new IqBusError('this app is already subscribed');
		if (record.subscribers.size >= IQ_BUS_MAX_SUBSCRIBERS) {
			throw new IqBusError('IQ Bus channel is at its subscriber limit');
		}
		const channelPort = new MessageChannel();
		const subscriber: Subscriber = {
			ownerId,
			port: channelPort.port1,
			queue: [],
			queuedBytes: 0,
			credit: IQ_BUS_QUEUE_BYTES,
			dropped: 0,
			sentBytes: new Map()
		};
		subscriber.port.onmessage = (event: MessageEvent) =>
			this.fromConsumer(record.channel.id, subscriber, event.data);
		subscriber.port.start?.();
		record.subscribers.set(ownerId, subscriber);
		record.channel.subscribers = record.subscribers.size;
		record.channel.updatedAt = Date.now();
		this.notifyOwner(record.ownerId, {
			type: 'forge:iqbus:channel',
			channel: channelCopy(record.channel)
		});
		return { channel: channelCopy(record.channel), port: channelPort.port2 };
	}

	unsubscribe(ownerId: string, channelId: string) {
		this.requireCapability(ownerId, 'iqbus');
		const record = this.requireChannel(channelId);
		const subscriber = record.subscribers.get(ownerId);
		if (!subscriber) return;
		subscriber.port.close();
		record.subscribers.delete(ownerId);
		record.channel.subscribers = record.subscribers.size;
		record.channel.updatedAt = Date.now();
		this.notifyOwner(record.ownerId, {
			type: 'forge:iqbus:channel',
			channel: channelCopy(record.channel)
		});
	}

	releaseOwner(ownerId: string) {
		this.owners.delete(ownerId);
		for (const record of [...this.channels.values()]) {
			if (record.ownerId === ownerId) {
				this.closeChannel(record);
				continue;
			}
			const subscriber = record.subscribers.get(ownerId);
			if (subscriber) {
				subscriber.port.close();
				record.subscribers.delete(ownerId);
				record.channel.subscribers = record.subscribers.size;
				record.channel.updatedAt = Date.now();
				this.notifyOwner(record.ownerId, {
					type: 'forge:iqbus:channel',
					channel: channelCopy(record.channel)
				});
			}
		}
	}

	dispose() {
		for (const record of [...this.channels.values()]) this.closeChannel(record);
		this.owners.clear();
	}

	private normalize(descriptor: Record<string, unknown>): IqBusDescriptor {
		const vfoId = text(descriptor.vfoId, 'vfoId', 'vfo-1').replace(/[^A-Za-z0-9._-]/g, '-');
		return {
			vfoId,
			label: text(descriptor.label, 'label', 'VFO'),
			centerHz: finitePositive(descriptor.centerHz, 'centerHz'),
			bandwidthHz: finitePositive(descriptor.bandwidthHz, 'bandwidthHz'),
			sampleRateHz: finitePositive(descriptor.sampleRateHz, 'sampleRateHz'),
			state: state(descriptor.state)
		};
	}

	private requireCapability(ownerId: string, capability: string): IqBusOwner {
		const record = this.owners.get(ownerId);
		if (!record) throw new IqBusError('app is not registered with the IQ Bus');
		if (!record.owner.capabilities.includes(capability)) {
			throw new IqBusError(`app is not granted the ${capability} capability`);
		}
		return record.owner;
	}

	private requireChannel(channelId: string): ChannelRecord {
		const record = this.channels.get(channelId);
		if (!record) throw new IqBusError('IQ Bus channel is not available');
		return record;
	}

	private notifyOwner(ownerId: string, event: IqBusEvent) {
		this.owners.get(ownerId)?.notify(event);
	}

	private broadcastChannel(record: ChannelRecord) {
		const channel = channelCopy(record.channel);
		this.notifyOwner(record.ownerId, { type: 'forge:iqbus:channel', channel });
		for (const subscriber of record.subscribers.values()) {
			this.notifyOwner(subscriber.ownerId, {
				type: 'forge:iqbus:channel',
				channel: channelCopy(channel)
			});
		}
	}

	private closeChannel(record: ChannelRecord) {
		this.channels.delete(record.channel.id);
		record.port.close();
		for (const subscriber of record.subscribers.values()) {
			subscriber.port.close();
			this.notifyOwner(subscriber.ownerId, {
				type: 'forge:iqbus:closed',
				channelId: record.channel.id
			});
		}
		record.subscribers.clear();
		this.notifyOwner(record.ownerId, {
			type: 'forge:iqbus:closed',
			channelId: record.channel.id
		});
	}

	private fromProducer(channelId: string, data: unknown) {
		const record = this.channels.get(channelId);
		if (!record) return;
		const frame = data as {
			type?: unknown;
			seq?: unknown;
			capturedAt?: unknown;
			data?: unknown;
		};
		if (frame?.type !== 'iq' || !(frame.data instanceof ArrayBuffer)) return;
		const bytes = frame.data.byteLength;
		if (bytes <= 0 || bytes > IQ_BUS_MAX_FRAME_BYTES || bytes % 4 !== 0) return;
		const seq = Number(frame.seq);
		if (!Number.isSafeInteger(seq) || seq < 0) return;
		const capturedAt = Number(frame.capturedAt);
		const captured = Number.isFinite(capturedAt) ? capturedAt : Date.now();
		record.channel.state = 'live';
		record.channel.updatedAt = Date.now();
		for (const subscriber of record.subscribers.values()) {
			this.enqueue(subscriber, frame.data, seq, captured);
		}
	}

	private fromConsumer(channelId: string, subscriber: Subscriber, data: unknown) {
		const record = this.channels.get(channelId);
		if (!record || record.subscribers.get(subscriber.ownerId) !== subscriber) return;
		const ack = data as { type?: unknown; seq?: unknown };
		if (ack?.type !== 'ack') return;
		const seq = Number(ack.seq);
		const bytes = subscriber.sentBytes.get(seq);
		if (bytes === undefined) return;
		subscriber.sentBytes.delete(seq);
		subscriber.credit = Math.min(IQ_BUS_QUEUE_BYTES, subscriber.credit + bytes);
		this.pump(record, subscriber);
	}

	private enqueue(subscriber: Subscriber, data: ArrayBuffer, seq: number, capturedAt: number) {
		const bytes = data.byteLength;
		if (bytes > IQ_BUS_QUEUE_BYTES) {
			subscriber.dropped += 1;
			return;
		}
		while (subscriber.queue.length > 0 && subscriber.queuedBytes + bytes > IQ_BUS_QUEUE_BYTES) {
			const dropped = subscriber.queue.shift();
			if (!dropped) break;
			subscriber.queuedBytes -= dropped.data.byteLength;
			subscriber.dropped += 1;
		}
		subscriber.queue.push({ type: 'iq', seq, capturedAt, data: data.slice(0) });
		subscriber.queuedBytes += bytes;
		if (subscriber.dropped) {
			this.notifyOwner(subscriber.ownerId, {
				type: 'forge:iqbus:dropped',
				channelId: this.channelIdFor(subscriber),
				dropped: subscriber.dropped
			});
			subscriber.dropped = 0;
		}
		this.pump(this.channelFor(subscriber), subscriber);
	}

	private pump(record: ChannelRecord | undefined, subscriber: Subscriber) {
		if (!record || record.subscribers.get(subscriber.ownerId) !== subscriber) return;
		while (subscriber.queue.length > 0) {
			const frame = subscriber.queue[0];
			const bytes = frame.data.byteLength;
			if (subscriber.credit < bytes) return;
			subscriber.queue.shift();
			subscriber.queuedBytes -= bytes;
			subscriber.credit -= bytes;
			subscriber.sentBytes.set(frame.seq, bytes);
			subscriber.port.postMessage(
				{
					type: frame.type,
					channelId: record.channel.id,
					seq: frame.seq,
					capturedAt: frame.capturedAt,
					data: frame.data
				},
				[frame.data]
			);
			if (subscriber.sentBytes.size > 2048) {
				const oldest = subscriber.sentBytes.keys().next().value;
				if (oldest !== undefined) subscriber.sentBytes.delete(oldest);
			}
		}
	}

	private channelFor(subscriber: Subscriber): ChannelRecord | undefined {
		for (const record of this.channels.values()) {
			if (record.subscribers.get(subscriber.ownerId) === subscriber) return record;
		}
		return undefined;
	}

	private channelIdFor(subscriber: Subscriber): string {
		return this.channelFor(subscriber)?.channel.id ?? '';
	}
}
