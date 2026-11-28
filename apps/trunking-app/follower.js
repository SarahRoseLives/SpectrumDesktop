export const DEFAULT_SETTINGS = {
	hangMs: 2500,
	controlLossMs: 4000,
	candidateDwellMs: 1500,
	filterMode: 'all',
	followUnitCalls: true,
	autoAcquire: true,
	includeAdjacent: false,
	talkgroups: {}
};

const SKIP_MS = 5 * 60 * 1000;
const LATE_GRANT_MS = 800;

function number(value, fallback = 0) {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : fallback;
}

export function resolveChannel(channel, idens) {
	const ch = number(channel);
	if (!ch) return 0;
	const id = (ch >>> 12) & 0xf;
	const iden = idens?.[id];
	if (!iden?.base) return 0;
	let n = ch & 0xfff;
	const slots = number(iden.slots, 1) || 1;
	if (slots > 1) n = Math.floor(n / slots);
	const hz = iden.base + n * number(iden.spacing) * 5;
	return hz > 0 && hz < 4_000_000_000 ? hz : 0;
}

export function defaultCallbacks() {
	return {
		onTune() {},
		onWorkerMode() {},
		onResetAudio() {},
		onLog() {},
		onNotice() {},
		onStatus() {},
		onCall() {}
	};
}

export class TrunkingFollower {
	constructor(options = {}) {
		this.settings = { ...DEFAULT_SETTINGS, ...(options.settings ?? {}) };
		this.callbacks = { ...defaultCallbacks(), ...(options.callbacks ?? {}) };
		this.idens = {};
		this.candidates = [];
		this.skips = new Map();
		this.running = false;
		this.mode = 'trunked';
		this.phase = 'idle';
		this.controlHz = 0;
		this.voiceHz = 0;
		this.call = null;
		this.heldTg = null;
		this.lastPackets = 0;
		this.lastBlockAt = 0;
		this.lastVoiceAt = 0;
		this.lastSearchAt = 0;
		this.searchBaseline = 0;
		this.searchQueue = [];
		this.searchIndex = 0;
		this.searchCandidate = null;
		this.searchGotPacket = false;
		this.lostLogged = false;
	}

	updateSettings(settings) {
		this.settings = { ...this.settings, ...settings };
	}

	start({ mode = 'trunked', controlHz = 0, now = 0 } = {}) {
		this.running = true;
		this.mode = mode === 'conventional' ? 'conventional' : 'trunked';
		this.phase = this.mode === 'conventional' ? 'monitor' : 'control';
		this.controlHz = number(controlHz);
		this.voiceHz = 0;
		this.call = null;
		this.heldTg = null;
		this.lastPackets = 0;
		this.lastBlockAt = now;
		this.lastVoiceAt = now;
		this.lastSearchAt = 0;
		this.searchQueue = [];
		this.searchIndex = 0;
		this.searchCandidate = null;
		this.lostLogged = false;
		this.skips.clear();
		this.idens = {};
		this.candidates = [];
		this.emitStatus();
		this.callbacks.onCall(null);
	}

	stop() {
		this.running = false;
		this.phase = 'idle';
		this.call = null;
		this.voiceHz = 0;
		this.searchQueue = [];
		this.searchCandidate = null;
		this.callbacks.onCall(null);
	}

	updateControlHz(hz) {
		this.controlHz = number(hz);
	}

	retuneConventional(hz, now) {
		if (!this.running || this.mode !== 'conventional') return;
		this.controlHz = number(hz);
		this.voiceHz = 0;
		this.phase = 'monitor';
		this.call = null;
		this.lastBlockAt = now;
		this.callbacks.onWorkerMode(1);
		this.callbacks.onTune(this.controlHz);
		this.callbacks.onResetAudio();
		this.emitStatus();
		this.callbacks.onCall(null);
		this.callbacks.onNotice(`Monitoring conventional channel ${formatMHz(this.controlHz)}.`);
		this.log(`retune monitor ${formatMHz(this.controlHz)}`);
	}

	handleGrant(event, now) {
		if (!this.running || this.mode !== 'trunked' || this.phase === 'monitor') return;
		const freq = number(event.freq);
		const tg = number(event.group);
		const unit = Boolean(event.unit);
		const encrypted = Boolean(event.encrypted);
		if (!freq) {
			this.log(`grant on channel ${event.channel ?? '?'}; identifier not learned yet`, 'warn');
			return;
		}
		if (encrypted) {
			this.log(
				`grant ${formatMHz(freq)} ${unit ? `unit ${tg}` : `group ${tg}`} is encrypted; not followed`,
				'warn'
			);
			return;
		}
		if (this.phase === 'voice' && this.call) {
			const sameCall = tg === this.call.tg && unit === this.call.unit;
			if (sameCall) {
				if (freq !== this.voiceHz) {
					this.voiceHz = freq;
					this.call.freq = freq;
					this.call.emergency = Boolean(event.emergency);
					this.callbacks.onWorkerMode(1);
					this.callbacks.onTune(freq);
					this.callbacks.onResetAudio();
					this.lastVoiceAt = now;
					this.emitStatus();
					this.callbacks.onCall(this.call);
					this.log(`retune voice ${formatMHz(freq)}`, 'ok');
				}
				return;
			}
			const early = this.call.frames === 0 && now - this.call.startedAt < LATE_GRANT_MS;
			if (early) {
				this.startVoice(event, now);
				return;
			}
			this.log(
				`ignored ${unit ? `unit ${tg}` : `group ${tg}`} grant while following ${this.labelFor(this.call)}`,
				'warn'
			);
			return;
		}
		const reason = this.filterReason(tg, unit, now);
		if (reason) {
			this.log(`${unit ? `unit ${tg}` : `group ${tg}`} grant ${reason}`, 'warn');
			return;
		}
		this.startVoice(event, now);
	}

	handleCall(event, now) {
		if (!this.running) return;
		if (this.phase === 'monitor') {
			if (
				!this.call ||
				this.call.tg !== number(event.group) ||
				this.call.unit !== Boolean(event.unit)
			) {
				this.call = {
					tg: number(event.group),
					src: number(event.source),
					unit: Boolean(event.unit),
					dst: number(event.group),
					emergency: Boolean(event.emergency),
					freq: this.controlHz,
					startedAt: now,
					frames: 0,
					encrypted: false
				};
			} else {
				this.call.src = number(event.source);
				this.call.emergency = Boolean(event.emergency);
			}
			this.callbacks.onCall(this.call);
			this.log(`conventional call ${this.labelFor(this.call)}`, 'ok');
			return;
		}
		if (this.phase !== 'voice' || !this.call) return;
		this.call.src = number(event.source);
		this.call.emergency = Boolean(event.emergency);
		this.callbacks.onCall(this.call);
	}

	handleCallEnd(event, now) {
		if (!this.running) return;
		if (this.phase === 'monitor') {
			this.log(`call ended (${event.reason ?? 'terminator'})`);
			this.call = null;
			this.callbacks.onCall(null);
			return;
		}
		if (this.phase === 'voice') this.returnToControl(event.reason ?? 'call ended', now);
	}

	handleEncrypted(event, now) {
		if (!this.running) return;
		if (this.phase === 'monitor') {
			if (this.call) {
				this.call.encrypted = true;
				this.callbacks.onCall(this.call);
			}
			this.log(`voice is encrypted (ALGID ${event.algid}); muting`, 'warn');
			return;
		}
		if (this.phase === 'voice') {
			this.log(`voice is encrypted (ALGID ${event.algid}); returning to control`, 'warn');
			this.returnToControl('encrypted', now);
		}
	}

	handleSignaling(event) {
		if (!this.running) return;
		if (event.type === 'identifier') {
			const id = number(event.id);
			if (id >= 0 && id < 16) {
				this.idens[id] = {
					base: number(event.base),
					spacing: number(event.spacing),
					slots: number(event.slots, 1) || 1
				};
				this.refreshCandidates();
			}
			return;
		}
		if (event.type === 'network' || event.type === 'site') {
			this.addCandidate(event.channel, event.type === 'network' ? 'primary' : 'site');
			return;
		}
		if (event.type === 'control') {
			this.addCandidate(event.channel, 'sccb');
			this.addCandidate(event.channel2, 'sccb');
			return;
		}
		if (event.type === 'adjacent') {
			this.addCandidate(event.channel, 'adjacent');
		}
	}

	tick(now, stats = {}) {
		if (!this.running) return;
		const packets = number(stats.packets);
		if (packets > this.lastPackets) {
			this.lastPackets = packets;
			this.lastBlockAt = now;
			this.lostLogged = false;
			if (this.phase === 'search') this.searchGotPacket = true;
		}
		if (this.phase === 'search' && this.searchGotPacket && now - this.lastSearchAt >= 250) {
			this.lockCandidate(now);
		}
		if (this.phase === 'voice' && this.call) {
			const frames = number(stats.callFrames, number(stats.voiceFrames));
			if (frames > this.call.frames) {
				this.call.frames = frames;
				this.lastVoiceAt = now;
				this.callbacks.onCall(this.call);
			} else if (frames < this.call.frames && stats.callActive) {
				this.call.frames = frames;
				this.lastVoiceAt = now;
			}
			if (stats.done) {
				this.returnToControl('call ended', now);
				return;
			}
			if (now - this.lastVoiceAt > this.settings.hangMs) {
				this.returnToControl('no voice', now);
				return;
			}
		}
		if (this.phase === 'monitor' && this.call) {
			const frames = number(stats.callFrames);
			if (frames > this.call.frames) {
				this.call.frames = frames;
				this.callbacks.onCall(this.call);
			}
			return;
		}
		if (this.mode !== 'trunked' || this.phase === 'voice') return;
		if (this.phase === 'search' && !this.settings.autoAcquire) {
			this.clearSearch();
			this.phase = 'control';
			this.lastBlockAt = now;
			this.emitStatus();
			this.callbacks.onNotice('Control channel search stopped.');
			return;
		}
		if (
			this.phase === 'control' &&
			this.settings.autoAcquire &&
			now - this.lastBlockAt > this.settings.controlLossMs
		) {
			this.startSearch(now);
			return;
		}
		if (this.phase === 'search' && now - this.lastSearchAt >= this.settings.candidateDwellMs) {
			this.advanceSearch(now);
		}
	}

	hold(tg, now) {
		this.heldTg = number(tg);
		if (this.phase === 'voice' && this.call && this.call.tg !== this.heldTg) {
			this.returnToControl('hold changed', now);
		}
		this.log(`holding ${this.heldTg ? `group ${this.heldTg}` : 'all talkgroups'}`);
	}

	release() {
		this.heldTg = null;
		this.log('hold released');
	}

	skip(now) {
		if (this.phase !== 'voice' || !this.call) return;
		this.skips.set(String(this.call.tg), now + SKIP_MS);
		this.log(`skipping ${this.labelFor(this.call)} for 5 minutes`, 'warn');
		this.returnToControl('skipped', now);
	}

	labelFor(call) {
		if (!call) return 'none';
		const entry = this.talkgroup(call.tg);
		const base = call.unit ? `unit ${call.tg}` : `group ${call.tg}`;
		return entry?.label ? `${entry.label} (${base})` : base;
	}

	filterReason(tg, unit, now) {
		const skipUntil = this.skips.get(String(tg));
		if (skipUntil && now < skipUntil) return 'is skipped';
		if (skipUntil) this.skips.delete(String(tg));
		if (this.heldTg !== null) return tg === this.heldTg ? null : 'is outside hold';
		const entry = this.talkgroup(tg);
		if (entry?.policy === 'block') return 'is blocked';
		if (unit) return this.settings.followUnitCalls ? null : 'unit calls are off';
		if (this.settings.filterMode === 'allow') {
			return entry?.policy === 'allow' ? null : 'is not in the allowlist';
		}
		return null;
	}

	talkgroup(tg) {
		const groups = this.settings.talkgroups ?? {};
		return groups[tg] ?? groups[String(tg)] ?? null;
	}

	startVoice(event, now) {
		const freq = number(event.freq);
		const tg = number(event.group);
		this.clearSearch();
		this.phase = 'voice';
		this.voiceHz = freq;
		this.lostLogged = false;
		this.call = {
			tg,
			src: number(event.source),
			unit: Boolean(event.unit),
			dst: tg,
			emergency: Boolean(event.emergency),
			freq,
			startedAt: now,
			frames: 0,
			encrypted: false
		};
		this.lastVoiceAt = now;
		this.callbacks.onWorkerMode(1);
		this.callbacks.onTune(freq);
		this.callbacks.onResetAudio();
		this.emitStatus();
		this.callbacks.onNotice(
			`Following ${this.labelFor(this.call)} on ${formatMHz(freq)}. Returning to control when the call ends.`
		);
		this.callbacks.onCall(this.call);
		this.log(`tune voice ${formatMHz(freq)} ${this.labelFor(this.call)}`, 'ok');
	}

	returnToControl(reason, now) {
		if (!this.running) return;
		const previous = this.call;
		this.clearSearch();
		this.phase = 'control';
		this.voiceHz = 0;
		this.call = null;
		this.lastBlockAt = now;
		this.lastPackets = Math.max(0, this.lastPackets);
		this.callbacks.onWorkerMode(0);
		this.callbacks.onTune(this.controlHz);
		this.callbacks.onResetAudio();
		this.emitStatus();
		this.callbacks.onNotice('Returned to control channel. Voice follows the next clear grant.');
		this.callbacks.onCall(null);
		this.log(`return to control: ${reason}${previous ? ` (${this.labelFor(previous)})` : ''}`);
	}

	emitStatus() {
		const status =
			this.phase === 'voice'
				? 'voice'
				: this.phase === 'search'
					? 'searching'
					: this.phase === 'monitor'
						? 'monitoring'
						: 'running';
		this.callbacks.onStatus(status);
	}

	addCandidate(channel, source) {
		const ch = number(channel);
		if (!ch) return;
		const hz = resolveChannel(ch, this.idens);
		const existing = this.candidates.find((item) => item.ch === ch && item.source === source);
		if (existing) {
			existing.hz = hz || existing.hz;
			return;
		}
		this.candidates.push({ ch, source, hz });
		if (this.candidates.length > 32) this.candidates.shift();
	}

	refreshCandidates() {
		for (const candidate of this.candidates) {
			const hz = resolveChannel(candidate.ch, this.idens);
			if (hz) candidate.hz = hz;
		}
	}

	buildSearchQueue() {
		const seen = new Set();
		const queue = [];
		for (const candidate of this.candidates) {
			if (!candidate.hz) continue;
			if (candidate.source === 'adjacent' && !this.settings.includeAdjacent) continue;
			if (candidate.hz === this.controlHz || seen.has(candidate.hz)) continue;
			seen.add(candidate.hz);
			queue.push(candidate);
		}
		if (this.controlHz && !seen.has(this.controlHz))
			queue.push({ ch: 0, source: 'control', hz: this.controlHz });
		return queue;
	}

	startSearch(now) {
		const queue = this.buildSearchQueue();
		if (!queue.length) {
			if (!this.lostLogged) {
				this.lostLogged = true;
				this.callbacks.onNotice(
					'Control channel lost. No alternate control channels are known yet.'
				);
				this.log('control lost; no alternate control channels learned', 'warn');
			}
			this.lastBlockAt = now;
			return;
		}
		this.phase = 'search';
		this.searchQueue = queue;
		this.searchIndex = 0;
		this.lastBlockAt = now;
		this.lastSearchAt = now;
		this.log(
			`control lost; searching ${queue.length} alternate channel${queue.length === 1 ? '' : 's'}`,
			'warn'
		);
		this.tuneCandidate(now);
	}

	tuneCandidate(now) {
		const candidate = this.searchQueue[this.searchIndex];
		if (!candidate) {
			this.clearSearch();
			return;
		}
		this.searchCandidate = candidate;
		this.searchBaseline = this.lastPackets;
		this.searchGotPacket = false;
		this.lastSearchAt = now;
		this.callbacks.onWorkerMode(0);
		this.callbacks.onTune(candidate.hz);
		this.callbacks.onResetAudio();
		this.emitStatus();
		this.callbacks.onNotice(`Searching control channel on ${formatMHz(candidate.hz)}.`);
		this.log(`search control ${formatMHz(candidate.hz)} (${candidate.source})`);
	}

	advanceSearch(now) {
		if (!this.searchQueue.length) {
			this.clearSearch();
			return;
		}
		this.searchIndex += 1;
		if (this.searchIndex >= this.searchQueue.length) {
			this.searchIndex = 0;
			this.log('search cycle finished; retrying known control channels', 'warn');
		}
		this.tuneCandidate(now);
	}

	lockCandidate(now) {
		const candidate = this.searchCandidate;
		if (!candidate) {
			this.clearSearch();
			return;
		}
		this.controlHz = candidate.hz;
		this.phase = 'control';
		this.lastBlockAt = now;
		this.lastSearchAt = 0;
		this.searchQueue = [];
		this.searchIndex = 0;
		this.searchCandidate = null;
		this.emitStatus();
		this.callbacks.onNotice(`Control channel locked on ${formatMHz(this.controlHz)}.`);
		this.log(`control locked ${formatMHz(this.controlHz)} (${candidate.source})`, 'ok');
	}

	clearSearch() {
		this.searchQueue = [];
		this.searchIndex = 0;
		this.searchCandidate = null;
		this.searchGotPacket = false;
		this.lastSearchAt = 0;
	}

	log(text, tone = 'normal') {
		this.callbacks.onLog(text, tone);
	}
}

export function formatMHz(hz) {
	return hz ? `${(hz / 1e6).toFixed(5)} MHz` : '—';
}
