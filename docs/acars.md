# ACARS

## Status

ACARS (`acars`) is a local/admin-only dynamic `decode` catalog app (`0.1.0`) for
VHF ACARS reception on RTL-SDR. It is receive-only.

## Signal path

```text
RTL-SDR 2.4 MS/s u8 IQ around the channel group
  -> per-channel complex NCO
  -> integrate-and-dump decimation to 12.5 kS/s
  -> AM envelope with DC tracking
  -> 1800 Hz MSK demodulator, 2400 baud, NRZI
  -> ARINC-style ACARS frame parser
```

The defaults are **131.525, 131.725, 131.825 MHz**, centered at 131.675 MHz.
The admin/user can enter 1-8 channels in the toolbar; the group must fit inside
the 2 MHz RTL bandpass. The RTL bias tee defaults **on** for an inline LNA and
can be toggled live.

## Protocol notes

- ACARS VHF uses AM-MSK at 2400 baud, 1800 Hz center, 1200/2400 Hz tones.
- The data is NRZI and framed with SYN, SOH, body, ETX, CRC, DEL.
- The parser exposes mode, tail/address, ACK/NAK, label, block id, text, raw
  bytes, and the two CRC bytes. The first parity bit is intentionally not used
  for display.
- The supplied Sigidwiki `ACARS_IQ.wav` sample was used as a clean-room test
  fixture; our decoder produced the expected traffic (`VQ-BKV`, `TC-JSN`,
  `VQ-BRE`) without copying acarsdec source.

## Limits

- No ACARS-over-satellite/Aero, VDL Mode 2, CPDLC/ADS-C reassembly, or uplink
  filtering yet.
- No FSK/PSK protocol expansion beyond VHF ACARS AM-MSK.
- Channel extraction uses a simple integrate-and-dump; adjacent-channel and
  strong-signal overload behavior still need real-RF validation.
- Export/history are not implemented.

## Provenance

`acars.js`, `acars-worker.js`, and the UI are SpectrumDesktop original code.
`acarsdec` was used only as a behavioral reference for VHF ACARS; no acarsdec
source is copied or linked. See `docs/licensing.md`.
