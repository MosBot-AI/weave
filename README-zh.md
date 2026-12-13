# Weave

[English](README.md) · [文档](docs/README-zh.md) · [验收记录](docs/demo-acceptance-zh.md)

Weave 是 DeepSeek Harness 的个人助理插件。当前开发版支持对比同一产品的两期交期和报价，在结果里核对原文，并在刷新页面或重启宿主后继续查看。

## 试用文字对比

在登录 DSH Web 的同一台电脑、同一浏览器里打开 [Weave](http://127.0.0.1:3080/weave/)。点击「开始对比」即可试用合成示例。也可把两期内容换成自己的资料，使用不同的来源标记。

| 期次 | 原文示例 |
| --- | --- |
| 上期 | A1：交期 6 周，报价 50 元。 |
| 本期 | A1：交期 7 周，报价 50 元。 |

输入「只比较 A1 的交期」可限定比较范围。请使用清晰的型号、数字、币种和单位。格式不支持、单位不一致或证据冲突时，检查结果中的缺口提示。只支持排队时停止，已完成的结果仍保留在「任务记录」。

本页使用本地规则，不自动调用模型，不访问来源标记指向的地址。提交的内容和结果保存在 `$DSH_HOME/weave/tasks.sqlite`。仅开放本机回环地址上的 DSH 主人会话。语音、个人记忆和每周自动交付尚未开放。

## 构建与安装

需要 Node.js `26.15.0`、pnpm `10.34.5` 和 DSH `0.3.0-rc.1`。如已安装本开发版，无需重复安装。首次安装先备份现有 Web 配置。在项目根目录运行以下命令。保留安装使用的文件，或将其放入固定路径后调整安装命令。

```sh
pnpm install --frozen-lockfile
pnpm pack:plugin
dsh plugin --profile web add "$PWD/out/dsh-plugin-weave-0.1.0-dev.1.tgz" --ignore-scripts
```

重启现有 DSH Web 服务。若还没有服务，可运行 `dsh web --host 127.0.0.1 --port 3080`。首次打开应使用 DSH 的登录入口，勿分享含令牌的启动链接。若返回 401，请用已登录此宿主的浏览器访问。请勿重复启动占用同一端口的服务。

卸载时运行 `dsh plugin --profile web remove dsh-plugin-weave` 并重启服务。卸载保留 SQLite 数据。回滚前备份数据，重新安装已验证的旧包，切勿用旧程序强行打开更新的数据结构。
