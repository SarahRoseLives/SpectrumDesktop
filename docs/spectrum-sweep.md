# Spectrum Sweep

Spectrum Sweep shows a wider spectrum than a single receiver bandwidth by
hopping the local SDR across overlapping segments and stitching their FFTs into
one spectrum and waterfall. It is a dynamic `receive` catalog app using the
shell DeviceBroker.

## First release

- Airspy is the first validated source. The app requests 10 MS/s, giving an Airspy R2 an 8 MHz usable segment and an Airspy Mini its supported 6 MS/s.
- Airspy, RTL-SDR, and HackRF are hardware-validated.
- User-selected start/stop range, dwell time (80/160/300 ms, default 80), FFT size, gain controls, and bias tee/DC power.
- Each segment uses the center 80% of the receiver bandwidth; the usable
  portions overlap enough to avoid gaps.
- A Web Worker computes the FFT and returns averaged power bins.
- The app stitches bins into a 2,048-bin wideband spectrum and rolling
  waterfall. The previous completed pass stays visible while the next pass is
  collected; the waterfall updates once per completed pass. Segment tuning is
  acknowledged by the shell before collection begins.
- Local settings only: source, range, dwell, and FFT size.
- No demodulation, audio, IQ recording, cloud history, or automatic signal
  detection yet.

## Data flow

```text
Spectrum Sweep app
  forge:sdr:start (Airspy/RTL/HackRF)
  forge:sdr:tune (segment center)
  forge:sdr:stop
        ↓
Shell DeviceBroker
        ↓
Local SDR IQ
        ↓
sweep-worker.js
  format conversion, window, FFT, averaging
        ↓
Wideband spectrum + waterfall
```

For each segment:

1. Tune to the segment center.
2. Wait for the receiver to settle.
3. Collect IQ for the configured dwell.
4. FFT the central usable portion in the worker.
5. Map bins to absolute frequency and stitch into the wideband view.
6. Start the next segment.

Airspy tuning is performed through the existing Airspy driver while streaming,
with a settle interval before collection. Old in-flight blocks are ignored
until the collection phase begins.

## Browser and device notes

- Airspy requests 10 MS/s (R2) and falls back to the nearest advertised rate on a Mini (6 MS/s), sending normalized complex `u8` after the shell real-ADC conversion. RTL uses 2.4 MS/s and HackRF uses 8 MS/s.
- RTL sends `u8`; HackRF sends `i8`.
- The shell owns the device picker, lease, and tuning path.
- The app never opens WebUSB directly.
- Airspy, RTL-SDR, and HackRF are validated on attached hardware. HackRF is covered by an opt-in hardware test.

## Tests

```sh
pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts
FORGE_SWEEP_AIRSPY_HW=1 pnpm test:e2e apps/web/e2e/spectrum-sweep.spec.ts --grep stitches --headed
```

The first test verifies the catalog app loads with Airspy selected. The
hardware test runs a 100-110 MHz sweep, waits for a completed waterfall row,
and stops the receiver.

## Licensing

The sweep scheduler, FFT, stitching, and waterfall renderer are original
SpectrumDesktop code. Device access remains in the existing Airspy/RTL/HackRF
DeviceBroker drivers. No external decoder or DSP source is copied into this app.
