# InmarScope Aero 8400 WASM Benchmark

Date: 2026-12-05

Status: **one- and four-channel gates passed; eight-channel load is at the real-time limit; use one monitored voice channel for the first release**

## Question

Can a browser WASM build afford one Aero 8400 bps channel from a 2.4 MS/s wideband input?

## Fixture

- File: `~/Documents/Inmarsat IQ Files/longvoicecall_baseband_1543382094Hz_21-35-25_16-06-2026.wav`
- 2.048 MS/s, 8-bit stereo IQ, 164.72 seconds
- Known-good Aero 8400 voice at **-432.875 kHz** from the capture center
- The file is local test data and is not added to the repository.

## Harness

The throwaway harness lives outside the repository at `/tmp/opencode/inmarscope-bench`.

It compiles only the InmarScope decode path:

- `Ddc` front end: 2.048 MS/s -> 256 kS/s sub-band
- channel DDC: 256 kS/s -> 51.2 kS/s
- JAERO continuous OQPSK demodulator at 8400 baud
- JAERO AeroL parser and `libcorrect`
- Emscripten `-O3 -msimd128`, Node 26 WASM runner

It deliberately excludes ImGui, GLFW, native SDR libraries, SQLite, WebView2, audio output, recording, and the app UI.

## Result

| Path | Audio | Wall time | Real-time factor |
|---|---:|---:|---:|
| Native C++ | 164.72 s | 51.41 s | 0.312 |
| Node WASM | 164.72 s | 61.75 s | **0.375** |
| Chromium Worker | 30.00 s | 8.87 s | 0.296 |

WASM is about 1.20x slower than native and has roughly **2.7x real-time headroom** for one 8400 channel at 2.048 MS/s. The 2.4 MS/s performance-only run measured **0.345** real-time for one channel, but its resampled signal did not decode.

The full run produced **5,550 AMBE voice frames** and **382 decoded frames** in WASM, and the native `Decoder` reference produced 2,175 voice frames in the first 60 seconds. The signal was at **-432.875 kHz** from the capture center; earlier scans near 0 and +5 kHz were looking at the wrong spur.

### Multi-channel and 2.4 MS/s

All multi-channel runs share one front-end sub-band and use 30 seconds of the same capture.

| Load | Node WASM RTF | Chromium Worker RTF |
|---|---:|---:|
| 1 channel | 0.279 | 0.296 |
| 4 channels | 0.583 | 0.598 |
| 8 channels | 1.01 | 1.03 |

A 30-second 2.4 MS/s resample measured **0.345** for one channel and **0.576** for four channels in Node WASM. The FFmpeg resample did not preserve a decodable signal, so those two numbers are performance-only.

Eight channels are at or beyond real time on this machine. Four channels retain about 1.7x headroom; the first release should cap decoder load and monitor one voice channel.

## Caveats

- The capture is low amplitude but decodes at the correct offset.
- The 8-channel test uses synthetic extra decoder offsets around one real signal; it measures CPU load, not eight independent live channels.
- The 2.4 MS/s resample is not a decode test.
- The browser run is a single Chromium Worker, not a full desktop with a second app or heavy waterfall work.
- The actual browser app also needs spectrum and waterfall work, which was not included in this DSP-only measurement.

## Gate decision

One- and four-channel gate: **PASS**. Do not block InmarScope on 8400 performance.

First-release limit: one monitored voice channel, with a cap around four decoder instances until the browser app is measured with its spectrum and waterfall work.

Before committing to the full app, run these follow-ups:

1. Repeat the 2.4 MS/s decode test with a real 2.4 MS/s capture or a resampler that preserves the signal.
2. Measure the browser app with spectrum/waterfall work and a realistic decoder mix.
3. Keep the first release to one monitored voice channel and a low decoder cap.
