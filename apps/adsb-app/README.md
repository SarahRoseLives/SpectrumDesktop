# Spectrum ADSB

Clean-room 1090 MHz Mode S / ADS-B receiver. Uses RTL-SDR or Airspy IQ through the
shell DeviceBroker, decodes DF17/18 airborne position, identification, and velocity
messages in a Web Worker, and displays contacts on a map and table.

V1 is receive-only. It does not upload IQ or raw messages; decoded contacts are
emitted to Event Viewer as `adsb.aircraft` events. The decoder is original
SpectrumDesktop work based on published Mode S formats and constants; no dump1090
or other GPL decoder source is included.

The parser, CPR, velocity, and synthetic PPM demod tests run with:

```sh
node apps/adsb-app/check_adsb.mjs
```
