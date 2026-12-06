# SpectrumDesktop Licensing and Provenance

This document records licensing constraints and clean-room provenance. It is not legal advice; obtain counsel before publication or launch.

Original SpectrumDesktop code is licensed under **GPL-3.0-only**. Third-party components remain under their original licenses. See `LICENSE`, `LICENSING.md`, and `THIRD_PARTY_NOTICES.md`.

## Current assets

| Asset | License | Notes |
|---|---|---|
| InmarScope | GPLv3 | Sarah's project. Vendored dependencies are mostly permissive. Contributor copyright still needs review. |
| IridiumScope / IridiScope | GPLv3 | Reference only. Spectrum Iridium is being implemented clean-room; no IridiumScope or iridium-sniffer source is shipped. |
| iridium-sniffer | GPLv3 | Uses FFTW, optional libacars, optional OpenCL/Vulkan. |
| CHIRP-like programmer | GPLv3 upstream | Must be a clean-room implementation. |
| gpredict-like tracker | GPLv3 upstream | Must be a clean-room implementation. |
| rtlsdr.js (adapted) | Apache-2.0 | Browser WebUSB driver in `apps/web/src/lib/sdr/rtl-sdr.ts`; retain license and notices. |
| hackrf.js (adapted) | MIT | Browser WebUSB driver in `apps/web/src/lib/sdr/hackrf.ts`; retain license and notices. |
| libairspy protocol reference | BSD-3-Clause | Airspy R2/Mini WebUSB driver in `apps/web/src/lib/sdr/airspy.ts`; protocol and gain tables derived from airspyone_host with retained notice. |
| libiio protocol reference | LGPL-2.1-or-later | PlutoSDR IIOD-over-USB driver in `apps/web/src/lib/sdr/pluto.ts`; protocol behavior implemented independently, with no libiio source or library bundled. |
| librtlsdr | GPLv2+ | Not used by the current browser driver. Do not copy it into the browser driver without a compatibility review. |
| libhackrf | GPLv2 | Not used by the current browser driver. Verify the exact version before any future use. |
| FFTW | GPLv2+ | GPL or commercial license. Replace with a permissive FFT or comply before shipping. |
| DECT (upstream DeDECTive) | MIT | Sarah's original clean-room DECT implementation. Web core in `apps/dect-core/`; no GPL driver or decoder code. The SpectrumDesktop app name is `DECT`; the catalog id remains `dedective`. |
| Spectrum Trunking (RadioFoundry) | MIT | P25 Phase 1 physical layer, FEC, trunking signaling, and IMBE front end adapted in `apps/trunking-core/`. Original notices retained; dsd-neo is a behavior/protocol reference only with no code copied. |
| mbelib (via RadioFoundry) | ISC | IMBE dequantizer and tables in the P25 decoder. Notice and license text shipped with the trunking core/app. |
| Spectrum Trunking app (SpectrumDesktop) | GPL-3.0-only | Scanner follower, conventional monitor, control supervision, AudioWorklet, and UI are original SpectrumDesktop code. |
| Inmarsat / InmarScope decoder core | GPL-3.0-only | InmarScope DDC, JAERO OQPSK/AeroL, AMBE wrapper, and mbelib are vendored/adapted under GPLv3-compatible notices. AMBE patent review remains required. |
| MeshCoreSniffer | MIT | LoRa PHY/FEC, MeshCore parser, crypto, and advert verification in `apps/meshcore-core/`; compiled to WASM for the MeshCore app. Native librtlsdr/ImGui/SQLite GUI is excluded. |
| Ed25519 (Orson Peters) | zlib | Vendored in `apps/meshcore-core/src/ed25519/`; notice retained in the MeshCore bundle. |
| OpenITC | GPL-3.0-only | Sarah's original GPL-2.0-or-later ITC channelizer/decoder, relicensed by the copyright owner under GPLv3. Web core in `apps/openitc-core/`; no native GUI, librtlsdr, libusb, ZeroMQ, SQLite, GLFW, ImGui, or ImPlot code is shipped. |
| gr-dect2 | GPLv3 | Pavel Yazev. Protocol reference only; no source incorporated into DeDECTive or DECT. |
| satellite.js | MIT | SGP4/SDP4 and transforms in the Predict app; browser bundle in `apps/predict-app/vendor/`. |
| Leaflet | BSD-2-Clause | Map renderer in Predict and MeshCore; vendored browser bundles. |
| Wikimedia world map | CC BY-SA 4.0 | Predict and MeshCore map image, loaded remotely with attribution; not bundled. |

## InmarScope third-party review

The vendored dependencies observed in the local InmarScope tree:

| Dependency | License |
|---|---|
| Dear ImGui | MIT |
| ImPlot | MIT |
| jaero_dsp | MIT |
| libacars | MIT |
| mbelib | ISC-style permission grant |
| miniaudio | Public domain / MIT-0 |
| WebView2 SDK | Microsoft license |

This means InmarScope's GPLv3 is largely Sarah's own licensing choice, not forced by most vendored code. However:

- External contributors may hold copyright in merged changes.
- Some vendored files may have different or additional notices.
- Relicensing requires owning or having permission for all copyright interests.
- The safest path is a contributor audit and, if needed, a CLA or permission from contributors. The planned POCSAG decoder must be a clean-room implementation; no GPL pager-decoder source or tables may be copied.

## iridium-sniffer

- The main project is GPLv3.
- FFTW is GPLv2+ or commercially licensed. A permissive FFT replacement is required for a non-GPL build; the current project is GPLv3-compatible.
- Optional libacars is MIT.
- Optional OpenCL/Vulkan paths are not required for the browser build.
- Audit contributor history before porting or relicensing.

## Current web dependencies

The Phase 0/1 scaffold uses permissive tooling:

| Dependency | License |
|---|---|
| SvelteKit / Svelte | MIT |
| Vite | MIT |
| TypeScript / pnpm | Apache-2.0 / MIT |
| Playwright | Apache-2.0 |
| pgx | MIT |
| Argon2 (golang.org/x/crypto) | BSD-3-Clause |
| PostgreSQL | PostgreSQL License |
| Emscripten runtime | MIT / University of Illinois |
| Spectrum TV NTSC core | SpectrumDesktop original; no third-party transmitter source |
| Spectrum TV DVB-S encoder/tables | Adapted with permission from Sarah Rose's HackDVBS; provenance review required before public promotion |
| Spectrum TV live H.264/MPEG-TS muxer | SpectrumDesktop original; uses the browser's WebCodecs H.264 encoder, no third-party muxer source |
| Spectrum TV DVB-S test transport | Generated locally with FFmpeg from synthetic SMPTE bars and a sine tone |
| ISM decoder | SpectrumDesktop original clean-room OOK/EV1527 implementation; no rtl_433 source |
| ACARS decoder | SpectrumDesktop original clean-room VHF AM-MSK/channelizer implementation; no acarsdec source |
| Spectrum Digi RTTY/Baudot and PSK31 | SpectrumDesktop original clean-room modem; Varicode is the published PSK31 standard; no fldigi source |
| MeshCoreTRX | MIT | Pluto+ MeshCore transceiver PHY, engine, identity, and group/advert building adapted from SarahRoseLives/MeshCoreTRX at `bd424ff`; MeshCoreSniffer and orlp/ed25519 notices retained. |
| Go standard library | BSD-3-Clause |
| golang.org/x/image | BSD-3-Clause | Used for high-quality background-image scaling in the Go API; notice recorded in `THIRD_PARTY_NOTICES.md`. |

The DECT WASM core is MIT clean-room work from upstream DeDECTive. Its source
wrapper is in `apps/dect-core/`; gr-dect2 is a protocol reference only. The
Spectrum Trunking core adapts MIT RadioFoundry P25 code and ISC mbelib IMBE
tables; dsd-neo is a protocol/behavior reference only and no dsd-neo code is
incorporated. The MeshCore WASM core
adapts MIT MeshCoreSniffer code in `apps/meshcore-core/`; its Ed25519 dependency
is zlib-licensed. No GPL dependency has been introduced into the web scaffold. The RTL browser driver is adapted from Apache-2.0 `rtlsdr.js`; the HackRF driver is adapted from MIT `hackrf.js`; the Airspy driver uses the BSD-3-Clause airspyone_host protocol reference. Their licenses are retained under `apps/web/src/lib/sdr/` and provenance is in `THIRD_PARTY_NOTICES.md`.

## Clean-room policy

Clean-room work is required for:

- HackRF TX and any future GPL/HackRF firmware work until a separate decision is recorded
- CHIRP-like radio programmer
- gpredict-like satellite tracker
- POCSAG decoder and IQBus consumer code

RTL-SDR exception: the current driver is an adapted Apache-2.0 implementation (D-037), not a clean-room port. It must not incorporate GPL driver code.

Rules:

1. Write protocol specifications from public datasheets, vendor documentation, USB captures, and independently observed behavior.
2. Do not copy, translate, paraphrase, or derive code from GPL implementations.
3. Keep a provenance log for each specification and test vector.
4. Keep specification work separate from implementation work where possible.
5. Prefer an independent reviewer who has not studied the GPL source.
6. Record the process in the repository, including dates and sources.
7. Obtain legal review before shipping.
8. If clean-room work is not viable, stop and record a fallback decision. For drivers, the fallback is publishing GPL driver sources and complying with the license.

## Web distribution and GPL

Serving a compiled WASM or JavaScript bundle to users is distribution. If a GPL component is included:

- Provide the corresponding source.
- Provide build and installation information sufficient to exercise the license rights.
- Include required notices.
- Do not impose additional restrictions that conflict with the license.
- Keep the GPL component's source available for the life of the distributed version.

Do not assume that running code on a server avoids distribution. Browser-delivered code is distributed to the user's machine.

## Credits in the product

The product uses a hybrid credit model:

- Per-app `LICENSE` and `NOTICE.md`/`THIRD_PARTY_NOTICES.md` files remain in the
  app bundle and are the canonical legal notices.
- The shell-owned **Credits & licenses** app aggregates platform, app, and
  third-party credit metadata from `/api/v1/credits` and can display the readable
  notice text.
- An app-window context action opens the same view filtered to that app.
- Runtime attribution requirements still stay in the place where the content is
  used; the global page does not replace map/tile/service attribution.

Do not rely on the shell index as the only notice for a distributed app bundle.

## Third-party notices

Maintain a `NOTICE` or `THIRD_PARTY_NOTICES` file before launch. It should list:

- dependency name
- version
- license
- upstream URL
- modifications, if any
- whether the dependency is shipped in the browser, server, or both

Update notices in the same change that introduces or upgrades a dependency.

## Contributor rights

Before relicensing or porting Sarah's GPL projects:

- List all contributors from git history.
- Identify commits with non-trivial copyrightable changes.
- Confirm permission or CLA coverage.
- Record the result.
- If permission is missing, either keep the GPL license for that component or replace the contribution.

## Open licensing questions

- Exact contributor status for InmarScope and IridiumScope.
- Whether FFTW will be added; the project is GPLv3-compatible but no FFTW is currently shipped.
- RTL driver coverage across tuner variants and long-run hardware behavior.
- How binary-only distributions will provide corresponding source; the repository itself is the source.
- Whether future app bundles will include additional third-party GPL components.
- Marketplace licensing model if third-party apps are added later.

## Spectrum Digi provenance

Spectrum Digi is GPL-3.0-only SpectrumDesktop software. The ITA2/Baudot code
tables, RTTY start/stop framing, audio FSK synthesizer, quadrature demodulator,
PSK31 differential-BPSK modem, Varicode packing/parsing, phase-lock search,
AudioWorklet capture path, waterfall, and RTS/DTR PTT bridge are original
implementations or use the published PSK31 Varicode standard. fldigi and other
GPL modem programs are behavioral references only; no source is copied,
translated, or linked.

The public Sigidwiki RTTY 170 Hz / 45.45 Bd and PSK31 samples were used locally
as validation fixtures and were not added to the bundle or repository. The
PSK31 sample decoded with center 1510 Hz and inverted BPSK polarity. The shipped
loopback tests synthesize their own audio.

## Predict provenance

Predict is a GPL-3.0-only SpectrumDesktop app. Orbital calculations use
`satellite.js` 7.2.0 (MIT) as a vendored browser bundle. Map rendering uses
Leaflet 1.9.4 (BSD-2-Clause). The world map is the Wikimedia Commons
`Whole world - land and oceans 12000` image (CC BY-SA 4.0), loaded remotely
with visible attribution rather than bundled. TLEs are fetched through the
SpectrumDesktop server proxy from Celestrak and cached for 24 hours.

## Spectrum VNA provenance

Spectrum VNA is a GPL-3.0-only SpectrumDesktop app. Its serial command queue,
scan parser, S11 math, OSL correction, charts, and Touchstone writer are original
implementations written for this bundle.

The NanoVNA firmware repositories and existing host clients were used only as
behavioral references. The NanoVNA firmware project does not provide a clear
detected license file, and the popular NanoVNA WebUSB client is GPL-2.0; no
firmware source or GPL host-client source is copied, linked, or shipped in this
app. Protocol command facts and the Touchstone format are interoperability
information, not copied implementation.

The shell DeviceBroker owns the Web Serial port; the app receives only a
data/write lease. No third-party dependency is added by this app.

## OpenITC provenance

The OpenITC dynamic app is GPL-3.0-only SpectrumDesktop software assembled from
SarahRose's original OpenITC project:

- Original source: https://github.com/SarahRoseLives/OpenITC
- Original license: GPL-2.0-or-later
- Relicensed under GPL-3.0-only by the copyright owner
- Web core: `apps/openitc-core/`
- App and dashboard: `apps/openitc-app/`

The web core copies only the original channelizer, pi/4-DQPSK demodulator,
unique-word sync, Viterbi/RS/CRC decoder, and packet unwrap. The native RTL
capture, SQLite store, ZeroMQ path, GLFW/ImGui/ImPlot GUI, and Windows code are
not included. The native GUI dependencies therefore impose no license on the
browser bundle. Future contributions to the browser port require contributor
rights review before relicensing.

The map requests Esri World Imagery tiles at runtime with visible attribution;
no tile data is bundled.

## Spectrum SDR provenance

The GPL-3.0-only Spectrum SDR dynamic app reuses user-authored DSP from Sarah
Rose's SignalScope project:

- `SignalScope/src/dsp/ddc.h`
- `SignalScope/src/dsp/am_nfm_demod.h`
- `SignalScope/src/dsp/wfm_demod.h`

The USB/LSB demodulator in `apps/sdr-core/ssb_demod.h` is new SpectrumDesktop
code with no third-party source.

The reuse is limited to Sarah Rose's original code. The new SDR app and
WASM adapter are GPL-3.0-only SpectrumDesktop code. No `nrsc5`, `libacars`,
`acarsdec`, BrowSDR, GPL-derived SignalScope SDR source, or other copyleft
source is included. The FFT in `apps/sdr-core/sdr_core.cpp` is new
SpectrumDesktop code; no third-party FFT is bundled.

The app is client-delivered and inspectable; its source is licensed under GPL-3.0-only.
Paid access must be enforced server-side; the bundle must not be treated as a
secret.


## SiteSim provenance (TX-only V1, 2026-12-02)

SiteSim source at `~/Projects/sitesim` is MIT (Copyright (c) 2026 SarahRoseLives) and is relicensed by the copyright owner under GPL-3.0-only for the SpectrumDesktop app. The TX-only port uses the author-owned native `src/p25` C4FM/frame/TSBK sources and a control-channel scheduler derived from `src/tx/ControlChannel`. The later RX phase may use `src/rx/P25Receiver` and (only if approved) `src/rx/VoiceRepeater` after clean-room review. The vendored `third_party/dsd-neo` (GPL-3.0-or-later) and `third_party/mbelib-neo` (GPL-2.0-or-later) are excluded; no source is copied or linked. The native `subscriber_test` helper uses GPL `libhackrf` and is not part of the web app. Any future voice/IMBE path must use the existing RadioFoundry MIT/ISC core or a clean-room implementation.
