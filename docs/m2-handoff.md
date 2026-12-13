# M2 local preview and rollback

[简体中文](m2-handoff-zh.md) · [Usage](../README.md) · [W20 evidence](m2-acceptance.md) · [Changelog](../CHANGELOG.md)

**W21 · 2026-12-13 · The owner accepted the local preview.** Approval covers the exact W20-tested archive below with the documented limitations and the waiver of additional live speech checks. No package publication, public release or main-branch merge has been performed for this candidate.

| Delivery | Verified value |
| --- | --- |
| Package | `dsh-plugin-weave-0.2.0-rc.1.tgz` · 176995 bytes · Apache-2.0 |
| SHA-256 | `689ea676c3f74b05b375ba04ad039d4887615af892d02c57612e14dbe3dd8bfd` |
| Code | [b6366bf](https://github.com/MosBot-AI/weave/commit/b6366bfa182855a257eb9dc616937ba793f4ecfe) · [W20 verification](https://github.com/MosBot-AI/weave/commit/002a78d0340152cfc5d622a2649e5bc6fdf55a9c) |
| Host | macOS arm64, Node 26.15.0, pnpm 10.34.5, DSH 0.3.0-rc.1, Cordis 4.2.0 |
| Declared runtime | Node `^24.22.3 \|\| >=26.13.1`, DSH `0.3.0-rc.1`, optional host peer `@deepseek-ai/cordis@4.2.0`. No other host version is claimed. |

W21 used the W20 bytes without rebuilding. All 23 packaged files matched the installed files. The package version, OpenAPI, dependency lock and DSH patch agreed. Six internal packages remain private. The existing Web profile upgraded from dev.7 with a separate backup. Prior browser session, main identity, goal links, skill bindings and other Web settings survived. The approval journal was initialized. The configured local Whisper engine reported ready. No extra microphone recording was requested.

## Owner review

1. Open [Main chat](http://127.0.0.1:3080/weave/) in an authenticated DSH browser. Copy unsent drafts before refreshing. Confirm that the main conversation is still present. A side chat should not replace it. Only an explicit quote moves a message.
2. Try this synthetic input in main chat. Choose “只比较一次”. Confirm the one-week increase, five-yuan increase and both source excerpts. Saving a method alone should not start tracking.

   > 比较 A1 的交期和报价。上期：A1：交期 6 周，报价 50 元。本期：A1：交期 7 周，报价 55 元。

3. Open [Goals](http://127.0.0.1:3080/weave/#goals). Check the pinned goal, next run, activity and source. Scheduled comparisons read updated local files only when given that scope. [Inbox](http://127.0.0.1:3080/weave/#inbox) is private. A reviewed draft cannot send anything externally. An unknown receipt must stay unresolved until verified.
4. Check [Settings](http://127.0.0.1:3080/weave/#settings) for the expected local model and skills. Live speech accuracy retests were waived by the owner. Keep voice intent confirmation enabled.

## Install, disable and remove

The reviewed installation needs no reinstall. For another local installation put the archive and its matching `.sha256` file in a stable `out/` directory. Compare the digest with the table above. Stop activity and back up the Web profile and local data before changing versions. Use the supplied package. Rebuilding creates a new verification obligation.

```sh
(
  set -e
  cd out
  shasum -a 256 -c dsh-plugin-weave-0.2.0-rc.1.tgz.sha256
  dsh plugin --profile web add "$PWD/dsh-plugin-weave-0.2.0-rc.1.tgz" --ignore-scripts
)
```

Restart the existing DSH Web service. If no service exists, use `dsh web --host 127.0.0.1 --port 3080`. Do not share the login URL. A clean install needs access to public dependencies or a verified local cache. Disable by merging the following into the existing Weave entry in `$DSH_HOME/profiles/web/cordis.patch.yml`. Preserve its config and restart.

```yaml
- id: weave
  disabled: true
```

Remove the disabled flag and restart to re-enable. To uninstall, remove the Weave entry from the overlay, run `dsh plugin --profile web remove dsh-plugin-weave` and restart. Data remains in `$DSH_HOME/weave`. Keep the archive used by the local package manager.

## Recovery

Use the [backup commands](../README.md) and [isolated restore procedure](recovery.md). The default DSH home is `~/.dsh`. Preserve the latest independent `tasks.sqlite.safety` with revocations and the new approval attempt records. The migration is additive. The ledger can only import attempts retained at upgrade. A missing journal, hash mismatch or unsupported schema must stop the restore.

For a code rollback, pause schedules, stop DSH Web, retain the current DB and journal, and reinstall a compatible verified archive using the same install command with its file path. Restore the matching configuration. Remove Whisper settings before returning to a build without Whisper. Older builds lack the receipt fix. Keep pending actions and dispatch disabled, reconcile uncertain outcomes and check restored data before resuming. Never replace the safety journal with an older copy. Do not start an M1 build over M2 data without an isolated compatibility check.

## Scope and dependencies

- The model route `opencode-go/deepseek-v4.1-flash` requires the owner's account. Chat sends explicitly submitted text and selected context to this external service. Local comparison, drafts and transcription are separate. [Device access](device-access.md) needs trusted HTTPS and explicit grants. See [OpenAPI](../packages/mobile-api/openapi.json), [events and Swift example](transport.md).
- Real tests covered the local host, private delivery, Chrome, a loopback TLS gateway, the Swift client and synthetic requests to the configured chat model. Desktop microphone accuracy on this package, a physical handset, lock screen, network handoff, full system disconnection, production push, cloud ASR, external memory accounts and third-party delivery remain unverified. The optional gateway and push endpoint default off. Do not grant production access on this evidence.
- Runtime libraries `ws@8.23.2`, `zod@4.4.3` and optional `transcribe-cpp@0.4.1` use MIT licenses. The tested native stack uses `@transcribe-cpp/darwin-arm64-metal@0.4.1` and `koffi@3.5.0` (MIT). Models are separate from the archive. Check the upstream [SenseVoice model license](https://huggingface.co/FunAudioLLM/SenseVoiceSmall), [Silero VAD license](https://github.com/snakers4/silero-vad) and [Whisper model card](https://huggingface.co/openai/whisper-large-v3-turbo) before distributing weights.
- Offline provisioning uses DSH's [pinned ONNX files](https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/tree/2365baeacb507f821a0c8120fcee3d484dba7a07) and [VAD](https://huggingface.co/csukuangfj/vad/tree/fba88cd2e921609e7675c3aaf51e0b9b295da4bc). Place the first three verified files under `$DSH_HOME/speech-to-text/sensevoice/models/` as shown. For [Whisper](local-speech.md), point to the existing trusted GGUF file. The example digest is for the local Orca Q8_0 asset only. No weights or credentials are distributed here.

| Local file | SHA-256 |
| --- | --- |
| `sensevoice-onnx/model.int8.onnx` | `c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51` |
| `sensevoice-onnx/tokens.txt` | `f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc` |
| `silero/silero_vad.onnx` | `a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28` |
| `whisper-large-v3-turbo-Q8_0.gguf` | `b2e30cc286bc9f3aba4db9099fc7403543497c05ce7100d0d83091ddfd25a183` |
