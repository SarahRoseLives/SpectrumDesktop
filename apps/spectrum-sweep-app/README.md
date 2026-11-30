# Spectrum Sweep

Wideband spectrum and waterfall for SpectrumDesktop. The app hops the receiver
across overlapping segments, computes an FFT for each segment in a worker, and
stitches the usable portions into one wideband view.

## First release

- Airspy first at 6 MS/s; RTL-SDR and HackRF source options.
- 0.1-6 GHz device tuning limits are enforced by the shell driver.
- User-selected start/stop range, dwell time, and FFT size.
- Wideband spectrum plus a waterfall that updates after each completed pass.
- Local settings only; no IQ recording, demodulation, or cloud history.

## Test

```sh
pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts
FORGE_SWEEP_AIRSPY_HW=1 pnpm test:e2e apps/web/e2e/spectrum-sweep-hw.spec.ts --headed
```
