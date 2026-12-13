# Persistent main conversation and M1 candidate acceptance

[简体中文](main-conversation-zh.md) · [Implementation plan](implementation-plan.md) · [Usage](../README.md)

Opening [Weave](http://127.0.0.1:3080/weave/) takes the owner to one main conversation across page refresh, browser closure and host restart. Existing independent chats remain in side history and are never merged automatically.

- Start a separate side chat or branch from a specific message to quote just that message.
- Bring a selection back to the main draft. Inspect or remove the quote, edit the question and explicitly send. Open the source from the resulting quote. Deleting the source invalidates its reference. Existing generated responses and data already received by a provider may remain.
- Clearing main messages preserves the main identity and entry point. Unsent drafts survive switching inside the page but not a reload or closing the page.
- Older history is paginated. Model requests contain the current message, any explicit quote, at most 24 recent turns within a size limit in that conversation and opted-in memory. Context can shorten when memory scope or content changes. No unlimited context or background summarization is claimed.

## Verification

2026-12-13, code [ebeb181](https://github.com/MosBot-AI/weave/commit/ebeb18127063ff4b0710731e473790cccc739727), macOS arm64, Node `26.15.0`, pnpm `10.34.5`, DSH `0.3.0-rc.1`, Chrome and `opencode-go/deepseek-v4.1-flash`. Two consecutive builds of `dsh-plugin-weave-0.1.0-beta.2.tgz` had the same SHA-256, `5733bd17dcb083ef56394125e244ae1e0ed97de44c9f2e43f87742a52fd42e43`.

| Case | Evidence and limits |
| --- | --- |
| T24 / W22 | Two browser contexts, reload and restart retained the same main thread. The main code word “青松” and explicitly quoted side result 15 appeared together. Unquoted side history stayed separate. Clear, deletion, scope, migration and pagination passed automated tests. |
| T01–T06 | Tested clean installation, cited text report, commit replay, SSE, queued stop, local transcription, simulated microphone, manual correction, device scope and revocation, memory, disable, reload and removal. All 20 audio samples produced nonempty transcripts. Intent accuracy is not guaranteed. |
| T14–T19 | Saved a skill from a result, enabled a weekly routine and ran it manually. Actual 20:10 Beijing-time wake with the page closed read changed files and delivered once. Recovered from four forced subprocess exits. Calendar edits, skip, pause and multiweek downtime used a controlled clock. Two browser contexts verified separate tasks. Concurrent edits returned 409. |
| T20–T23 | Tested budgets and stale snapshot isolation. With speech preloaded, the temporary browser and monitored Node TCP sockets observed no non-loopback requests during transcription, drafts or history. No machine-wide disconnection or packet capture. Installed and removed one archive in a clean profile without source. |
| T13 | No physical phone, lock screen, network change, real user microphone, public deployment, external push or third-party send was verified. |

80 automated tests passed. W22 uses ordinary acceptance. W14 awaits human review and does not authorize beta or public release. Inputs were synthetic and did not access personal conversations. These commands exited 0. Prepare local speech assets, audio fixtures, Chrome and Python Playwright. The final command sends three synthetic questions through the named model and needs existing authorization.

```sh
python3 scripts/check_plan.py
pnpm typecheck
pnpm test
pnpm probe
pnpm pack:plugin
python3 tests/e2e/demo/verify.py
python3 tests/e2e/demo/devices.py
python3 tests/e2e/demo/assistant.py --audio --wake
python3 tests/e2e/demo/offline.py
python3 tests/e2e/demo/threads.py
```
