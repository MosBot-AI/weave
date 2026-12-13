# Follow a goal from main chat

[简体中文](goals-zh.md) · [Usage](../README.md) · [Acceptance plan](implementation-guide.md)

Start in [Main chat](http://127.0.0.1:3080/weave/) or use the plus button. [Goals](http://127.0.0.1:3080/weave/#goals) shows the same goal with progress, next steps, source, outcome and activity. Pin frequent goals. Inbox suggestions require explicit acceptance.

## Three journeys

1. **One-off work.** Enter “比较 A1 的交期和报价。上期：A1：交期 6 周，报价 50 元。本期：A1：交期 7 周，报价 55 元。” Inspect both excerpts and choose “只比较一次”. This does not set up ongoing tracking. Use “以后照这次做 → 只保存做法” to save just the method.
2. **Tracking.** Enter “帮我跟踪 A1 的价格和交期，每周五 20:00 北京时间使用更新的文件。” Verify the title, SKU, fields, time and source and confirm read scope and private delivery. In `$DSH_HOME/weave/sources/`, place `previous.txt` and `current.txt` before using the directory. A fixed snapshot repeats only the selected data. Missing source or consent prevents activation. These comparisons use local rules without sending the source to the model.
3. **Adjust.** Open “调整要求” on a chat card or goal details. For example, change to price only. Existing reports stay intact and subsequent runs use the new scope. Skip one week, pause temporarily or permanently end future tracking under “更多操作 → 结束跟踪”. Past reports are preserved.

General goals use editable steps that the owner checks off. Automatic processing currently covers structured prices and lead times across two editions only. No arbitrary external tasks run. Old `#routines` and `#routines/<id>` links still work. Edit saved versions in Settings → Skills without silently changing a goal’s binding.

## W19 / T11 acceptance

`0.2.0-dev.1`, SHA-256 `b98d2e04ad31077941cce989634915b8720ae31d00453d6afcbcd45449ff18a6`, macOS arm64, Node `26.15.0`, DSH `0.3.0-rc.1`. These commands and 106 tests passed.

```sh
pnpm typecheck
pnpm test
pnpm probe
pnpm pack:plugin
python3 tests/e2e/demo/goals.py
python3 tests/e2e/demo/upgrade.py /path/to/dsh-plugin-weave-0.1.0-beta.2.tgz
python3 tests/e2e/demo/assistant.py --audio --policies
```

- Two Chrome contexts covered desktop and phone widths, save-only behavior, cross-client goal edits, a second actual report with only the price field, skip, pause, resume and end. Checked activity, suggestions, decision and completed categories.
- Installed the M1 archive and created a plan pinned to an older version. The prior link, main identity, binding and source survived upgrade. Injected a future database version. After refusal, recovery from an older snapshot with the current safety journal invalidated stale approval, held tracking paused and produced no replay.
- Verified incremental captions, stop and discard, and two language candidates with a simulated microphone and real local inference. No physical phone, actual user microphone or third-party delivery was tested. Approval is local draft review only. Human W14 sign-off and W20 cross-module acceptance are separate.
