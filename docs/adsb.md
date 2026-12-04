# Spectrum ADSB

Spectrum ADSB (`adsb`) is a receive-only 1090 MHz Mode S / ADS-B decoder for
RTL-SDR and Airspy. It uses the shell DeviceBroker for IQ and runs the
demodulator and decoder in a Web Worker.

## Status

V1 is deployed as `adsb@0.1.0`, an admin-only production candidate at 0%. The parser, CPR, velocity, and synthetic PPM demodulator tests
pass at 2.4, 3.0, and 4.0 MS/s. There is currently no 1090 MHz capture in
`~/IQ`; the available captures are 162.55 MHz, 1621.617836 MHz, 771.182500 MHz,
910.525 MHz, 915.525 MHz, and 439.988 MHz. Real 1090 MHz RF reception therefore
still needs a hardware capture.

## Scope

- 1090 MHz receive only.
- RTL-SDR and Airspy input through the shell DeviceBroker.
- Mode S DF17/DF18 ADS-B messages.
- Aerial position, callsign/category, and airborne velocity.
- Aircraft table and Leaflet world map.
- Automatic Event Viewer contact events.
- No transmit, raw IQ upload, multilateration, or aircraft-photo enrichment.
- Surface-position, squitter, and Comm-B decoding are future work.

## Decoder

`apps/adsb-app/adsb.js` contains the clean-room decoder:

1. Convert u8 or `u16le12` IQ to magnitude.
2. Resample/stream to 4 MS/s.
3. Detect the 8 µs Mode S preamble.
4. Slice the 112 PPM bits.
5. Verify the Mode S 24-bit CRC (`0xFFF409`).
6. Parse DF17/18 identification, airborne position, and velocity fields.
7. Decode CPR globally when an even/odd pair is available within 10 seconds.

No dump1090 or other GPL decoder source is copied or linked. Published Mode S
formats and constants are used as the protocol reference.

## Event Viewer

Every new contact and at most one update per aircraft per 10 seconds emits an
`adsb.aircraft` event with ICAO, callsign, position, altitude, ground speed,
track, vertical rate, and the raw Mode S frame. The app declares
`eventlog.write` and uses `apps/shared/event-log.js`.

## UI

- Start/stop 1090 MHz reception.
- RTL-SDR or Airspy source. RTL uses 2.4 MS/s; Airspy requests 10 MS/s (R2) or the nearest supported rate (Mini), then resamples to 4 MS/s in the worker.
- Bias-tee toggle.
- Message, aircraft, positioned-aircraft, and message-rate counters.
- Contact table with altitude, speed, track, vertical rate, and age.
- Map markers with high-contrast callsign tooltips on a zoomable OpenStreetMap tile layer (attribution included).

## Local settings

The source and bias-tee preference are stored in account-keyed app-origin local
storage. There is no cloud settings adapter yet.

## Testing

```sh
node apps/adsb-app/check_adsb.mjs
pnpm test:e2e apps/web/e2e/adsb.spec.ts
```

The Node check uses known valid ADS-B frames for callsign, CPR position, and
velocity, then a synthetic PPM IQ stream at 2.4/3/4 MS/s. The Playwright test
loads the app and checks the receiver controls.
