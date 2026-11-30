# MeshCoreTRX browser core

WebAssembly wrapper around the MIT MeshCoreTRX PHY, MeshCore packet/engine,
identity, and Ed25519 code.

The native libiio Pluto transport, Dear ImGui GUI, filesystem persistence, and
WAV writer are excluded. The shell DeviceBroker supplies Pluto RX IQ and Pluto
TX buffers.

## Build

```sh
bash apps/meshcore-trx-core/build_web.sh
node apps/meshcore-trx-core/check_web.mjs
```

The build outputs `meshcore_trx_core.mjs` and `.wasm` into
`apps/meshcore-trx-app/`.

## API

- `mcx_init(seed, seedLen, name, role, lat, lon, hasLocation, sf, bw, cr, thresholdDb)`
- `mcx_configure(sf, bw, cr, thresholdDb)`
- `mcx_reset()`
- `mcx_pub()` / `mcx_error()`
- `mcx_add_channel(name, key, len)`
- `mcx_send_group(channelIndex, text)`
- `mcx_send_advert()`
- `mcx_feed_iq16(bytes)` at 3.84 MS/s
- `mcx_poll_tx()`, `mcx_tx_len()`, `mcx_tx_ptr()`, `mcx_clear_tx()`
- `mcx_state()` JSON for messages, contacts, packets, and stats

Source provenance: SarahRoseLives/MeshCoreTRX at `bd424ff` (MIT), with
MeshCoreSniffer-derived acknowledgements in `NOTICE.md`.
