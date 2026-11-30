# Signal Library

Personal signal-discovery library for SpectrumDesktop. Apps submit discovery
candidates through the shell; the shell owns the save dialog and the account
binding. This app browses, searches, edits, deletes, and opens saved discoveries.

## First release

- Server-backed records for signed-in accounts.
- Frequency, source app, signal type, modulation, bandwidth, timestamp, title,
  notes, tags, and app-specific metadata.
- Search by text, source app, tag, and frequency range.
- Free quota: 250 records. Premium quota: 10,000 records.
- No screenshots, IQ recordings, collections, sharing, or automatic capture yet.

## Security

The app has the `library` capability. Every library read and write is brokered
by the shell, which binds the session account and source app. The app never sees
another account's records or a direct database/API credential.
