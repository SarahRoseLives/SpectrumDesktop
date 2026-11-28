# DeDECTive Web Core

This is the MIT web wrapper used by the SpectrumDesktop **DECT** app (catalog id
`dedective`). The decoder source is Sarah's upstream DeDECTive project.

It compiles the narrowband DECT decoder from
[DeDECTive](https://github.com/SarahRoseLives/DeDECTive) at commit
`cac9b77` into WebAssembly and exposes a small C API to the shell:

- `nb_reset()`
- `nb_feed(int8 interleaved IQ, bytes)`
- `nb_stats()` returns packet/part/voice counters as JSON
- `nb_pcm_ptr()` / `nb_pcm_count()` expose decoded 8 kHz PCM

## Build

Requires Docker and the DeDECTive source checkout at `$DEDECTIVE_SRC`.

```sh
DEDECTIVE_SRC=/path/to/DeDECTive bash apps/dect-core/build_web.sh
```

The generated `dect_core.mjs` and `dect_core.wasm` are copied to
`apps/dect-app/` for publishing.

## License

MIT. The DECT implementation is original clean-room work; gr-dect2 is a
protocol reference only. See `THIRD_PARTY_NOTICES.md` and the DeDECTive
repository for source and build instructions.
