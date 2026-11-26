# ForgeDesktop DeDECTive

## Status

DeDECTive is the first DECT integration. It is MIT clean-room software.

Current implementation is a **narrowband DECT probe** inside ForgeDesktop:

- US/EU DECT channel selection
- HackRF RX at 4.608 MS/s through DeviceBroker (LNA 32 / VGA 20 and native-style baseband filter selection)
- DeDECTive WebAssembly decoder core
- packet/part/voice counters
- G.721 RFP/PP mixed PCM output through a continuous 8 kHz WebAudio ring buffer with 200 ms jitter prebuffer and adjustable gain
- audio state and automatic audio start on capture
- admin-only while the full app and legal review are finished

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

The compiled core is in `apps/web/static/dect/`. Rebuild it with:

```sh
DEDECTIVE_SRC=/path/to/DeDECTive bash apps/dect-core/build_web.sh
```

The app is admin-only while it remains a narrowband probe; that is a product
rollout decision, not a licensing restriction.

## Audio troubleshooting

- Voice parts only exist during a call; idle handsets send packets/beacons but no voice.
- Encrypted DECT calls can show voice frames but no intelligible audio. Disable
  encryption on the test handsets for lab decoding.
- Use `[ test audio ]` to verify the browser output path. A silent test tone is a
  browser/OS audio problem, not a DECT decode problem.
- DECT G.721 PCM can be low-amplitude; the web app mixes RFP/PP and applies an
  32× WebAudio gain. The log reports the first PCM peak.
- The app reports `audio: running/suspended`; use `[ enable audio ]` if suspended.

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
             -> ForgeDesktop DECT probe / WebAudio
```

The probe is currently a trusted built-in app and admin-only. The final
DeDECTive app should move to the catalog on the app origin. That requires the
cross-origin DeviceBroker IQ stream/capability bridge.

## Next

1. Port the existing DeDECTive ImGui/SDL2 UI to Emscripten/WebGL2.
2. Add the cross-origin DeviceBroker IQ stream for the catalog app.
3. Wire RFP/PP audio mixing to WebAudio.
4. Add call following and live channel hopping.
5. Publish source and move the app out of the admin-only built-in probe.
6. Optimize full-band scanning with WASM threads/SIMD, or keep it deferred.
