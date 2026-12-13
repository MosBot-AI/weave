# Weave documentation

[M2 local preview and rollback](m2-handoff.md)

[W20 cross-module acceptance](m2-acceptance.md)

[Local speech models and retest](local-speech.md)

[Voice review and slow-load retest](preview-retest.md)

[W10 weekly scheduling and W14 retest](scheduler-acceptance.md)

[Backup, recovery and retest](recovery.md)

[W14 review fixes and retest](w14-review.md)

[Main conversation, side chats and quotes](main-conversation.md)

[简体中文](README-zh.md)

Weave is an early-stage self-hosted personal assistant plugin for DeepSeek Harness (DSH). The preview supports chat, local speech, memory and weekly comparisons. The first milestone aims to let a user teach a method once and receive a new weekly report with citations in a private inbox.

[Usage](../README.md) · [Assistant preview acceptance](assistant-acceptance.md) · [Text demo acceptance](demo-acceptance.md)

| Question | Start here |
| --- | --- |
| Where do I see progress and next steps? | [Goals and acceptance](goals.md) |
| Connect HTTP, events and voice | [Protocols and acceptance](transport.md) |
| What has been tested in M2? | [Module acceptance](m2-modules.md) |
| How can I pair or revoke a phone? | [Device access and acceptance](device-access.md) |
| How do I submit work, save a method, skip this week or pause? | [Design review and offline demo](design-review.html) |
| What belongs in the first release and how do the seven packages fit together? | [Implementation plan](implementation-plan.md) |
| When can each task start and how is it verified? | [Implementation guide](implementation-guide.md) |
| What happens on restart, reschedule, revocation or restore? | [Runtime contracts](runtime-contracts.md) |
| Where can tooling read the 22 tasks and 24 acceptance cases? | [Machine-readable manifest](implementation-tasks.json) |

[Delivery board](https://github.com/orgs/MosBot-AI/projects/6/views/1) · [Ready to claim](https://github.com/orgs/MosBot-AI/projects/6/views/2) · [By agent](https://github.com/orgs/MosBot-AI/projects/6/views/3) · [Milestones](https://github.com/orgs/MosBot-AI/projects/6/views/4) · [Review and blockers](https://github.com/orgs/MosBot-AI/projects/6/views/5)

Run `python3 scripts/check_plan.py` at the repository root for static consistency. With GitHub CLI authenticated for project read access, run `python3 scripts/project_ready.py` for live claimable tasks. See the [implementation guide](implementation-guide.md).

[Changelog](../CHANGELOG.md)
