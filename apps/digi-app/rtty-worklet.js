class RttyCaptureProcessor extends AudioWorkletProcessor {
	constructor(options) {
		super();
		const settings = options.processorOptions || {};
		this.targetRate = Number(settings.targetRate) || 8000;
		this.ratio = sampleRate / this.targetRate;
		this.acc = 0;
		this.count = 0;
		this.out = [];
		this.outSize = 512;
	}

	process(inputs) {
		const input = inputs[0]?.[0];
		if (!input) return true;
		for (let index = 0; index < input.length; index += 1) {
			this.acc += input[index];
			this.count += 1;
			if (this.count >= this.ratio) {
				this.out.push(this.acc / this.count);
				this.acc = 0;
				this.count = 0;
				if (this.out.length >= this.outSize) {
					const samples = new Float32Array(this.out);
					this.out = [];
					this.port.postMessage({ type: "samples", samples: samples.buffer }, [samples.buffer]);
				}
			}
		}
		return true;
	}
}

registerProcessor("rtty-capture", RttyCaptureProcessor);
