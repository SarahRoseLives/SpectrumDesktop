# MeshCoreTRX

## Purpose

MeshCoreTRX is a PlutoSDR/PlutoSDR+ MeshCore transceiver app, distinct from the RTL-SDR MeshCore monitor. It uses SarahRoseLives' MIT MeshCoreTRX PHY/engine work and the existing shell DeviceBroker Pluto transport.

## Current scope

- PlutoSDR/PlutoSDR+ RX at 3.84 MS/s.
- WASM decimation to 250 kS/s and MeshCoreTRX/MeshCoreSniffer LoRa demodulation.
- MeshCore group text receive/send, adverts, contacts, packet list, and stats.
- SF7-SF12 and coding rates 4/5, 4/6, 4/7, and 4/8 (default 4/8).
- Optional private 16/32-byte channel key; public channel is always present.
- Companion/repeater role can be changed live without restarting RX.
- Identity seed and radio settings persist per account in app-origin localStorage.
- Explicit `arm TX` confirmation before any RF transmission.
- TX is a short half-duplex packet; Pluto RX is stopped during the packet and resumes afterwards.

Not included in this first release:

- Native Dear ImGui/GLFW UI
- libiio/libiio source or binary
- Filesystem persistence from the native app
- Full-duplex simultaneous RX/TX
- TX hardware validation and MeshCore peer exchange
- Direct messages, repeater forwarding, and path learning beyond the engine's current UI integration

## Architecture

```text
PlutoSDR+ WebUSB
  ↕ shell DeviceBroker
MeshCoreTRX app
  ↕ MessagePort IQ / TX buffers
MeshCoreTRX WASM core
  ├─ MeshCoreTRX LoRa modulator/demodulator
  ├─ MeshCore engine/build/identity
  └─ Ed25519 from orlp/ed25519
```

The shell owns WebUSB and provides RX IQ plus TX buffers. The app never accesses Pluto directly.

## Pluto TX

The browser Pluto driver now exposes TX configuration and a `WRITEBUF` path:

- TX LO / RF bandwidth / attenuation / RF port / FDD mode
- `cf-ad9361-dds-core-lpc` TX device and channels
- Interleaved int16 IQ blocks
- Cyclic TX buffers kept open for the waveform duration plus a short guard before CLOSE
- RX uses `A_BALANCED`, a 200 kHz RF bandwidth, and FDD mode like the native app
- Rotating-phasor TX chirp generation avoids a sin/cos pair per 3.84 MSPS sample
- SF-dependent RX capture windows keep live decode latency bounded
- In-channel band detector triggers on the actual 62.5 kHz LoRa channel, not broadband RMS
- Burst-complete RX decode plus a one-second fallback avoids worker backlog on noise
- Transmitting state is red; receiving state stays green
- `sdr.pluto.tx` capability

Pluto RX and TX have been confirmed end-to-end with real MeshCore peers. The app uses half-duplex TX because the browser IIOD data pipe is shared with RX; simultaneous full-duplex requires a separate transport decision and hardware testing.

## Build

```sh
bash apps/meshcore-trx-core/build_web.sh
node apps/meshcore-trx-core/check_web.mjs
```

Outputs `meshcore_trx_core.mjs` and `.wasm` into `apps/meshcore-trx-app/`.

## Source and licensing

- PHY, MeshCore engine/build, and identity/Ed25519 integration adapted from SarahRoseLives/MeshCoreTRX at `bd424ff` (MIT).
- MeshCoreSniffer-derived acknowledgements in `apps/meshcore-trx-app/NOTICE.md`.
- Ed25519 is zlib-licensed; its license text is retained in the core source tree.
- No GPL driver or decoder code is linked.

## Testing and next steps

- Core check: `node apps/meshcore-trx-core/check_web.mjs`.
- Browser load and device-permission flow: `apps/web/e2e/meshcore-trx.spec.ts`.
- Next: keep RF-latency measurements with real peers and decide whether full-duplex is required.
