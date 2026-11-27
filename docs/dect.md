# SpectrumDesktop DeDECTive

## Status

DeDECTive is the first DECT integration. It is MIT clean-room software.

Current implementation is a **dynamic catalog app** with a narrowband DECT probe:

- US/EU DECT channel selection
- HackRF RX at 4.608 MS/s through DeviceBroker (LNA 32 / VGA 20 and native-style baseband filter selection)
- DeDECTive WebAssembly decoder core
- packet/part/voice counters
- G.721 RFP/PP mixed PCM output through a continuous 8 kHz WebAudio ring buffer with 200 ms jitter prebuffer and adjustable gain
- audio state and automatic audio start on capture
- dev/live catalog releases; live at 100% after promotion

The full DeDECTive ImGui/SDL2 UI is not ported yet. The existing DeDECTive
GUI remains the reference for the next step.

## Provenance and license

DeDECTive is distributed under **MIT**. The DECT implementation is original
clean-room work. [gr-dect2](https://github.com/pavelyazev/gr-dect2) is
acknowledged as a protocol reference only; no gr-dect2 source code is
incorporated.

- DeDECTive source: https://github.com/SarahRoseLives/DeDECTive
- Web wrapper source: `apps/dect-core/`
- License text: `apps/web/static/third-party/DeDECTive-MIT.txt`
- Notices: `THIRD_PARTY_NOTICES.md`

The compiled core and app bundle are in `apps/dect-app/`. Rebuild it with:

```sh
DEDECTIVE_SRC=/path/to/DeDECTive bash apps/dect-core/build_web.sh
```

The narrowband probe is published as a dynamic catalog app and is live to all
users. Develop updates as a DEV release, test in the admin account, then promote
to LIVE from Admin → App Catalog. This is a product rollout choice, not a
licensing restriction.

## Audio troubleshooting

- Voice parts only exist during a call; idle handsets send packets/beacons but no voice.
- Encrypted DECT calls can show voice frames but no intelligible audio. Disable
  encryption on the test handsets for lab decoding.
- Audio starts when capture starts. If the browser reports `audio: suspended`,
  interact with the page or click Start again to resume the AudioContext.
- DECT G.721 PCM can be low-amplitude; the web app mixes RFP/PP and applies an
  adjustable WebAudio gain, default 8× (`1–32×`). The log reports the first PCM
  peak.

## Technical findings

Measured 2026-11-26 against a HackRF One and two live DECT test phones.

- Narrowband 4.608 MS/s: 1 second of IQ processed in **~0.28 seconds**.
- Narrowband voice capture produced **299 packets**, **186 G.721 voice frames**,
  and **14,880 PCM samples**.
- DECT voice encryption is not decoded. Encrypted handsets can show voice frames
  without intelligible audio; disable encryption for lab tests.
- Full-band 18.432 MS/s: 2 seconds of IQ took **~9.9 seconds** in single-thread
  WASM. Full-band scanning is deferred until threading/SIMD optimization.
- US DECT channels observed active: 0–5 and 8.

## Architecture

```
DeviceBroker -> HackRF WebUSB lease (16 ordered concurrent bulk-IN transfers) -> 4.608 MS/s IQ
             -> DeDECTive WASM narrowband core
             -> packet/part/voice counters + 8 kHz PCM
             -> SpectrumDesktop DECT probe / WebAudio
```

The app is at `apps/dect-app/`, published as the dynamic catalog app `dedective`.
The shell DeviceBroker streams HackRF IQ to the app iframe over a MessagePort
using the `sdr.hackrf` capability. The current release is live to all users;
future versions publish as DEV first, then promote to LIVE from Admin → App
Catalog.

## Next

1. Port the existing DeDECTive ImGui/SDL2 UI to Emscripten/WebGL2.
2. Validate the dynamic DeviceBroker bridge and voice/audio with an attached SDR.
3. Add call following and live channel hopping.
4. Optimize full-band scanning with WASM threads/SIMD, or keep it deferred.
