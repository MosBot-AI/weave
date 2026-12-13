# Weave 助理开发版验收记录

[English](assistant-acceptance.md) · [使用指南](../README-zh.md) · [计划](implementation-guide-zh.md)

2026-12-13，代码 `3a5fd4f`，包 `0.1.0-dev.2`，SHA-256 `12935d5b943e2d43741f04896e52a27f6d4e9288a44c2a5aecc2abde0a7957fd`。macOS arm64、Node.js `26.15.0`、pnpm `10.34.5`、DSH `0.3.0-rc.1` 和 Chrome。范围为三个普通工单。W08、W14 和 W21 仍需人工验收，未批准发布。

## 测试结果

- **W06**　20 条合成录音在本机 SenseVoice INT8 上全部返回非空文本。实测了 WAV 导入、修改单词和手动确认，确认未直接发消息。自动测试拒绝了格式错误、被替换为云端的提供方和取消后的迟到结果。“只拟稿”等词出现过同音误识。这不是准确率结论。未使用真实用户的麦克风。
- **W09**　浏览器保存记忆，宿主重启后能读回。测试覆盖作用域、过期、冲突、遗忘、索引重建、旧快照恢复、缺日志阻止恢复、备份校验和记忆默认不随消息发送。T05 通过。T21 已验证本地数据部分，外部副本和真实设备撤权仍需后续验收。
- **W10**　浏览器从对比结果生成技能、启用周例程、手动执行并查阅报告。关闭网页后，真实 DSH 宿主的 Cordis 定时器在北京时间 19:17 读取两份更新的合成文件，投递一份报告。交期从 7 周变为 9 周，报价由 50 元变为 52 元。受控时钟覆盖 T03、T16、T19 的改期、重复回调、暂停、跳过及停机。T20 覆盖费用预留、Token、并发、超时、重试和重启后计数。测试未证明机器连续运行一周。
- **对话**　用指定的 `opencode-go/deepseek-v4.1-flash` 提交一道合成问题，页面收到“一周有 7 天”。目标路由由宿主提供。测试不动个人对话。模型生成文字，不调用外部行动工具。

## 复现

`pnpm test` 共 69 项通过。以下命令退出码为 0。Chrome 验收使用 Python Playwright 和临时 DSH 配置。`--audio` 要求已安装本机 SenseVoice 资源和 20 条合成 WAV，macOS 生成命令见下方。`--wake` 等到下一个可用整分钟。只在已获准使用现有 OpenCode Go 账号时增加 `--model` 发送合成问题。

```sh
python3 scripts/check_plan.py
pnpm typecheck
pnpm test
pnpm probe
pnpm pack:plugin
node tests/fixtures/voice.mjs
node tests/fixtures/check-audio.mjs
python3 tests/e2e/demo/verify.py
python3 tests/e2e/demo/assistant.py --audio --wake
```

首次带模型的测试在模型回答后过早检查周报已读状态，未等待读取请求完成。修正测试后使用同一个包重测，未重复发送问题。语音和资料属于合成样例，HTTP、模型、转写、定时器、SQLite 和重启使用真实实现。
