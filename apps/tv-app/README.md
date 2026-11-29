# Spectrum TV

First transmit-capable SpectrumDesktop catalog app. Spectrum TV generates a
baseband NTSC-M analog television signal and streams 8-bit IQ to a HackRF One
through the shell DeviceBroker (`sdr.hackrf.tx`).

## Current scope

- NTSC-M, 525 lines, 29.97 fps, 16 MS/s complex baseband (HackTV's default HackRF rate), with a vestigial-sideband low-pass filter.
- 4.5 MHz FM audio subcarrier with a 1 kHz test tone.
- 75% color-bar test pattern with a live clock and configurable call sign.
- Optional camera input; the shell grants camera permission policy only because the manifest declares `camera`, and the stream stays local.
- Cable channel 58 preset: video carrier 427.250 MHz, audio 431.750 MHz.
- HackRF TX VGA gain, RF amp toggle, transmit confirmation, and immediate stop.
- DVB-S is a future mode; it is not implemented.

## Safety and licensing

Transmitting RF is the operator's responsibility. Use a licensed amateur
allocation or shielded/dummy-load test setup, an appropriate band-pass filter,
and legal power. The HackRF is not a certified television transmitter. The app
is admin-only by default and must not be promoted without an RF safety review.

The NTSC encoder and UI are SpectrumDesktop code. No GPL transmitter source is
included. See `docs/sdr.md`, `docs/security.md`, and `docs/licensing.md`.
