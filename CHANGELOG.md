# Changelog

[简体中文](CHANGELOG-zh.md)

## [Unreleased]

### Added

- Added a versioned snapshot manifest with creation time and checksum. Existing backups remain readable.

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
- Voice review now asks whether to restrict a timed or delivery request to drafting when the intent is unclear. The original transcript stays visible and edits require review again.
- Comparison submission waits for the initial sync. A failed comparison module load can be retried without reloading the page or losing entered text.
