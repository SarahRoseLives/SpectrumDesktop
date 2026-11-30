/**
 * Airspy real-ADC to complex-IQ converter.
 *
 * The Airspy USB stream carries real 12-bit ADC samples at twice the selected
 * IQ rate, centred on an Fs/4 IF. Pairing even/odd samples and applying the
 * alternating Fs/4 sign produces one complex IQ sample per two ADC samples.
 * This is the browser equivalent of the front end in libairspy.
 */
export class AirspyIqConverter {
	private pairIndex = 0;
	private tail: number[] = [];

	process(data: Uint8Array): Uint8Array {
		const input = this.tail.length ? Uint8Array.from([...this.tail, ...data]) : data;
		const pairs = Math.floor(input.length / 4);
		const output = new Uint8Array(pairs * 2);
		const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
		for (let n = 0; n < pairs; n += 1) {
			const offset = n * 4;
			const iRaw = view.getUint16(offset, true);
			const qRaw = view.getUint16(offset + 2, true);
			const sign = (this.pairIndex & 1) === 0 ? 1 : -1;
			const i = ((iRaw - 2048) / 2048) * sign;
			const q = ((qRaw - 2048) / 2048) * sign;
			output[n * 2] = Math.max(0, Math.min(255, Math.round(i * 127 + 128)));
			output[n * 2 + 1] = Math.max(0, Math.min(255, Math.round(q * 127 + 128)));
			this.pairIndex += 1;
		}
		this.tail = Array.from(input.subarray(pairs * 4));
		return output;
	}
}
