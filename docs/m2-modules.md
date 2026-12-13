# M2 module acceptance record

[简体中文](m2-modules-zh.md) · [Acceptance plan](implementation-guide.md)

2026-12-13 · Node.js `26.15.0` · DSH `0.3.0-rc.1` · macOS arm64. Scope is limited to individual modules. W08 and the W14 local preview were approved. W21 still requires human review.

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

## W18 / T09 speech privacy retest

2026-12-13 · `0.2.0-dev.5` · DSH 0.3.0-rc.1, Node 26.15.0, macOS arm64, local SenseVoice and synthetic audio. Both builds matched SHA-256 `935119190a474126f6d990d42e490d666313a0b0e85d8f68c3edfe4f460d320d`.

On dev.4 the first stage of a cascade could pass a provider's nested exception to its caller. A readiness error and nonnumeric confidence metadata also carried synthetic markers. The Web handler already handled generic failures. There was no observed disclosure outside the process.

The strategy layer now drops raw errors and invalid confidence metadata and checks the grant again before emitting a provisional draft. [All 23 new cases](../tests/voice/strategies.test.mjs) passed, including stream loss, absent scores, cancellation, stale edits, timeout and revocation. These failure cases used controlled providers.

| Local strategy | P50 / P95 in ms | Evening time | Exact intent | Automatic edits |
| --- | --- | --- | --- | --- |
| fallback | 113 / 124 | 20/20 | 10/20 | 0 |
| router | 115 / 121 | 20/20 | 10/20 | 0 |
| cascade | 227 / 263 | 20/20 | 10/20 | 0 |
| parallel_ensemble | 237 / 261 | 20/20 | 10/20 | 0 |

Timings cover warm local recognition and strategy selection. All 80 responses required confirmation. The test profile had no glossary. Both local language hints have zero configured provider cost. Exact wording can still be wrong. Real microphones, cloud ASR and external billing remain unverified. This module retest does not close W20 or approve a release.

134 Node tests passed. All listed commands exited 0 with the local assets, existing synthetic fixtures, Chrome, Python Playwright, OpenSSL and Swift. The offline check observed zero non-loopback attempts from the browser and monitored Node sockets.

```sh
(
  set -e
  pnpm typecheck
  pnpm test
  pnpm test:audio
  pnpm probe
  pnpm pack:plugin
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.2.0-dev.5.tgz"
  export WEAVE_TEST_SHA256=935119190a474126f6d990d42e490d666313a0b0e85d8f68c3edfe4f460d320d
  python3 -Bu tests/e2e/demo/assistant.py --audio --policies
  python3 -Bu tests/e2e/demo/review.py
  python3 -Bu tests/e2e/demo/offline.py
  python3 -Bu tests/e2e/demo/lifecycle.py
  swiftc -module-cache-path .weave/swift-cache examples/client/*.swift -o out/weave-client
  python3 -Bu tests/e2e/demo/transport.py
)
```

## W16 / T08 / T21 approval recovery and lost receipts

2026-12-13 · `0.2.0-rc.1` · Both builds matched SHA-256 `689ea676c3f74b05b375ba04ad039d4887615af892d02c57612e14dbe3dd8bfd`. Unpublished candidate for W20.

An in-memory receiver recorded the effect and lost the acknowledgement. Restoring an approved snapshot on the earlier build permitted two submissions. The fix records the effect identity, revision and digest in the current independent journal before dispatch. Unresolved attempts permit lookup only. After two rollbacks the receiver still counted one call. Receipts cannot be attributed to a different revision. [Regression checks](../tests/workflows/receipt.test.mjs) include late completion during shutdown, concurrent lookups, failed lookup and an uncommitted outer transaction. UI draft approvals still have no external delivery path.

Upgrade automatically creates `safety.approval_attempts` and imports retained attempts. Keep the latest `tasks.sqlite.safety`. Previously lost history cannot be reconstructed. Pause scheduling before rollback and retain the independent journal and verified snapshot. Never retry uncertain effects through an older build.

macOS arm64, DSH 0.3.0-rc.1, Node 26.15.0 and pnpm 10.34.5. 144 Node tests and 11 workflow tests passed. An extra restricted-sandbox run did not observe a directory event. It passed again with host file-watch access. The following checks exited 0. Disposable profiles used cached public dependencies with `WEAVE_TEST_OFFLINE_DEPS=1`. The upgrade test used the W14-approved beta.6 archive.

```sh
(
  set -e
  pnpm typecheck
  pnpm test
  node --test tests/workflows/*.test.mjs
  pnpm probe
  pnpm pack:plugin
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.2.0-rc.1.tgz"
  export WEAVE_TEST_SHA256=689ea676c3f74b05b375ba04ad039d4887615af892d02c57612e14dbe3dd8bfd
  python3 -Bu tests/e2e/demo/upgrade.py /path/to/dsh-plugin-weave-0.1.0-beta.6.tgz
  python3 -Bu tests/e2e/demo/restore.py
)
```
