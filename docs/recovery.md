# Backup and recovery

[简体中文](recovery-zh.md) · [Backup commands](../README.md) · [Runtime contracts](runtime-contracts.md)

## Restore rehearsal

1. Pause writes. Use the backup command with a new private directory. Keep the latest independent `tasks.sqlite.safety` journal separately. The snapshot contains private task and memory data. Do not copy credentials, the device registry or old journals back into the profile.
2. Keep `tasks.sqlite`, `sha256` and `manifest.json` together. The manifest records the backup tool's Weave version, database schema, creation time, checksum and journal filename. It contains no login data. A checksum detects accidental damage. It cannot establish the authenticity of an untrusted backup.
3. Verify into an unused staging directory using the current journal. Older backups containing just the database and checksum remain supported. Stop if the journal is missing, the database is newer than the software, or a check fails. Verification never replaces the live profile.
4. Inspect the staged copy before resuming any schedule. Pending work is cancelled, timers paused and obsolete memories removed. Older snapshots also lose chat history when the journal has advanced. A normal restart repairs missing cancellation events from older restores once. Reconnect with a fresh snapshot.

## W09 / W14 evidence

2026-12-13 · `dsh-plugin-weave-0.1.0-beta.4.tgz` · SHA-256 `5b1aaa5f1c7e649e22827dbe2a2637a54eff692d162708a8a91d529da1205626`. Two identical builds on macOS arm64, Node 26.15.0, pnpm 10.34.5, DSH 0.3.0-rc.1 and headless Chrome. 83 Node tests passed. Each command below exited 0. Prepare Python Playwright, OpenSSL, local SenseVoice assets and 20 synthetic clips from `node tests/fixtures/voice.mjs`.

- **T21** reproduced on M1 beta.3. After recovery, the task snapshot said cancelled while the final replayed progress event still said queued. The corrected archive returned matching state and revision over HTTP and SSE. Restoring an online snapshot taken before cancellation, revocation and forgetting produced no delivery, access or recalled note. The unused invitation was also invalidated. Module checks covered leased and queued tasks, repeated restart, legacy backups, changed manifests and isolation of the live queue.
- **T04, T05, T06, T18, T23** checked 19 unpacked files against the archive. The temporary host disabled and reloaded the plugin, removed it and reinstalled it. The main identity and corrected preference survived. The forgotten note stayed absent. A scoped device was revoked. A stale edit and stale submission both returned 409.
- **T22** checked a missing model, local transcription with preloaded assets, browser disconnection and reconnection, draft retention and history. The browser and monitored Node sockets recorded zero non-loopback attempts in the offline run. No machine-wide disconnection, physical phone or real microphone was tested.
- **T02, T19, T24** passed the [prior regression scenarios](w14-review.md) on this archive. This is automated evidence for recovery. W14 still needs human review.

```sh
pnpm typecheck
pnpm test
pnpm probe
pnpm pack:plugin
pnpm test:audio
python3 tests/e2e/demo/lifecycle.py
python3 tests/e2e/demo/restore.py
python3 tests/e2e/demo/offline.py
python3 tests/e2e/demo/review.py
```

## Pairing retest after independent review

The package from [c314c73](https://github.com/MosBot-AI/weave/commit/c314c73fec9c75778494c0ee34596d3dd5d1dd69) is unchanged. On a blank device the test now waits for the initial refresh to finish with 401 and for the form to become ready. Pairing early could redirect the page while the test was still using it. Five consecutive clean-profile runs passed on beta.4. The pinned checks below also passed, including all three recovery unit tests. The commands exited 0. To retest a different archive on the same milestone, supply its file and SHA-256 together. A mismatch stops the test before installation. The test uses a private copy and takes the version from its manifest.

```sh
(
  set -e
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.1.0-beta.4.tgz"
  export WEAVE_TEST_SHA256=5b1aaa5f1c7e649e22827dbe2a2637a54eff692d162708a8a91d529da1205626
  python3 -Bu tests/e2e/demo/restore.py
  python3 -Bu tests/e2e/demo/review.py
  node --test tests/recovery/restore.test.mjs
)
```
