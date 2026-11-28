# MeshCore Web Core

WebAssembly wrapper for the decoder core from
[`MeshCoreSniffer`](https://github.com/SarahRoseLives/MeshCoreSniffer), pinned
at commit `99a0590`.

Only the MIT PHY/FEC, MeshCore packet parser, crypto, and Ed25519 verifier are
vendored. The native RTL-SDR wrapper, GUI, ImGui, GLFW, SQLite, tiles, and WAV
I/O are excluded. RTL IQ comes from the SpectrumDesktop shell DeviceBroker.

API:

- `mc_init(sf, bw, fs, thresholdDb)`
- `mc_reset()`
- `mc_feed(uint8 interleaved IQ, bytes)`
- `mc_clear_keys()`
- `mc_add_key(label, key, len)` for 16/32-byte private channel keys
- `mc_poll_event()` returns one JSON packet event or null
- `mc_stats()` returns decoder state JSON
- `mc_error()` returns the last initialization error

Build:

```sh
bash apps/meshcore-core/build_web.sh
```

Outputs `apps/meshcore-app/meshcore_core.mjs` and `.wasm`. Run `node apps/meshcore-core/check_web.mjs` after building to check module loading, the public channel hash, and silence handling.

License: MIT. See `LICENSE`, `NOTICE.md`, and `src/ed25519/license.txt`.
