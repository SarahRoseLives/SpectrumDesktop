export class DigiAudioEngine {
	constructor({ onSamples, onError } = {}) {
		this.onSamples = onSamples || (() => {});
		this.onError = onError || (() => {});
		this.context = null;
		this.monitor = null;
		this.captureSource = null;
		this.captureNode = null;
		this.captureSink = null;
		this.captureStream = null;
		this.loopback = null;
		this.moduleLoaded = false;
		this.volume = 0.45;
	}

	get sampleRate() {
		return this.context?.sampleRate || 48000;
	}

	async ensureContext() {
		if (!this.context) {
			this.context = new AudioContext({ latencyHint: "interactive" });
			this.monitor = this.context.createGain();
			this.monitor.gain.value = this.volume;
			this.monitor.connect(this.context.destination);
		}
		if (!this.moduleLoaded) {
			if (!this.context.audioWorklet) throw new Error("AudioWorklet is not available");
			await this.context.audioWorklet.addModule(new URL("./rtty-worklet.js", import.meta.url));
			this.moduleLoaded = true;
		}
		if (this.context.state === "suspended") await this.context.resume();
		return this.context;
	}

	async startMicrophone() {
		if (!navigator.mediaDevices?.getUserMedia) throw new Error("Audio input is not available");
		await this.ensureContext();
		await this.stopCapture();
		const stream = await navigator.mediaDevices.getUserMedia({
			audio: {
				channelCount: 1,
				echoCancellation: false,
				noiseSuppression: false,
				autoGainControl: false
			}
		});
		try {
			await this.attachStream(stream, true);
		} catch (error) {
			for (const track of stream.getTracks()) track.stop();
			throw error;
		}
	}

	async startLoopback() {
		await this.ensureContext();
		await this.stopCapture();
		this.loopback = this.context.createMediaStreamDestination();
		await this.attachStream(this.loopback.stream, false);
	}

	async attachStream(stream, owned) {
		await this.ensureContext();
		this.captureSource = this.context.createMediaStreamSource(stream);
		this.captureNode = new AudioWorkletNode(this.context, "rtty-capture", {
			numberOfInputs: 1,
			numberOfOutputs: 1,
			outputChannelCount: [1],
			processorOptions: { targetRate: 8000 }
		});
		this.captureSink = this.context.createGain();
		this.captureSink.gain.value = 0;
		this.captureNode.port.onmessage = (event) => {
			if (event.data?.type === "samples" && event.data.samples instanceof ArrayBuffer) {
				this.onSamples(new Float32Array(event.data.samples));
			}
		};
		this.captureNode.onprocessorerror = () => {
			this.onError("RTTY audio processor stopped");
		};
		this.captureSource.connect(this.captureNode);
		this.captureNode.connect(this.captureSink);
		this.captureSink.connect(this.context.destination);
		this.captureStream = { stream, owned };
	}

	async transmit(samples, { loopback = false, monitor = true } = {}) {
		const context = await this.ensureContext();
		const source = context.createBufferSource();
		const buffer = context.createBuffer(1, samples.length, context.sampleRate);
		buffer.copyToChannel(samples, 0);
		source.buffer = buffer;
		const output = context.createGain();
		output.gain.value = monitor ? this.volume : 0;
		source.connect(output);
		output.connect(context.destination);
		if (loopback && this.loopback) source.connect(this.loopback);
		const ended = new Promise((resolve) => {
			source.onended = () => resolve();
		});
		source.start();
		await ended;
		source.disconnect();
		output.disconnect();
	}

	setVolume(value) {
		this.volume = Math.min(1, Math.max(0, Number(value) || 0));
		if (this.monitor) this.monitor.gain.value = this.volume;
	}

	async stopCapture() {
		const source = this.captureSource;
		const node = this.captureNode;
		const sink = this.captureSink;
		const capture = this.captureStream;
		this.captureSource = null;
		this.captureNode = null;
		this.captureSink = null;
		this.captureStream = null;
		this.loopback = null;
		if (node) {
			node.port.onmessage = null;
			node.onprocessorerror = null;
		}
		source?.disconnect();
		node?.disconnect();
		sink?.disconnect();
		if (capture?.owned) {
			for (const track of capture.stream.getTracks()) track.stop();
		}
	}

	async close() {
		await this.stopCapture();
		if (this.context) {
			await this.context.close().catch(() => undefined);
			this.context = null;
			this.monitor = null;
			this.moduleLoaded = false;
		}
	}
}
