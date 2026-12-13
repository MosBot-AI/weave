# Weave 文字演示验收记录

[English](demo-acceptance.md) · [使用指南](../README-zh.md) · [验收标准](implementation-guide-zh.md)

2026-12-13，代码 `2484a00`，版本 `0.1.0-dev.1`。文字演示已实测，W08 等待独立复核。本记录不批准 M1 内测或公开发布。

## 环境与证据

macOS arm64，Node.js `26.15.0`，pnpm `10.34.5`，Cordis `4.2.0`，DSH `0.3.0-rc.1`，Chrome。宿主迁移后已重跑探测。版本依据为 [DSH 发布记录](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1)。

- 文件 `out/dsh-plugin-weave-0.1.0-dev.1.tgz`
- SHA-256 `43b98383b4c9d2d6a0e94ebf6a47b27b6123db7cdda6256123f5eecda1e523ad`
- 探测结果 `out/compatibility.json`。浏览器截图 `out/weave-mobile.png` 和 `out/weave-result.png`。这些文件在本地生成。

| 工单 | 结果 | 范围 |
| --- | --- | --- |
| W01、W02 | 通过 | 七包编译、配置与状态契约、DSH 加载/停用/重载返回 200/404/200。20 个合成音频样本合计 81.05 秒，只验证信号。 |
| W03、W04 | 通过 | SQLite 回滚、并发编辑、进程中断恢复、重复证据防护、授权目录读取、中英文交期与报价比较。T15 仅覆盖执行层。 |
| W05、W07 | 通过 | 本机 HTTP、SSE 重连、鉴权边界、修订冲突、任务历史、原文卡和排队取消。 |
| W08 / T01 | 实测通过，待复核 | 在空白配置安装包。匿名请求返回 401，登录后显示已连接。合成资料中交期从 6 周变为 7 周，价格仍为 50 元。重复提交复用任务，刷新保留结果。停止第二项任务后重启宿主，第一项保留两条引用，第二项无产物。卸载后健康接口不再可用。 |
| T13 | 未验收 | Chrome 390 像素与桌面视口不代表真机。未验证锁屏、换网、麦克风、推送、云识别、外接记忆及真实交付。 |

单独通过 DSH `opencode-go/deepseek-v4.1-flash` 发送两行合成资料，返回 `{"lead_weeks_delta":1,"price_delta":0}`。只在该次 headless 调用中临时启用凭据服务。网页比较未调用该服务。没有实测周例程、真实研究来源接入或全套 M1 恢复流程。

## 复现

以下命令退出码均为 0。`pnpm test` 通过 48 项。音频检查需要先使用 `node tests/fixtures/voice.mjs` 在装有 Tingting 的 macOS 上生成样本。浏览器测试需要 Python Playwright、Chrome、本机监听权限和可用的 npm 依赖。它在临时目录中安装和卸载插件，不使用个人会话。

```sh
python3 scripts/check_plan.py
pnpm typecheck
pnpm test
node tests/fixtures/check-audio.mjs
pnpm probe
pnpm pack:plugin
python3 tests/e2e/demo/verify.py
```
