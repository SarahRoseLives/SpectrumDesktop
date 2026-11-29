# ISM

## Status

ISM (`ism`) is a dynamic `decode` catalog app for 433.92 MHz ISM-band OOK/ASK
receivers. The first version is a local/admin-only candidate (`0.1.0`). It is
not a port of rtl_433.

## Clean-room boundary

- The implementation was written for SpectrumDesktop from public protocol
  facts, datasheets, receiver behavior, and the rtl_433 project's documented
  device coverage. No rtl_433 source was copied, translated, or linked.
- The app does not include rtl_433 libraries, protocol tables, comments, or
  source-derived tests.
- `decoder.js`, `ism-worker.js`, and the UI are SpectrumDesktop original code.
- Provenance is recorded in `docs/licensing.md`.

## Receive path

```text
RTL-SDR u8 IQ 1.024 MS/s (433.92 MHz default; bias tee on for an inline LNA)
  -> DeviceBroker MessagePort
  -> magnitude envelope (|I-128| + |Q-128|)
  -> adaptive noise/peak slicer with hysteresis
  -> pulse-width capture in microseconds
  -> EV1527 frame decoder / generic OOK edge log
  -> deduplicated message list + pulse scope
```

The RTL-SDR is owned by the shell DeviceBroker. The app never opens WebUSB
directly. The receiver is receive-only; ISM has no transmit capability.

## EV1527

EV1527/PT2262-style remotes use a sync pulse followed by 24 pulse-width bits:

- 0: short high + long low (nominally 1T / 3T)
- 1: long high + short low (nominally 3T / 1T)
- 24 bits: 20-bit address + 4-bit button

This is a public remote-control encoding fact. The decoder does not assume a
specific vendor code table or CRC.

## Current limits

- OOK/ASK only. EV1527 remotes and the supplied AlectoV1 layout are
  implemented. FSK/OOK auto-detection, Manchester, other Acurite, Oregon
  Scientific, LaCrosse, Nexus, Fine Offset, TPMS, and wireless M-Bus remain
  unimplemented.
- The slicer is adaptive but not calibrated against every receiver gain/DC
  offset profile. A real 433 MHz remote/weather sensor test is still required.
- AlectoV1 support was inferred from the supplied `Alecto_wx.mp3` sample:
  sync low, 36 pulse-width bits, then 8-bit id, signed 12-bit temperature
  (0.1 °C), 10-bit humidity, and 6 raw flag/check bits. Other Alecto variants
  may differ and need separate samples.
- No recording, export, SQLite history, or cloud upload.
- The app remains admin-only until it has real-device coverage and a reviewed
  protocol test corpus.

## Test

```sh
pnpm test:e2e apps/web/e2e/ism.spec.ts
```

The automated decoder test uses a synthetic EV1527 pulse train. A hardware
receiver test requires an RTL-SDR and a known 433.92 MHz OOK transmitter.
