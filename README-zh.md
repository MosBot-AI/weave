# Weave

[M2 本机预览交付与回滚](docs/m2-handoff-zh.md)

[主会话、旁聊与引用](docs/main-conversation-zh.md)

[English](README.md) · [文档](docs/README-zh.md) · [语音核对与慢加载复测](docs/preview-retest-zh.md)

在已登录 DSH Web 的浏览器中打开 [Weave 助理](http://127.0.0.1:3080/weave/)。当前开发版为 `0.2.0-rc.1`，默认仅支持本机主人会话。

[设备配对和权限说明](docs/device-access-zh.md)

[目标使用与验收](docs/goals-zh.md)

## 先试一件事

- **对话**　直接交办整理、起草或规划任务。点击发送后，DSH 经 `opencode-go/deepseek-v4.1-flash` 处理本条文字和本对话最近最多 24 轮上下文。模型在外部服务运行，没有文件、命令或外发工具。它不会仅凭一段对话自动开始跟踪。
- **说话**　点击“说话”录制，或选择 60 秒以内的音频文件。用[本机语音模型](docs/local-speech-zh.md)转写后先核对原文、时间、否定词和对象。可修改单字或使用“设置”里的词典，例如 `维夫=Weave`。如果看到“是否仅草稿”，选“补上”会追加“只拟稿，不对外发送”，选“按当前文字”则保留原样。请核对后再确认。改字要重新核对，发送仍需手动操作。切换对话会撤销未确认的录音预览，恢复这一对话原来的草稿。未准备模型时保留文字输入，不上传录音。
- **记忆**　保存偏好、事实或待确认内容，可修改、到期或遗忘。只有勾选“附上记忆”才会把回复偏好与有效的已确认内容一起发给模型。已发送的历史对话和旧备份不会随遗忘自动清除。
- **目标**　在主会话点加号或[创建目标](http://127.0.0.1:3080/weave/#goals)，记录步骤或安排每周跟踪。只比较一次无需建立目标。保存方法是可选操作，在设置里管理版本。

比较技能只处理同一产品有明确单位的交期和报价，例如“上期 A1：交期 6 周，报价 50 元。”“本期 A1：交期 7 周，报价 50 元。”它不调用外部模型。固定快照会重复比较同一对资料。要处理新数据，选择“每次读取更新的本机文件”，预先在 `$DSH_HOME/weave/sources/` 下放入 `previous.txt` 和 `current.txt` 两份 UTF-8 文件。文件由你更新。缺失时跟踪暂停。

每周按北京时间唤醒，需要 DSH Web 常驻。可以关闭页面。停机错过的时段逐周记录，默认跳过，也可只补最近一次。这里使用 DSH 宿主中的 Cordis 定时器，不会另建原生聊天提醒。

## 安装、测试和回滚

已安装时无需重复操作。使用 Node.js `26.15.0`、pnpm `10.34.5`、DSH `0.3.0-rc.1`。先备份 Web 配置，在仓库根目录执行以下命令。保留安装使用的包或将其复制至固定路径。

```sh
pnpm install --frozen-lockfile
pnpm pack:plugin
dsh plugin --profile web add "$PWD/out/dsh-plugin-weave-0.2.0-rc.1.tgz" --ignore-scripts
```

重启现有 Web 服务。没有运行中的服务时，可用 `dsh web --host 127.0.0.1 --port 3080` 启动。请勿分享含令牌的启动地址。若返回 401，请回到 DSH 已登录的浏览器。选择的模型需要在 DSH 的模型设置中配置可用的 OpenCode Go 账号。默认使用 DSH 本机 SenseVoice INT8、词表和 Silero VAD 资源。也可在主机配置 Whisper Large v3 Turbo。在“设置 → 语音输入 → 本机语音模型”切换。

默认 `DSH_HOME` 为 `~/.dsh`。任务和对话保存在 `weave/tasks.sqlite`。恢复必须保留独立且最新的 `weave/tasks.sqlite.safety`，它记录撤销、修订和用量。请单独保护两者。以下示例生成数据快照并在新目录演练恢复，不覆盖线上数据。先停止写入。备份不包含宿主登录凭据、模型和外部来源文件。

```sh
pnpm build
node scripts/backup.mjs create ~/.dsh/weave/tasks.sqlite /private/tmp/weave-backup
node scripts/backup.mjs verify /private/tmp/weave-backup ~/.dsh/weave/tasks.sqlite.safety /private/tmp/weave-restore
```

[备份恢复与复测](docs/recovery-zh.md)

旧快照与最新日志不符时，旧对话会被清除，旧记忆修订会被移除，目标保持暂停。无法核验日志时停止恢复。卸载用 `dsh plugin --profile web remove dsh-plugin-weave`，然后重启。默认保留用户数据。回滚代码时使用之前的已验证包并先核对数据兼容性。
