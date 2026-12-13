# W14 review fixes and retest

[简体中文](w14-review-zh.md) · [Documentation](README.md)

**2026-12-13 · codex/weave-m1 · W14 remains in Review.** The three reported regressions passed automated checks. Human acceptance and release approval remain pending.

- Tested `dsh-plugin-weave-0.1.0-beta.3.tgz` on macOS arm64 with Node 26.15.0, pnpm 10.34.5, DSH 0.3.0-rc.1, headless Chrome and local SenseVoice. Both builds produced SHA-256 `10cd29658d6f27aa6ab67f146418e901e1d73a128fc37a2f331f80f311b8d7c8`.
- Reproduced all three findings on M1 beta.2, SHA-256 `5733bd17dcb083ef56394125e244ae1e0ed97de44c9f2e43f87742a52fd42e43`. [The retest](../tests/e2e/demo/review.py) uses one corrected archive in a disposable profile. No chat message was sent during this test.

| Case | Observed result |
| --- | --- |
| W22 / T24 | Sidebar navigation and browser Back in both directions restored the original main and side drafts. A delayed navigation event for the same chat kept the new preview intact. |
| W12 / T02 | Before typing, the synthetic recording produced “早8点不晚上8点治你稿。” and the preview showed 20:00 and a possible draft-only restriction. The hint leaves the original intact. Editing time, negation or recipient blocked Send and Enter until confirmation. Switching chats preserved edits awaiting review. Undo restored the last confirmed draft. The submit handler also checked programmatic changes. |
| W10 / T19 | A controlled clock covered Dec 11, 18 and 25, 2026 and Jan 1, 2027 at 20:00 Asia/Shanghai. A second tick produced no duplicates. A stopped test profile with four past Fridays showed four misses after restart under skip. Latest-only showed three misses and one delivery. |

## Reproduce

Use a clean checkout with dependencies, Chrome, Python Playwright, local DSH speech assets and the Tingting voice. 80 Node tests passed. The checks below exited 0. The audio files already existed here. The fixture command regenerates them on a fresh checkout. The closed-page timer delivered one report from changed files. The last command needs model authorization. It sent three synthetic questions through DSH `opencode-go/deepseek-v4.1-flash` to verify continuity and explicit quotes after switching chats and restarting.

```sh
python3 scripts/check_plan.py
pnpm typecheck
pnpm test
pnpm probe
pnpm pack:plugin
node tests/fixtures/voice.mjs
python3 tests/e2e/demo/review.py
python3 tests/e2e/demo/verify.py
python3 tests/e2e/demo/devices.py
python3 tests/e2e/demo/offline.py
python3 tests/e2e/demo/assistant.py --audio --wake
python3 tests/e2e/demo/threads.py
```

The hint covers likely homophones and can be wrong. Verify the wording before sending. Recovery records future gaps and cannot reconstruct entries already omitted by older versions. The activity feed displays the latest 100 entries. No physical phone, real microphone, device-wide network disconnection or external delivery was tested. The offline check covers the browser and monitored Node sockets.
