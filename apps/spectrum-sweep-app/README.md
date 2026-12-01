# Spectrum Sweep

Wideband spectrum and waterfall for SpectrumDesktop. The app hops the receiver
across overlapping segments, computes an FFT for each segment in a worker, and
stitches the usable portions into one wideband view.

## Current release

- Airspy, RTL-SDR, and HackRF sources are hardware-validated.
- Airspy requests 10 MS/s on R2 and falls back to 6 MS/s on Mini; RTL uses
  2.4 MS/s; HackRF uses 8 MS/s.
- User-selected start/stop range, dwell time, and FFT size.
- Source-specific gain and bias/DC controls.
- Wideband spectrum plus a waterfall that updates after each completed pass.
- Local settings only; no IQ recording, demodulation, cloud history, or
  automatic detection.

## Test

```sh
pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts
FORGE_SWEEP_AIRSPY_HW=1 pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts --grep stitches --headed
FORGE_SWEEP_RTL_HW=1 pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts --grep "RTL-SDR sweep" --headed
FORGE_SWEEP_HACKRF_HW=1 pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts --grep "HackRF" --headed
```
