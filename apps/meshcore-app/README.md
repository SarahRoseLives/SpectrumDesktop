# MeshCore dynamic app

Live MeshCore LoRa packet, channel, and node monitor for SpectrumDesktop.

The app receives RTL-SDR IQ from the shell DeviceBroker, then runs the
MeshCoreSniffer MIT decoder core in a Web Worker. It does not access WebUSB or
the RTL-SDR directly.

## Features

- US `910.525 MHz` and EU `869.525 MHz` presets plus a custom center frequency.
- SF7-SF12, 62.5/125/250 kHz LoRa bandwidth, 250/500/1000 kS/s RTL rates.
- Automatic in-band energy trigger, noise floor tracking, and packet decoding.
- Public MeshCore channel key plus optional 16/32-byte private channel keys.
- Group text chat view, advert/node table, located-node map, packet log, and
  raw/path/MAC inspector.
- JSON export of the current packet and node history.
- Keys and radio settings persist per account in app-origin localStorage.
- No packet history database yet; captured packets reset when the app reloads.

## Build and publish

The app uses a prebuilt WASM core. Rebuild it when changing the core or wrapper:

```sh
bash apps/meshcore-core/build_web.sh
pnpm app:publish apps/meshcore-app --visibility admin --rollout 0
```

Promote the candidate from Admin → App Catalog only after hardware validation.

## Source

Decoder core: MeshCoreSniffer commit `99a0590`, MIT. See
`THIRD_PARTY_NOTICES.md` and `apps/meshcore-core/`.
