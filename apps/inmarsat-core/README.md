# Inmarsat Core

WASM decoder core for the Inmarsat catalog app.

It vendors InmarScope's GPLv3 DDC/JAERO/AeroL path, the MIT JAERO DSP and
BSD-3-Clause libcorrect code, and the ISC-style mbelib AMBE decoder. It accepts
8-bit or 16-bit stereo IQ, decodes one 8400 baud Aero carrier, and exposes
8 kHz mono PCM to the app worker.

Build from the repository root:

```sh
bash apps/inmarsat-core/build_web.sh
```

The build copies `inmarsat_core.mjs` and `.wasm` into `apps/inmarsat-app/`.
