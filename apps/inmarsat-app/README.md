# Inmarsat

Inmarsat is the SpectrumDesktop L-band IQ and Aero voice app.

## Current implementation

- Local WAV PCM IQ input, 8-bit or 16-bit stereo, including WAVE_FORMAT_EXTENSIBLE.
- Filename center-frequency parsing plus a manual center override.
- Click-to-tune spectrum marker for the decoder channel.
- Real-time paced IQ playback with FFT spectrum and scrolling waterfall.
- SDR-style wheel zoom, drag pan, double-click fit, and click-to-place decoder tuning.
- Aero 8400 OQPSK decode through the InmarScope decoder core.
- AMBE 4800x3600 voice decode through mbelib to 8 kHz PCM with live Web Audio playback.
- Voice summary events sent to Event Viewer through `eventlog.write`.
- File slicing and processing in a Web Worker; IQ and audio stay on the device.

## Next

- Inmarsat-C/EGC decoding and normalized Aero message data.
- Recording and per-call playback controls.
- Live RTL-SDR, Airspy, and HackRF sources through the shell DeviceBroker.

## License

GPL-3.0-only. See `LICENSE` and `NOTICE.md`.
