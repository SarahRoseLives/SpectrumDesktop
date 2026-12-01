# POCSAG dynamic app

Proprietary POCSAG pager decoder for SpectrumDesktop.

- Declares only the `iqbus` capability and never opens WebUSB or requests `sdr.*`.
- Lists published IQ Bus VFO channels, subscribes over a dedicated MessagePort, and acknowledges each `ci16le` frame.
- Reproduces the DDC descriptor's actual sample rate, including the ~25.6 kS/s rate produced for a 25 kS/s request at 1.024 MS/s.
- Decodes POCSAG at auto/512/1200/2400 baud with automatic normal/inverted polarity, BCH(31,21) correction, partial-page recovery, and repeated-phase majority filtering.
- Displays numeric and alpha payloads with timestamp, address, function bits, and baud; address-prefix filtering and a local clearable log are included.
- No IQ, decoded text, or history is uploaded.

The decoder and BCH/payload mapping are clean-room SpectrumDesktop code based on
published POCSAG constants. No GPL pager-decoder source or tables are copied or
linked. See `docs/iqbus.md` for the bus contract and source provenance.

The synthetic no-hardware IQ Bus E2E is `apps/web/e2e/iqbus.spec.ts`. The Sigidwiki `POCSAG_IQ.wav` reference decodes the expected alpha page at the default VFO with the 50 kS/s slice; the real 439.9875 MHz capture decodes `PORTAPACK` at 1200 baud.
