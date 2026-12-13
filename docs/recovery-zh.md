# 备份与恢复

[English](recovery.md) · [备份命令](../README-zh.md) · [运行契约](runtime-contracts-zh.md)

## 恢复演练

1. 暂停写入，用备份命令新建私有目录，单独保管最新的 `tasks.sqlite.safety` 独立日志。快照含私人任务和记忆。不要把登录凭据、旧设备登记库或旧日志覆盖回运行环境。
2. 一起保存 `tasks.sqlite`、`sha256` 和 `manifest.json`。清单记录备份工具对应的 Weave 版本、数据库结构版本、创建时间、校验值和独立日志文件名，不含登录信息。校验值能发现意外损坏，无法证明不可信备份的来源。
3. 传入最新独立日志，验证到未使用过的新目录。旧备份只有数据库和校验文件也可读取。缺少日志、数据库版本过新或校验失败时应停止。演练不会覆盖正在使用的配置。
4. 恢复计划前先检查演练副本。待处理任务已取消，定时器已暂停，过时的记忆已移除。若日志版本领先于快照，还会清除旧对话。普通重启会一次性补齐旧版恢复漏记的取消事件。客户端重连时先获取最新快照。

## W09 / W14 验收记录

2026-12-13 · `dsh-plugin-weave-0.1.0-beta.4.tgz` · SHA-256 `5b1aaa5f1c7e649e22827dbe2a2637a54eff692d162708a8a91d529da1205626`。两次构建一致。使用 macOS arm64、Node 26.15.0、pnpm 10.34.5、DSH 0.3.0-rc.1 和无头 Chrome。83 项 Node 测试通过。下列每条命令均以 0 退出。需准备 Python Playwright、OpenSSL、本机 SenseVoice 资源和用 `node tests/fixtures/voice.mjs` 生成的 20 条合成音频。

- **T21** 在 M1 beta.3 复现。恢复后，任务快照显示已取消，进度流回放的最后事件仍显示排队中。修正版的 HTTP 快照和 SSE 进度状态、版本号一致。恢复取消、撤权和遗忘之前的在线快照，未产生投递，旧设备无法访问，已遗忘内容没有返回，待用邀请码也失效。模块检查还覆盖执行中与排队中任务、再次重启、旧格式备份、清单被改及线上队列隔离。
- **T04、T05、T06、T18、T23** 逐一核对了包内 19 个文件。临时宿主完成禁用、重载、卸载和重装。主会话标识与更正后的偏好保留，已遗忘内容没有回来。受限设备撤权生效，旧版草稿修改与提交都返回 409。
- **T22** 检查了模型缺失、预装模型本地转写、浏览器断线重连、草稿保留和历史查询。离线测试中浏览器和受监测的 Node 连接均未尝试访问非回环地址。未测试整机断网、实体手机或真实麦克风。
- **T02、T19、T24** 在本包重跑了[此前的回归场景](w14-review-zh.md)，全部通过。这份记录只提供恢复相关的自动验收证据。W14 仍需人工复核。

```sh
pnpm typecheck
pnpm test
pnpm probe
pnpm pack:plugin
pnpm test:audio
python3 tests/e2e/demo/lifecycle.py
python3 tests/e2e/demo/restore.py
python3 tests/e2e/demo/offline.py
python3 tests/e2e/demo/review.py
```

## 独立复核后的配对复测

[c314c73](https://github.com/MosBot-AI/weave/commit/c314c73fec9c75778494c0ee34596d3dd5d1dd69) 对应的包保持不变。空白设备首次进入配对页时，测试会等待初始刷新返回 401，且配对表单已就绪，再开始配对。过早配对会在测试操作页面时引发跳转。beta.4 在五个全新配置中连续通过。下面锁定安装包的复测也通过，包括三项恢复单元测试。命令退出码均为 0。复测同一里程碑的其他版本时，需要一起提供文件和 SHA-256。校验不匹配会在安装前停止。测试使用单独的副本，从包内清单读取版本。

```sh
(
  set -e
  export WEAVE_TEST_ARCHIVE="$PWD/out/dsh-plugin-weave-0.1.0-beta.4.tgz"
  export WEAVE_TEST_SHA256=5b1aaa5f1c7e649e22827dbe2a2637a54eff692d162708a8a91d529da1205626
  python3 -Bu tests/e2e/demo/restore.py
  python3 -Bu tests/e2e/demo/review.py
  node --test tests/recovery/restore.test.mjs
)
```
