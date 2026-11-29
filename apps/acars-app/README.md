# ACARS

Multi-channel VHF ACARS receiver for SpectrumDesktop. It captures one RTL-SDR
bandpass around the selected channels, extracts each channel with a complex
NCO + integrate-and-dump, demodulates the AM-MSK signal, and parses ACARS
frames locally.

## Current scope

- Up to 8 channels within a 2 MHz bandpass.
- Defaults: 131.525, 131.725, 131.825 MHz.
- RTL-SDR at 2.4 MS/s, active channel extraction at 12.5 kS/s.
- ACARS AM-MSK / NRZI demodulation and ARINC-style message parsing.
- RTL bias tee enabled by default for an inline LNA; live-toggleable.
- Receive only; no transmit.

No acarsdec source is included. See `docs/acars.md` for the signal path and
provenance.
