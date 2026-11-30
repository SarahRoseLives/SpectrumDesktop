# Spectrum VNA

Spectrum VNA is a dynamic `diagnostics` catalog app for NanoVNA-H and
NanoVNA-H4 antenna measurements. It receives a raw serial lease from the shell
DeviceBroker, runs S11 sweeps, guides Open/Short/Load calibration, and exports
Touchstone files locally.

## First release scope

- NanoVNA-H/H4 serial text protocol at 115200 8N1.
- Board, firmware, point-count, and frequency-limit detection.
- S11 sweeps with SWR, return loss, impedance, phase, resonance, and 2:1
  bandwidth.
- Guided in-app Open/Short/Load calibration.
- SWR and Smith chart views with a hover marker.
- Local settings and calibration storage.
- Touchstone `.s1p` export through the shell file-save bridge.
- No S21, TDR, firmware flashing, cloud measurement library, or remote SDR.

The validated development device is a NanoVNA-H reporting firmware `1.2.50`,
101 sweep points, and a 50 kHz–900 MHz range. The app treats NanoVNA-H4 as the
same command family with a higher frequency limit. NanoVNA V2 requires a
separate protocol adapter and is not supported in this release.

## Architecture

```text
Spectrum VNA iframe
  ↕ MessagePort
DynamicApp.svelte serial lease
  ↕ DeviceBroker
Web Serial / USB CDC
  ↕
NanoVNA-H/H4
```

- The app never accesses `navigator.serial` directly.
- The shell opens the port after the app requests the `serial` capability.
- The serial lease is generic; KissConsole continues to use the same transport
  for TNC data.
- The app requires the `files` capability only for explicit Touchstone export.
- No measurement data is uploaded.

## Protocol and measurement

The host asks the device for `info`, turns off the device-stored calibration with
`cal off`, and uses `scan <start> <stop> <points> 3` for each sweep. The scan
response is parsed as:

```text
<frequency Hz> <S11 real> <S11 imaginary>
```

Continuous sweeps are serialized through one command queue. The app detects the
device's advertised point count and applies a model frequency limit.

## Calibration

The device's stored calibration is disabled while connected so the app can teach
and apply its own calibration path. The user keeps the same range and point count
and captures three raw standards at the antenna connector:

1. Open
2. Short
3. 50 Ω load

The app computes one-port OSL error terms per frequency point and applies them to
the raw S11 data. Calibration is stored locally, keyed by range and point count;
changing the range or points makes it visibly stale until recalibrated.

The first release uses ideal standard models. It is intended to make the
measurement path understandable and repeatable, not to replace a metrology-grade
calibration kit. Open/short parasitic models and a device-calibration mode are
follow-ups.

## Persistence and export

- Sweep settings and calibration are stored in app-origin local storage.
- Touchstone export uses the shell file-save bridge; the app never receives a
  filesystem handle.
- No general Files/VFS surface is introduced.
- Cloud measurement history and cross-device calibration sync are deferred.

## Security and limits

- The shell owns the serial port and the lease is released on app close.
- The app is receive-only; there is no RF transmit or firmware-flashing path.
- The serial device is chosen through the browser permission prompt.
- The app validates frequency ranges and point counts before sending commands.
- Raw serial command access is limited to the app's serial capability.

## Tests

```sh
pnpm test:e2e apps/web/e2e/nanovna.spec.ts
FORGE_NANOVNA_HW=1 pnpm test:e2e apps/web/e2e/nanovna-hw.spec.ts --headed
```

The mocked test covers connect, sweep, guided calibration, Touchstone export,
and the shell serial/file prompts. The hardware test covers a real NanoVNA-H
connect, detection, and live sweep; the headed browser must be able to select
the serial device.

## Licensing

The app and its math, protocol parser, charts, and Touchstone writer are original
SpectrumDesktop code. NanoVNA firmware and existing host clients were used as
behavioral references only; no firmware or GPL host-client source is included.
The NanoVNA firmware repositories do not carry a clear detected license file, and
the popular NanoVNA web client is GPL-2.0, so code must not be copied from them.
