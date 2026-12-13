# Local speech models

[简体中文](local-speech-zh.md) · [Usage](../README.md) · [Voice protocol](transport.md)

## Choose a model

Open [Settings](http://127.0.0.1:3080/weave/#settings) → Voice input → Local speech model. Each browser remembers its selection. The first configured entry is the default. The choice applies to the next recording, audio file or live caption session. It does not change the chat model. Voice drafts require review before manual submission.

Weave keeps SenseVoice as the default on unchanged installations. To enable [Whisper Large v3 Turbo](https://huggingface.co/openai/whisper-large-v3-turbo), supply a compatible GGUF file for [transcribe.cpp](https://github.com/handy-computer/transcribe.cpp). Weave uses its own optional `transcribe-cpp@0.4.1` runtime. No Orca installation is required. A completed local model managed by Orca can be shared read-only. Weave never downloads or bundles the weights.

1. Use a trusted local model. Compare `shasum -a 256 "/absolute/path/to/model.gguf"` with a trusted digest. Do not select a partial download. Leave the file in place while loaded.
2. Back up the Web profile. Merge the following into the Weave entry in `$DSH_HOME/profiles/web/cordis.patch.yml`, keeping other settings. Replace the absolute path and checksum. Use `zh` for Mandarin with a simplified Chinese transcription prompt or `auto` for language detection. Restart DSH Web.

```yaml
- id: weave
  config:
    speech:
      profiles:
        private:
          providers: [whisper-large-v3-turbo, sensevoice-local]
          allowCloudAudio: false
      whisper:
        modelFile: /absolute/path/to/whisper-large-v3-turbo-Q8_0.gguf
        sha256: "REPLACE_WITH_VERIFIED_SHA256"
        language: zh
```

3. Wait for the ready indicator. A missing runtime, model or checksum match leaves Whisper unavailable. Select SenseVoice explicitly if its local assets are ready. No recording is forwarded to the cloud or another engine on failure. If Orca removes or replaces the file, stop using it, verify the replacement and update the host configuration.
4. To revert to the old plugin, first restore the previous speech configuration and restart with its matching archive. No database migration is required. Live captions use repeated local decoding and a final full pass. A parallel second opinion temporarily needs another model instance.

## W18 verification · 2026-12-13

`0.2.0-dev.7`, macOS arm64, Node 26.15.0, pnpm 10.34.5, DSH 0.3.0-rc.1, Metal, local Whisper Q8_0 and SenseVoice INT8. Two builds matched the archive digest below. 138 Node tests passed. The same 20 synthetic Mandarin recordings produced the following warm HTTP round-trip results, excluding initial model loading.

| Engine | Correct evening times | Exact intent phrases | P50 / P95 |
| --- | --- | --- | --- |
| Whisper Large v3 Turbo, zh | 20/20 | 14/20 | 1168.5 / 1178 ms |
| SenseVoice | 20/20 | 10/20 | 132 / 160 ms |

The small sample does not establish general accuracy. Whisper also misheard “只拟稿”. The preview retained the transcript, showed 20:00 and requested a draft-only decision. Switching engines survived reload. All four strategies used only the selected engine. Simulated microphone input produced provisional and final captions. No chat was submitted and the Whisper test observed zero non-loopback attempts from the browser and monitored Node sockets. This comparison used synthetic inputs. The [earlier real recording](preview-retest.md) used SenseVoice on a separate M1 build.

Use Chrome, Python Playwright, OpenSSL, [the compiled Swift example](transport.md), existing SenseVoice assets and synthetic WAV files from `node tests/fixtures/voice.mjs`. Use the tested model file for the digest below. Replace both sample paths. Early setup runs encountered registry resets and a plugin removal timeout. An extra live chat check timed out once. Its rerun using three synthetic questions passed on the configured OpenCode Go route. With public dependency metadata and packages cached on macOS, set `WEAVE_TEST_OFFLINE_DEPS=1` for the disposable profiles. The listed checks then exited 0. This is a module retest, with W14 still in human review.

```sh
(
  set -e
  pnpm install --frozen-lockfile --ignore-scripts
  pnpm typecheck
  pnpm test
  pnpm probe
  pnpm pack:plugin
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.2.0-dev.7.tgz"
  export WEAVE_TEST_SHA256=a7510577e68836b708e22df49e36f652a93c729c9170d528c074c3db55fb40d2
  export WEAVE_WHISPER_FILE="/absolute/path/to/whisper-large-v3-turbo-Q8_0.gguf"
  export WEAVE_WHISPER_SHA256=b2e30cc286bc9f3aba4db9099fc7403543497c05ce7100d0d83091ddfd25a183
  python3 -Bu tests/e2e/demo/whisper.py
  python3 -Bu tests/e2e/demo/assistant.py --audio --policies
  python3 -Bu tests/e2e/demo/offline.py --slow
  for t in lifecycle verify review restore weekly devices goals transport
  do
    python3 -Bu "tests/e2e/demo/$t.py"
  done
  python3 -Bu tests/e2e/demo/upgrade.py /path/to/dsh-plugin-weave-0.1.0-beta.6.tgz
)
```

## Repeating the desktop microphone check

Run [the review helper](../tests/e2e/demo/microphone.py) from this checkout. Pin the intended archive and checksum. The example selects the M1 artifact for W12. For the Whisper development build, use the dev.7 archive, its digest and the two model variables above, then append `--whisper`. Keep evidence for each engine and build separate. Both archives passed `--simulate` with local synthetic audio.

```sh
(
  set -e
  export WEAVE_TEST_ARCHIVE="/path/to/dsh-plugin-weave-0.1.0-beta.6.tgz"
  export WEAVE_TEST_SHA256=4eb6ed98a85d49476feb80672d149bff601563a1c78c710e66578b0022a1f7f2
  python3 -Bu tests/e2e/demo/microphone.py --simulate
)
```

For an owner-approved recording session only, replace `--simulate` with `--interactive`. This opens a disposable Chrome window for up to 15 minutes. The helper never clicks the microphone or grants permission in interactive mode. It disables the chat model, blocks browser writes except local transcription, and reports flags without logging the transcript. Closing the window ends the test. Check the original on screen before changing it.

1. Click Speak, say “早八点……不，晚上八点，只拟稿” and stop. Look for 20:00 and a draft-only indication. When uncertain, both Confirm and Send must stay disabled until a choice. Discard and repeat.
2. Record “晚上九点，不要发给项目组”. Check the time, negation and recipient. Choose to keep the text and confirm. Edit the recipient to “小林”. Send must become unavailable. Change the negation, check again and discard.
3. Report the archive digest, engine, real versus simulated input, completed attempts and observations. An interrupted recording is not a completed attempt. An exit code alone cannot approve a real recording.

## Owner decision on the remaining voice check · 2026-12-13

W12 / W14 · T02 / T13. The owner ended the accuracy exercise after one completed desktop microphone preview on [M2 dev.7](https://github.com/MosBot-AI/weave/commit/5a11299e1fc06ef7fd0fd80e7b11a6b320e55710), using the Whisper archive and digest above. As on [M1 beta.6](https://github.com/MosBot-AI/weave/blob/2f172174aa8a389ba6333d8c5245a16bd5f710c0/docs/preview-retest.md), the time was 20:00. The exact draft-only phrase was missing. Both builds asked for an explicit choice and disabled confirmation and submission before selection. These observations verify the guard for those attempts only.

The remaining live repetitions and negation and recipient changes were skipped at the owner's request. They are not counted as passed. The interactive helper was interrupted on request (exit 130). Its final automatic checks did not run. The temporary profile was removed. Prior automated checks on synthetic inputs remain separate. The owner waived further voice accuracy testing for W12. W14 remains subject to a separate human milestone decision.
