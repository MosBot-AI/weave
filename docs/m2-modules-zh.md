# M2 模块验收记录

[English](m2-modules.md) · [验收计划](implementation-guide-zh.md)

2026-12-13 · Node.js `26.15.0` · DSH `0.3.0-rc.1` · macOS arm64。以下结果只覆盖各模块。用户已确认 W08 演示、W14 和 [W21](m2-handoff-zh.md) 本机预览通过。

| 工单 | 实现 | 自动验收和限制 |
| --- | --- | --- |
| W13 | [音频帧](https://github.com/MosBot-AI/weave/commit/d50a74a8553c276b9a7e3a2aa056a05e76a86ac0) | PCM16 单声道和双声道，16/32/48 kHz，连续帧确认、补帧、重复、背压、撤权与取消均通过。使用本机整段识别器分段解码，不声称模型支持原生流式。 |
| W15 | [记忆](https://github.com/MosBot-AI/weave/commit/073564f664f7e53f63569ae8d7b223b813fc26ac) | T12 在 SQLite 和受控 JSONL 文档接口上验证了全文检索、向量索引失效、撤权、迁移、写冲突与恢复。未接入真实外部账号。 |
| W16 | [例程与审批](https://github.com/MosBot-AI/weave/commit/9af91c08e882c7311da96bbb698afdbf9d0b7ff6) | T07、T08 通过。实际临时目录变更触发一次执行，旧事件被排除。核验了全部步骤汇总、拒绝、过期、修改后的审批失效和回执核对。仅测试接收端收到一次操作，未真实外发。 |
| W18 | [语音策略](https://github.com/MosBot-AI/weave/commit/667775f02b073b1509a992d0c933711b93b75a6d) | T09 覆盖超时、取消、预算、越权和候选冲突。每种策略都在同一批 20 条合成音频上运行，使用本机 SenseVoice 的自动和中文提示，未上传音频。 |

在 `667775f` 上执行 `pnpm typecheck` 和 `pnpm test`，93 项测试通过，退出码 0。下列命令可复核相应模块。目录监听和回环测试需要本机相应权限。

```sh
pnpm install --frozen-lockfile
pnpm build
node --test tests/stream/*.test.mjs tests/personal/*.test.mjs tests/workflows/*.test.mjs tests/voice/*.test.mjs
```

本机识别器预热后，主备、路由、级联、并行的 P50/P95 分别为 115/145、113/127、233/247、225/244 毫秒。四种策略均保留了 20/20 个目标时间词和 10/20 个完整意图短语。样本不足以推断通用准确率。始终保留原文和人工确认。安装本机模型并生成合成语音后，用 `pnpm pack:plugin` 和 `python3 tests/e2e/demo/assistant.py --policies` 可复测，实际延迟会变化。

## W18 / T09 语音隐私复测

2026-12-13 · `0.2.0-dev.5` · DSH 0.3.0-rc.1、Node 26.15.0、macOS arm64、本机 SenseVoice 与合成音频。两次构建的 SHA-256 均为 `935119190a474126f6d990d42e490d666313a0b0e85d8f68c3edfe4f460d320d`。

在 dev.4 上，级联第一步会把提供方的嵌套异常交给调用方。检查语音服务是否就绪时抛出的错误和非数字置信度字段也可能带出合成标记。网页接口已处理普通异常，未观察到数据传到进程外。

策略层现已丢弃底层错误详情和无效置信度，在显示临时草稿前再次核对授权。[新增 23 项检查](../tests/voice/strategies.test.mjs) 均通过，覆盖断流、缺少置信度、取消、过期修改、超时与撤权。上述异常通过受控提供方模拟。

| 本机策略 | P50 / P95 毫秒 | 晚间时间 | 完整意图短语 | 自动改字次数 |
| --- | --- | --- | --- | --- |
| fallback | 113 / 124 | 20/20 | 10/20 | 0 |
| router | 115 / 121 | 20/20 | 10/20 | 0 |
| cascade | 227 / 263 | 20/20 | 10/20 | 0 |
| parallel_ensemble | 237 / 261 | 20/20 | 10/20 | 0 |

计时覆盖预热后的本机推理和策略选择。80 条结果均须确认。测试配置未添加词典，两种本地语言提示的提供方费用配置都为零。原文仍可能识别错误。未验证真实麦克风、云端识别和外部计费。本次模块复测不能关闭 W20 或批准发布。

134 项 Node 测试通过。下列命令使用本地模型、已有合成样本、Chrome、Python Playwright、OpenSSL 和 Swift，均以 0 退出。离线测试中浏览器和受监测的 Node 连接均未尝试访问非回环地址。

```sh
(
  set -e
  pnpm typecheck
  pnpm test
  pnpm test:audio
  pnpm probe
  pnpm pack:plugin
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.2.0-dev.5.tgz"
  export WEAVE_TEST_SHA256=935119190a474126f6d990d42e490d666313a0b0e85d8f68c3edfe4f460d320d
  python3 -Bu tests/e2e/demo/assistant.py --audio --policies
  python3 -Bu tests/e2e/demo/review.py
  python3 -Bu tests/e2e/demo/offline.py
  python3 -Bu tests/e2e/demo/lifecycle.py
  swiftc -module-cache-path .weave/swift-cache examples/client/*.swift -o out/weave-client
  python3 -Bu tests/e2e/demo/transport.py
)
```

## W16 / T08 / T21 恢复审批与丢回执

2026-12-13 · `0.2.0-rc.1` · 两次构建的 SHA-256 均为 `689ea676c3f74b05b375ba04ad039d4887615af892d02c57612e14dbe3dd8bfd`。这是供 W20 验证的候选包，未发布。

用内存接收端模拟记录动作后丢失回执。旧版本恢复审批通过时的快照后，可把同一动作提交两次。修复后先在最新独立安全日志中登记动作标识、修订及摘要，再允许调用接收端。未知回执只能查询。恢复两次后接收端调用总数仍为一次。不同修订不能冒用收据。关闭中返回、并发查询、查询失败及未提交的外层事务均有[回归用例](../tests/workflows/receipt.test.mjs)。界面草稿审批仍不对外投递。

升级时自动创建 `safety.approval_attempts` 并导入现存记录。必须保留最新 `tasks.sqlite.safety`。旧系统已丢失的历史无法重建。回滚前暂停调度，保留独立日志和已验证快照。不得用旧版重试结果未知的动作。

macOS arm64、DSH 0.3.0-rc.1、Node 26.15.0、pnpm 10.34.5。144 项 Node 测试和 11 项工作流测试通过。受限沙箱中一次额外目录监听检查未收到事件，使用本机文件监听权限重跑通过。下列命令退出码为 0。临时 DSH 配置使用已缓存的公开依赖和 `WEAVE_TEST_OFFLINE_DEPS=1`。升级测试使用 W14 已认可的 beta.6 包。

```sh
(
  set -e
  pnpm typecheck
  pnpm test
  node --test tests/workflows/*.test.mjs
  pnpm probe
  pnpm pack:plugin
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.2.0-rc.1.tgz"
  export WEAVE_TEST_SHA256=689ea676c3f74b05b375ba04ad039d4887615af892d02c57612e14dbe3dd8bfd
  python3 -Bu tests/e2e/demo/upgrade.py /path/to/dsh-plugin-weave-0.1.0-beta.6.tgz
  python3 -Bu tests/e2e/demo/restore.py
)
```
