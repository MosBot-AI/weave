# 设备接入和验收记录

[English](device-access.md) · [使用指南](../README-zh.md)

`0.1.0-dev.3` 将设备配对与 DSH 主人会话分开。默认只开放本机入口。未配置设备 HTTPS 服务时，“设置 → 设备连接”显示仅限本机。不会开启额外端口。

## 仅在需要手机接入时配置

准备已由手机信任、名称匹配的 TLS 证书。下例的地址和文件名必须替换为自己持有的值。先备份 Web 配置，在 `$DSH_HOME/profiles/web/cordis.patch.yml` 中合并插件配置，然后重启 DSH Web。保持 DSH 本身监听回环地址。设备入口仅允许明确的回环或私有 IPv4 地址，并要求 HTTPS。不要把 DSH 登录链接给受限设备。

```yaml
- id: weave
  config:
    mobile:
      gateway:
        bind: 192.168.1.50
        port: 3443
        origin: https://weave.example.test:3443
        certFile: /absolute/path/cert.pem
        keyFile: /absolute/path/key.pem
```

1. 在本机主人会话打开“设置 → 设备连接 → 配对设备”，指定名称和权限。配对码默认有效 5 分钟，只能使用一次。
2. 在设备浏览器打开设置显示的 `/weave/pair/` 地址，核对网站和证书，输入配对码。凭据由浏览器的安全 Cookie 管理，访问凭据默认 15 分钟，刷新凭据每次更新时轮换，最长 30 天。
3. 主人在设置里撤权。服务器同时终止活跃进度流，旧凭据无法继续刷新或查询。已经显示或复制的内容无法远程擦除。

授权按功能划分。任务读取包含全部比较历史、草稿和引用，提交权限还可修改和停止任务。收件箱权限包含周报，管理权限还可修改例程。对话权限包含已存在的对话及模型用量。记忆权限可读写记忆、偏好和词典。语音需单独选择。仅授予必要的范围。

## W11 和 W12 自动验收

2026-12-13，提交 `9b6e521`、`2e75b1d`。macOS arm64、Node `26.15.0`、DSH `0.3.0-rc.1`。安装包 SHA-256 `bdbd58fe96168d008ded134be6ac1dd282e24c38041187cbfa01698c6147b6eb`。使用 OpenSSL、Chrome、Python Playwright 和本机 SenseVoice，先准备合成音频样本。下列命令均返回 0。

```sh
pnpm typecheck
pnpm test
pnpm probe
pnpm pack:plugin
python3 tests/e2e/demo/devices.py
python3 tests/e2e/demo/assistant.py --audio
```

73 项测试通过。T04、T18 使用真实回环 TLS 和一次性测试证书，覆盖拒绝重复配对、轮换、撤权、断流、越权拒绝和并发编辑冲突。T17 使用两个独立 Chrome 会话，手机尺寸页面提交，桌面查看，并确认另一项任务取消不影响首项。T02 使用模拟麦克风和本地真实识别，手动修订后展示 20:00 与仅草稿，确认不触发发送。未验证实体手机、公网或局域网证书部署。T13 仍须逐环境测试。此记录不批准 M1。
