# Spectrum Digi

RTTY audio modem for SpectrumDesktop. The app receives microphone or line audio
through an AudioWorklet, demodulates audio FSK, and decodes ITA2/Baudot text.
Transmit audio is synthesized locally in the browser and can be looped back
through the Web Audio graph for an end-to-end TX/RX test.

## First-release scope

- RTTY 45.45, 50, 75, and 100 baud.
- 85, 170, 450, and 850 Hz shift.
- Configurable audio center frequency and reverse mark/space polarity.
- Waterfall tuning: click the display to set the center.
- ITA2 letters/figures shifts, CR/LF, and common figures.
- Microphone/line input or internal audio loopback.
- Built-in audio loopback self-test: synth -> Web Audio -> AudioWorklet -> RTTY
  demodulator -> Baudot text.
- Serial PTT through the shell DeviceBroker using RTS or DTR, with active-low,
  lead, and tail settings.
- Local-only settings and no audio upload.

## Audio and serial permissions

The app declares `audio` and `serial`. The shell only adds iframe microphone
permission for apps with `audio`; the browser still prompts for input. Serial
access is brokered by the shell; the app never receives a `SerialPort` object.
PTT uses the shell's `forge:serial:signals` bridge to toggle only RTS or DTR.

## Test

```sh
node apps/digi-app/check_rtty.mjs
pnpm test:e2e apps/web/e2e/digi.spec.ts
```

The Sigidwiki 170 Hz / 45.45 Bd sample was used locally as a validation fixture
with center 1000 Hz, shift 170 Hz, reverse mark/space enabled. No sample audio
is included in the bundle.
