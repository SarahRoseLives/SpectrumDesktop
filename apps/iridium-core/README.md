# Spectrum Iridium core

Clean-room file-analysis core for Spectrum Iridium. The current WASM build reads
local 8-bit stereo IQ, computes a windowed FFT spectrum, maintains a simple
burst candidate detector, and exposes processing counters.

Iridium burst demodulation, FEC, message parsing, and voice are not in this build
yet. IridiScope and iridium-sniffer are behavioral references only; no GPL
implementation source is copied into this core. Voice will use a separately
reviewed AGPL module only after the rest of the decoder is working.

Build:

```sh
bash apps/iridium-core/build_web.sh
```
