# Spectrum TV

Spectrum TV is a transmit-capable SpectrumDesktop catalog app. It generates
baseband television signals and streams signed 8-bit IQ to a HackRF One through
the shell DeviceBroker (`sdr.hackrf.tx`). The app never opens WebUSB directly.

## DVB-S (default)

- 1250.000 MHz carrier, VGA gain 30 dB, RF amp enabled, 2 MS/s IQ.
- QPSK, 1 Msps, FEC 1/2, roll-off 0.35, 1.75 MHz HackRF baseband filter.
- HackDVBS-compatible scramble, RS(204,188), convolutional interleave,
  rate-1/2 convolutional encoding, QPSK mapping, and RRC filtering.
- **Live transport is the default:** the preview canvas — color bars or camera —
  is encoded with WebCodecs H.264 at up to 640x480/25 fps and muxed into
  MPEG-TS with PAT/PMT, PES timestamps, and PCR. Live mode carries video only.
- **MPEG-2 test transport fallback:** a bundled 30-second loop with SMPTE bars,
  700 kbps MPEG-2 video, 128 kbps MP2 1 kHz audio, and a 920 kbps CBR mux.
- Use the live mode when the receiver supports H.264 in MPEG-TS; use the MPEG-2
  test transport for audio or older MPEG-2-only receivers.

A HackRF with an external clock oscillator is required for stable DVB-S
reception. Set the receiver to 1250.000 MHz, 1 Msps, QPSK, FEC 1/2.

## NTSC-M

- 525 lines, 29.97 fps, 16 MS/s WASM baseband, and a 0.75/4.2 MHz
  vestigial-sideband filter.
- 4.5 MHz FM audio subcarrier with a 1 kHz tone.
- 75% color-bar test pattern with clock and call sign.
- Optional camera input; frames stay in the browser.
- Cable channel 58 preset: video 427.250 MHz, audio 431.750 MHz.
- VGA gain 0-47 dB, RF amp off by default.

## Shared controls

Explicit arm checkbox, start/stop, live byte/block/duration statistics, and a
hard stop. The shell owns the exclusive HackRF TX lease.

## Safety and provenance

Transmitting RF is the operator's responsibility. Use a licensed amateur
allocation or shielded/dummy-load test setup, an appropriate band-pass filter,
and legal power. HackRF is not a certified television transmitter.

The NTSC core, live H.264/MPEG-TS muxer, and browser UI are SpectrumDesktop code. The DVB-S encoder and
tables are adapted with permission from Sarah Rose's HackDVBS transmitter.
The bundled transport was generated locally with FFmpeg from synthetic SMPTE
bars and a sine tone; it is not copied from another project. See
`docs/licensing.md` before promotion.
