# DeDECTive dynamic app

MIT clean-room DECT probe packaged for the ForgeDesktop app catalog.

This app runs on the separate app origin and receives HackRF IQ from the shell DeviceBroker over a MessagePort. It does not access WebUSB directly.

Build/publish:

```sh
go run ./services/api/cmd/forge-app publish apps/dect-app --visibility admin --rollout 0
```

Promote the release from Admin → App Catalog when ready.
