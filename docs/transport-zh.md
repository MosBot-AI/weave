# Weave HTTP、事件与语音

[English](transport.md) · [OpenAPI 3.1](../packages/mobile-api/openapi.json) · [Swift 示例](../examples/client/WeaveClient.swift) · [设备授权](device-access-zh.md)

本机主人身份由 DSH 验证。可选 HTTPS 设备入口单独验证设备。不要把主人凭据传给设备。写请求使用准确的 Origin，每次操作提供新的 `Idempotency-Key`，相同请求重试才复用。HTTP 前缀为 `/api/v1/weave`，请求字段见生成的接口契约。设备只能访问已授权资源。交接和草稿审批仅主人可操作。本地审批不会向外发送内容。

## 进度

先用 `GET /snapshot` 获取快照及游标，再连接 `GET /events?cursor=N`。无名 SSE 事件包含递增 ID 和 Progress 对象。按 ID 读取任务获取授权结果。从已连续读到的最后一个 ID 重连，优先采用 `Last-Event-ID`。收到 `reset` 时先重新获取快照。设备会话过期需通过 HTTPS 轮换凭据后重连。撤权同时终止两种凭据和活动连接。

## 本机语音协议 v1

具备语音权限时，`GET /home` 的 `speechModels` 按主机顺序列出本机模型标识和状态，不含文件路径。整段录音可用 `X-Weave-Speech-Model` 请求已配置的标识。实时输入的 `start` 可带可选字段 `model`，重连仍沿用原模型。省略时使用第一项，不可用时不自动切换。见[本机语音](local-speech-zh.md)。

连接 `/api/v1/weave/voice/stream`，设备入口使用 WSS，主人回环服务使用同源 WS。设备需获语音权限。第一条发送以下内容。

```json
{"type":"start","version":1,"location":"host-local","format":{"codec":"pcm16le","sampleRate":16000,"channels":1}}
```

- `started` 返回 `utterance_id`。二进制帧以从 1 开始的 4 字节无符号大端序号开头，后接 10–250 毫秒有符号小端 PCM16。支持 16、32、48 kHz 单声道或双声道，最长 60 秒。
- `ack` 返回最高连续序号 `through`、缺帧和剩余容量。未确认帧最多 12 条。断线后由同一主体在 10 秒内发送 `{"type":"resume","utterance_id":"…"}`，只补缺失或未确认帧。取消、过期或撤权均不可恢复。
- `pause` 仅提示停顿。`asr_partial` 为滑动窗口候选字幕。示例 `{"type":"finish","last":31}` 表示 31 帧结束后整段识别。`asr_final` 含修订号。以实际修订替换 `{"type":"confirm","revision":2}` 里的数字。`confirmed` 只表示确认草稿。`{"type":"cancel"}` 丢弃工作。连接最长 120 秒。
- `missing_frames` 需补帧，`backpressure` 需缩小窗口，`stale_confirmation` 须核对最新候选。格式错误、失去会话或超时需丢弃缓冲音频。不得自动转交其他提供方。

推送默认关闭。主人配置的 `pushEndpoint` 支持 HTTPS 或本机 HTTP 回环。仅在有新收件箱投递时发送通用通知，不含正文、标识和来源。回执不明时不自动重发，以收件箱为准。

## T10 验收

使用带 Swift、Chrome、Python Playwright、OpenSSL、固定版 DSH 和本地 SenseVoice 资源及语音样例的 macOS。测试创建临时证书与独立配置。Swift 示例从标准输入读取邀请，测试 CA 只用于回环地址。

```sh
node scripts/openapi.mjs
pnpm pack:plugin
swiftc -module-cache-path .weave/swift-cache examples/client/*.swift -o out/weave-client
node --test tests/transport/*.test.mjs
python3 tests/e2e/demo/transport.py
```

已在 macOS arm64、Node 26.15.0 和 DSH 0.3.0-rc.1 通过。Swift 完成配对、轮换、提交和 SSE 重连及游标重置。两种浏览器入口均使用真实本地推理，在合成录音上收到临时和最终字幕。受控环境验证了撤权、补帧、防重和通用推送。未验证生产推送服务或实体手机。
