# M2 模块验收记录

[English](m2-modules.md) · [验收计划](implementation-guide-zh.md)

2026-12-13 · Node.js `26.15.0` · DSH `0.3.0-rc.1` · macOS arm64。以下结果只覆盖各模块。W08 尚待人工确认，W14、W21 未放行。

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
