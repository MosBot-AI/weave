# Weave

[M2 local preview and rollback](docs/m2-handoff.md)

[Main conversation, side chats and quotes](docs/main-conversation.md)

[简体中文](README-zh.md) · [Documentation](docs/README.md) · [Voice review and slow-load retest](docs/preview-retest.md)

Open [Weave Assistant](http://127.0.0.1:3080/weave/) in the browser signed in to DSH Web. Development preview `0.2.0-rc.1` defaults to local owner access only.

[Device pairing and permissions](docs/device-access.md)

[Goals and acceptance](docs/goals.md)

## Try one task

- **Conversation**　Ask for a summary, a draft or a plan. On Send, DSH forwards the text and up to 24 recent turns from that conversation via `opencode-go/deepseek-v4.1-flash`. The model runs externally without file, command or delivery tools. Conversation alone never creates a routine.
- **Voice**　Record with “说话” or select an audio file of up to 60 seconds. Review the [local transcript](docs/local-speech.md) for time, negation and recipient. Edit individual words or set glossary rules in Settings, for example `维夫=Weave`. If asked whether this is draft-only, choose “补上” to append the restriction or “按当前文字” to keep your wording. Review again after edits. Send manually. Switching chats discards a pending recording preview and restores the previous draft in its original chat. If assets are missing, type instead. No cloud audio fallback.
- **Memory**　Save, edit, expire or forget preferences, facts and unconfirmed ideas. Selecting “附上记忆” includes reply preferences and valid confirmed entries with a model request. Forgetting an entry does not erase previously sent conversations or older backups.
- **Goals**　Use the plus button in main chat or [open Goals](http://127.0.0.1:3080/weave/#goals) to track steps or schedule weekly work. A one-off comparison needs no goal. Saving a method is optional. Manage versions in Settings.

Comparison skills handle structured lead times and prices for one product, for example “A1: lead time 6 weeks, price 50 CNY.” and “A1: lead time 7 weeks, price 50 CNY.” They make no model calls. Fixed snapshots repeat the selected pair. For changing data, choose “每次读取更新的本机文件” and place two UTF-8 files in `$DSH_HOME/weave/sources/` named `previous.txt` and `current.txt`. You supply updates. Missing files pause the routine.

Weekly schedules use Beijing time. DSH Web must stay running, but the page may close. Each missed week has its own record. Recovery skips by default or catches up once for the latest week. The Cordis timer inside DSH supplies wake-ups without creating native chat reminders.

## Installation, tests and rollback

Skip installation if already installed. Use Node.js `26.15.0`, pnpm `10.34.5` and DSH `0.3.0-rc.1`. Back up the Web profile and run from the repository root. Keep the archive used for installation or copy it to a stable location first.

```sh
pnpm install --frozen-lockfile
pnpm pack:plugin
dsh plugin --profile web add "$PWD/out/dsh-plugin-weave-0.2.0-rc.1.tgz" --ignore-scripts
```

Restart the existing service. If none is running, start `dsh web --host 127.0.0.1 --port 3080`. Keep launch tokens private. For a 401, use the browser authenticated to DSH. The selected route requires an OpenCode Go account in DSH model settings. The default speech engine uses DSH SenseVoice INT8, tokens and Silero VAD assets. The host can also enable Whisper Large v3 Turbo. Choose the local model under Settings → Voice input.

The default `DSH_HOME` is `~/.dsh`. Tasks and conversations live in `weave/tasks.sqlite`. Keep the latest independent `weave/tasks.sqlite.safety` journal of revocations, revisions and budget usage. Protect both separately. Quiesce writes before taking a snapshot and rehearsing recovery into a new directory. These commands never overwrite the live profile. Host credentials, models and external source files are excluded.

```sh
pnpm build
node scripts/backup.mjs create ~/.dsh/weave/tasks.sqlite /private/tmp/weave-backup
node scripts/backup.mjs verify /private/tmp/weave-backup ~/.dsh/weave/tasks.sqlite.safety /private/tmp/weave-restore
```

[Backup, recovery and retest](docs/recovery.md)

On a stale restore, discard historical chats and obsolete memory revisions and leave routines paused. Stop recovery if journal integrity cannot be verified. Uninstall with `dsh plugin --profile web remove dsh-plugin-weave` and restart. User data is retained. Check schema compatibility before reinstalling an older tested archive.
