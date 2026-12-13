# W14 复核修复与复测

[English](w14-review.md) · [文档](README-zh.md)

**2026-12-13 · codex/weave-m2 · W14 保持 Review。** 本次反馈的三项问题已通过自动复测，仍待人工验收，尚未批准发布。

- 测试包为 `dsh-plugin-weave-0.2.0-dev.2.tgz`。环境为 macOS arm64、Node 26.15.0、pnpm 10.34.5、DSH 0.3.0-rc.1、无头 Chrome 与本机 SenseVoice。两次构建的 SHA-256 均为 `a950e677bd03daf8b9a464dfb9eb6589a6c073092ff86e183396932ae34d238c`。
- 在 M1 beta.2 复现了三项问题，旧包 SHA-256 为 `5733bd17dcb083ef56394125e244ae1e0ed97de44c9f2e43f87742a52fd42e43`。[复测脚本](../tests/e2e/demo/review.py) 在临时配置中用同一个修正版包完成三项检查，期间未发送聊天消息。

| 用例 | 实测结果 |
| --- | --- |
| W22 / T24 | 从侧栏切换和用浏览器后退，主会话、旁聊都能找回自己的草稿。同一会话迟到的导航事件不会撤销新预览。 |
| W12 / T02 | 合成录音识别为“早8点不晚上8点治你稿。”。改字前已显示 20:00 和疑似“仅草稿”的限制，原文不变。分别修改时间、否定词和收件人，重新确认前均无法点击发送或按回车提交。切换会话保留待复核的修改，撤销可恢复上次确认的草稿。程序直接改字也会在提交时检查。 |
| W10 / T19 | 受控时钟覆盖北京时间 2026 年 12 月 11、18、25 日和 2027 年 1 月 1 日的 20:00。再次检查没有重复执行。临时环境停机后模拟跨过四个周五，重启时默认策略显示四次错过，只补最近一次则显示三次错过和一次送达。 |

## 复现方法

在干净的工作区安装项目依赖、Chrome、Python Playwright、DSH 本机语音资源和 Tingting 语音。106 项 Node 测试通过。下列检查均以 0 退出。本次复用已有的合成音频，新工作区可用下面的音频生成命令创建样本。验证了四种语音策略、实时字幕、两个整段识别候选、目标、从 beta.2 升级、恢复与 Swift 客户端通信。每种策略都命中 20/20 个预期晚间时间，完整意图短语命中 10/20。升级测试需提供旧包路径。

```sh
python3 scripts/check_plan.py
pnpm typecheck
pnpm test
pnpm probe
pnpm pack:plugin
node tests/fixtures/voice.mjs
python3 tests/e2e/demo/review.py
python3 tests/e2e/demo/verify.py
python3 tests/e2e/demo/devices.py
python3 tests/e2e/demo/offline.py
python3 tests/e2e/demo/assistant.py --audio --policies
python3 tests/e2e/demo/goals.py
python3 tests/e2e/demo/upgrade.py /path/to/dsh-plugin-weave-0.1.0-beta.2.tgz
swiftc -module-cache-path .weave/swift-cache examples/client/*.swift -o out/weave-client
python3 tests/e2e/demo/transport.py
```

同音提示可能误判，发送前仍需核对原文。修复后会记录后续停机缺口，无法还原旧版本已漏记的历史。活动列表展示最近 100 条。未测实体手机、真实麦克风、整机断网和对外投递。离线检查覆盖浏览器及受监测的 Node 连接。
