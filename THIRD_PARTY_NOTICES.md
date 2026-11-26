# Third-Party Notices

## rtlsdr.js browser driver

- Component: adapted RTL-SDR WebUSB driver
- Source: https://github.com/sandeepmistry/rtlsdrjs
- License: Apache-2.0
- Shipped: browser shell
- Location: `apps/web/src/lib/sdr/rtl-sdr.ts`
- License text: `apps/web/src/lib/sdr/rtlsdrjs.LICENSE`
- Modifications: converted to TypeScript/ESM, added typed WebUSB boundaries, explicit cleanup,
  R820T/R828D I2C address probing, diagnostic metadata, and ForgeDesktop RTL Test integration.

The original copyright notices and license text are retained. Do not remove them when editing the
driver.

## hackrf.js browser driver

- Component: adapted HackRF WebUSB driver
- Source: https://github.com/mildsunrise/hackrf.js
- License: MIT
- Shipped: browser shell
- Location: `apps/web/src/lib/sdr/hackrf.ts`
- License text: `apps/web/src/lib/sdr/hackrfjs.LICENSE`
- Modifications: converted to TypeScript/ESM, replaced Node USB with WebUSB, added typed
  buffers, diagnostic metadata, and ForgeDesktop HackRF Test integration.

## DeDECTive WebAssembly core

- Project: DeDECTive
- Source: https://github.com/SarahRoseLives/DeDECTive (commit `cac9b77`)
- License: MIT
- Shipped: compiled WebAssembly in the DeDECTive ForgeDesktop app
- Source/build wrapper: `apps/dect-core/`
- License text: `apps/web/static/third-party/DeDECTive-MIT.txt`
- Notes: Original clean-room DECT implementation. gr-dect2 is acknowledged as a protocol reference only; no gr-dect2 source code is incorporated.
