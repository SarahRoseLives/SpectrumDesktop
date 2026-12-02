# SiteSim TX core

WASM core for the SiteSim control-channel transmitter.

The P25 C4FM, frame, NID, and TSBK sources are copied from SarahRoseLives/sitesim at the native source path and are MIT licensed (`LICENSE-SiteSim.txt`). This browser port adds a bounded, worker-driven TX scheduler and exports render/pull functions. It does not include dsd-neo, mbelib-neo, libhackrf, SoapySDR, or any native GUI/driver code.

Build:

```sh
bash apps/sitesim-core/build_web.sh
```
