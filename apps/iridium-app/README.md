# Spectrum Iridium

Spectrum Iridium is a local IQ analyzer for Iridium L-band recordings.

## Current implementation

- WAV 8-bit stereo IQ input; 10 MS/s reference recordings supported.
- Local file slicing; recordings are never uploaded.
- Spectrum and waterfall.
- Clean-room Iridium burst detection, downmix, demodulation, and parsing are in
  progress. The current build is the local IQ/spectrum foundation.
- Voice decoding is deferred.

## Licensing

This app is a clean-room implementation. No IridiumScope or iridium-sniffer
source is used. The voice codec is deferred to a separately reviewed AGPL
component.

## Build

```sh
bash apps/iridium-core/build_web.sh
```
