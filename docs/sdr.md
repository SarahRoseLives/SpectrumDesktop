# SpectrumDesktop SDR

## Scope

The SDR platform provides real browser-based radio reception using local hardware through WebUSB and WebSerial only. Remote SDR streaming is not part of the current design.

The first SDR experience includes:

- device discovery and permission flow
- spectrum and waterfall
- tuning and demodulation
- audio output
- IQ recording and playback
- local HackRF NTSC analog television transmit
- demo IQ content for guests
- catalog-published SDR receive and transmit apps

IridiumScope and InmarScope integration is planned after the Phase 5/6 gates.

## Browser support

Capabilities must be detected at runtime, not assumed.

| Capability        | Chrome         | Edge           | Firefox                             | Safari         |
| ----------------- | -------------- | -------------- | ----------------------------------- | -------------- |
| WebUSB            | Yes            | Yes            | No on `160.0.1` (measured)          | No             |
| WebSerial         | Yes            | Yes            | Yes (measured on `160.0.1`)         | No             |
| WebGPU            | Yes            | Yes            | Not exposed on `160.0.1` (measured) | Partial        |
| SharedArrayBuffer | With COOP/COEP | With COOP/COEP | With COOP/COEP (measured)           | With COOP/COEP |

Policy:

- Chromium and Edge are the primary SDR targets.
- Firefox can run the shell and WebSerial apps on `160.0.1`, but it cannot run WebUSB SDR. A later Firefox build may change this; verify with `/capabilities`.
- WebGPU is an optimization. Provide WebGL2 and WASM fallbacks.
- Safari and unsupported browsers get the shell and demo content, with clear capability messaging.
- Every app declares its required capabilities; the shell shows a compatibility panel.

## Measured Phase 0 matrix

Measured on 2026-11-26 against the local app with COOP/COEP enabled.

| Check                  | Chromium `158.0.8127.88` (headless) | Firefox `160.0.1` (headless via geckodriver) |
| ---------------------- | ----------------------------------- | -------------------------------------------- |
| Secure context         | Supported                           | Supported                                    |
| WebUSB                 | Supported                           | Not exposed                                  |
| WebSerial              | Supported                           | Supported                                    |
| WebGPU                 | No adapter in headless              | Not exposed                                  |
| SharedArrayBuffer      | Supported                           | Supported                                    |
| Cross-origin isolation | Supported                           | Supported                                    |
| Web Locks              | Supported                           | Supported                                    |
| OPFS                   | Supported                           | Supported                                    |
| WebAssembly            | Supported                           | Supported                                    |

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
- RTL bias tee control (RTL2832U GPIO 0) and Airspy bias tee control (GPIO1 pin 13) when the app requests them

Planned dynamic-app API:

- a capability grant through the SDK
- an IQ or serial data stream over `MessagePort`/`SharedArrayBuffer`
- sample-rate and format metadata

Dynamic apps must never receive raw USB control transfers by default.

## Browser drivers

The selected path uses permissive browser drivers with retained notices. Future GPL driver code is compatible with the project license but still requires a provenance review. Spectrum TV is the first transmit-capable app; its RF path is local-only and shell-mediated.

### RTL-SDR first (implemented diagnostic)

- The current driver is adapted from the Apache-2.0 `rtlsdr.js` project, converted to TypeScript and WebUSB with explicit cleanup and R820T/R828D I2C probing.
- The built-in RTL Test app requests the device, claims interface 0, initializes the demodulator and tuner, sets sample rate/frequency, and captures IQ statistics.
- First hardware pass: RTL-SDR Blog V4 (`0bda:2838`, R828D) in headed Chromium.
- Trusted built-in apps use DeviceBroker leases. Dynamic apps receive IQ over the MessagePort bridge.
- Bias tee support writes RTL2832U GPIO 0 only when requested, leaves Blog V4 GPIO 5 band control intact, and turns the bias tee off when the lease closes. Airspy uses the libairspy GPIO1 pin 13 bias path.
- More tuner variants, hotplug, long-run stability, and multi-device locks remain open.

### HackRF diagnostic (implemented)

- The current browser driver is adapted from the MIT `hackrf.js` USB protocol layer, converted to TypeScript/WebUSB.
- The built-in HackRF Test app reads board ID, firmware, serial, part ID, configures sample rate/frequency/LNA/VGA, and captures RX IQ.
- First hardware pass: HackRF One (`1d50:6089`), firmware/API reported by the device.
- The TX path uses transceiver mode `TRANSMIT` and bulk endpoint 2; Spectrum TV hardware-tests start/stop on a HackRF One. Sweep, long-run stability, firmware variants, and TX on other boards remain open.
- The browser driver is RX/TX only for Spectrum SDR and Spectrum TV; it does not expose raw USB control transfers to dynamic apps.

### Licensing rules

- Review provenance before adding GPL driver code; the current drivers are Apache-2.0, MIT, and BSD-3-Clause.
- Retain Apache-2.0 copyright, license, and notices for the RTL driver.
- Keep the provenance log in `licensing.md` and `THIRD_PARTY_NOTICES.md`.
- The repository is the corresponding source. A binary-only distribution must still provide the complete corresponding source required by GPLv3.
- Obtain legal review before launch and before adding any new driver license.

## Spectrum TV transmit app

Spectrum TV (`spectrum-tv`) is the first transmit-capable catalog app. It is a
dynamic app with the `sdr.hackrf.tx` capability. The shell DeviceBroker owns the
HackRF and exposes an exclusive TX lease; the app never opens WebUSB directly.

- DVB-S is the default mode: 1250.000 MHz, 2 MS/s IQ, QPSK, 1 Msps, FEC 1/2,
  roll-off 0.35, 1.75 MHz baseband filter, VGA gain 30 dB, and RF amp enabled.
- The DVB-S encoder implements HackDVBS-compatible PRBS scrambling,
  RS(204,188), convolutional interleaving, rate-1/2 convolutional encoding,
  QPSK mapping, and RRC filtering in a Web Worker (`apps/tv-app/dvb-s-*`).
- Live DVB-S is the default transport. The preview canvas — test pattern or
  camera — is encoded with WebCodecs H.264 at up to 640x480/25 fps and muxed
  into MPEG-TS with PAT/PMT, PES timestamps, and PCR. Live mode carries video
  only and requires receiver support for H.264 in MPEG-TS.
- A bundled 30-second MPEG-2 test transport remains selectable (640x480/30 fps
  SMPTE bars, 700 kbps video, 128 kbps MP2 1 kHz audio, 920 kbps CBR mux) for
  older MPEG-2-only receivers and for audio.
- NTSC-M remains available: 525-line, 29.97 fps WASM baseband generator
  (`apps/tv-core`), 16 MS/s IQ, 0.75/4.2 MHz VSB filter, 4.5 MHz FM audio, 75%
  color bars, optional local camera, and cable-58 preset at 427.250 MHz.
- Explicit arm checkbox and hard stop control; no automatic transmission.
- A HackRF with an external clock oscillator is required for stable DVB-S
  reception.

The first hardware pass starts and stops a real HackRF One and acknowledges
transmitted blocks. NTSC reception/audio quality and DVB-S reception with the
lab receiver still need bench validation; DVB-S has not yet been tested over RF.
Do not promote this app beyond admin-only until that RF safety and quality review
is complete.

## Spectrum SDR dynamic app

Spectrum SDR `0.6.3` is LIVE at all/100% and includes IQ recording/playback, the Source-drawer controls, USB/LSB, and the large frequency readout. It is a
dynamic app with `sdr.rtl`, `sdr.hackrf`, `sdr.airspy`, `sdr.pluto`, and `files`
capabilities. It uses the RTL-SDR, HackRF, Airspy R2/Mini, and PlutoSDR WebUSB
drivers through the shell DeviceBroker. RTL IQ is `u8`; HackRF `i8`, Airspy
12-bit `u16`, and Pluto signed 12-bit `int16` IQ are converted to the core’s
centered `u8` format in the audio worker before the Worker/WASM DSP pipeline.

Initial scope:

- RTL-SDR, HackRF, Airspy R2/Mini, and PlutoSDR sources selected from the Source drawer
- AM, NFM, WFM, USB, and LSB
- spectrum and waterfall
- a draggable software VFO on the spectrum; horizontal waterfall drags pan the hardware center frequency, with VFO offset preserved; the RTL driver briefly pauses bulk reads while retuning to avoid control-transfer stalls
- a large 12-digit VFO readout with scroll/click/right-click digit tuning and Shift/arrow-key steps
- mouse-resizable FFT height and wheel-adjustable dB zoom
- waterfall panning previews the FFT shift immediately and coalesces hardware retunes to the newest requested center frequency
- temporally smoothed FFT/waterfall rendering with incremental waterfall scrolling
- squelch, volume, PPM, and sample-rate controls; squelch gates on smoothed pre-demod channel power with 1 dB hysteresis, so demodulator AGC cannot make noise look like a signal; RTL AGC is used for the first release
- Decode presets in the Radio drawer open ADS-B, ACARS, DECT, SpectrumITC, and Spectrum Sweep through the shell's validated app-open bridge; each app starts with its own default frequency/mode.
- RTL bias tee control through the DeviceBroker; off by default, live-toggleable while receiving, and disabled when the lease closes
- Dear ImGui-style collapsible Source and Radio drawers; mode is selected with radio buttons for AM, NFM, WFM, USB, and LSB
- AudioWorklet output
- local IQ recording to RF64 WAV and real-time local IQ playback through the same DSP pipeline
- USB/LSB with 2.4/3 kHz bandwidth, one-sided spectrum passband shading, a 257-tap complex sideband filter, slow AGC, and DC block; the opposite sideband is rejected before the real audio is emitted
- `IQ file` as a Source option; selecting it shows playback controls and hides hardware source controls, while recording controls stay available for live hardware sources

DSP source is `apps/sdr-core`: user-authored SignalScope DDC and demodulators,
new SpectrumDesktop FFT/browser adapter, and no GPL/AGPL source. The dynamic app
is admin-only until it is validated on hardware and promoted through the
catalog. The shell must eventually grant device access through a trusted prompt
so the iframe never opens WebUSB directly.

## Planned IQBus VFO publisher

The shell-owned IQBus will let Spectrum SDR publish one channelized VFO slice as
interleaved signed 16-bit complex IQ (`ci16le`) instead of exposing raw hardware
IQ to decoder apps. V1 exposes one VFO; the descriptor/channel model is designed
for multiple VFOs later.

Planned shape:

- a dedicated VFO channelizer tap in the Spectrum SDR worker
- 25 kS/s default, 50 kS/s selectable
- absolute VFO center frequency, bandwidth, sample rate, sequence, and descriptor updates
- a Radio-drawer share toggle and subscriber count
- a shell MessagePort broker with capability checks, bounded per-subscriber queues, and drop reporting
- no server or network transport; no raw WebUSB access for consumers

POCSAG will consume the bus with `iqbus` and will not declare `sdr.*`
capabilities. See `iqbus.md` for the contract.

## SpectrumITC dynamic app

The `openitc` dynamic app is a GPLv3 SpectrumDesktop port of SarahRose's
SpectrumITC 220 MHz PTC/ITC monitor. It uses `sdr.rtl`/`sdr.airspy` and receives IQ from the
shell DeviceBroker over a MessagePort; it never opens WebUSB directly. Airspy
12-bit u16 IQ is converted and resampled from 3.0/2.5 MS/s to the core's
2.304 MS/s rate before decode.

- 2.304 MS/s wideband scan centered at 221.050 MHz.
- 27 ITC channels; 7 channels are processed per 250 ms chunk, so a full sweep is
  about one second.
- WebAssembly core for channelization, pi/4-DQPSK, unique-word sync, K=7
  Viterbi, RS(16,12), CRC-16/ARC, and packet unwrap.
- Beacon map, local/ITC clocks with drift, active-WIU board, frame log, filters,
  pause/clear/export, and live counters.
- RTL bias tee option through the DeviceBroker; defaults off and is disabled when
  the lease closes.
- No IQ recording, offline capture import, SQLite history, or native ZeroMQ/s2p
  path in the first release.

The decoder runs in `apps/openitc-core` and the UI in `apps/openitc-app`. It is a
admin-only production candidate pending real ITC signal validation; it is not promoted to all users.

## Spectrum Trunking dynamic app

Spectrum Trunking (`trunking`) is a P25 Phase 1 receive app with `sdr.rtl`.
It receives 2.4 MS/s `u8` IQ from the shell DeviceBroker over the dynamic-app
MessagePort, resamples Airspy 3.0/2.5 MS/s IQ to 2.4 MS/s, decimates and discriminates in WASM, and runs the RadioFoundry
P25 framer/FEC/IMBE path. The app defaults to 771.18125 MHz, 47.2 dB manual
gain, and the RTL bias tee enabled. It retunes through
`forge:sdr:tune` to follow clear voice grants and returns to the control
channel after a terminator or voice loss. The RTL manual-gain path writes the
R820T/R828D LNA and mixer registers; the app never opens WebUSB directly.

### Airspy real-ADC conversion

Airspy USB streaming is not interleaved IQ. The device sends real 12-bit ADC
samples at 2× the selected IQ rate, centred on an Fs/4 IF. The shell now performs
the same front-end conversion as libairspy: pair adjacent real samples, apply
the alternating Fs/4 sign, and emit complex IQ at the selected rate. Dynamic apps
receive that normalized `u8` IQ and resample/decimate to their own decoder rate.
This is why SDR++ and libairspy do not need a user-visible frequency offset.

### ACARS and MeshCore Airspy input

ACARS and MeshCore also accept Airspy through the same DeviceBroker. Both
consume the shell-converted normalized `u8` IQ; ACARS resamples it to its
2.4 MS/s channelizer, while MeshCore decimates it to the selected
250 kS/s-1 MS/s core rate.

## KissConsole and KISS TNC transport

KissConsole is a dynamic `control` app for generic AX.25 operation over KISS. It is not an APRS client; APRS is planned as the separate Spectrum APRS app. The shell DeviceBroker owns the browser transports; the app receives only a `TncLease` with write and data callbacks.

- Web Serial: serial port picker, configurable baud/data/stop/parity/flow. This also covers Bluetooth Classic SPP when the OS exposes it as a serial port.
- Web Bluetooth: BLE UART with configurable service, write, and notify UUIDs; defaults to the Nordic UART service.
- KISS FEND/FESC/TFEND/TFESC framing, port/command parsing, and streaming decode.
- AX.25 UI frame encode/decode with source, destination, digipeater path, control/PID, and info payload.
- Connected AX.25 sessions: SABM/SABME, UA, DISC, DM, I, RR, RNR, and REJ frames; window-one sequencing; acknowledgement; and retry timers.
- TX/RX/KISS console log with clear and export.
- No audio, APRS parser, or TNC firmware configuration. Spectrum APRS will be a separate app rather than adding APRS semantics to KissConsole.

Transport, UI codec, and connected-session flow are covered by mocked serial/BLE browser tests. Real TNC hardware validation remains pending. Local app source is `0.2.1`; production remains `0.1.1` until publish/promotion.

### Linux Bluetooth Classic SPP

Web Serial cannot open Bluetooth Classic SPP directly. Pair the TNC in the OS, expose it as an rfcomm serial device, then select that port in KissConsole. On Arch Linux:

```text
sudo pacman -S bluez-deprecated-tools
sudo sdptool browse <MAC>
sudo rfcomm bind 0 <MAC> <SPP-channel>
```

Use the Serial Port channel reported by `sdptool` (often 1), then choose `/dev/rfcomm0` in the browser port picker. `rfcomm` creates the device as root-only; grant the browser user access with a udev rule:

```text
KERNEL=="rfcomm[0-9]*", GROUP="uucp", MODE="0660", TAG+="uaccess"
```

Save it as `/etc/udev/rules.d/99-rfcomm.rules`, then run `sudo udevadm control --reload-rules`. As a temporary fallback, `sudo chown root:uucp /dev/rfcomm0 && sudo chmod 660 /dev/rfcomm0`. Release the binding with `sudo rfcomm release 0`. The VR-N76 advertises Bluetooth Classic Serial Port, not BLE, so this is the supported browser path until a USB serial cable is used.

If `bluetoothctl connect` fails with `br-connection-key-missing`, or the serial port opens then immediately closes, the OS bond is stale. Put the radio in pairing mode, remove and pair it again, then release and re-bind rfcomm:

```text
bluetoothctl remove <MAC>
bluetoothctl scan on
bluetoothctl pair <MAC>
bluetoothctl trust <MAC>
sudo rfcomm release 0
sudo rfcomm bind 0 <MAC> <SPP-channel>
```

Also confirm the radio is in its Bluetooth KISS/data mode rather than a headset-only mode.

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
- The app renders FFT and waterfall on requestAnimationFrame with coalesced updates.
- The waterfall scrolls through two offscreen row buffers instead of redrawing its full history each frame.
- The VFO offset is applied inside the WASM DDC; it does not retune hardware for in-span movement.
- AudioWorklet renders demodulated audio.
- Backpressure and dropped-sample counters remain planned.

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

Spectrum SDR `0.6.x` implements client-side IQ recording and playback:

- Recording uses an RF64 WAV container so files can exceed 4 GiB. The WAV `fmt ` chunk describes stereo PCM I/Q, and a custom `sdr ` JSON chunk carries the original sample format, sample rate, center frequency, source, app version, and timestamp. The data chunk stores device-native IQ bytes, so RTL `u8`, HackRF `i8`, Airspy `u16le12`, and Pluto `i16le12` samples round-trip without conversion. The ds64 sizes and sample count are patched on close.
- The shell owns the save location: the app sends `forge:file:save`, the shell calls `showSaveFilePicker` from the top-level page, and the app streams ordered chunks over the existing app MessagePort. This is required because Chromium blocks File System Access pickers in cross-origin iframes. The app never receives a filesystem handle, and IQ data never reaches the API server.
- Recording is enabled only while a live receiver is running and no IQ file is loaded. Starting playback stops the live receiver. Tuning the hardware center is disabled during recording so the WAV metadata stays accurate; VFO offset changes are allowed.
- Playback uses the File API and slices the local file into approximately 50 ms blocks paced to the sample rate. It supports WAV metadata, standard 8/16-bit PCM and 32-bit float WAV, raw `u8`/`i8`/`s16le`/`u16 12-bit`/`i16 12-bit`/`f32le` IQ, pause, stop, seek, and manual format/rate/center overrides for raw files.
- Recording requires a Chromium browser with File System Access support. Playback works in browsers with File/Blob support, including Firefox.
- IQ recording is local-only. Do not upload IQ recordings to the server unless the user explicitly saves them as account files.
- Not implemented: OPFS project files, bundled demo IQ, automated storage quotas, background recording while the app is closed, and recording from file playback.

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
