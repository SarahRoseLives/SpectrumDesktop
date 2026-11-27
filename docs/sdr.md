# SpectrumDesktop SDR

## Scope

The SDR platform provides real browser-based radio reception using local hardware through WebUSB and WebSerial only. Remote SDR streaming is not part of the current design.

The first SDR experience includes:

- device discovery and permission flow
- spectrum and waterfall
- tuning and demodulation
- audio output
- IQ recording and playback
- demo IQ content for guests
- a catalog-published SDR app

IridiumScope and InmarScope integration is planned after the Phase 5/6 gates.

## Browser support

Capabilities must be detected at runtime, not assumed.

| Capability | Chrome | Edge | Firefox | Safari |
|---|---|---|---|---|
| WebUSB | Yes | Yes | No on `160.0.1` (measured) | No |
| WebSerial | Yes | Yes | Yes (measured on `160.0.1`) | No |
| WebGPU | Yes | Yes | Not exposed on `160.0.1` (measured) | Partial |
| SharedArrayBuffer | With COOP/COEP | With COOP/COEP | With COOP/COEP (measured) | With COOP/COEP |

Policy:

- Chromium and Edge are the primary SDR targets.
- Firefox can run the shell and WebSerial apps on `160.0.1`, but it cannot run WebUSB SDR. A later Firefox build may change this; verify with `/capabilities`.
- WebGPU is an optimization. Provide WebGL2 and WASM fallbacks.
- Safari and unsupported browsers get the shell and demo content, with clear capability messaging.
- Every app declares its required capabilities; the shell shows a compatibility panel.

## Measured Phase 0 matrix

Measured on 2026-11-26 against the local app with COOP/COEP enabled.

| Check | Chromium `158.0.8127.88` (headless) | Firefox `160.0.1` (headless via geckodriver) |
|---|---|---|
| Secure context | Supported | Supported |
| WebUSB | Supported | Not exposed |
| WebSerial | Supported | Supported |
| WebGPU | No adapter in headless | Not exposed |
| SharedArrayBuffer | Supported | Supported |
| Cross-origin isolation | Supported | Supported |
| Web Locks | Supported | Supported |
| OPFS | Supported | Supported |
| WebAssembly | Supported | Supported |

Open items:

- Confirm WebGPU in a normal, non-headless Chromium session.
- Run the probe in Edge.
- RTL-SDR Blog V4 and HackRF One USB request/sample paths are exercised; add more variants.
- Decide the SDR scope if Firefox WebUSB remains unavailable.
- The `/capabilities` page is the source of truth for future browser checks.

## Device architecture

The shell owns hardware access through the implemented DeviceBroker.

Implemented DeviceBroker responsibilities:

- request device permission from a user gesture
- filter supported RTL-SDR and HackRF devices
- handle hotplug and disconnect
- acquire an exclusive lock with Web Locks
- elect a device owner across tabs
- enforce one active lease per device
- show clear permission, busy, disconnect, and open errors

Current trusted-app lease API:

- device metadata
- an RTL-SDR or HackRF driver handle owned by the broker
- explicit close and lock release

Planned dynamic-app API:

- a capability grant through the SDK
- an IQ or serial data stream over `MessagePort`/`SharedArrayBuffer`
- sample-rate and format metadata

Dynamic apps must never receive raw USB control transfers by default.

## Browser drivers

The selected path avoids shipping GPL driver code in the proprietary platform.

### RTL-SDR first (implemented diagnostic)

- The current driver is adapted from the Apache-2.0 `rtlsdr.js` project, converted to TypeScript and WebUSB with explicit cleanup and R820T/R828D I2C probing.
- The built-in RTL Test app requests the device, claims interface 0, initializes the demodulator and tuner, sets sample rate/frequency, and captures IQ statistics.
- First hardware pass: RTL-SDR Blog V4 (`0bda:2838`, R828D) in headed Chromium.
- Trusted built-in apps use DeviceBroker leases. Dynamic apps still need the cross-origin stream/capability bridge.
- More tuner variants, hotplug, long-run stability, and multi-device locks remain open.

### HackRF diagnostic (implemented)

- The current browser driver is adapted from the MIT `hackrf.js` USB protocol layer, converted to TypeScript/WebUSB.
- The built-in HackRF Test app reads board ID, firmware, serial, part ID, configures sample rate/frequency/LNA/VGA, and captures RX IQ.
- First hardware pass: HackRF One (`1d50:6089`), firmware/API reported by the device.
- TX, sweep, long-run stability, firmware variants, and the cross-origin DeviceBroker bridge remain open.

### Licensing rules

- Do not copy GPL driver source into the proprietary shell.
- Retain Apache-2.0 copyright, license, and notices for the RTL driver.
- Keep the provenance log in `licensing.md` and `THIRD_PARTY_NOTICES.md`.
- A GPL source-download section is a possible future model, but it requires a separate explicit decision and legal review. It is not part of the current RTL path.
- Obtain legal review before launch and before adding any new driver license.

## DSP and rendering

Planned data path for catalog apps:

```
WebUSB/WebSerial -> DeviceBroker -> app worker -> DSP -> audio/waterfall
```

The trusted-app path currently gives the built-in app a broker-managed driver lease.

- DSP runs in Web Workers.
- WASM SIMD handles FFT, filtering, decimation, and demodulation.
- WebGPU compute is used where measured to help; WebGL2/WASM is the fallback.
- SharedArrayBuffer ring buffers avoid copies at high sample rates.
- COOP/COEP headers are required for SharedArrayBuffer.
- OffscreenCanvas renders spectrum and waterfall.
- AudioWorklet renders demodulated audio.
- Backpressure and dropped-sample counters are surfaced in the UI.

Performance targets:

- stable operation at the sample rates supported by the selected hardware
- bounded memory for waterfall history and IQ buffers
- no UI thread blocking during high-rate processing
- clear telemetry for sample loss and device errors

## Demo content for guests

Guest access must not depend on owning hardware.

Bundle or stream:

- short RTL-SDR IQ recordings
- Iridium burst samples
- Inmarsat Aero/EGC samples where licensing allows
- a synthetic signal generator for interactive tuning

Guest demo assets should be small, cached, and served from local disk. They must not expose licensed or private data.

## IQ recording and playback

- Record to OPFS with metadata and timestamps.
- Support WAV and a compact project format.
- Play back recorded IQ through the same DSP pipeline.
- Enforce storage quotas.
- Do not upload IQ recordings to the server unless the user explicitly saves them as account files.

## Licensing notes

- `librtlsdr` and `libhackrf` are GPL. RTL uses an Apache-2.0-derived driver and HackRF uses an MIT-derived driver; no GPL driver code is linked.
- `FFTW` used by iridium-sniffer is GPL. Replace it with a permissive FFT or comply with GPL before shipping.
- InmarScope's vendored libraries are permissive, but contributor rights still need review before relicensing.
- WebUSB/WebSerial drivers may touch patented or regulated technology; obtain legal review.
- Do not present SDR decoding as lawful for all signal types; publish acceptable-use terms.

## Testing

- Unit tests for DSP kernels with golden IQ vectors.
- Browser capability tests on Chrome, Edge, and the verified Firefox build.
- Hardware-in-the-loop tests for each supported dongle.
- Hotplug, permission denial, disconnect, and multi-tab lock tests.
- 30-minute stability run with audio and waterfall active.
- Performance and memory benchmarks.
- Demo IQ playback test with no hardware.

## Risks

- Firefox WebUSB support may vary by build or preference.
- The Apache-derived RTL driver may not cover every tuner variant.
- WebGPU availability is not universal; fallbacks must be real.
- USB power, sample-rate, and tuner variants create a long hardware test matrix.
- Browser security restrictions may require design changes around device permissions or iframe policy.
