# Spectrum Trunking core

P25 Phase 1 receive core for the Spectrum Trunking dynamic app.

The P25 physical-layer, FEC, trunking-signalling, and IMBE paths are adapted
from [RadioFoundry](https://github.com/RadioFoundry/RadioFoundry) at commit
`5168a55` under the MIT license. The IMBE dequantizer and tables are
ISC-licensed mbelib work; notices are in `LICENSE-RadioFoundry.txt`,
`LICENSE-ISC.txt`, and `NOTICE-RadioFoundry.txt`.

The app adds a browser IQ front end: RTL-SDR u8 IQ at 2.4 MS/s, CIC
decimation, FM discriminator, and the RadioFoundry soft modem/framer.

## Build

```sh
bash apps/trunking-core/build_web.sh
```

This writes `trunking_core.mjs` and `trunking_core.wasm` into
`apps/trunking-app/`.
