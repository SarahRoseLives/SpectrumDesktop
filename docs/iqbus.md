# SpectrumDesktop IQBus

## Status

Planned. The IQBus, its shell broker, Spectrum SDR VFO publishing, and the POCSAG app are not implemented yet.

This document is the design contract. Implementation must update it in the same change.

## Goal

Give local SpectrumDesktop apps a controlled way to consume a narrow IQ slice from a Spectrum SDR VFO without opening WebUSB or receiving raw hardware access.

The first consumer is a POCSAG pager decoder. Future consumers can be other digital-mode decoders.

## V1 decisions

- One shared Spectrum SDR VFO.
- The shell owns the bus, channel registry, capabilities, and fan-out.
- Spectrum SDR produces channelized VFO IQ; it does not republish raw hardware IQ.
- Consumer apps receive complex IQ over a per-subscriber `MessagePort`.
- IQ format is interleaved signed 16-bit little-endian complex samples (`ci16le`).
- Default slice sample rate is 25 kS/s; 50 kS/s is selectable for wider slices.
- The first publisher is Spectrum SDR with the `iqbus.publish` capability.
- Consumers declare `iqbus` and never receive `sdr.*` capabilities.
- The bus is free for all signed-in accounts.
- Catalog apps that declare either capability show an `IQ BUS` badge and match an IQ Bus filter.
- No Postgres, Go API, remote streaming, or network transport is involved.
- A SharedArrayBuffer ring is a later optimization, not V1.

## Architecture

```text
RTL-SDR / HackRF / Airspy / PlutoSDR
                 │
                 ▼
          shell DeviceBroker
                 │ raw IQ
                 ▼
      Spectrum SDR Web Worker
   shared front end + VFO channelizer
                 │ ci16le VFO slice
                 ▼
        shell IQBusBroker
     registry · authorization · fan-out
          │                 │
          ▼                 ▼
   POCSAG decoder     future consumers
```

The shell broker is the trust boundary. The Spectrum SDR app supplies channelized samples; consumer apps cannot access the SDR app, the hardware driver, or another account's channels directly.

## Channel model

Each published VFO is an ephemeral channel:

```text
id              stable for the producer app instance
sourceAppId     injected by the shell
sourceAppVersion
vfoId           stable within the producer session
label
centerHz        absolute VFO center frequency
bandwidthHz     slice passband
sampleRateHz    actual complex sample rate
format          ci16le in V1
state           starting | live | stale | stopped
subscribers     subscriber count visible to the producer
updatedAt
```

Example id: `spectrum-sdr:vfo-1:1f4c9a`.

The id and descriptor model support multiple VFOs later. V1 exposes one.

## Data contract

Frames are sent on the dedicated IQBus data port, not the general app control port.

```text
{
  type: "iq",
  channelId,
  seq,
  capturedAt,
  data: ArrayBuffer
}
```

Sample layout:

- `ci16le`
- interleaved I then Q
- little-endian signed 16-bit
- `sampleCount = data.byteLength / 4`
- samples are centered at the VFO frequency, not the hardware center

A descriptor update is sent when center, bandwidth, sample rate, or state changes. Consumers must reset their demodulator after a gap, descriptor change, or channel restart.

## Capability contract

Manifest capabilities:

- `iqbus.publish` — Spectrum SDR may create and update one published VFO.
- `iqbus` — a consumer may list and subscribe to published channels.

The shell enforces the capability before creating a channel or subscription. The source app identity is injected by the shell and never trusted from the app message.

The catalog treats either capability as an IQ BUS app.

## App messages

Producer, over the app control port:

```text
forge:iqbus:publish  { descriptor } → { channelId, port }
forge:iqbus:update   { channelId, descriptor }
forge:iqbus:stop     { channelId }
```

Producer frames, over the returned data port:

```text
{ type: "iq", seq, capturedAt, data }
```

Consumer, over the app control port:

```text
forge:iqbus:list      { } → { channels }
forge:iqbus:subscribe { channelId } → { channel, port }
forge:iqbus:unsubscribe { channelId }
```

Shell events:

```text
forge:iqbus:channel   channel updated or state changed
forge:iqbus:closed    channel stopped
forge:iqbus:dropped   frames were dropped; includes count
```

## Limits and backpressure

Initial guardrails:

- one published channel in V1
- up to 8 subscribers per channel
- maximum frame size 64 KiB
- per-subscriber queue cap 256 KiB
- drop oldest frames on overflow
- sequence gaps and dropped counts are reported to the consumer
- no retransmission; digital decoders must recover or show a gap

POCSAG at 25 kS/s produces about 100 kB/s, so a MessagePort relay is comfortably within budget.

## Spectrum SDR integration

Spectrum SDR adds a Radio-drawer **IQ Bus** section:

- `[ share VFO on IQ Bus ]`
- slice bandwidth
- 25 or 50 kS/s
- published/stopped state
- subscriber count

The DSP worker gets a dedicated channelizer tap for the shared VFO, separate from the audio demodulator. V1 may use one extra DDC. Multi-VFO work will replace this with a channel bank where each VFO has its own DDC and bus channel.

The active VFO descriptor updates when the VFO frequency, bandwidth, or sample rate changes.

## POCSAG app

Planned app: `pocsag`, version `0.1.0`, dynamic catalog `decode` app.

Capabilities:

```json
["iqbus"]
```

It must not declare `sdr.rtl`, `sdr.hackrf`, or any other hardware capability.

Scope:

- available VFO/channel picker
- auto, 512, 1200, and 2400 baud
- polarity/inversion control
- numeric and alpha messages
- address filtering
- message log with timestamp, address, function, and payload
- local-only settings and history
- clear failure state when no IQBus source is available

Deferred: multimedia messages, group paging, remote history, network transport.

## Catalog identification

Use the capability-derived interface system:

- show `IQ BUS` on Spectrum SDR and POCSAG tiles
- show `IQ BUS SOURCE` / `IQ BUS CONSUMER` in app details or tooltips
- add an IQ Bus filter alongside the existing hardware filters
- show IQ Bus role in Admin → App Catalog

This is a capability badge, not a hardware badge.

## Security

- Only `iqbus.publish` apps may create channels.
- Only `iqbus` apps may list or subscribe.
- Channels are scoped to the signed-in account and shell session.
- No raw USB control transfers are exposed.
- Apps cannot spoof `sourceAppId`, `channelId`, or capability role.
- Frame sizes, formats, channel ids, and queue limits are validated.
- No IQ reaches the Go API, Postgres, or the network.
- Producer close, app reload, logout, or shell teardown closes channels.
- Consumer close or reload unsubscribes and closes its port.
- POCSAG must fail closed without IQ Bus; it must not fall back to direct SDR access.
- Source app bundles remain copyable; the bus is not a DRM boundary.

## Failure behavior

- Producer stops: consumers receive `closed`; no automatic reconnect.
- VFO retunes: descriptor update; consumers reset as needed.
- Consumer is slow: frames drop; consumer sees a dropped count and a sequence gap.
- Producer queue grows: producer is slowed by the shell or current frame is dropped; never unbounded buffering.
- App reload: old channels and subscriptions are destroyed.
- No source available: POCSAG shows an empty-source state and instructions.

## Future work

- Multiple VFOs: expose each VFO independently; keep active demod and bus channels separate.
- SharedArrayBuffer ring: replace MessagePort data transport behind an `IqBusSource`/`IqBusSink` interface if measured throughput or latency requires it.
- Multiple subscribers across many apps.
- Optional channel recording and replay.
- More producers (for example a second receiver app) after capability review.

## Testing plan

- IQBus broker capability denial tests.
- Producer create/update/stop and consumer subscribe/unsubscribe tests.
- Multi-subscriber fan-out and slow-consumer drop tests.
- Catalog IQ BUS badge and filter tests.
- E2E using Spectrum SDR local IQ playback, no hardware:
  1. open Spectrum SDR with an IQ file
  2. publish the VFO
  3. open POCSAG
  4. verify channel discovery, subscription, metadata, and sample flow
- Synthetic POCSAG IQ fixture for decoder unit/integration tests.
- Optional RTL-SDR hardware smoke test after the no-hardware path passes.

## Implementation phases

1. Contract: add capability names, types, shell IQBusBroker, MessagePort request/response handlers, limits, and docs.
2. Spectrum SDR publisher: add the IQ Bus section, one VFO channelizer tap, `ci16le` frames, descriptor updates, and lifecycle.
3. POCSAG consumer: add the `pocsag` catalog app, channel picker, FSK/POCSAG decoder, message log, and address filtering.
4. Identification: add IQ BUS badge/filter and Admin capability display.
5. Tests and documentation: no-hardware E2E, synthetic POCSAG vectors, security tests, status/roadmap updates.

## Non-goals for V1

- multiple visible VFOs
- SharedArrayBuffer ring
- remote or network IQ streaming
- server-side recording or history
- premium gating
- raw hardware access for consumers
- POCSAG multimedia or group paging
