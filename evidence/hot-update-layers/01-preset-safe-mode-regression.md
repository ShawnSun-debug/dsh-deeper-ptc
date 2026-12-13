# 预设降级成安全模式：卡片三行一起消失（2026-12-13）

## 症状

干净启动后（重启桌面端、或新开会话）`task`、`project_cards`、`ask_user` 三个工具**根本不在工具表里**，
而 `ui_card`、`virtual_dsh`、`timeline_*` 都正常。同时 `~/.dsh/logs/deeper-ptc-layers.log` 一行都不写，
看起来像「什么都没发生」。热更新之后反而正常，所以此前一直以为是热更新的问题。

## 根因

1. `lib/tools/tool-compatibility.mjs` 这一行在 `apply` 里立刻串了 `.then`：

   ```js
   void startLayer(ctx, { … inject: REQUIRED … }, '…').then(() => sdkFoldRuntime.loading.delete(token));
   ```

2. `startLayer` 走 `ctx.inject(...)` 分支时把**回调里的赋值**当返回值：`ctx.inject` 在所需服务
   （`tools`/`systemPrompt`/`commands`/`sessionProjections`）还没就绪时推迟回调，此刻 `mounting` 仍是
   `undefined`，于是 `startLayer` 返回 `undefined`。
3. 调用方对 `undefined` 调 `.then` → `Cannot read properties of undefined (reading 'then')` → 这一行被判失败。
4. `lib/preset/preset-watch.mjs` 的 `verify()` 看到有行失败，就把整个预设降级成**安全模式**（只保留官方
   组合 + 人格），任务卡、项目卡、提问这三行恰好都是本插件自己的行，于是一起消失。

为什么只在干净启动出现：热更新重挂载时那四个服务都已在位，`ctx.inject` 的回调同步执行，`mounting`
当时就有值；新进程里服务尚未提供，回调被推迟，才会返回 `undefined`。

## 修法

- `lib/core/layer.mjs`：`ctx.inject` 分支永远返回一个 **resolve 为 `undefined` 的 promise**（既不是 inject
  句柄，也不会是 `undefined` 本身）。三处返回路径都统一「settle 成 `undefined`」。
- `test/layer.test.mjs` 新增回归：服务未就绪、回调被推迟时，`startLayer` 仍返回可链式调用的 promise，
  且回调真正执行后挂载确实发生。
- `lib/core/layer-failures.mjs` 新增 `notePresetDiagnosis()`，`preset-watch.mjs` 的 `verify()` 与构建失败
  回调都写一行到 `~/.dsh/logs/deeper-ptc-layers.log`。宿主 logger 丢掉这些行，没有它就看不出预设降级。

## 验证

隔离环境（`bench/host-run.mjs` + `build/dsh-env-aware.cmd`，宿主 0.3.0-rc.1）：

| 项 | 修前 | 修后 |
| --- | --- | --- |
| 预设诊断 | `failed=[tool-compatibility … reading 'then')]` | `failed=[] pending=[]` |
| `ui_card` | 1/1 | 1/1 |
| `project_cards` | 0 次调用（工具不存在） | 1/1 |
| `task` | 0 次调用（工具不存在） | 6 次调用：4 通过，2 次是产品规则拒绝（缺验收项），修正后 propose 成功 |

桌面端自身日志：14:25 之前每次都是 `failed=[tool-compatibility … reading 'then')]`，14:25:59 起变成
`failed=[] pending=[]`。

全量：`node --test test/*.test.mjs` 660 项全过（新增 1 条）。

## 复跑

```powershell
cd D:\Inbox\deep-ptc-fusion
npm pack --ignore-scripts
node bench/host-run.mjs --cli build/dsh-env-aware.cmd --tgz dsh-deeper-ptc-mode-2.8.8.tgz `
  --label fixed --work D:\Inbox\.scratch\hostrun4 --out D:\Inbox\.scratch\hostrun4.json --kinds all --keep
Get-Content "$env:USERPROFILE\.dsh\logs\deeper-ptc-layers.log" -Tail 5   # 应看到 failed=[] pending=[]
```

## 限制

- 隔离环境用的是 `build/dsh-env-aware.cmd`：本机桌面 shim 硬编码 `DSH_HOME`，直接起虚拟 DSH 会被拽回真实
  home，插件因缺少 `agentPresets` 而永远 pending（见 `evidence/sha-5/02-virtual-dsh-environment.md`）。
- 已存在的会话保留它租赁的那一代预设，所以修复要**重启桌面端或新开会话**才会拿到带卡片行的预设。
- 本次没有做热更新层面的 A1/A2 复现；那条线另见 `00-findings.md`。
