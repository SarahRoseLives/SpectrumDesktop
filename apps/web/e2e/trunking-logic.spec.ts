import { expect, test } from '@playwright/test';
import { TrunkingFollower, resolveChannel } from '../../trunking-app/follower.js';

type FollowerOptions = ConstructorParameters<typeof TrunkingFollower>[0];

function make(settings: Record<string, unknown> = {}) {
	const calls: string[] = [];
	const options: FollowerOptions = {
		settings,
		callbacks: {
			onTune: (hz: number) => calls.push(`tune:${hz}`),
			onWorkerMode: (mode: number) => calls.push(`mode:${mode}`),
			onResetAudio: () => calls.push('audio-reset'),
			onLog: (text: string) => calls.push(`log:${text}`),
			onNotice: () => calls.push('notice'),
			onStatus: (value: string) => calls.push(`status:${value}`),
			onCall: () => calls.push('call')
		}
	};
	const follower = new TrunkingFollower(options);
	return { follower, calls };
}

function grant(freq: number, group: number, source = 10, unit = false, encrypted = false) {
	return { type: 'grant', freq, group, source, unit, encrypted, emergency: false };
}

test('voice loss returns to control even after earlier frames', () => {
	const { follower, calls } = make();
	follower.start({ mode: 'trunked', controlHz: 771_181_250, now: 0 });
	follower.handleGrant(grant(772_000_000, 100), 100);
	expect(follower.phase).toBe('voice');
	follower.tick(200, { packets: 4, callFrames: 9, callActive: true });
	follower.tick(3000, { packets: 4, callFrames: 9, callActive: true });
	expect(follower.phase).toBe('control');
	expect(follower.call).toBeNull();
	expect(calls).toContain('tune:771181250');
	expect(calls.some((entry) => entry.includes('return to control: no voice'))).toBe(true);
});

test('an active call cannot be hijacked by another talkgroup', () => {
	const { follower, calls } = make();
	follower.start({ mode: 'trunked', controlHz: 771_181_250, now: 0 });
	follower.handleGrant(grant(772_000_000, 100), 100);
	follower.tick(200, { packets: 1, callFrames: 9, callActive: true });
	follower.handleGrant(grant(773_000_000, 200), 300);
	expect(follower.phase).toBe('voice');
	expect(follower.call?.tg).toBe(100);
	expect(calls).not.toContain('tune:773000000');
	expect(calls.some((entry) => entry.includes('ignored group 200 grant'))).toBe(true);
});

test('an early replacement grant can be followed before voice starts', () => {
	const { follower } = make();
	follower.start({ mode: 'trunked', controlHz: 771_181_250, now: 0 });
	follower.handleGrant(grant(772_000_000, 100), 100);
	follower.handleGrant(grant(773_000_000, 200), 500);
	expect(follower.phase).toBe('voice');
	expect(follower.call?.tg).toBe(200);
	expect(follower.voiceHz).toBe(773_000_000);
});

test('allow and block filters only tune permitted talkgroups', () => {
	const allow = make({ filterMode: 'allow', talkgroups: { 200: { policy: 'allow' } } });
	allow.follower.start({ mode: 'trunked', controlHz: 771_181_250, now: 0 });
	allow.follower.handleGrant(grant(772_000_000, 100), 100);
	expect(allow.follower.phase).toBe('control');
	allow.follower.handleGrant(grant(773_000_000, 200), 200);
	expect(allow.follower.phase).toBe('voice');
	expect(allow.follower.call?.tg).toBe(200);

	const block = make({ filterMode: 'block', talkgroups: { 100: { policy: 'block' } } });
	block.follower.start({ mode: 'trunked', controlHz: 771_181_250, now: 0 });
	block.follower.handleGrant(grant(772_000_000, 100), 100);
	expect(block.follower.phase).toBe('control');
	block.follower.handleGrant(grant(773_000_000, 200), 200);
	expect(block.follower.phase).toBe('voice');
});

test('hold restricts following and skip suppresses a talkgroup briefly', () => {
	const { follower } = make();
	follower.start({ mode: 'trunked', controlHz: 771_181_250, now: 0 });
	follower.hold(200, 0);
	follower.handleGrant(grant(772_000_000, 100), 100);
	expect(follower.phase).toBe('control');
	follower.handleGrant(grant(773_000_000, 200), 200);
	expect(follower.phase).toBe('voice');
	follower.tick(300, { packets: 1, callFrames: 9, callActive: true });
	follower.skip(400);
	expect(follower.phase).toBe('control');
	follower.handleGrant(grant(773_000_000, 200), 1000);
	expect(follower.phase).toBe('control');
	follower.handleGrant(grant(772_000_000, 100), 1000);
	expect(follower.phase).toBe('control');
	follower.handleGrant(grant(773_000_000, 200), 5 * 60 * 1000 + 1000);
	expect(follower.phase).toBe('voice');
});

test('unit calls follow the unit-call setting', () => {
	const off = make({ followUnitCalls: false });
	off.follower.start({ mode: 'trunked', controlHz: 771_181_250, now: 0 });
	off.follower.handleGrant(grant(772_000_000, 500, 10, true), 100);
	expect(off.follower.phase).toBe('control');

	const on = make({ followUnitCalls: true });
	on.follower.start({ mode: 'trunked', controlHz: 771_181_250, now: 0 });
	on.follower.handleGrant(grant(772_000_000, 500, 10, true), 100);
	expect(on.follower.phase).toBe('voice');
	expect(on.follower.call?.unit).toBe(true);
});

test('channel identifiers resolve and adjacent sites are optional candidates', () => {
	const { follower } = make();
	follower.start({ mode: 'trunked', controlHz: 771_181_250, now: 0 });
	follower.handleSignaling({
		type: 'identifier',
		id: 0,
		base: 769_000_000,
		spacing: 3125,
		slots: 1
	});
	expect(resolveChannel(0x0003, follower.idens)).toBe(769_046_875);
	follower.handleSignaling({ type: 'network', channel: 0x0003 });
	follower.handleSignaling({ type: 'control', channel: 0x0004, channel2: 0 });
	follower.handleSignaling({ type: 'adjacent', channel: 0x0005 });
	const normal = follower.buildSearchQueue().map((candidate) => candidate.hz);
	expect(normal).toContain(769_046_875);
	expect(normal).toContain(769_062_500);
	expect(normal).toContain(771_181_250);
	expect(normal).not.toContain(769_078_125);
	follower.updateSettings({ includeAdjacent: true });
	const withAdjacent = follower.buildSearchQueue().map((candidate) => candidate.hz);
	expect(withAdjacent).toContain(769_078_125);
});

test('control loss searches learned channels and locks on a decode', () => {
	const { follower, calls } = make();
	follower.start({ mode: 'trunked', controlHz: 771_181_250, now: 0 });
	follower.handleSignaling({
		type: 'identifier',
		id: 0,
		base: 769_000_000,
		spacing: 3125,
		slots: 1
	});
	follower.handleSignaling({ type: 'network', channel: 0x0003 });
	follower.tick(100, { packets: 1 });
	follower.tick(5000, { packets: 1 });
	expect(follower.phase).toBe('search');
	expect(calls).toContain('tune:769046875');
	follower.tick(5300, { packets: 2 });
	expect(follower.phase).toBe('control');
	expect(follower.controlHz).toBe(769_046_875);
	follower.tick(9000, { packets: 2 });
	expect(follower.phase).toBe('control');
});

test('conventional mode stays on the channel across call end and encryption', () => {
	const { follower, calls } = make();
	follower.start({ mode: 'conventional', controlHz: 155_000_000, now: 0 });
	expect(follower.phase).toBe('monitor');
	follower.handleGrant(grant(155_100_000, 100), 100);
	expect(follower.phase).toBe('monitor');
	follower.handleCall({ group: 100, source: 10, unit: false, emergency: false }, 100);
	expect(follower.call?.tg).toBe(100);
	follower.tick(200, { packets: 2, callFrames: 9, callActive: true, done: false });
	follower.handleCallEnd({ reason: 'terminator' }, 300);
	expect(follower.phase).toBe('monitor');
	follower.handleEncrypted({ algid: 0x84 }, 400);
	expect(follower.phase).toBe('monitor');
	follower.retuneConventional(155_500_000, 500);
	expect(follower.controlHz).toBe(155_500_000);
	expect(calls).toContain('tune:155500000');
	expect(calls).not.toContain('tune:155000000');
});
