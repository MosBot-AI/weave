# Weave text demo acceptance record

[简体中文](demo-acceptance-zh.md) · [Usage](../README.md) · [Acceptance criteria](implementation-guide.md)

2026-12-13, code `2484a00`, version `0.1.0-dev.1`. The text demo ran successfully. W08 awaits independent review. This record does not approve M1 beta or public release.

## Environment and evidence

macOS arm64, Node.js `26.15.0`, pnpm `10.34.5`, Cordis `4.2.0`, DSH `0.3.0-rc.1` and Chrome. Probes reran after migrating the host. See the [DSH release notes](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1).

- Archive `out/dsh-plugin-weave-0.1.0-dev.1.tgz`
- SHA-256 `43b98383b4c9d2d6a0e94ebf6a47b27b6123db7cdda6256123f5eecda1e523ad`
- Probe `out/compatibility.json` and browser captures `out/weave-mobile.png` and `out/weave-result.png`. These files are generated locally.

| Work | Result | Scope |
| --- | --- | --- |
| W01, W02 | Passed | Seven builds, configuration, state contracts and DSH load/disable/reload with 200/404/200. Signal checks only on 20 synthetic clips totaling 81.05 seconds. |
| W03, W04 | Passed | SQLite rollback, concurrent edits, process crash recovery, duplicate evidence guards, authorized directory reads and Chinese/English lead-time and price comparisons. Partial T15 execution-layer coverage. |
| W05, W07 | Passed | Loopback HTTP, SSE reconnect, authentication boundaries, revision conflicts, history, citations and queued cancellation. |
| W08 / T01 | Tested, review pending | Installed in a blank profile. Anonymous request returned 401. Connected after login. Synthetic lead time rose from 6 to 7 weeks at 50 CNY. Repeated commit returned one task. Refresh preserved results. After cancellation of the second task and host restart, the first retained both citations and the second had no artifact. Removal disabled health. |
| T13 | Unverified | Chrome at 390 px and desktop widths does not establish real device support. Lock screen, network change, microphone, push, cloud speech, external memory and live delivery remain unverified. |

A separate DSH `opencode-go/deepseek-v4.1-flash` request with two synthetic rows returned `{"lead_weeks_delta":1,"price_delta":0}`. Enabled the credentials service for that headless invocation only. The comparison page did not call the service. Weekly routines, live research source integration and the full M1 recovery flow remain untested.

## Reproduction

These commands exited 0. `pnpm test` passed 48 tests. The audio check requires fixtures generated with `node tests/fixtures/voice.mjs` on macOS with Tingting installed. The browser test requires Python Playwright, Chrome, loopback access and available npm dependencies. It installs and removes the plugin in a temporary home without using personal sessions.

```sh
python3 scripts/check_plan.py
pnpm typecheck
pnpm test
node tests/fixtures/check-audio.mjs
pnpm probe
pnpm pack:plugin
python3 tests/e2e/demo/verify.py
```
