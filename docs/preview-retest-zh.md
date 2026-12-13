# 语音核对与资料对比慢加载复测

[English](preview-retest.md) · [此前 beta.5 复核](https://github.com/MosBot-AI/weave/blob/2f0ea98ddca307f07f4495212811dda3e3836426/docs/scheduler-acceptance-zh.md) · [周报验收](scheduler-acceptance-zh.md)

2026-12-13 · W07 / W12 / W14 · 仅供本机预览，人工验收尚未完成。

**dsh-plugin-weave-0.2.0-dev.6.tgz** · SHA-256 `a63ba3e328d659bd3d75df5f7b95dc59573d8e61dcf0ed17cfebda290b5de166`。连续两次构建一致。以下结果仅针对这份包。

## T02 / T13 / T24

- 说“早八点……不，晚上八点，只拟稿”，先看时间和原文。当涉及时间或投递而起草限制不清时，可选择补上“只拟稿，不对外发送”或按当前文字保留原样。两种方式仍需手动确认和发送。改字会让先前的选择失效。提示无法还原漏掉的录音。
- 合成语音使用真实本机 SenseVoice。另用模拟转写结果覆盖原句完整、同音误识、末句丢失、否定与指令冲突，检查两种选择、恢复原文、改字和旁聊切换。测试没有发送语音草稿。
- 桌面真实麦克风结果只属于 M1 beta.6。M2 使用合成录音，另检查了 320、390、1366 像素宽度。本包尚无真实麦克风结论。

## T01 / T17 / T22

在 beta.5 上延迟加载资料对比脚本，提前点击会触发浏览器默认表单提交并导致导航卡住。这是此前偶发超时的一种可能原因。新版提交按钮初始禁用，提交处理也会检查首次同步。模块加载失败时点击“重试加载”可保留输入。

慢加载测试先暂缓脚本请求，尝试点击和回车，再让脚本加载失败并重试。暂缓首次快照时又直接触发表单。页面就绪前没有写入。主动提交一次只创建一个任务，刷新后有两条原文。浏览器断线重连后未发送的语音草稿仍在。受监测的浏览器和 Node 连接均无非回环请求。未测实体手机、换网和整机断网。

## 复现

使用 macOS arm64、Node 26.15.0、pnpm 10.34.5、DSH 0.3.0-rc.1、Chrome、Playwright、OpenSSL 和本机语音资源。可用 `node tests/fixtures/voice.mjs` 生成合成样本。下列命令均以 0 退出，134 项 Node 检查通过。请按[传输说明](transport-zh.md)编译 Swift 客户端，升级检查需提供 beta.6。目标、升级、回滚和本机语音帧传输均通过。

```sh
(
  set -e
  pnpm typecheck
  pnpm test
  pnpm test:audio
  pnpm probe
  pnpm pack:plugin
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.2.0-dev.6.tgz"
  export WEAVE_TEST_SHA256=a63ba3e328d659bd3d75df5f7b95dc59573d8e61dcf0ed17cfebda290b5de166
  for t in offline review restore weekly lifecycle devices verify
  do
    python3 -Bu "tests/e2e/demo/$t.py"
  done
  python3 -Bu tests/e2e/demo/offline.py --slow
  python3 -Bu tests/e2e/demo/assistant.py --audio --policies --wake
  python3 -Bu tests/e2e/demo/goals.py
  python3 -Bu tests/e2e/demo/transport.py
  python3 -Bu tests/e2e/demo/upgrade.py /path/to/dsh-plugin-weave-0.1.0-beta.6.tgz
)
```
