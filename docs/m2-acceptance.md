# W20 cross-module acceptance

[简体中文](m2-acceptance-zh.md) · [Acceptance criteria](implementation-guide.md) · [Receipt fix](m2-modules.md)

**2026-12-13 · Automated retest passed for local preview. The owner subsequently accepted [W21](m2-handoff.md) for local preview.** W20 does not authorize publication. Start in [Main chat](http://127.0.0.1:3080/weave/), [Goals](http://127.0.0.1:3080/weave/#goals) or [Inbox](http://127.0.0.1:3080/weave/#inbox).

- Candidate code [b6366bf](https://github.com/MosBot-AI/weave/commit/b6366bfa182855a257eb9dc616937ba793f4ecfe). Two builds matched. Pinned `dsh-plugin-weave-0.2.0-rc.1.tgz` (176995 bytes), SHA-256 `689ea676c3f74b05b375ba04ad039d4887615af892d02c57612e14dbe3dd8bfd`. Subsequent evidence and documentation do not change the package. Retest any repack.
- macOS arm64, DSH 0.3.0-rc.1, Cordis 4.2.0, Node 26.15.0, pnpm 10.34.5, headless Chrome, Python Playwright, OpenSSL, Swift and local SenseVoice. Browser and DSH tests used this archive with disposable profiles. Module tests used the matching workspace build.
- 144 Node tests passed. An earlier snapshot could re-enable an attempt after receipt loss. The fix passed retest. One extra restricted-sandbox run did not observe a directory change. All 11 workflow tests passed with host file-watch permissions. Real checks used actual hosts or local implementations with synthetic content. Simulations used controlled inputs, clocks or receivers.

| Case | Result | Observation |
| --- | --- | --- |
| T01 | Real pass | Installed from the archive. Retrying a lost commit response retained one task with two citations through reload and restart. Stop left no artifact. |
| T02 | Real + simulated pass | Local SenseVoice processed synthetic audio. Before edits the preview displayed 20:00 and requested a draft-only decision. Scripted variants covered omission, conflict, negation and recipient changes. Further live checks were waived. |
| T03 | Real + simulated pass | DSH woke at 23:04 Asia/Shanghai with the page closed, read changed files and delivered once. Midnight and repeated callbacks used a controlled clock. |
| T04 | Real pass | Loopback TLS. One-time pairing, limited scopes, session rotation, live revocation and rejection of stale sessions passed in separate browser contexts. |
| T05 | Real + simulated pass | Corrections survived reinstall. Forgotten notes stayed absent on restart, rollback and index rebuild. A controlled model verified the context change. |
| T06 | Real + simulated pass | Disabling removed routes. Reload and reinstall retained data. Missing local assets blocked transcription. Controlled callbacks left no weekly timer after close. |
| T07 | Real pass | Missing inputs blocked activation. Preview did not create work. Tested version switching and rollback, explicit file trigger, no old event, duplicate suppression and a fresh report. |
| T08 | Real + simulated pass | Two required reviews joined once. Source text could not approve. Denial, expiry and edits invalidated approval. A controlled receiver lost its reply. Two snapshot restores preserved one attempt and later reconciliation. |
| T09 | Real + simulated pass | Four policies ran against local inference. Real WebSocket frames produced partial and final captions. Controlled decoders covered cancellation, stale results, missing scores, provider failure, timeout and revocation. No human accuracy gate. |
| T10 | Real + simulated pass | Compiled the Swift example. Pairing, submit, reconnect and cursor reset passed. The loopback notification receiver recorded one generic message and dropped its reply. No retry on restart or private content in the request. |
| T11 | Real pass | One-off work and saving a method left tracking off. Two clients edited one goal, skipped, paused, resumed and ended it. Tested history, suggestions, settings and migration from M1. A future schema was refused. Rollback paused tracking and revoked stale approval. |
| T12 | Real + simulated pass | The installed host rejected a stale memory import and kept the newer revision. SQLite and a controlled JSONL store exercised scope, outage, write conflict and stale search results. |
| T13 | Scoped below | Private inbox delivery passed. See individual limitations below. |
| T14 | Real + simulated pass | Corrected a draft and scheduled Friday 20:00. Re-read inputs for a single report. A near-term real wake and a controlled weekly clock covered the full journey without waiting a calendar week. |
| T15 | Real + simulated pass | Stopped a disposable host after queueing and again before marking the report read. One unread receipt survived both restarts. Separate process faults covered artifact and inbox transactions. |
| T16 | Simulated pass | Moved the Friday job at 19:59. Late and repeated callbacks did not duplicate work, replace the valid timer or reopen a skipped slot. |
| T17 | Real pass | Cancelled a second queued task while the report was pending. Requests and evidence remained separate on restart. |
| T18 | Real pass | Two clients edited one draft. A stale edit and stale submit returned 409. An authorized read returned revision 2. |
| T19 | Real + simulated pass | Backdated four Fridays in a stopped profile. Restart showed four gaps or three gaps and one latest delivery. The controlled clock checked paused and skipped slots. |
| T20 | Simulated pass | Controlled tests covered money, tokens, concurrency, deadlines, retry limits and reservations. Restart retained daily usage. No real metered exhaustion. |
| T21 | Real + simulated pass | Restored a snapshot predating revocation, forgetting and cancellation. No stale access or send. Final SSE and snapshot revisions matched. Missing journal failed closed. Controlled receipt loss is covered in T08. |
| T22 | Real + simulated pass | The browser lost and regained connectivity. The draft was retained. Delayed script and snapshot loading, failed import and retry produced one task. No non-loopback attempts were observed by the browser or monitored Node sockets in the offline run. |
| T23 | Real pass | All 23 archive files matched the clean installation. No workspace links, source checkout or private registry were required. Disable, reload, removal and reinstall passed. |
| T24 | Real pass | Three synthetic prompts through DSH OpenCode Go verified the persistent main thread, separate side context and explicit quote. Checked source navigation, deletion, reload, two contexts and restart. |

## T13 coverage and limits

| Environment | Result |
| --- | --- |
| Owner's private inbox | Real pass. This is the only claimed live delivery path. |
| Physical microphone | Not run on this package, waived by owner. Earlier M1 and dev.7 observations do not carry over. No capture without permission. |
| Physical handset, lock screen, network switch and system-wide disconnect | Not run. Browser widths, loopback TLS and browser offline simulation cannot establish hardware behavior. Device gateway off by default. |
| Production push | Not run, off by default. Simulated with a local receiver only. |
| Cloud speech, external memory account, third-party delivery | Not run or enabled. The external memory contract used a controlled document store only. |

## Reproduction and failure handling

The following commands exited 0. Supply cached public dependencies on macOS, build tools, local speech assets, 20 synthetic clips and the owner-accepted M1 beta.6 archive. Unset the offline dependency flag if the cache is absent. The last command requires permission to use the configured `opencode-go/deepseek-v4.1-flash`. See [integration script](../tests/e2e/demo/integration.py) and [receipt regression](../tests/workflows/receipt.test.mjs). Test events went to a disposable loopback receiver. This sanitized record excludes raw logs and launch credentials. On failure hold delivery and follow the [recovery guide](recovery.md), retaining the latest independent journal and avoiding blind retries.

```sh
(
  set -e
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.2.0-rc.1.tgz"
  export WEAVE_TEST_SHA256=689ea676c3f74b05b375ba04ad039d4887615af892d02c57612e14dbe3dd8bfd
  export WEAVE_TEST_OFFLINE_DEPS=1
  pnpm install --frozen-lockfile --ignore-scripts
  pnpm typecheck
  pnpm test
  pnpm probe
  swiftc -module-cache-path .weave/swift-cache examples/client/*.swift -o out/weave-client
  for t in verify lifecycle review devices weekly restore integration goals transport offline
  do
    python3 -Bu "tests/e2e/demo/$t.py"
  done
  python3 -Bu tests/e2e/demo/offline.py --slow
  python3 -Bu tests/e2e/demo/upgrade.py /path/to/dsh-plugin-weave-0.1.0-beta.6.tgz
  python3 -Bu tests/e2e/demo/assistant.py --audio --policies --wake
  python3 -Bu tests/e2e/demo/threads.py
)
```
