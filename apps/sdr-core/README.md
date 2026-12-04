# Spectrum SDR DSP core

Proprietary SpectrumDesktop DSP compiled to WebAssembly.

## Provenance

The DDC, FIR decimator, AM/NFM demodulator, and WFM demodulator are reused from
Sarah Rose's SignalScope source:

- `SignalScope/src/dsp/ddc.h`
- `SignalScope/src/dsp/am_nfm_demod.h`
- `SignalScope/src/dsp/wfm_demod.h`

The USB/LSB demodulator in `ssb_demod.h` is new SpectrumDesktop code: a complex
sideband filter with a 300 Hz lower audio edge, slow AGC, and DC block.

The IQBus channelizer tap uses the existing `ddc.h` and exports an interleaved
`ci16le` VFO slice through the browser API. It is new SpectrumDesktop code.

The FFT, waterfall spectrum calculation, RTL sample conversion, squelch,
volume control, and browser API are new SpectrumDesktop code. Squelch gates the
smoothed pre-demod channel power with hysteresis rather than AGC-normalized
audio RMS. No GPL-derived
source or `nrsc5`, `libacars`, `acarsdec`, BrowSDR, or other copyleft code is
included.

The DSP is closed-source for SpectrumDesktop, but client-delivered WASM is
technically inspectable. Paid access must be enforced server-side.

## Build

```sh
bash apps/sdr-core/build_web.sh
```

The build writes `sdr_core.mjs` and `sdr_core.wasm` into `apps/sdr-app/`.
