# M2 module acceptance record

[简体中文](m2-modules-zh.md) · [Acceptance plan](implementation-guide.md)

2026-12-13 · Node.js `26.15.0` · DSH `0.3.0-rc.1` · macOS arm64. Scope is limited to individual modules. W08 awaits human approval. W14 and W21 are not approved.

| Task | Implementation | Automated evidence and limits |
| --- | --- | --- |
| W13 | [Audio frames](https://github.com/MosBot-AI/weave/commit/d50a74a8553c276b9a7e3a2aa056a05e76a86ac0) | Passed PCM16 mono/stereo, 16/32/48 kHz, contiguous acknowledgment, resend, duplicates, backpressure, revocation and cancellation. Incremental local batch decoding only. No claim of native streaming. |
| W15 | [Memory](https://github.com/MosBot-AI/weave/commit/073564f664f7e53f63569ae8d7b223b813fc26ac) | T12 tested full-text search, stale vector indexes, revocation, migration, competing writes and recovery with SQLite and a controlled JSONL document interface. No live external account. |
| W16 | [Routines and approvals](https://github.com/MosBot-AI/weave/commit/9af91c08e882c7311da96bbb698afdbf9d0b7ff6) | T07 and T08 passed. A real temporary file change triggered one run without replaying old events. Verified joined outputs, denial, expiry, invalidation after edits and receipt reconciliation. One controlled effect, no external delivery. |
| W18 | [Speech policies](https://github.com/MosBot-AI/weave/commit/667775f02b073b1509a992d0c933711b93b75a6d) | T09 covered timeouts, cancellation, budgets, scope and disagreement. All policies ran on the same 20 synthetic clips with automatic and Chinese language hints on local SenseVoice. No audio upload. |

At `667775f`, `pnpm typecheck` and `pnpm test` exited 0 with 93 tests passing. Use these commands for targeted reproduction. Directory watch and loopback tests need corresponding local permissions.

```sh
pnpm install --frozen-lockfile
pnpm build
node --test tests/stream/*.test.mjs tests/personal/*.test.mjs tests/workflows/*.test.mjs tests/voice/*.test.mjs
```

Warm P50/P95 latency for fallback, router, cascade and ensemble was 115/145, 113/127, 233/247 and 225/244 ms respectively. All four retained 20/20 target time phrases and 10/20 exact intent phrases. This sample cannot establish general accuracy. Keep original text and require explicit confirmation. After preparing local models and synthetic recordings, rerun `pnpm pack:plugin` and `python3 tests/e2e/demo/assistant.py --policies`. Timings will vary.
