# Changelog

[简体中文](CHANGELOG-zh.md)

## [Unreleased]

Local candidate [0.2.0-rc.1](docs/m2-handoff.md) passed W21 human acceptance for local preview on 2026-12-13. It uses the exact W20-tested archive. No public release.

### Added

- Added optional local Whisper Large v3 Turbo (GGUF) for files, the microphone and incremental captions. Configure a verified model file on the host and switch back to SenseVoice in Settings. No automatic model downloads or cloud fallback.

- Added a versioned snapshot manifest with creation time and checksum. Existing backups remain readable.

- Added Goals to navigation. One-off work, saving a method and tracking are separate. Existing plans retain IDs and history. Manage skills under Settings. Added live captions, note search and import, draft review and file-change triggers.
- Carried main-thread quotes and side chats into M2. Added an HTTP contract, Swift example, authenticated audio frames and opt-in generic notifications.
- Added one persistent main thread, isolated side chats and individual quotes. Legacy chats stay separate. Returning a quote requires explicit submission.

- Added an opt-in scoped HTTPS gateway, one-time pairing, session rotation, live revocation and voice time review. LAN access defaults off.
- Use the assistant and follow-up conversations at `/weave/`. DSH sends text to `opencode-go/deepseek-v4.1-flash` only on explicit submission. Stop, delete or save a response as a memory.
- Added host-local SenseVoice transcription and editable glossary drafts. Check the text and explicitly send it after confirmation.
- Added revisioned, expiring memories, reply preferences, weekly comparison skills, a private inbox, one-time skips and pause/resume. Keep the latest `tasks.sqlite.safety` when restoring older data. See the usage guide.

- Open `/weave/compare/` in an authenticated DSH Web session to compare lead time and price for one product, inspect citations, stop queued tasks and revisit history after restart. Limited to the local owner and structured text.
- Target DSH `0.3.0-rc.1` and Cordis `4.2.0` for the development preview, tested with Node.js `26.15.0`.

### Fixed

- Switching between main and side chats or using browser Back no longer lets an unconfirmed recording overwrite another draft.
- Local voice review flags possible draft-only homophones and preserves the transcript. Editing a confirmed draft requires fresh confirmation.
- Restart recovery records each missed weekly report and runs only the latest if requested. No migration is needed. Gaps already lost on older builds are not backfilled.
- Restored tasks now report cancellation to reconnecting clients. Startup repairs missing cancellation events from earlier restores without replaying work.
- Late weekly callbacks no longer create extra timers after rescheduling. Pausing or closing releases the active timer. A paused source read no longer wakes an empty queue.
- Speech strategies filter nested provider errors and invalid confidence data. Cascaded recognition checks permission again before showing a draft.
- Voice review now asks whether to restrict a timed or delivery request to drafting when the intent is unclear. The original transcript stays visible and edits require review again.
- Comparison submission waits for the initial sync. A failed comparison module load can be retried without reloading the page or losing entered text.
- Restoring an older snapshot no longer revives a consumed approval. Attempts are journaled before dispatch and uncertain receipts block resending. The additive table is created automatically. Retain the latest `tasks.sqlite.safety`.
