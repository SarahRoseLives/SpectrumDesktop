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
