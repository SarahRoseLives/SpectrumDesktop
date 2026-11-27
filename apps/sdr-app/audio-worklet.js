class SdrAudioProcessor extends AudioWorkletProcessor {
	constructor() {
		super();
		this.ring = new Float32Array(96000);
		this.read = 0;
		this.write = 0;
		this.primed = false;
		this.port.onmessage = (event) => {
			if (event.data?.type !== 'pcm') return;
			const samples = event.data.samples;
			for (let i = 0; i < samples.length; i += 1) {
				if (this.write - this.read >= this.ring.length) this.read += 1;
				this.ring[this.write % this.ring.length] = samples[i];
				this.write += 1;
			}
			if (this.write - this.read >= 2400) this.primed = true;
		};
	}

	process(_inputs, outputs) {
		const output = outputs[0][0];
		if (!output) return true;
		for (let i = 0; i < output.length; i += 1) {
			if (this.primed && this.read < this.write) {
				output[i] = this.ring[this.read % this.ring.length];
				this.read += 1;
			} else {
				output[i] = 0;
			}
		}
		return true;
	}
}

registerProcessor('sdr-audio', SdrAudioProcessor);
