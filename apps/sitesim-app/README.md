# SiteSim app

TX-only SpectrumDesktop port of SiteSim's P25 Phase 1 control channel.

- PlutoSDR+ via the shell DeviceBroker with `sdr.pluto.tx`.
- Continuous P25 control-channel C4FM/TSBK broadcast rotation.
- Explicit arm step, amateur-band validation, Pluto attenuation, stop watchdog.
- TX-only: uplink RX, site responses, activity roster, and full-duplex are later phases.
- No dsd-neo, mbelib-neo, libhackrf, SoapySDR, native GUI, or GPL code.

Build the WASM core with `bash apps/sitesim-core/build_web.sh`, then publish with
`go run ./services/api/cmd/forge-app publish apps/sitesim-app --visibility admin --rollout 0`.
