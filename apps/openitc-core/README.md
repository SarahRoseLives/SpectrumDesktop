# OpenITC Web Core

GPLv3 SpectrumDesktop WebAssembly build of the original OpenITC ITC
channelizer and PHY/FEC decoder.

## Included

- `dsp.cpp/.h`: RTL u8 conversion, NCO mixing, FIR decimation.
- `itc.cpp/.h`: pi/4-DQPSK demod, unique-word sync, K=7 Viterbi header FEC,
  RS(16,12), CRC-16/ARC, packet unwrap.
- `openitc_web.cpp`: browser C API and 27-channel scan scheduler.

Not included: librtlsdr, libusb, ZeroMQ, SQLite, GLFW, Dear ImGui, ImPlot, and
the native Windows GUI. RTL IQ arrives from the shell DeviceBroker and the
dashboard is `apps/openitc-app`.

The unique-word search uses a 64-bit sliding window and popcount instead of
comparing 64 bits at every position. The scan width defaults to 7 channels per
250 ms chunk so the browser build stays near real time; a full 27-channel sweep
takes four chunks.

## Build

```sh
bash apps/openitc-core/build_web.sh
```

Requires Docker and the `emscripten/emsdk` image. Output is copied to
`apps/openitc-app/openitc_core.mjs` and `.wasm`.

## License and provenance

Copyright (c) 2026 Sarah Rose.
SPDX-License-Identifier: GPL-3.0-only

SpectrumDesktop GPLv3 bundle, relicensed by the copyright owner from the
original GPL-2.0-or-later OpenITC project. Original source: https://github.com/SarahRoseLives/OpenITC
