# W10 weekly scheduling and W14 retest

[简体中文](scheduler-acceptance-zh.md) · [Recovery and pairing](recovery.md) · [Earlier review](w14-review.md)

**2026-12-13 · Local preview · W14 awaits human review.** No release approval. This record covers `dsh-plugin-weave-0.2.0-dev.4.tgz`. Two builds produced SHA-256 `3bd6f6ea4a23efb1bac6f607aaae763b1b59b5889ede31dfe6d84e0b4f4fb729`. Browser tests pinned this archive. Node tests ran against the corresponding workspace build. Earlier beta.3 and beta.4 findings remain recorded separately.

## What changed

Replaying a cancelled callback after moving Friday 20:00 to 20:05 left two registrations, including one after shutdown. The scheduler now ignores superseded and consumed callbacks. Only a committed task wakes the queue. No data conversion or user action is required.

## Evidence

| Case | Checks and observations |
| --- | --- |
| T01 | Clean DSH installation. A lost commit reply followed by a retry retained one task, two citations and the same result across reload and restart. A stopped task had no result. |
| T02 | Real local SenseVoice, synthetic audio. Before editing, 20:00 and a possible draft-only restriction appeared. The transcript still contained a homophone. Edits to time, negation or recipient required confirmation again. |
| T03 | At 21:41 Asia/Shanghai the actual DSH timer read changed files with the page closed and delivered one private report. Midnight and duplicate callbacks used a controlled clock. |
| T04 | Two Chrome contexts on loopback TLS checked pairing, rotation, denied operations and revocation. The pairing test waits for the first session refresh. |
| T05 | Corrected preferences survived reinstallation. A forgotten note stayed absent after recovery and index rebuild. |
| T06 | Disabling removed routes. Reload, removal and reinstall worked. The weekly clock test showed zero registered callbacks after close. Missing ASR assets blocked transcription. |
| T14 | Corrected a draft, saved its method and scheduled Friday 20:00. A manual run read changed files. A controlled clock checked skipping, pausing and resuming. The real wake used a near-term schedule. |
| T15 | Killed only the temporary DSH process after queueing and again before marking a report read. Both restarts retained one logical report and the same unread receipt. Separate subprocess tests interrupted artifact and inbox transactions. |
| T16 | Four clock assertions exposed the old behavior. The corrected run retained one replacement timer, zero while paused and zero after close. An edit could not reopen a skipped slot. |
| T17 | A second client queued and cancelled B2 while A1 was pending. A1 alone delivered, with two A1 excerpts and the updated price and lead time. B2 remained cancelled after restart. |
| T18 | A stale write and stale commit returned 409. An authorized client fetched revision 2. |
| T19 | Four missed Fridays gave four gaps by default or three gaps and one latest delivery. A pause did not cause replay. |
| T20 | Controlled providers and clocks checked resource limits, reservations, expiry, retry exhaustion and daily usage across restart. No metered call was made in the limit simulation. |
| T21 | An older snapshot could not restore forgotten memory, access or cancelled work. The final SSE revision agreed with the snapshot. |
| T22 | Browser disconnect and reconnect preserved the unsent draft. With local assets loaded, browser requests and guarded Node sockets recorded zero non-loopback attempts. |
| T23 | Compared 22 installed files to the archive in a fresh profile with no checkout dependency. User data survived removal and reinstall. |
| T24 | Drafts remained separate on navigation and Back. Main identity, side isolation, quote deletion and paging passed module checks. The live three-question model test ran on M1 only. |

**T13 scope.** Only private inbox delivery was verified end to end. A simulated microphone, temporary TLS certificates and browser disconnection do not verify an actual phone, microphone, lock-screen behavior, network handoff or system-wide disconnection. No production push, cloud ASR, external memory account or third-party delivery was used or approved. The local preview requires explicit microphone permission. Device access defaults off.

## Reproduce

macOS arm64, Node 26.15.0, pnpm 10.34.5, DSH 0.3.0-rc.1, Chrome, Python Playwright and OpenSSL. Install the locked dependencies and local speech assets. Generate the 20 synthetic clips with `node tests/fixtures/voice.mjs` using Tingting if absent. 111 Node tests passed. The listed checks exited 0. For upgrade testing, supply the verified beta.5 archive. Swift is required. The extra M2 checks covered goals, migration and rollback, authenticated audio frames and Swift pairing and reconnect. Four local speech policies each recognized 20/20 evening times and 10/20 exact intent phrases. This sample cannot establish general accuracy.

```sh
(
  set -e
  python3 scripts/check_plan.py
  pnpm typecheck
  pnpm test
  pnpm probe
  pnpm test:audio
  pnpm pack:plugin
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.2.0-dev.4.tgz"
  export WEAVE_TEST_SHA256=3bd6f6ea4a23efb1bac6f607aaae763b1b59b5889ede31dfe6d84e0b4f4fb729
  for check in lifecycle restore review verify devices offline weekly
  do
    python3 -Bu "tests/e2e/demo/$check.py"
  done
  python3 -Bu tests/e2e/demo/assistant.py --audio --policies --wake
  python3 -Bu tests/e2e/demo/upgrade.py /path/to/dsh-plugin-weave-0.1.0-beta.5.tgz
  python3 -Bu tests/e2e/demo/goals.py
  swiftc -module-cache-path .weave/swift-cache examples/client/*.swift -o out/weave-client
  python3 -Bu tests/e2e/demo/transport.py
)
```
