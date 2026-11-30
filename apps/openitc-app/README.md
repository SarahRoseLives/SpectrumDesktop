# SpectrumITC dynamic app

Proprietary SpectrumDesktop port of SarahRose's SpectrumITC 220 MHz PTC/ITC monitor.

## Features

- RTL-SDR and Airspy through the shell DeviceBroker (`sdr.rtl`, `sdr.airspy`); the app never opens WebUSB directly.
- Bias tee control for supported RTL-SDR and Airspy hardware. Defaults off; enable it before starting only when an inline LNA needs power.
- Local settings persistence with Premium cloud sync for source, gain, and bias tee.
- Wideband 2.304 MS/s scan of the 27-channel ITC band, centered at 221.050 MHz.
- Native ITC PHY in WebAssembly: channelizer, pi/4-DQPSK, unique-word sync,
  K=7 Viterbi header FEC, RS(16,12), CRC-16/ARC, and link-layer payload decode.
- Base-beacon map, local/ITC clocks with drift, active-WIU board, frame log,
  type/text filters, pause/clear/export, and live counters.
- Channel scan groups rotate through the band to keep the browser core near
  real time; a full 27-channel sweep currently takes four 250 ms chunks.

## Build and publish

```sh
bash apps/openitc-core/build_web.sh
go run ./services/api/cmd/forge-app publish apps/openitc-app --visibility admin --rollout 0
```

Test the candidate from Admin -> App Catalog before promoting it.
No IQ recording, offline capture import, SQLite history, or native sdr2p/ZeroMQ
paths are included in this first release.

## Map tiles

The beacon map requests Esri World Imagery tiles at runtime. Attribution is
displayed in the map. No tile data is bundled.

## Provenance

Original OpenITC source: https://github.com/SarahRoseLives/OpenITC

The original project is GPL-2.0-or-later and is SarahRose's work. The copyright
owner relicensed the channelizer/decoder for this proprietary SpectrumDesktop
bundle. See `docs/licensing.md` and `THIRD_PARTY_NOTICES.md`.
