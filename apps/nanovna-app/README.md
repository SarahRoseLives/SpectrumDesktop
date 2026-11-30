# Spectrum VNA

Browser antenna analyzer for NanoVNA-H and NanoVNA-H4 over the shell Web Serial
bridge. The app receives raw serial bytes from the shell DeviceBroker and never
opens a browser serial port directly.

## First release scope

- NanoVNA-H serial text command protocol at 115200 8N1.
- Model, firmware, point-count, and frequency-limit detection.
- S11 sweeps with SWR, return loss, impedance, phase, resonance, and 2:1
  bandwidth.
- Guided Open/Short/Load calibration in the app. The device's stored calibration
  is disabled while connected so the app can show and teach the calibration path.
- SWR and Smith chart views with a hover marker.
- Touchstone `.s1p` export through the shell file-save bridge.
- No S21, TDR, firmware flashing, or remote SDR streaming in this release.

## Protocol provenance

The NanoVNA firmware and existing host applications were used as behavioral
references only. The command transport, scanning, calibration math, charts, and
Touchstone writer in this bundle are original implementations. No firmware or
GPL host-client source is included.

## Test

```sh
pnpm test:e2e apps/web/e2e/nanovna.spec.ts
FORGE_NANOVNA_HW=1 pnpm test:e2e apps/web/e2e/nanovna-hw.spec.ts --headed
```
