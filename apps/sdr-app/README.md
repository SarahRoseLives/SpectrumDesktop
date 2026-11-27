# Spectrum SDR dynamic app

Proprietary SDR client for SpectrumDesktop's dynamic app catalog.

- RTL-SDR through the shell DeviceBroker (`sdr.rtl`)
- RTL IQ is streamed over a MessagePort; the app never opens WebUSB directly.
- DSP is compiled to WASM in `apps/sdr-core`.
- AM/NFM/WFM receiver with a draggable software VFO on the spectrum and drag-to-pan center tuning on the waterfall, spectrum, waterfall, squelch, and AudioWorklet output.
- FFT height and dB zoom are mouse-adjustable; the waterfall uses incremental scrolling.
- DEV releases are admin-only; promote through Admin → App Catalog when tested.

The visible app and WASM are client-delivered and technically inspectable even
though the source is private. Paid access must eventually be gated server-side.

Build the DSP and app:

```sh
bash apps/sdr-core/build_web.sh
go run ./services/api/cmd/forge-app publish apps/sdr-app --visibility admin --rollout 0
```

No IQ recording in this first release.
