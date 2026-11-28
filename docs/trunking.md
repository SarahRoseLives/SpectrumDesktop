# Spectrum Trunking

## Status

Spectrum Trunking is a dynamic catalog app (`trunking`) for P25 Phase 1
trunked systems. The first source release is `0.1.5`; it is published to production as an
admin-only candidate at 0% rollout.

Implemented:

- RTL-SDR input at 2.4 MS/s through the shell DeviceBroker (`sdr.rtl`)
- Bias-tee control, default on for the lab antenna
- Manual RTL gain, default 47.2 dB
- P25 C4FM receive: CIC decimation, FM discriminator, RadioFoundry soft modem
  and framer
- Control-channel TSDU/TSBK decode: network status, RFSS status, identifier
  updates, secondary control channels, group/unit voice grants
- Channel-number to frequency mapping from learned identifier updates
- Voice-channel handoff on a clear grant
- P25 LDU1/LDU2 voice FEC and IMBE decode to 8 kHz PCM
- Return to the control channel on terminator or voice loss
- Encrypted grants identified and not followed
- Live UI for control/site identity, grants, decoder log, and audio state
- IMBE decoder state is allocated in WASM (the initial null state caused silent voice output)
- Voice audio defaults to 4x software gain with a tanh soft limiter; the volume slider remains independent
- A lost voice-channel sync no longer ends the call immediately; a no-voice timeout returns to control
- The learned identifier plan, NAC, WACN, system, RFSS, and site survive control/voice retunes

Limitations:

- P25 Phase 1 FDMA only. Phase 2/TDMA voice is not supported.
- Phase 1 conventional voice is decoded only after following a trunked grant;
  there is no conventional-channel mode yet.
- Simulcast/LSM equalization is not implemented.
- The control channel and voice channel are received one at a time; a call
  cannot be monitored while decoding another channel.
- Voice and grant-follow hardware validation is still pending.
- No recording, history database, talk-group filtering, or scanner hold.

## P25 and licensing

The P25 physical layer, FEC, trunking signaling, and IMBE decoder are adapted
from [RadioFoundry](https://github.com/RadioFoundry/RadioFoundry) at commit
`5168a55` under the MIT license. The IMBE dequantizer and tables are
ISC-licensed mbelib work. The notices are shipped in the app and documented in
`docs/licensing.md`.

`dsd-neo` is a behavior/protocol reference only. No dsd-neo code is copied or
linked. The P25 wrapper, browser front end, control-channel follower, and UI are
SpectrumDesktop code.

## Receive path

```text
RTL-SDR u8 IQ 2.4 MS/s
  -> CIC5 / 50 decimation to 48 kHz
  -> complex FM discriminator
  -> RadioFoundry soft modem (5 samples/symbol)
  -> P25 framer / NID / FEC
  -> TSDU/TSBK control decode, or LDU voice decode
  -> IMBE 8 kHz PCM -> WebAudio
```

The control channel is tuned directly at its carrier. A grant names an
identifier and channel number; the learned identifier plan maps that to a voice
frequency. The app sends `forge:sdr:tune` to the shell, resets the decoder, and
follows the voice call. A terminator, signal loss, or no-voice timeout returns
to control.

## Lab setup

- Control channel: `771.18125 MHz`
- RTL-SDR gain: `47.2 dB`
- Bias tee: on
- Sample rate: `2.4 MS/s`
- Audio: 8 kHz PCM, 200 ms jitter prebuffer, 80% default volume, 4x default software gain

Validated on the attached RTL-SDR: control signaling decoded, including
`NAC 0x348`, `WACN 0xBEE00`, system `0x348`, and RFSS 2 sites. A live grant
caused the app to retune and decode LDU1 link control; live audio still needs a
clear call long enough to verify playback end to end.

The IMBE/voice path was also checked against the public Sigidwiki sample
`P25_CQPSK-VC_91FE5105_IF.wav` (24 kHz, 24-bit stereo IQ). The native decoder
path decoded LDU1/LDU2 with `ALGID 0x80` (clear), 702 voice frames, and
non-zero PCM. The compiled app WASM path, fed the same sample upsampled to
2.4 MS/s, decoded 243 voice frames in six seconds (`LDU1 14`, `LDU2 13`,
38,880 PCM samples, RMS 4869, peak 32768). The sample is not committed to the
repository. The first live calls showed speech fragments because the app
returned to control on the first lost sync; the voice-loss path now waits for
the no-voice timeout instead.

## Development

Build the WASM core and publish a candidate:

```sh
bash apps/trunking-core/build_web.sh
go run ./services/api/cmd/forge-app publish apps/trunking-app --visibility admin --rollout 0
```

Hardware test:

```sh
FORGE_TRUNKING_HW=1 pnpm test:e2e apps/web/e2e/trunking.spec.ts --headed
```
