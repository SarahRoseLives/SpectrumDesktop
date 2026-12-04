# Spectrum SDR dynamic app

Proprietary SDR client for SpectrumDesktop's dynamic app catalog.

- RTL-SDR (`sdr.rtl`), HackRF (`sdr.hackrf`), Airspy R2/Mini (`sdr.airspy`), and PlutoSDR/PlutoSDR+ (`sdr.pluto`) through the shell DeviceBroker
- Source dropdown for RTL-SDR, HackRF, Airspy R2, Airspy Mini, or PlutoSDR+, with source-specific controls.
- HackRF sample rates from 5 to 20 MS/s, plus 2.4 and 2.048 MS/s; Airspy firmware rates (R2 10/2.5 MS/s, Mini 6/3 MS/s); PlutoSDR 3.84/1.92/0.96 MS/s; RTL-SDR 2.4, 2.048, and 1.024 MS/s.
- HackRF uses larger USB/worker blocks to sustain higher sample rates.
- Live RTL and Airspy bias tee control through the DeviceBroker; off by default, with a 5 V antenna-port warning.
- Signed HackRF i8, Airspy 12-bit u16, and PlutoSDR signed 12-bit int16 IQ are converted to the DSP core’s centered u8 format in the audio worker.
- Dear ImGui-style Source and Radio drawers with radio-button mode selection for AM, NFM, WFM, USB, and LSB.
- SSB uses a 257-tap complex sideband filter with a 300 Hz lower edge, 2.4 kHz default bandwidth (3 kHz selectable), slow AGC, and one-sided spectrum passband shading.
- Waterfall panning shifts the visible FFT immediately and coalesces hardware retunes so the display catches up instead of replaying a drag backlog.
- RTL IQ is streamed over a MessagePort; the app never opens WebUSB directly.
- DSP is compiled to WASM in `apps/sdr-core`.
- AM/NFM/WFM/USB/LSB receiver with a draggable software VFO on the spectrum and drag-to-pan center tuning on the waterfall, spectrum, waterfall, squelch, and AudioWorklet output. Squelch uses pre-demod channel power with hysteresis; it is not driven by AGC-normalized audio RMS.
- FFT height and dB zoom are mouse-adjustable; the waterfall uses incremental scrolling.
- A large 12-digit VFO readout in the app header supports scroll-to-tune, click (+ one step), right-click (− one step), Shift for 10 steps, and arrow keys. Leading insignificant digit groups are dimmed; the readout follows spectrum/waterfall tuning and the Radio frequency input.
- Records device-native IQ to a local RF64 WAV with Spectrum SDR metadata. The shell owns the save picker and writable file handle because a cross-origin app iframe cannot open the File System Access picker; IQ chunks cross the app MessagePort and are written by the shell. Nothing is uploaded to the server.
- `IQ file` is a source in the Source drawer. Selecting it hides hardware source controls and shows the open/playback controls; recording controls remain visible for live hardware sources. Playback opens a local `.wav`, raw IQ file, or GNU Radio complex float file with the File API, streams it through the same DSP/audio/spectrum pipeline in real time, and supports pause, stop, seek, and sample-rate/format overrides for raw files. WAV playback reads the custom metadata chunk when present and falls back to standard 8/16-bit PCM or 32-bit float detection.
- The Radio drawer can publish this VFO as one IQ Bus channel (`iqbus.publish`). The DSP worker extracts a `ci16le` slice through a dedicated DDC (50 kS/s default, 25 kS/s selectable), reports the actual output rate, and sends frames to decoder apps through the shell broker; no consumer receives SDR hardware access.
- DEV releases are admin-only; promote through Admin → App Catalog when tested.

The visible app and WASM are client-delivered and technically inspectable even
though the source is private. Paid access must eventually be gated server-side.

Build the DSP and app:

```sh
bash apps/sdr-core/build_web.sh
go run ./services/api/cmd/forge-app publish apps/sdr-app --visibility admin --rollout 0
```
