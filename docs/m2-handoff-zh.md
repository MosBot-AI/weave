# M2 本机预览交付与回滚

[English](m2-handoff.md) · [使用指南](../README-zh.md) · [W20 验收](m2-acceptance-zh.md) · [更新日志](../CHANGELOG-zh.md)

**W21 · 2026-12-13 · 用户已确认本机预览通过。** 验收针对下表所列的 W20 原包，保留文中已注明的限制。按用户决定跳过追加真人语音检查。未将本候选包发布到 npm、创建公开版本或合并到主分支。

| 交付内容 | 核对结果 |
| --- | --- |
| 安装包 | `dsh-plugin-weave-0.2.0-rc.1.tgz` · 176995 字节 · Apache-2.0 |
| SHA-256 | `689ea676c3f74b05b375ba04ad039d4887615af892d02c57612e14dbe3dd8bfd` |
| 代码 | [b6366bf](https://github.com/MosBot-AI/weave/commit/b6366bfa182855a257eb9dc616937ba793f4ecfe) · [W20 验收](https://github.com/MosBot-AI/weave/commit/002a78d0340152cfc5d622a2649e5bc6fdf55a9c) |
| 实测宿主 | macOS arm64、Node 26.15.0、pnpm 10.34.5、DSH 0.3.0-rc.1、Cordis 4.2.0 |
| 声明的运行版本 | Node `^24.22.3 \|\| >=26.13.1`、DSH `0.3.0-rc.1`、可选宿主对等依赖 `@deepseek-ai/cordis@4.2.0`。未承诺其他宿主版本。 |

W21 直接使用 W20 验过的文件，未重新打包。包内 23 个文件与实际安装文件逐一相同。包版本、OpenAPI、依赖锁和 DSH 补丁一致，六个内部包均保持私有。现有 Web 配置已单独备份，从 dev.7 升级后原浏览器会话、主会话标识、目标链接、技能绑定和其他设置均保留。已初始化审批日志，原先配置的本地 Whisper 显示就绪。未要求再次录音。

## 主人验收

1. 在已登录 DSH 的浏览器打开[主会话](http://127.0.0.1:3080/weave/)。刷新前先复制未发送的草稿。检查主会话是否保留，开旁聊后仍能回来。只有主动引用才带回消息。
2. 在主会话试用下面的合成示例，选“只比较一次”。检查交期延长一周、报价上涨五元和两条原文。只保存做法不会开启跟踪。

   > 比较 A1 的交期和报价。上期：A1：交期 6 周，报价 50 元。本期：A1：交期 7 周，报价 55 元。

3. 打开[目标](http://127.0.0.1:3080/weave/#goals)，查看置顶目标、下次执行、活动和来源。只有授权相应范围后才会读取更新的本地文件。[收件箱](http://127.0.0.1:3080/weave/#inbox)仅本人可见。确认草稿不会对外发送。回执不明时应保持待核对。
4. 在[设置](http://127.0.0.1:3080/weave/#settings)核对本机语音模型和技能。按用户决定跳过追加真人准确率测试，保留语音意图确认。

## 安装、禁用和卸载

当前已安装的版本无需重装。其他本机安装时，将安装包与配套的 `.sha256` 文件一起放进固定的 `out/` 目录，核对上表摘要。变更版本前暂停工作并备份 Web 配置与本地数据。直接使用交付包，重新打包后需重新验收。

```sh
(
  set -e
  cd out
  shasum -a 256 -c dsh-plugin-weave-0.2.0-rc.1.tgz.sha256
  dsh plugin --profile web add "$PWD/dsh-plugin-weave-0.2.0-rc.1.tgz" --ignore-scripts
)
```

重启现有 DSH Web 服务。没有运行中的服务时使用 `dsh web --host 127.0.0.1 --port 3080`。请勿分享登录地址。新安装需要公共依赖源或已验证的本地缓存。禁用时将下面的字段合并到 `$DSH_HOME/profiles/web/cordis.patch.yml` 已有的 Weave 条目中，保留原配置并重启。

```yaml
- id: weave
  disabled: true
```

移除禁用字段并重启即可恢复。卸载时先从补丁中移除 Weave 条目，再执行 `dsh plugin --profile web remove dsh-plugin-weave` 并重启。数据保留在 `$DSH_HOME/weave`。本机包管理器使用的安装包需妥善保留。

## 恢复

参考[备份命令](../README-zh.md)和[隔离恢复步骤](recovery-zh.md)。默认 DSH 目录为 `~/.dsh`。保留最新独立日志 `tasks.sqlite.safety`，其中包含撤销和新增的审批尝试记录。升级只增加表结构，只能导入升级时仍保留的尝试。缺少日志、校验失败或数据库结构不兼容时停止恢复。

回滚代码前暂停计划，停止 DSH Web，保留当前数据库和独立日志。用前面的安装命令改指兼容的已验证旧包，恢复匹配的配置。退回不支持 Whisper 的版本前移除其配置。旧版缺少回执修复，待处理动作和提交功能应保持停用。核对不确定的回执并检查数据后再恢复工作。不要把独立日志换成旧副本。未经隔离兼容验证，不要让 M1 直接使用 M2 数据。

## 范围和依赖

- 模型路由 `opencode-go/deepseek-v4.1-flash` 需要主人账号。聊天会将明确提交的文本和选中上下文发到该外部服务。本机对比、草稿和语音识别独立运行。[设备接入](device-access-zh.md)需可信 HTTPS 和明确授权。开发接口见 [OpenAPI](../packages/mobile-api/openapi.json) 与[事件及 Swift 示例](transport-zh.md)。
- 真实验证覆盖本机宿主、私人收件箱、Chrome、回环 TLS 网关、Swift 客户端与经配置模型处理的合成请求。本包的真人麦克风准确率、实体手机、锁屏、切网、整机断网、生产推送、云端识别、外部记忆账号和第三方投递未经验证。设备网关和推送地址默认关闭，不据此开放生产权限。
- 运行依赖 `ws@8.23.2`、`zod@4.4.3` 和可选 `transcribe-cpp@0.4.1` 使用 MIT 许可。实测原生库为 `@transcribe-cpp/darwin-arm64-metal@0.4.1` 与 `koffi@3.5.0`（MIT）。模型不在安装包内。分发权重前核对上游 [SenseVoice 模型许可](https://huggingface.co/FunAudioLLM/SenseVoiceSmall)、[Silero VAD 许可](https://github.com/snakers4/silero-vad) 和 [Whisper 模型说明](https://huggingface.co/openai/whisper-large-v3-turbo)。
- 离线准备可使用 DSH 固定版本的 [ONNX 文件](https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/tree/2365baeacb507f821a0c8120fcee3d484dba7a07) 与 [VAD](https://huggingface.co/csukuangfj/vad/tree/fba88cd2e921609e7675c3aaf51e0b9b295da4bc)。将下表前三个已核验文件按路径放在 `$DSH_HOME/speech-to-text/sensevoice/models/` 下。[Whisper](local-speech-zh.md) 直接指定已有可信 GGUF，示例摘要仅对应本机 Orca 的 Q8_0 文件。交付内容不含任何模型权重或登录凭据。

| 本地文件 | SHA-256 |
| --- | --- |
| `sensevoice-onnx/model.int8.onnx` | `c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51` |
| `sensevoice-onnx/tokens.txt` | `f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc` |
| `silero/silero_vad.onnx` | `a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28` |
| `whisper-large-v3-turbo-Q8_0.gguf` | `b2e30cc286bc9f3aba4db9099fc7403543497c05ce7100d0d83091ddfd25a183` |
