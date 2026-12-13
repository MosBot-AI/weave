# Weave HTTP, events and voice

[简体中文](transport-zh.md) · [OpenAPI 3.1](../packages/mobile-api/openapi.json) · [Swift example](../examples/client/WeaveClient.swift) · [Device authorization](device-access.md)

DSH verifies the local owner. The optional HTTPS gateway authenticates devices separately. Never transfer owner credentials to a device. Send the exact Origin and a fresh `Idempotency-Key` per write, reused only for identical retries. Current HTTP paths have the prefix `/api/v1/weave`. Use the generated contract for request shapes. A device can access only granted resources. Handoffs and draft approval decisions are owner-only. Local approvals never send anything externally.

## Progress

Read `GET /snapshot` first. Open `GET /events?cursor=N` with its cursor. Each unnamed SSE message has a monotonic ID and a Progress object. Fetch the referenced task to see authorized output. Reconnect after the last contiguous ID. `Last-Event-ID` takes precedence. On `reset` retrieve a new snapshot before subscribing. Renew an expired device session over HTTPS, then reconnect. Revocation invalidates both cookies and active streams.

## Local speech protocol v1

With speech permission, `GET /home` lists local IDs and status in `speechModels` in host order, without file paths. Batch requests may select a configured ID via `X-Weave-Speech-Model`. Streaming accepts an optional `model` in `start` and retains it across resume. Omission selects the first entry. Failure never switches engines automatically. See [local speech](local-speech.md).

Connect to `/api/v1/weave/voice/stream` over WSS on the gateway or same-origin WS on owner loopback. A device needs the speech grant. Start with:

```json
{"type":"start","version":1,"location":"host-local","format":{"codec":"pcm16le","sampleRate":16000,"channels":1}}
```

- `started` returns an opaque `utterance_id`. Binary messages contain a four-byte unsigned big-endian sequence starting at 1, then 10–250 ms of signed little-endian PCM16. Supported rates are 16, 32 and 48 kHz with one or two channels. Maximum duration is 60 seconds.
- `ack` gives the highest contiguous `through`, missing indices and available capacity. Keep at most 12 unacknowledged frames. On disconnect, use `{"type":"resume","utterance_id":"…"}` within 10 seconds on the same principal. Re-send only missing or unacknowledged frames. A cancelled, expired or revoked recording cannot resume.
- `pause` is a hint. `asr_partial` describes a provisional sliding window. `{"type":"finish","last":31}` requests the full pass after 31 frames. `asr_final` includes a revision. Confirm the exact revision with `{"type":"confirm","revision":2}`, substituting the actual number. `confirmed` means a draft only. `{"type":"cancel"}` discards work. Connections expire after 120 seconds.
- `missing_frames` needs retransmission, `backpressure` asks for a smaller window and `stale_confirmation` requires the latest candidate. For invalid format, session loss or timeout, discard buffered audio. Never route audio to a different provider automatically.

Push defaults off. An owner-configured `pushEndpoint` accepts HTTPS or local loopback HTTP. Only a generic availability notice is sent for a new inbox delivery. It excludes the body, identifiers and sources. A lost acknowledgment stays uncertain without automatic retry. The inbox remains authoritative.

## T10 verification

Use macOS with Swift, Chrome, Python Playwright, OpenSSL, the pinned DSH CLI and the local SenseVoice assets and audio fixtures. The test creates its own temporary certificate and disposable profile. The Swift client reads its invitation from stdin. Its optional test CA is used only for loopback.

```sh
node scripts/openapi.mjs
pnpm pack:plugin
swiftc -module-cache-path .weave/swift-cache examples/client/*.swift -o out/weave-client
node --test tests/transport/*.test.mjs
python3 tests/e2e/demo/transport.py
```

Passed on macOS arm64, Node 26.15.0 and DSH 0.3.0-rc.1. Swift paired, rotated, submitted and recovered SSE including a reset. Both browser entry points returned partial and final text from actual local inference on synthetic audio. Verified revocation, missing frames, deduplication and a generic push against controlled receivers. No production push service or physical phone was tested.
