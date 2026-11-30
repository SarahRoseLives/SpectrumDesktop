# KissConsole dynamic app

AX.25 packet console for SpectrumDesktop's catalog.

- Serial TNCs through the shell DeviceBroker / Web Serial.
- Bluetooth LE UART TNCs through Web Bluetooth; defaults to the Nordic UART
  service and permits custom service/write/notify UUIDs.
- Bluetooth Classic SPP must be paired and exposed by the OS as a serial port,
  then selected through the serial transport.
- KISS FEND/FESC framing and AX.25 encode/decode.
- Connected AX.25 sessions with SABM/UA/DISC, I-frame sequencing, RR acknowledgements, retry timers, and a window of one.
- Unconnected AX.25 UI frame compose and send.
- TX/RX/KISS log, clear, and export.
- No APRS-specific behavior. Spectrum APRS will be a separate app.

The app is sandboxed and never touches `navigator.serial` or
`navigator.bluetooth` directly.

Build/publish:

```sh
go run ./services/api/cmd/forge-app publish apps/kiss-app --visibility admin --rollout 0
```
