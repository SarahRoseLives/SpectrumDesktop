# Third-Party Notices

## rtlsdr.js browser driver

- Component: adapted RTL-SDR WebUSB driver
- Source: https://github.com/sandeepmistry/rtlsdrjs
- License: Apache-2.0
- Shipped: browser shell
- Location: `apps/web/src/lib/sdr/rtl-sdr.ts`
- License text: `apps/web/src/lib/sdr/rtlsdrjs.LICENSE`
- Modifications: converted to TypeScript/ESM, added typed WebUSB boundaries, explicit cleanup,
  R820T/R828D I2C address probing, diagnostic metadata, and ForgeDesktop RTL Test integration.

The original copyright notices and license text are retained. Do not remove them when editing the
driver.

## hackrf.js browser driver

- Component: adapted HackRF WebUSB driver
- Source: https://github.com/mildsunrise/hackrf.js
- License: MIT
- Shipped: browser shell
- Location: `apps/web/src/lib/sdr/hackrf.ts`
- License text: `apps/web/src/lib/sdr/hackrfjs.LICENSE`
- Modifications: converted to TypeScript/ESM, replaced Node USB with WebUSB, added typed
  buffers, diagnostic metadata, and ForgeDesktop HackRF Test integration.

## libairspy protocol reference

- Component: Airspy R2 / Mini WebUSB driver
- Source: https://github.com/airspy/airspyone_host/tree/master/libairspy
- License: BSD-3-Clause
- Shipped: browser shell
- Location: `apps/web/src/lib/sdr/airspy.ts`
- License text: `apps/web/src/lib/sdr/airspy.LICENSE`
- Modifications: converted the USB protocol, sample-rate discovery, gain presets, and
  streaming behavior to TypeScript/WebUSB with typed buffers, explicit cleanup, and
  ForgeDesktop metadata. No libusb or native host code is shipped.

The original copyright notices and BSD license text are retained. Do not remove them when editing
the driver.

## DECT WebAssembly core (upstream DeDECTive)

- Project: DeDECTive
- Source: https://github.com/SarahRoseLives/DeDECTive (commit `cac9b77`)
- License: MIT
- Shipped: compiled WebAssembly in the SpectrumDesktop DECT app (`dedective`)
- Source/build wrapper: `apps/dect-core/`
- License text: `apps/web/static/third-party/DeDECTive-MIT.txt`
- Notes: Original clean-room DECT implementation. gr-dect2 is acknowledged as a protocol reference only; no gr-dect2 source code is incorporated.

## OpenITC provenance

- Project: OpenITC
- Source: https://github.com/SarahRoseLives/OpenITC
- Original license: GPL-2.0-or-later
- Shipped: GPLv3 SpectrumDesktop WebAssembly core and dashboard
- Location: `apps/openitc-core/`, `apps/openitc-app/`
- Notes: Copyright owner relicensed the original channelizer/decoder for this
  bundle. Native GUI, librtlsdr, libusb, ZeroMQ, SQLite, GLFW, ImGui, and ImPlot
  code are not shipped.

## Spectrum TV: HackDVBS DVB-S encoder

- Component: DVB-S scrambling, RS(204,188), interleave, convolutional coding, QPSK mapping, RRC filter, and lookup tables
- Source: https://github.com/SarahRoseLives/HackDVBS
- License: GPL-3.0-only in this repository; upstream has no license file. Adapted and relicensed by the copyright owner.
- Shipped: browser JavaScript in the Spectrum TV dynamic app
- Location: `apps/tv-app/dvb-s-encoder.js`, `apps/tv-app/dvbs-tables.js`
- Notes: Ported to a Web Worker/ES modules. The 30-second DVB-S test transport was generated locally with FFmpeg from synthetic SMPTE bars and a sine tone; it is not copied from another project. The copyright owner permission and GPLv3 relicensing are recorded here.

## Esri World Imagery tiles

- Service: Esri World Imagery basemap tiles
- Shipped: requested at runtime by the OpenITC beacon map; not bundled
- Attribution: displayed in the map as `Tiles © Esri`

## Predict: satellite.js

- Component: SGP4/SDP4 orbital propagation and coordinate transforms
- Version: 7.2.0
- Source: https://github.com/shashwatak/satellite-js
- License: MIT
- Shipped: bundled browser JavaScript in the Predict app
- License text: `apps/predict-app/vendor/satellite.js.LICENSE`
- Modifications: vendored as an IIFE bundle exposing only the propagation,
  transforms, Doppler, sun, and shadow functions used by Predict.

## Predict: Leaflet

- Component: Leaflet map renderer
- Version: 1.9.4
- Source: https://leafletjs.com/
- License: BSD-2-Clause
- Shipped: bundled browser JavaScript/CSS in the Predict app
- License text: `apps/predict-app/vendor/leaflet.LICENSE`

## Predict: world map image

- Asset: Whole world - land and oceans 12000
- Source: https://commons.wikimedia.org/wiki/File:Whole_world_-_land_and_oceans_12000.jpg
- License: CC BY-SA 4.0
- Shipped: loaded from Wikimedia at runtime; not included in the app bundle.
  Attribution is visible in the map control.

## Spectrum Trunking: RadioFoundry P25 / mbelib IMBE

- Project: RadioFoundry
- Source: https://github.com/RadioFoundry/RadioFoundry (commit `5168a55`)
- License: MIT
- Shipped: compiled WebAssembly in the SpectrumDesktop Spectrum Trunking app (`trunking`)
- Source/build wrapper: `apps/trunking-core/`
- License text: `apps/trunking-app/LICENSE-RadioFoundry.txt`
- IMBE dequantizer/tables: mbelib, ISC, `apps/trunking-app/LICENSE-ISC.txt`
- Notes: P25 receive/FEC/trunking and IMBE code adapted from RadioFoundry. dsd-neo is a protocol/behavior reference only; no code is incorporated.

## InmarScope / JAERO / mbelib / libcorrect

- InmarScope: https://github.com/SarahRoseLives/InmarScope, GPL-3.0. The Inmarsat browser app uses its DDC, JAERO OQPSK/AeroL path, and AMBE wrapper.
- JAERO DSP: MIT, Copyright (c) 2015-2019 Jonathan Olds. Vendored under `apps/inmarsat-core/vendor/jaero_dsp/`.
- libcorrect: BSD-3-Clause, Copyright (c) 2016 Brian Armstrong.
- mbelib: ISC-style permissive grant, Copyright (C) 2010 mbelib Author. Used for AMBE 4800x3600 voice decoding.
- AMBE voice coding may be covered by patents; review commercial-use requirements before promoting voice beyond development.

## Go x/image

- Component: background image scaling (`golang.org/x/image/draw`)
- Source: https://pkg.go.dev/golang.org/x/image
- License: BSD-3-Clause
- Shipped: Go API server
- Usage: Premium background images are decoded and scaled to a bounded JPEG before storage.

## MeshCoreTRX

- Component: MeshCoreTRX PHY, MeshCore engine/build, identity, and LoRa modulation
- Source: https://github.com/SarahRoseLives/MeshCoreTRX (commit `bd424ff`)
- License: MIT
- Shipped: compiled WebAssembly in the MeshCoreTRX dynamic app
- Location: `apps/meshcore-trx-core/`, `apps/meshcore-trx-app/`
- Notes: Native libiio, Dear ImGui, GLFW, WAV writer, and desktop persistence are excluded. MeshCoreSniffer and orlp/ed25519 notices are retained in the app bundle.
