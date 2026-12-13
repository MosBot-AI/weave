# Voice review and slow comparison startup

[简体中文](preview-retest-zh.md) · [Earlier beta.5 review](https://github.com/MosBot-AI/weave/blob/2f0ea98ddca307f07f4495212811dda3e3836426/docs/scheduler-acceptance.md) · [Weekly checks](scheduler-acceptance.md)

2026-12-13 · W07 / W12 / W14 · Local preview only. Human acceptance is pending.

**dsh-plugin-weave-0.1.0-beta.6.tgz** · SHA-256 `4eb6ed98a85d49476feb80672d149bff601563a1c78c710e66578b0022a1f7f2`. Two builds matched. The following results are limited to this package.

## T02 / T13 / T24

- Test “早八点……不，晚上八点，只拟稿”. Inspect the time and original before editing. If the timing or delivery wording leaves the restriction unclear, choose to add the draft-only line or retain the existing text. Both paths still require manual confirmation and submission. Editing invalidates the previous choice. A hint cannot reconstruct dropped audio.
- A real local SenseVoice run on synthetic audio and separate UI fixtures covered a correctly transcribed restriction, a homophone, an omitted final clause, negation and conflicting instructions. Checks covered the two choices, restoring the original, edits and side-chat navigation. No test sent the voice draft.
- One owner-operated real desktop microphone preview showed 20:00. The raw recognition missed the exact phrase “只拟稿”. The preview asked whether to restrict the request to drafting and disabled confirmation and Send pending a choice. The isolated session had no chat model, zero submitted turns and zero blocked non-loopback Node attempts. No second completed recording or live negation and recipient retest was observed. Repeat on this digest before accepting W12.

## T01 / T17 / T22

With the comparison module withheld on beta.5, early submission triggered native form handling and stalled navigation. This reproduced a possible cause of the intermittent timeout. The new button starts disabled. The handler also checks initial synchronization. When module loading fails, use “重试加载” to retry without discarding text.

The delayed test held the module, attempted a click and Enter, interrupted loading, retried, held the snapshot and attempted a direct form submit. No early write occurred. One intentional submission produced one task and two citations after reload. Browser reconnect retained the unsent voice draft. Browser and monitored Node sockets recorded no non-loopback attempts. No physical phone, network handoff or system-wide disconnection was verified.

## Reproduce

macOS arm64, Node 26.15.0, pnpm 10.34.5, DSH 0.3.0-rc.1, Chrome, Playwright, OpenSSL and preloaded local speech assets. Prepare synthetic clips with `node tests/fixtures/voice.mjs`. All commands below exited 0. 85 Node checks passed. The last command needs authorization for three synthetic questions on the configured OpenCode Go model. Two ordinary and two delayed offline runs also passed alongside other browser tests.

```sh
(
  set -e
  pnpm typecheck
  pnpm test
  pnpm test:audio
  pnpm probe
  pnpm pack:plugin
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.1.0-beta.6.tgz"
  export WEAVE_TEST_SHA256=4eb6ed98a85d49476feb80672d149bff601563a1c78c710e66578b0022a1f7f2
  for t in offline review restore weekly lifecycle devices verify
  do
    python3 -Bu "tests/e2e/demo/$t.py"
  done
  python3 -Bu tests/e2e/demo/offline.py --slow
  python3 -Bu tests/e2e/demo/assistant.py --audio --wake
  python3 -Bu tests/e2e/demo/threads.py
)
```
