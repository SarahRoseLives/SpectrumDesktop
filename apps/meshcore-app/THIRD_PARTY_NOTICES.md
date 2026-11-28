# Third-party notices

## MeshCoreSniffer

The WebAssembly PHY/FEC, MeshCore packet parser, SHA-256/HMAC/AES primitives,
and advert parsing are adapted from MeshCoreSniffer at commit `99a0590`
(Copyright (c) 2026 meshcore_lora contributors), licensed under MIT. The full
license is in `licenses/MeshCoreSniffer-MIT.txt`. The vendored source lives in
`apps/meshcore-core/`.

The native RTL-SDR wrapper, ImGui/GLFW/SQLite GUI, tile cache, and WAV I/O are
not included. RTL-SDR IQ is provided by the SpectrumDesktop shell
DeviceBroker, so no GPL librtlsdr/libusb code is linked into this bundle.

## Ed25519

The Ed25519 verifier in `apps/meshcore-core/src/ed25519` is Copyright (c) 2015
Orson Peters and is distributed under the zlib license. See
`licenses/ed25519-zlib.txt`.

## Leaflet

The vendored map library is Leaflet 1.9.4, Copyright (c) 2010-2023 Volodymyr
Agafonkin and CloudMade, licensed under BSD-2-Clause. See
`licenses/Leaflet-BSD-2-Clause.txt`.

## World map

The background map is the Wikimedia Commons “Whole world - land and oceans
12000” image, loaded at runtime under CC BY-SA 4.0 with visible attribution in
the map control.
