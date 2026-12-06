# SiteSim

## Status

TX-only V1 is deployed as `sitesim@0.1.0` (admin-only, 0% in production). The app publishes a P25 control-channel C4FM/TSBK stream to a PlutoSDR+ through the shell TX bridge. The WASM core is built from the author-owned MIT SiteSim P25 sources; no dsd-neo/mbelib-neo/libhackrf code is included.

The control-channel app has a guarded arm/start/stop flow, amateur-band validation, a TX watchdog, and a no-hardware worker/core test. It has not been hardware-validated. Uplink RX, site responses/activity, and full-duplex are later phases.

## Goal

Bring SiteSim's small P25 Phase 1 site model into SpectrumDesktop as a dynamic `transmit` app:

First phase:

Implemented:

- configure a site identity and channel plan
- transmit the P25 Phase 1 downlink control channel continuously on PlutoSDR+
- show control-channel status and the transmitted broadcast rotation
- stop cleanly and require an explicit transmit arm

Later phases:

- clean-room uplink/ISP receive and site responses
- activity roster and RX logs
- full-duplex on one Pluto after the WebUSB spike

SiteSim is a bench/lab tool. It is not a production radio site and does not replace real P25 infrastructure.

## Licensing and provenance

SiteSim's own source is MIT (`Copyright (c) 2026 SarahRoseLives`) and may be relicensed by the copyright owner under GPL-3.0-only for the SpectrumDesktop bundle. The TX V1 uses the native P25 transmit implementation in:

- `src/p25/` — C4FM, frame, NID, TSBK construction
- control-channel broadcast scheduling derived from `src/tx/ControlChannel.*`

The following remain candidates for the later clean-room RX phase and are not in the TX bundle:

- `src/rx/P25Receiver.*` — native P25 Phase 1 uplink receiver
- `src/rx/VoiceRepeater.*` — only if voice repeat is later approved

Do **not** copy or link the vendored `third_party/dsd-neo` (GPL-3.0-or-later) or `third_party/mbelib-neo` (GPL-2.0-or-later). The native `P25Receiver` is SiteSim source, not dsd-neo source; its provenance is the SiteSim git history (`43929f1` scaffold, `b15b3e0` timing/matched filter, `9ca9aa2` Pluto full-duplex). The native code must be reviewed and credited in `docs/licensing.md` before any copy is made.

The standalone `subscriber_test` HackRF helper links native `libhackrf` (GPL); it is test tooling and is not part of the web app. It is excluded from the port.

If future voice/IMBE work is needed, use the existing RadioFoundry MIT/ISC P25 receive core or a clean-room implementation, not dsd-neo/mbelib-neo.

## Architecture

```text
SiteSim Svelte UI
  │ site config, arm/start/stop
  ▼
SiteSim Web Worker + WASM TX core
  │ P25 C4FM + TSBK + control-channel scheduler
  ▼
shell DeviceBroker Pluto TX
  │ i16le12 IQ at 3.84 MS/s
  ▼
PlutoSDR+ control-channel output
```

The app is a dynamic `transmit` catalog app with `sdr.pluto.tx`. It never receives a `USBDevice` or raw IIO objects. The shell owns the Pluto, configures TX, validates capabilities, and stops the stream on app close, worker failure, logout, device disconnect, or shell teardown.

### TX contract

Use the existing shell TX path first:

```text
forge:sdr:tx:start  { kind: "pluto", frequencyHz, sampleRateHz, attenuationDb, bandwidthHz }
forge:sdr:tx:write  { data: i16le12 IQ }
forge:sdr:tx:stop
```

Requirements:

- one Pluto TX lease; no RX on the same device in this phase
- 3.84 MS/s (800 samples/symbol at 4800 sym/s). The Pluto TX DMA channel rejected the original 1.536 MS/s request with `EINVAL (-22)`; use the same 3.84 MS/s rate already validated by MeshCoreTRX TX.
- bounded app-side TX ring and block size; no unbounded buffering
- TX watchdog: stop on worker error, page unload, app close, logout, device disconnect, or stalled block production
- explicit `arm TX` before `start site`
- no raw USB/IIO access, remote SDR, or network IQ

### Core

Extract only the author-owned SiteSim P25 transmit code into `apps/sitesim-core`:

- `src/p25/C4FM.*`, `Frame.*`, `NID.hpp`, `TSBK.*`
- the control-channel broadcast scheduler and TSBK builders from `src/tx/ControlChannel.*`
- replace `SoapyTx` and native threads with a worker-driven, bounded TX sink
- expose a small C API: configure site, start/stop, pull IQ blocks, report frame/log state
- compile to WASM; keep the Svelte/HTML UI outside the core

Exclude dsd-neo, mbelib-neo, libhackrf, SoapySDR, SDL2, ImGui, and OpenGL from the app bundle. The original SiteSim GUI is a behavioral reference only.

## TX-only V1 scope

Included:

- PlutoSDR+ transmit only
- Site Config: NAC, WACN, SYSID, RFSS/site IDs, control and voice channel plan, TX offset, deviation, attenuation, minimal-CC toggle, TX arming
- Control Channel TX: standard IDEN_UP, NET_STS, RFSS_STS, SYNC broadcasts and the existing SiteSim Motorola-compatible station messages
- control-channel broadcast log and frame counter
- explicit arm/start/stop with watchdog cleanup
- admin-only catalog release until hardware and legal review pass

Deferred:

- uplink RX, ISP TSBK decode, subscriber roster, site responses, and voice grants
- activity panel and RX log
- voice repeat, IMBE, and dsd-neo
- full-duplex on one Pluto
- RTL-SDR/HackRF receive paths
- multi-site or remote SDR

## Safety

SiteSim transmits RF. The app must:

- show a persistent amateur-only / licensed-frequency warning in Site Config and before the first arm
- require an explicit `arm TX` action separate from `start site`
- default to a safe, very low Pluto TX attenuation setting and no power amplifier support
- stop TX when the app window closes, the shell loses the device, the worker crashes, or the user logs out
- reject transmit start if the configured channel is invalid or the Pluto is absent
- never enable a link to a remote transmitter or remote SDR

The operator remains responsible for licensing and RF exposure. The app does not attempt to determine whether a frequency is licensed in the user's jurisdiction.

## Phases

1. [x] Extract and build `apps/sitesim-core` from the MIT native P25 TX sources; remove SoapySDR/threads; add a bounded worker TX sink and no-hardware core tests.
2. [x] Build the SiteSim app UI with real Site Config, Control Channel status, broadcast log, arm/start/stop, and TX watchdog; publish admin-only at 0%.
3. [ ] Validate PlutoSDR+ control-channel TX with a subscriber or SDR decoder, a dummy load/attenuator, and clean stop behavior.
4. [ ] Add a clean-room uplink/ISP receiver and site responses; keep it independent of dsd-neo/mbelib-neo.
5. [ ] Spike full-duplex Pluto WebUSB multiplexing; only then consider composite CC+voice repeat.

## Testing plan

- Unit/worker tests: TSBK construction, C4FM modulation, frame sync, P25Receiver TSBK decode, site-response state, channel-plan validation.
- No-hardware core loopback: modulate a known control frame, decode it through the receiver, and assert the same TSBK.
- Shell contract: duplex capability denial, start/stop, TX block limits/ordering, disconnect cleanup, watchdog stop, and no raw USB exposure.
- App E2E: guarded SiteSim controls and no-hardware worker/core IQ rendering pass. A fake-shell full TX flow remains a follow-up.
- Hardware: PlutoSDR+ TX with a subscriber or SDR decoder; verify control-channel lock, broadcast rotation, frequency/deviation, and clean stop. Use a dummy load or shielded attenuated setup.

## Open questions

- Exact TX block/ring sizing for 3.84 MS/s over browser WebUSB IIO; measure underruns before choosing block sizes.
- Full-duplex on one Pluto: defer until a WebUSB IIO multiplexing spike proves safe RX/TX operation; the current single-endpoint connection is not concurrency-safe.
- Voice repeat/IMBE: defer until licensing and real voice traversal are reviewed.
- Whether SiteSim should remain admin-only indefinitely or become a free premium app after lab validation.
