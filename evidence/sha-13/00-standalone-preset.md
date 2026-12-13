# SHA-13：把融合人格交付成独立插件（2026-12-12 晚）

## 为什么换载体

用户当面否掉了两个载体：`dsh-claude-preset`（不能改它）和 `dsh-deep-ptc-mode` fork。fork 更硬的理由是它活不过重启：

```
2026-12-12 13:12:02.934Z INFO main::service::plugin::internal: Uninstalling orphaned internal preset plugins: ["dsh-deep-ptc-mode"]
2026-12-12 13:12:02.936Z INFO main::service::plugin::recovery::uninstall: Stripped cordis.patch.yml entries for plugin dsh-deep-ptc-mode
2026-12-12 13:12:02.937Z INFO main::service::plugin::recovery: Recovery uninstall removed plugin dsh-deep-ptc-mode from profile manifest
```

时间线：21:03 用插件管理器装 `dsh-deep-ptc-mode-2.8.8.tgz` → 21:12 应用启动时按「orphaned internal preset plugin」卸掉 → 21:13–21:19 一串 pnpm 清理。桌面版 exe 里对应的机制字符串是 `Uninstalling orphaned internal preset plugins` 与 `INTERNAL_PLUGIN_ORPHAN_SKIPPED`（核心/官方包不执行孤儿卸载）。对照：`dsh-claude-preset` 以 profile bundle 身份安装，历次重启都存活。

结论：**新插件必须用自己的包名，并且只作为 profile bundle 组装**，不要去撞应用自己管理的预设插件名。

## 交付物

`fusion-preset/`：只挂 `@deepseek-ai/*` 官方包的本地目录 bundle。

| 文件 | 作用 |
| --- | --- |
| `package.json` | `engines.dsh ^0.2.3-alpha.4`；导出 `./icon`、`./locale/*.json`、`./cordis.patch.yml`；`dsh.bundle.patch` |
| `cordis.patch.yml` | 生成物：`preset-ptc-fusion` 一条 `@deepseek-ai/dsh-agent-preset` 声明，24 个插件 |
| `locale/en.json`、`locale/zh.json` | 插件页标题与说明（中英） |
| `icon.svg` | 36×36 Y 形合流图标（蓝/青/紫三笔，无底框、无文字） |

生成链：`docs/fusion-persona.zh.md` → `build-fusion-persona.mjs` → `lib/preset/persona-fusion.json` → `build-fusion-preset.mjs` → `fusion-preset/cordis.patch.yml`，两个 `--check` 都已接进 `npm run check`。

## 验证记录

### 1. 生成物逐字回读

```
$ node scripts/build-fusion-persona.mjs --check
persona-fusion.json matches docs/fusion-persona.zh.md
$ node scripts/build-fusion-preset.mjs --check
fusion preset up to date (24 plugins, 17662 bytes)
persona suffix 8235 chars, sha256 cc485330d5585bae…
```

`cc485330…` 与 SHA-11 实测发到模型的那段逐字相同（见 `evidence/sha-11/00-fused-round.md`），说明换载体没有换人格。

### 2. 装进桌面 profile

```
plugin_manager install_bundle target=D:\Inbox\deep-ptc-fusion\fusion-preset
→ stage=enable, application=applied, version=0.1.0
→ dependencies: + dsh-ptc-fusion <- ../../../../../../D:/Inbox/deep-ptc-fusion/fusion-preset
```

`list_plugins`：

```
{"entryId":"include:preset-ptc-fusion","moduleName":"@deepseek-ai/dsh-agent-preset","enabled":true,"fiberPhase":"active","patchId":"preset-ptc-fusion"}
```

24 个官方包全部解析成功（缺包会在这一步 failed），预设进入 roster 且已激活。

### 3. 真 Loader 组装（不依赖桌面应用）

```
$ node scripts/verify-fusion-compose.mjs
PASS  composed tree carries the preset-ptc-fusion row
PASS  row mounts @deepseek-ai/dsh-agent-preset
PASS  preset id is ptc-fusion
PASS  preset name is "Deep PTC 融合"
PASS  plugin table has 24 entries, matching lib/preset/preset.json
PASS  persona suffix matches persona-fusion.json verbatim (8235 chars, sha256 cc485330d5585bae…)
PASS  persona prefix matches persona-fusion.json verbatim
PASS  registry default resolves to ptc-fusion under the overlay
```

做法：`dsh --profile headless --patch <bundle patch> --patch <scratch overlay> --dump-config`，把组装结果按 YAML 解回来逐字段比对。证明的是**真 Loader 接受这份 YAML、组装出的 persona 配置与源文件逐字一致**。

### 4. 装后自检

```
$ node scripts/verify-fusion-preset.mjs
PASS  profile selects bundle dsh-ptc-fusion
PASS  profile dependency dsh-ptc-fusion = link:D:/Inbox/deep-ptc-fusion/fusion-preset
PASS  linked bundle patch declares preset-ptc-fusion (17662 bytes)
PASS  newest startup (130 log lines) retired no bundle named dsh-ptc-fusion
```

第 4 项目前只覆盖「安装之前的那次启动」，真正的重启回收检查要等下一次启动后重跑。

### 5. 开关（实测一次关→开）

`plugin_manager set_bundle enabled=false`：

```
{"stage":"enable","target":"dsh-ptc-fusion","enabled":false,"changed":true,"application":"applied"}
list_plugins → total 260，列表里没有 preset-ptc-fusion（行被整条摘掉，不是留成 disabled）
```

`plugin_manager set_bundle enabled=true`：

```
{"stage":"enable","target":"dsh-ptc-fusion","enabled":true,"changed":true,"application":"applied"}
{"entryId":"include:preset-ptc-fusion","moduleName":"@deepseek-ai/dsh-agent-preset","enabled":true,"fiberPhase":"active","patchId":"preset-ptc-fusion"}
list_plugins → total 261
```

所以「开关」是 profile 级、可逆、即时生效的一条：关掉即从预设列表消失，开回来立刻 `active`，不需要重启。

### 6. bundle 清单的机器判定

`scripts/check-fusion-bundle.mjs`（22 项，已接进 `npm run check`）把 `references/host-plugin.md` 的安装清单变成断言：patch 存在且只有一行声明、preset id 合法、插件 id 唯一、第一个插件是 persona、`exports` 暴露 icon/locale/patch、`files` 覆盖它们、icon ≤256 KiB 且是 36×36 的自包含 SVG（无 script/image/style/foreignObject/text）、locale 的 `meta.title` 与 `meta.description` 非空。

```
$ node scripts/check-fusion-bundle.mjs
... 22 项 PASS，all checks passed (2 locales, 4 shipped paths)
$ 完整 check 链（build-client → persona → preset → bundle → live-update → contract → check）
exit=0  4.8s
```

## 还没验证的（下一步）

1. **人格进入真会话的系统提示**：需要一个 `agentPreset: ptc-fusion` 的会话，然后核对会话日志 `system/message` 里那段文本的 sha256 是否仍为 `cc485330…`。判定方法已具备（会话日志把渲染后的系统提示原样存在 `system/message` 事件里）。
2. **活过重启**：重启桌面应用后重跑 `verify-fusion-preset.mjs` 并确认 `include:preset-ptc-fusion` 仍 `active`、日志没有 `Retiring deprecated preset plugins` / `Uninstalling orphaned internal preset plugins` 命中该包名。

### 7. 自动验证两次碰壁的记录（省得下次重试）

目标是用非桌面路径跑出一个「选了 ptc-fusion 的会话」，再抓系统提示。两条路都试到能抓到请求为止，结论是**这两条路都不走 agent preset**：

- **`dsh --profile headless`**：能起、能渲染系统提示（本机 7326 字符），但 headless bundle 自己覆盖了 `system-prompt` 与 `agent-preset-registry`，直接把 preset 机制关掉，跑出来的是 base 的 `personaPrefix`，不是预设人格。
- **`dsh --profile acp`**（ACP stdio JSON-RPC，`initialize` → `session/new` → `session/prompt` 全跑通、真跑完一轮）：`agent-preset-registry` 在 acp profile 里是 `disabled: true`；用 overlay 改 `disabled: false` 后 preset 行不再 pending，但 `session/new` 的 `configOptions` 只有 `model` 和 `reasoning_effort`，**没有 preset 选择项**，显式传 `agentPreset: 'ptc-fusion'` 也不生效——系统提示仍是 base 的 4916 字符版本。

顺带留下一个可复用的取证手法：用一个本地假 OpenAI 端点（`node mock-llm.mjs 18787 <captureDir>`），overlay 里注册 `api: openai-completions` + `baseURL: http://127.0.0.1:18787/v1` + `reasoningEfforts: false` 的 provider，ACP 的 `session/set_config_option` 把 model 切到 `["local-mock","mock-1"]`，就能把**真实发出的请求体**落盘（本次 125691 字节）。这条链路已通，只差「会话得选 ptc-fusion」这一步，而它只在 web/桌面 profile 里存在。

## 8. 预设显示「不可用」的真因（2026-12-12 22:36 抓）

用户发来预设列表截图：`Deep PTC 融合 / 不可用`。`list_plugins` 里那一行却是 `fiberPhase: active`，所以**行的激活状态不能代表预设可用**——roster 的可用性要整份声明的子插件都能解析。

真因：第一版插件表抄自 fork 的 `lib/preset/preset.json`（对着 0.2.2-rc.5 适配），里面有两个包在本机这份 0.2.3-alpha.4 里**根本不存在**：

```
$ 把 fork 表里的包名逐个丢进 core.asar 查 package.json
old fork table missing packages: @deepseek-ai/dsh-tool-executor-ptc, @deepseek-ai/dsh-tool-office
```

修法：插件表改成**从本机真正发布的 ptc 预设同步**，不再抄旧版本。

```
$ node scripts/extract-asar.mjs <core.asar> --read \
    node_modules/@deepseek-ai/dsh-web-app/presets/ptc.patch.yml .scratch/ptc.shipped.yml
wrote .scratch/ptc.shipped.yml (7306 bytes)
$ node scripts/sync-preset-plugins.mjs .scratch/ptc.shipped.yml \
    --source "dsh-web-app@0.2.3-alpha.4 presets/ptc.patch.yml"
wrote fusion-preset/preset.plugins.json (24 plugins from dsh-web-app@0.2.3-alpha.4 presets/ptc.patch.yml, sha256 a87b09dd0b757a41…)
$ node scripts/build-fusion-preset.mjs
wrote fusion-preset/cordis.patch.yml (24 plugins, 18075 bytes)
persona suffix 8235 chars, sha256 cc485330d5585bae…
```

差异：`@deepseek-ai/dsh-tool-executor-ptc` → `@deepseek-ai/dsh-tool-registry-ptc`，`dsh-tool-office` / `dsh-tool-document` 按发布版处理。人格段落一个字符没动。

**这一类错误现在是机器判定的**：`check-fusion-bundle.mjs` 新增一项——把声明里的每个包名丢进 `core.asar` 查 `package.json`，缺一个就红：

```
PASS  every declared package exists in dependencies/dsh/core.asar
```

（asar 读取走 `scripts/extract-asar.mjs` 的实现，纯 Node，不需要 Electron。）

顺带记一笔：`set_bundle enabled:true` 在已启用时 `changed:false`、不触发重组；要重组得用 `set_plugin` 带行的精确 entryId（`include:preset-ptc-fusion`）。

## 回退

- 关：不选这个预设。
- 停用：Plugins 页禁用 `dsh-ptc-fusion`。
- 卸载：`plugin_manager remove_bundle target=dsh-ptc-fusion`。
