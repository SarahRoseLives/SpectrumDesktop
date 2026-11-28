# Spectrum Trunking

## Status

Spectrum Trunking is a dynamic catalog app (`trunking`) for P25 Phase 1
trunked systems and conventional P25 voice channels. The current source
release is `0.2.0`, published to production as an admin-only candidate at 0%
rollout. Production users remain on the live `0.1.5` release at all/100% until
the `0.2.0` checklist is complete and promotion is approved.

Implemented:

- RTL-SDR input at 2.4 MS/s through the shell DeviceBroker (`sdr.rtl`) with
  131072-byte IQ blocks
- Bias-tee control, manual RTL gain, PPM correction, and a NAC lock
- P25 C4FM receive: CIC decimation, FM discriminator, RadioFoundry soft modem
  and framer
- Control-channel TSDU/TSBK decode: network status, RFSS status, identifier
  updates, secondary control channels, adjacent sites, group/unit voice grants
- Extended AMBTC network and RFSS status packets via `p25_mbt_status`
- Channel-number to frequency mapping from learned identifier updates
- Voice-channel handoff on a clear grant, with per-call deduplication and
  unit-to-unit `src -> dst` display
- P25 LDU1/LDU2 voice FEC and IMBE decode to 8 kHz PCM
- Return to the control channel on terminator, voice loss, or encryption
- Encrypted grants identified and not followed; encrypted voice is muted
- Scanner policy: `all`, `allow`, and `block` talkgroup filter modes,
  per-talkgroup labels, unit-call toggle, hold, skip (5-minute suppression),
  and a manual back-to-control action
- Control-channel supervision: after roughly 4 seconds without decoded blocks,
  the app cycles learned primary/SCCB channels, then retries the previous
  control channel, and locks on the first successful decode. Adjacent-site
  candidates are optional and off by default.
- Conventional mode: monitor one P25 voice channel without a control channel;
  calls, source/talkgroup, encryption state, NAC lock, and audio are shown
  without automatic retuning
- Per-account settings persistence for control/voice frequency, gain, bias tee,
  PPM, NAC, audio, volume, audio gain, receive mode, filter mode, unit calls,
  auto-control, adjacent candidates, and talkgroup labels/policies
- AudioWorklet playback with a 200 ms prebuffer, worklet-side volume/gain and
  soft limiting; the deprecated `ScriptProcessorNode` path is gone
- Live UI for control/site identity, sync state, grants, per-call counters,
  decoder log, and audio state
- IMBE decoder state is allocated in WASM
- The learned identifier plan, NAC, WACN, system, RFSS, and site survive
  control/voice retunes
- Serving-site identity is kept separate from adjacent-site broadcasts

Limitations:

- P25 Phase 1 FDMA only. Phase 2/TDMA voice is not supported.
- Simulcast/LSM equalization is not implemented.
- The control channel and voice channel are received one at a time; a call
  cannot be monitored while decoding another channel.
- Talkgroup filters only decide what is followed; other grants are still
  logged. Hold is session-only and applies to one talkgroup.
- Conventional mode monitors one manually entered channel and does not scan a
  conventional channel list.
- Emergency grants are highlighted but do not break into an active call.
- No recording, history database, or multi-receiver monitoring.
- Live encrypted-grant skipping has not been observed on the lab system; the
  logic is covered by tests.
- Conventional voice and control-channel reacquisition still need a live
  hardware pass with the lab channel plan.
- Production users remain on the live `0.1.5` release; `0.2.0` is an
  admin-only production candidate.

## P25 and licensing

The P25 physical layer, FEC, trunking signaling, and IMBE decoder are adapted
from [RadioFoundry](https://github.com/RadioFoundry/RadioFoundry) at commit
`5168a55` under the MIT license. The IMBE dequantizer and tables are
ISC-licensed mbelib work. The notices are shipped in the app and documented in
`docs/licensing.md`.

`dsd-neo` is a behavior/protocol reference only. No dsd-neo code is copied or
linked. The P25 wrapper, browser front end, scanner follower, AudioWorklet,
control-channel supervision, and UI are SpectrumDesktop code.

## Receive path

```text
RTL-SDR u8 IQ 2.4 MS/s (131072-byte blocks)
  -> CIC5 / 50 decimation to 48 kHz
  -> complex FM discriminator
  -> RadioFoundry soft modem (5 samples/symbol)
  -> P25 framer / NID / FEC
  -> TSDU/TSBK control decode, or LDU voice decode
  -> IMBE 8 kHz PCM -> AudioWorklet -> WebAudio
```

The control channel is tuned directly at its carrier. A grant names an
identifier and channel number; the learned identifier plan maps that to a voice
frequency. The app sends `forge:sdr:tune` to the shell, resets the decoder, and
follows the voice call. A terminator, encryption, signal loss, or no-voice
timeout returns to control. If control is lost, the app searches learned
primary and secondary control channels, then retries the previous control
channel so it cannot strand itself on a dead SCCB.

Conventional mode uses the same receive path with the decoder in voice mode
from the start. It does not retune or return automatically; it displays the
LDU link-control talkgroup/source and the LDU2 encryption state until the user
stops it.

## Scanner behavior

- Default filter: `all`. `allow` follows only explicitly allowed talkgroups;
  `block` follows everything except blocked talkgroups. Ignored grants still
  appear in the grants table and log.
- Hold: only the held talkgroup is followed. Release clears the hold without
  dropping an active call.
- Skip: ends the current call and suppresses that talkgroup for five minutes.
- Unit calls: displayed as `unit <dst> · src <source>`, followed when unit calls
  are enabled.
- Control supervision: `auto control` can be disabled. Search excludes adjacent
  sites unless `adjacent` is enabled.
- The active control channel is saved per account when reacquisition locks a
  new channel.

## Lab setup

- Control channel: `771.18125 MHz`
- RTL-SDR gain: `47.2 dB`
- Bias tee: on
- PPM: `0`
- NAC: `any`
- Sample rate: `2.4 MS/s`
- Audio: 8 kHz AudioWorklet, 200 ms jitter prebuffer, 80% default volume,
  4x default software gain
- Default filter: `all`

Validated on the attached RTL-SDR: control signaling decodes, including
`NAC 0x348`, `WACN 0xBEE00`, system `0x348`, and RFSS 2 sites. The `0.2.0`
control test passes with live blocks and NAC, and the optional live voice gate
observed decoded voice frames and a return to the control channel. Audio
playback itself still needs a listening check. The IMBE/voice path was also
checked against the public Sigidwiki sample
`P25_CQPSK-VC_91FE5105_IF.wav` in the earlier release. The sample is not
committed to the repository.

## Development

Build the WASM core and publish a local candidate:

```sh
bash apps/trunking-core/build_web.sh
go run ./services/api/cmd/forge-app publish apps/trunking-app --visibility admin --rollout 0
```

Checks and tests:

```sh
pnpm check
pnpm lint
pnpm build
pnpm test:e2e
FORGE_TRUNKING_HW=1 pnpm test:e2e apps/web/e2e/trunking.spec.ts --headed
FORGE_TRUNKING_HW=1 FORGE_TRUNKING_VOICE=1 pnpm test:e2e apps/web/e2e/trunking.spec.ts --headed
FORGE_TRUNKING_CONV_HW=1 FORGE_TRUNKING_CONV_HZ='<MHz>' pnpm test:e2e apps/web/e2e/trunking.spec.ts --headed
```

The hardware tests use the real DeviceBroker prompt in headed Chromium and do
not pre-open RTL Test. The voice gate waits for decoded voice frames and a
return to control. The conventional gate needs a known conventional P25 voice
channel.
