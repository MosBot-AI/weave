# Weave

[简体中文](README-zh.md) · [Documentation](docs/README.md) · [Acceptance record](docs/demo-acceptance.md)

Weave is a personal assistant plugin for DeepSeek Harness. This development preview compares price and lead time for one product across two editions. Check the original excerpts and revisit results after refresh or host restart.

## Try a text comparison

Open [Weave](http://127.0.0.1:3080/weave/) on the same computer and browser signed in to DSH Web. Use “开始对比” to run the synthetic example or replace both excerpts and give them distinct source labels.

| Edition | Example excerpt |
| --- | --- |
| Previous | A1: lead time 6 weeks, price 50 CNY. |
| Current | A1: lead time 7 weeks, price 50 CNY. |

“Compare only A1 lead time” narrows the request. Use clear product identifiers, numbers, currencies and units. Check the reported gaps for unsupported formats, incompatible units or conflicting evidence. Stop queued work before execution. Completed results remain in “任务记录”.

This page uses local rules. It never invokes a model automatically or follows source labels as addresses. Submissions and results persist in `$DSH_HOME/weave/tasks.sqlite`. Access is limited to the DSH owner session on loopback. Speech, personal memory and weekly delivery are not enabled yet.

## Build and install

Use Node.js `26.15.0`, pnpm `10.34.5` and DSH `0.3.0-rc.1`. Skip installation if the preview is already installed. Back up the Web profile before first installation. Run these commands from the repository root. Preserve the archive used for installation or copy it to a stable location and adjust the path.

```sh
pnpm install --frozen-lockfile
pnpm pack:plugin
dsh plugin --profile web add "$PWD/out/dsh-plugin-weave-0.1.0-dev.1.tgz" --ignore-scripts
```

Restart the existing DSH Web service. If there is no running service, use `dsh web --host 127.0.0.1 --port 3080`. Start with the DSH sign-in flow. Keep launch links containing tokens private. For a 401 response, use the browser signed in to this host. Avoid starting a second service on the same port.

To uninstall, run `dsh plugin --profile web remove dsh-plugin-weave` and restart. Uninstall preserves SQLite data. Back up data before rollback, reinstall the previous tested archive and avoid forcing older code to open a newer storage schema.
