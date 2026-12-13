# Weave assistant preview acceptance

[简体中文](assistant-acceptance-zh.md) · [Usage](../README.md) · [Plan](implementation-guide.md)

2026-12-13, code `3a5fd4f`, package `0.1.0-dev.2`, SHA-256 `12935d5b943e2d43741f04896e52a27f6d4e9288a44c2a5aecc2abde0a7957fd`. macOS arm64, Node.js `26.15.0`, pnpm `10.34.5`, DSH `0.3.0-rc.1` and Chrome. Scope covers three ordinary cards. W08, W14 and W21 still require human approval. No release is authorized.

## Results

- **W06**　Local SenseVoice INT8 returned nonempty text for all 20 synthetic recordings. Verified WAV import, word edits and explicit confirmation without automatic submission. Tests rejected invalid audio, a cloud substitution and a late candidate after cancellation. Homophones affected phrases such as “只拟稿”. No accuracy claim or real user microphone test.
- **W09**　A note saved in the browser survived host restart. Tests covered scope, expiry, conflicting edits, forgetting, index rebuild, restored snapshots, missing journals, backup integrity and omitted memory by default. T05 passed. T21 covers local records here. External copies and real device revocation remain unverified.
- **W10**　Created a skill from the comparison page, enabled a weekly routine, ran it manually and read the report. With the page closed, the Cordis timer in DSH read two changed synthetic files at 19:17 Beijing time and delivered one report. Lead time changed from 7 to 9 weeks and price from 50 to 52 CNY. Controlled-clock checks covered edits, duplicates, pause, skips and downtime for T03, T16 and T19. T20 covered spend reservations, tokens, concurrency, timeouts, retries and persistent counters. This does not establish continuous weekly uptime.
- **Chat**　A synthetic prompt sent via `opencode-go/deepseek-v4.1-flash` returned “一周有 7 天” in the browser through the host route. No personal conversations were used. The assistant generates text without external action tools.

## Reproduction

All 69 tests passed under `pnpm test`. Commands below exited 0. Browser verification uses Python Playwright, Chrome and a temporary DSH profile. `--audio` requires installed local SenseVoice assets and 20 synthetic WAV files. The macOS generation command is below. `--wake` waits for a real minute boundary. Add `--model` only with authorization to send a synthetic question via the existing OpenCode Go account.

```sh
python3 scripts/check_plan.py
pnpm typecheck
pnpm test
pnpm probe
pnpm pack:plugin
node tests/fixtures/voice.mjs
node tests/fixtures/check-audio.mjs
python3 tests/e2e/demo/verify.py
python3 tests/e2e/demo/assistant.py --audio --wake
```

The first model-enabled run checked the read receipt too early after the successful reply. Retested the same archive after waiting for the receipt request, without repeating the external question. Inputs were synthetic. HTTP, model, transcription, timers, SQLite and restart used real implementations.
