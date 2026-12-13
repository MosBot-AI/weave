# 本机语音模型

[English](local-speech.md) · [使用指南](../README-zh.md) · [语音协议](transport-zh.md)

## 选择模型

打开[设置](http://127.0.0.1:3080/weave/#settings) → 语音输入 → 本机语音模型。每个浏览器分别记住选择。主机配置的第一项是默认值。选择会应用于下一次录音、音频文件或实时字幕，不改变对话模型。语音草稿仍需手动核对、确认和发送。

未改配置的安装继续默认使用 SenseVoice。要启用 [Whisper Large v3 Turbo](https://huggingface.co/openai/whisper-large-v3-turbo)，请提供与 [transcribe.cpp](https://github.com/handy-computer/transcribe.cpp) 兼容的 GGUF 文件。Weave 使用独立的可选运行库 `transcribe-cpp@0.4.1`，无需安装 Orca。也可以只读复用 Orca 已下载完整的本地模型。插件不会下载模型，安装包不含权重。

1. 使用可信本地模型。用 `shasum -a 256 "/absolute/path/to/model.gguf"` 核对可信校验值。不要选择下载中的文件。加载期间请保留原文件。
2. 备份 Web 配置。将下方内容合并到 `$DSH_HOME/profiles/web/cordis.patch.yml` 的 Weave 配置中，保留其他设置。替换绝对路径和校验值。普通话配简体中文转写提示用 `zh`，自动检测语言用 `auto`。重启 DSH Web。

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

3. 等待模型就绪。运行库缺失、模型缺失或校验不符时，Whisper 显示不可用。已安装 SenseVoice 本地资源时可以手动切回。失败时不会自动转到其他模型或云端。若 Orca 移除或替换模型，请先停用，核验新文件后更新主机配置。
4. 回滚到旧插件前先恢复之前的语音配置，再用对应安装包重启。无需迁移数据库。实时字幕采用本机分段解码，停止后整段复核。并行识别会临时使用第二个模型实例。

## W18 验证记录 · 2026-12-13

`0.2.0-dev.7`，macOS arm64、Node 26.15.0、pnpm 10.34.5、DSH 0.3.0-rc.1、Metal、本地 Whisper Q8_0 和 SenseVoice INT8。两次构建均与下方安装包校验值一致。138 项 Node 测试通过。同一批 20 条普通话合成录音，预热后的 HTTP 往返耗时如下，不包含首次模型加载时间。

| 模型 | 晚间时间正确 | 完整意图短语命中 | P50 / P95 |
| --- | --- | --- | --- |
| Whisper Large v3 Turbo，zh | 20/20 | 14/20 | 1168.5 / 1178 毫秒 |
| SenseVoice | 20/20 | 10/20 | 132 / 160 毫秒 |

样本量有限，无法推断通用准确率。Whisper 也会把“只拟稿”听错。预览保留原文，显示 20:00，要求核对是否仅草稿。切换模型后刷新仍保留选择。四种策略均只使用所选引擎。模拟麦克风输入可获得临时与最终字幕。Whisper 测试没有提交聊天，浏览器和受监测的 Node 连接均无非回环请求。尚未用真实麦克风测试 Whisper。[之前的真实录音](preview-retest-zh.md) 使用另一个 M1 版本的 SenseVoice。

需准备 Chrome、Python Playwright、OpenSSL、[编译好的 Swift 示例](transport-zh.md)、本地 SenseVoice 资源，以及 `node tests/fixtures/voice.mjs` 生成的合成 WAV。下方模型摘要对应实测文件。请替换两个示例路径。早期验证遇到公共源连接重置和一次插件卸载超时。附加的真实对话测试首次超时，经配置的 OpenCode Go 路由重跑三个合成问题后通过。macOS 已缓存公开依赖及元数据时，可设置 `WEAVE_TEST_OFFLINE_DEPS=1` 为临时配置离线安装。使用该方式后以下检查均以 0 退出。本记录属于模块复验，W14 仍在人工复核。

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
