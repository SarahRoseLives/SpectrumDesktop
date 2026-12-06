# Inmarsat Notices

Inmarsat is part of SpectrumDesktop and is licensed GPL-3.0-only. See the
repository `LICENSE`.

## InmarScope

- Source: https://github.com/SarahRoseLives/InmarScope
- License: GPL-3.0
- Used: DDC, JAERO OQPSK demodulation, AeroL framing, and the AMBE decoder wrapper.
- The browser port keeps only the decoder path. Native ImGui/GLFW, SDR
  libraries, SQLite, WebView2, and the native UI are excluded.

## JAERO DSP and libcorrect

- JAERO DSP: https://github.com/jonti/jaero, MIT
- libcorrect: https://github.com/quiet/libcorrect, BSD-3-Clause
- License texts: `apps/inmarsat-core/vendor/jaero_dsp/LICENSE` and
  `apps/inmarsat-core/vendor/jaero_dsp/libcorrect/LICENSE`.

## mbelib

- Project: mbelib
- License: ISC-style permissive grant
- Used for AMBE 4800x3600 voice decoding to 8 kHz PCM.
- License notice: `apps/inmarsat-core/vendor/mbelib/mbelib.h`.

## AMBE patent notice

AMBE voice coding may be covered by patents. The InmarScope AMBE decoder carries
an educational-use notice. Review patent and commercial-use requirements before
promoting voice decoding beyond development testing.
