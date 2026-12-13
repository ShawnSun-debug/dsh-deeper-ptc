# 0.3.0 宿主上的三项修复（2026-12-13 02:30）

## 结论先行

- #2 effects 两项测试：已修，`panel-ui` 47/47。
- #1 MCP 遮蔽：根因是宿主把包改名为 `@deepseek-ai/dsh-tool-registry-ptc`，插件仍按旧名 `dsh-tool-executor-ptc` 找渲染器，抛错后整条遮蔽链没装上。已修，单测与全量绿；**提示词实际缩减要重启后量**。
- #3 任务卡投影：在真实宿主服务里挂载成功（`taskRuntime.api` 是对象、无告警），说明模块对 0.3.0-rc.1 是通的；现场那次失败要用当前代码重启后再看一次。

## #2 两项测试

`test/panel-ui.test.mjs` 的两条断言还在描述已被移除的粒子火花：

- #18 断言 `body` 上出现一个 `canvas` 图层——火花移除后不再创建；改为断 `data-dpt-ui`、`pointermove`/`pointerdown` 各一个监听、开关关闭后归零。
- #29 断言 `.dpt-fx{…}` 与旧 focus 阴影——改为断当前实现：`dpt-sheen`（背景位移）、`dpt-spin`（transform）、`dpt-dot-flash`（opacity），并断 `.dpt-fx`/`watchFx` 已不存在。

顺带删掉 `src/client/styles.js` 里已无引用的 `@keyframes dpt-glow`（`src` 内零引用），并重建 `lib/client.js`。

## #1 MCP 遮蔽根因

```
node scripts/asar-grep.mjs <core.asar> 'renderToolsSdk' --all
→ 只有 node_modules/@deepseek-ai/dsh-tool-registry-ptc/… 导出 renderToolsSdk
node scripts/extract-asar.mjs <asar> --has node_modules/@deepseek-ai/dsh-tool-executor-ptc/package.json
→ absent
```

因此 `install()` 里 `importHost(config.sdkProvider)` 抛错 → `renderer` 为 undefined → `ownsToolTable` 恒 false → SDK 段改写钩子不注册、别名同步也被 `aliasGate` 关掉。模型看到的仍是宿主自己的长名与完整描述。

改动：

- 新增 `lib/tools/sdk-provider.mjs`：`sdkProviderNames()` 先被试配置名，再试已知注册表名（新名在前）；`loadSdkRenderer()` 逐个 `import`，只接受真的导出 `renderToolsSdk` 的模块。放在新文件是按 `scripts/check-live-update.mjs` 的规则（新导出不能进旧文件）。
- `lib/tools/tool-compatibility.mjs` 改用它；全部候选都不可用时才告警一次。

段替换为何能成立（静态比对）：宿主 `renderSdk()` 用 `{...projectToolSchema(def, false), output: def.output.schema}`，而 `projectToolSchema(def, false)` 返回 `{name, description, parameters}`；插件 `toolSchema()` 返回 `{name, description, parameters, output}`——字段与顺序一致，同一批定义渲染出的文本应当逐字相同，命中 `compacted()` 的 `section.text === cached.original` 条件。

## #3 任务卡投影

在真实宿主服务里跑的最小装配（system-prompt / tools / session-data-persisted / session-projection / commands，再挂任务层）：

```
task layer mounted
taskRuntime.api: object
warnings: []
```

另外单独确认：`@deepseek-ai/dsh-session-store` 导出 `appendPluginRecord`（写入器可用），`sessionProjections.register()` 接受与任务卡同形的定义并返回 `stateOf`/`dispose`。所以投影接口本身没有不兼容。

注：第一次探针报 `Invalid effect` 是探针自己的错——`apply()` 返回 `Promise.all([...])`，插件本体用 `void applyTasks(...)` 丢弃它，探针照做后即通过。

## 契约快照

`scripts/snapshots/contract.json` 的 `client.classNames` 里仍留着 `dpt-fx` 与 `dpt-glow`。前者随火花移除、后者随本次改动消失，两条都已不在客户端源码中。按契约检查的提示做了人工审阅式删除，**没有**整体 `--record`，避免把本机环境漂移（如 `discoveredShells`）一起写进快照。

## 验证

```
node --test test/*.test.mjs        → 649 tests, 649 pass, 0 fail
检查链 → CHECK_OK
```

检查链（`package.json` 里 `npm run check` 的那条）：`build-client --check` → `build-fusion-persona --check` → `build-fusion-preset --check` → `check-fusion-bundle` → `check-live-update` → `contract` → `check`。

## 重启后要量的（基线）

当前会话（未含本轮修复）系统提示词实测：

```
seq 8 chars 459486 longNameRefs 763 maskedNames 0
     409884 ## Writing code for run_code
      11634 ### On-demand tools from MCP server linear
```

测量命令：`node "%TEMP%\sys-size.mjs" <session.v4.jsonl.zstd>`（脚本仍在，读 zstd 压缩的会话日志，按 `system/message` 统计字符数、`mcp__*__*` 长名数、遮蔽名数）。

重启后同一条命令应该表现为：`chars` 明显下降、`longNameRefs` 大幅下降；若别名也注册成功，`maskedNames` 由 0 变为正数。若 `longNameRefs` 仍为 763，说明只有描述/结构被裁剪、别名未注册（`installMaskAliases` 的 `sync` 目前仍以无作用域方式取工具表）。

## 可复用的探针方法

桌面版把官方包放在 `%APPDATA%\dsh-tauri\dependencies\dsh\core.asar`（505 MB，普通 Node 读不了）。用打包 Electron 的 Node 模式 + asar 补丁即可在隔离进程里跑真实宿主模块：

```
$env:ELECTRON_RUN_AS_NODE='1'
& 'D:\DSH Tauri\runtime\win32-x64\DSH Tauri.exe' `
  --require 'C:\Users\charl\AppData\Local\deepseek-harness\bin\asar-native.cjs' `
  --use-system-ca <probe.mjs>
```

探针里用 `createRequire(<asar>\node_modules\package.json)` + `registerHooks()` 把 `@deepseek-ai/*` 的解析锚进 asar。注意：这类进程**重定向到文件拿不到输出**，要走管道（`| ForEach-Object`）才有 stdout。

