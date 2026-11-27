# KissConsole dynamic app

AX.25 packet console for SpectrumDesktop's catalog.

- Serial TNCs through the shell DeviceBroker / Web Serial.
- Bluetooth LE UART TNCs through Web Bluetooth; defaults to the Nordic UART
  service and permits custom service/write/notify UUIDs.
- Bluetooth Classic SPP must be paired and exposed by the OS as a serial port,
  then selected through the serial transport.
- KISS FEND/FESC framing and AX.25 UI encode/decode.
- TX/RX/KISS log, frame compose, clear, and export.

The app is sandboxed and never touches `navigator.serial` or
`navigator.bluetooth` directly.

Build/publish:

```sh
go run ./services/api/cmd/forge-app publish apps/kiss-app --visibility admin --rollout 0
```
