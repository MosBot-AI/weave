# Weave 文档

[M2 本机预览交付与回滚](m2-handoff-zh.md)

[W20 跨模块验收](m2-acceptance-zh.md)

[本机语音模型与复测](local-speech-zh.md)

[语音核对与慢加载复测](preview-retest-zh.md)

[W10 周报调度与 W14 复测](scheduler-acceptance-zh.md)

[备份恢复与复测](recovery-zh.md)

[W14 复核修复与复测](w14-review-zh.md)

[主会话、旁聊与引用](main-conversation-zh.md)

[English](README.md)

Weave 是为 DeepSeek Harness（DSH）设计的自托管个人助理插件。当前开发版支持真实对话、本地语音、记忆和每周对比。首版的验收目标是用户教一次做法，之后每周在私人收件箱里收到一份有出处的新报告。

[使用指南](../README-zh.md) · [助理开发版验收](assistant-acceptance-zh.md) · [文字演示验收记录](demo-acceptance-zh.md)

| 想了解什么 | 从这里开始 |
| --- | --- |
| 哪里看进度和下一步 | [目标使用与验收](goals-zh.md) |
| 接入 HTTP、事件和语音 | [协议与验收](transport-zh.md) |
| M2 各模块验证到哪一步 | [模块验收](m2-modules-zh.md) |
| 如何配对手机和撤权 | [设备接入与验收](device-access-zh.md) |
| 用户如何交办、保存做法、跳过本周或暂停 | [产品评审与离线演示](design-review-zh.html) |
| 首版做什么，七个包怎样分工 | [实施方案](implementation-plan-zh.md) |
| 什么时候可以派工，如何验收 | [开工单](implementation-guide-zh.md) |
| 重启、改期、撤权或恢复备份时怎么办 | [运行契约](runtime-contracts-zh.md) |
| 读取 22 个任务及 24 个验收用例 | [机器可读清单](implementation-tasks-zh.json) |

[实施看板](https://github.com/orgs/MosBot-AI/projects/6/views/1) · [可领取](https://github.com/orgs/MosBot-AI/projects/6/views/2) · [按角色](https://github.com/orgs/MosBot-AI/projects/6/views/3) · [里程碑](https://github.com/orgs/MosBot-AI/projects/6/views/4) · [复核与阻塞](https://github.com/orgs/MosBot-AI/projects/6/views/5)

在仓库根目录执行 `python3 scripts/check_plan.py` 检查计划一致性。使用有看板读取权限的 GitHub CLI 登录后，运行 `python3 scripts/project_ready.py` 核对实时可领取任务。操作步骤见[开工单](implementation-guide-zh.md)。

[更新日志](../CHANGELOG-zh.md)
