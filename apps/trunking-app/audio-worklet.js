class TrunkingAudioProcessor extends AudioWorkletProcessor {
	constructor() {
		super();
		this.ring = new Float32Array(32768);
		this.read = 0;
		this.write = 0;
		this.primed = false;
		this.volume = 0.8;
		this.gain = 4;
		this.port.onmessage = (event) => {
			const data = event.data;
			if (data?.type === 'gain') {
				this.volume = Number(data.volume) || 0;
				this.gain = Number(data.gain) || 1;
				return;
			}
			if (data?.type === 'reset') {
				this.read = 0;
				this.write = 0;
				this.primed = false;
				return;
			}
			if (data?.type !== 'pcm' || !data.samples) return;
			const samples = data.samples;
			for (let i = 0; i < samples.length; i += 1) {
				const next = this.write + 1;
				if (next - this.read > this.ring.length) this.read += 1;
				this.ring[this.write & (this.ring.length - 1)] = Math.tanh(
					(samples[i] / 32768) * this.volume * this.gain
				);
				this.write = next;
			}
			if (this.write - this.read >= 1600) this.primed = true;
		};
	}

	process(_inputs, outputs) {
		const output = outputs[0][0];
		if (!output) return true;
		for (let i = 0; i < output.length; i += 1) {
			if (this.primed && this.read < this.write) {
				output[i] = this.ring[this.read & (this.ring.length - 1)];
				this.read += 1;
			} else {
				output[i] = 0;
			}
		}
		return true;
	}
}

registerProcessor('trunking-audio', TrunkingAudioProcessor);
