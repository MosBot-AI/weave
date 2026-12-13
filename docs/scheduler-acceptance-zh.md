# W10 周报调度与 W14 复测

[English](scheduler-acceptance.md) · [恢复与配对](recovery-zh.md) · [此前的复核](w14-review-zh.md)

**2026-12-13 · 本机预览 · W14 等待人工复核。** 尚未批准发布。本次测试包为 `dsh-plugin-weave-0.2.0-dev.4.tgz`，两次构建的 SHA-256 均为 `3bd6f6ea4a23efb1bac6f607aaae763b1b59b5889ede31dfe6d84e0b4f4fb729`。浏览器实测锁定这个包，Node 测试使用同一版本的工作区构建。此前 beta.3 和 beta.4 的结果分别保留。

## 修复内容

将周五 20:00 改到 20:05 后，重放已取消的回调会留下两个定时器，关闭后仍剩一个。修复后，已被替换或执行过的回调失效。只有任务成功入队才会唤醒处理队列。无需迁移数据或手动操作。

## 验收结果

| 用例 | 检查与观察 |
| --- | --- |
| T01 | 干净 DSH 环境中模拟提交回执丢失，重试后仍只有一项任务、两条引用。刷新和重启后结果一致，停止的任务没有产物。 |
| T02 | 用本机 SenseVoice 识别合成录音。改字前显示 20:00 和疑似“仅草稿”限制，原文仍有同音误识。修改时间、否定词或收件人后需要重新确认。 |
| T03 | 北京时间 21:41，网页关闭后，DSH 真实定时器读取更新的文件，投递一份私人报告。跨午夜和重复回调用受控时钟验证。 |
| T04 | 两个 Chrome 会话通过回环 TLS 验证配对、轮换、权限限制和撤权。配对测试会等待初始会话刷新完成。 |
| T05 | 重新安装后保留更正过的偏好。恢复旧快照和重建索引后，已遗忘的记忆没有回来。 |
| T06 | 禁用后路由消失，重载、卸载和重装通过。受控时钟下关闭后没有残留周报定时器。缺少本机语音模型时转写被阻止。 |
| T14 | 修改草稿、保存做法、安排周五 20:00。手动执行读取更新后的文件。受控时钟验证跳过、暂停与恢复，真实唤醒使用临近整分钟的计划。 |
| T15 | 仅中断临时 DSH 进程，分别在报告排队后和标记已读前执行。两次重启后仍只有一份报告，未读回执标识相同。另用子进程在写产物和投递事务中途模拟崩溃。 |
| T16 | 旧逻辑有四项受控时钟检查失败。修正后改期仅留一个新定时器，暂停时为零，关闭后为零。编辑不会重新打开已跳过的时段。 |
| T17 | A1 正在排队时，另一客户端提交并取消 B2。只有 A1 投递，保留两条 A1 原文及新交期、报价。B2 重启后仍已取消。 |
| T18 | 旧版本修改和提交都返回 409。有权限的客户端可读取第 2 版。 |
| T19 | 跨过四个周五，默认记录四次错过，只补最近一期则记录三次错过并投递一次。暂停期间不补跑。 |
| T20 | 用受控提供方和时钟验证各项限额、预留、超时、重试耗尽及重启后日用量。限额模拟没有调用按量计费的服务。 |
| T21 | 旧快照无法恢复已遗忘的记忆、撤销的访问权或取消的任务。SSE 最终进度和快照的版本号一致。 |
| T22 | 浏览器断线再连接后保留未发草稿。预置本地模型后，浏览器和受监测 Node 连接均未尝试访问非回环地址。 |
| T23 | 在不依赖源代码目录的空白配置中，将已安装的 22 个文件逐个与包内文件核对。卸载重装后保留数据。 |
| T24 | 页面切换和浏览器后退时草稿互不覆盖。模块检查覆盖主会话标识、旁聊隔离、删除引用来源和分页。三次真实模型调用只在 M1 包上执行。 |

**T13 范围。** 实际端到端交付只覆盖私人收件箱。模拟麦克风、临时 TLS 证书和浏览器断线无法证明实体手机、真实麦克风、锁屏、换网或整机断网表现。未使用或批准生产推送、云端语音识别、外部记忆账号或第三方投递。本机预览需要用户明确授予麦克风权限，设备接入默认关闭。

## 复现

使用 macOS arm64、Node 26.15.0、pnpm 10.34.5、DSH 0.3.0-rc.1、Chrome、Python Playwright 和 OpenSSL。先安装锁定的依赖和本机语音资源。缺少音频时用 Tingting 和 `node tests/fixtures/voice.mjs` 生成 20 条合成录音。111 项 Node 测试通过，所列检查均以 0 退出。升级测试需提供已核验的 beta.5 包，还需准备 Swift。M2 额外检查了目标、迁移回滚、鉴权语音帧、Swift 配对与重连。四种语音策略各命中 20/20 个晚间时间和 10/20 个完整意图短语，样本无法代表通用准确率。

```sh
(
  set -e
  python3 scripts/check_plan.py
  pnpm typecheck
  pnpm test
  pnpm probe
  pnpm test:audio
  pnpm pack:plugin
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.2.0-dev.4.tgz"
  export WEAVE_TEST_SHA256=3bd6f6ea4a23efb1bac6f607aaae763b1b59b5889ede31dfe6d84e0b4f4fb729
  for check in lifecycle restore review verify devices offline weekly
  do
    python3 -Bu "tests/e2e/demo/$check.py"
  done
  python3 -Bu tests/e2e/demo/assistant.py --audio --policies --wake
  python3 -Bu tests/e2e/demo/upgrade.py /path/to/dsh-plugin-weave-0.1.0-beta.5.tgz
  python3 -Bu tests/e2e/demo/goals.py
  swiftc -module-cache-path .weave/swift-cache examples/client/*.swift -o out/weave-client
  python3 -Bu tests/e2e/demo/transport.py
)
```
