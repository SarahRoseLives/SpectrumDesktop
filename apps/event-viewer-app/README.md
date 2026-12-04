# Event Viewer

Dynamic SpectrumDesktop catalog app for account-scoped decoder event history.

It uses the `eventlog` shell capability to list, inspect, clear, and save events to Signal Library. Selected events keep their original decoder source app; the shell opens the normal Signal Library save dialog. Source
decoder apps use `eventlog.write`; the shell binds source app identity. Events are
stored in Postgres and retained for 30 days on free accounts and 90 days on
Premium, with 100,000/300,000 event safety caps.

No IQ, audio, or binary payloads are stored. The app is published admin-only until
the event contract and decoder adapters are validated.
