# ISM

433.92 MHz ISM receiver for SpectrumDesktop. It receives RTL-SDR IQ
through the shell DeviceBroker and decodes OOK/ASK pulse trains locally.

## First release scope

- RTL-SDR input at 1.024 MS/s, 433.92 MHz default; bias tee defaults on for an inline LNA.
- Adaptive envelope slicing and pulse-width capture.
- EV1527 remote decoding (20-bit address + 4-bit button).
- AlectoV1 weather-sensor decoding from the provided Alecto sample (id, 0.1 °C temperature, humidity, raw flags).
- Generic last-pulse inspection for undecoded OOK frames.
- Message deduplication and repeat counting.
- Receive-only; transmit is not supported.

This app is a new implementation. No rtl_433 source was copied; public protocol
facts and the rtl_433 project were used only as behavioral references. See
`docs/ism.md` and `docs/licensing.md`.

## Test

```sh
pnpm test:e2e apps/web/e2e/ism.spec.ts
```
