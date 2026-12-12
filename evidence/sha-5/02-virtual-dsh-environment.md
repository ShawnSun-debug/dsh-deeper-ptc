# SHA-5 环境发现：虚拟 DSH 在本机被桌面 shim 劫持 DSH_HOME

## 现象

第一次 `virtual_dsh start`（package = fork 的 tgz）超时：

```
dsh: warning: 1 entry did not activate
deep-ptc-settings (dsh-deep-ptc-mode): pending (waiting for service: agentPresets)
```

虚拟 home 里没有 `node_modules`，而真实 `~/.dsh/profiles/virtual` 被创建/更新（`package.json` birthtime 指向本次运行）。

## 根因（两层）

1. `C:\Users\charl\AppData\Local\deepseek-harness\bin\dsh.cmd`（桌面版生成的 shim）里硬编码：
   `set "DSH_HOME=C:\Users\charl\.dsh"`，**无条件覆盖**调用方传入的 `DSH_HOME`。
   而 `@deepseek-ai/dsh-home-paths` 的 `resolveDshHome()` 本身是优先读 `DSH_HOME` 的，所以这是生成 shim 的行为，不是 DSH 内核的行为。
   实测：`DSH_HOME=D:\Inbox\dsh-probe-home` + `dsh.cmd plugin --profile probe add <tgz>` → 输出 `initialized profile probe at C:\Users\charl\.dsh\profiles\probe`。
2. 该 shim 还有「优先调用 PATH 上的用户版 dsh」分支（`call "%USER_DSH%" %*`），所以只把硬编码那行改成 `if not defined` 仍会绕回去，必须同时在该分支前把 `USER_DSH` 清空。

## 后果

- 虚拟 DSH 实际在真实 home 里建了 `profiles\virtual`，其组合只有 `@deepseek-ai/dsh-base` + 被装插件，**没有 `@deepseek-ai/dsh-agent-preset-registry` 这一行**；
- Deep PTC 的 `deep-ptc-settings` 注入 `agentPresets`，于是永远 pending，`dsh web` 不打印 URL，启动判定一直 `starting`。

## 处置（仅测试环境，未改上游代码、未改生成物）

在 fork 的 `build/dsh-env-aware.cmd` 生成一份等价 shim，仅两处差异：

1. `set "DSH_HOME=..."` → `if not defined DSH_HOME set "DSH_HOME=..."`
2. 用户版分支前加 `if defined DSH_HOME set "USER_DSH="`
3. `--require "%~dp0asar-native.cjs"` → 绝对路径（复制到别的目录后 `%~dp0` 失效）

验证：同一 probe 命令现在产出 `probe home has profiles\probe2: True` / `real home has profiles\probe2: False`。

然后用插件自带的 launcher 作为托管任务启动（等价于 `virtual_dsh` 工具，只是换 `--cli`）：

```
node lib/creative/preview.mjs --package build/dsh-deep-ptc-mode-2.8.8.tgz --cli build/dsh-env-aware.cmd
```

## 遗留（需用户知悉，不擅自删）

- 泄漏产生/更新过 `C:\Users\charl\.dsh\profiles\virtual`（Dec 9 已存在，本次被更新为含 fork tgz 的 profile）。它是虚拟 DSH 的临时 profile 名，不是日常 `desktop` profile。
- 该目录不在 SHA-5 的四个哈希文件里，`desktop` profile 未受影响（见 04-profile-unchanged.md）。
