# 宿主兼容：0.3.0-rc.4 适配、快照基线与行为回归验证（2026-12-19）

## 摘要

将兼容矩阵与官方预设基线推进到真实 npm 发布的 DSH `0.3.0-rc.4`，并在真实 `0.3.0-rc.4` 运行时（`dsh-base` + `dsh-web-app` + `dsh-app-boot` + `dsh-cua` + `dsh-tool-registry-ptc` 等隔离安装）上完成端到端冒烟与 parity 验证，期间发现并修复了 4 处真实 `0.3.0-rc.4` 兼容性 bug。

## 1. 宿主导出快照与兼容矩阵

快照由 `scripts/host-fixture.mjs` 从真实 npm 安装的 7 个核心包导出，落盘为 `test/fixtures/hosts/0.3.0-rc.4.json`（非手写）：

- `@deepseek-ai/dsh-session@0.3.0-rc.4`
- `@deepseek-ai/dsh-session-store@0.3.0-rc.4`
- `@deepseek-ai/dsh-tools@0.3.0-rc.4`
- `@deepseek-ai/dsh-llm@0.3.0-rc.4`
- `@deepseek-ai/dsh-scope@0.3.0-rc.4`
- `@deepseek-ai/dsh-skill@0.3.0-rc.4`
- `@deepseek-ai/schemastery@3.20.1`

与 `0.3.0-rc.1` 逐包比对导出子路径与符号：全部一致（仅包版本号更新；`schemastery` 从 `3.20.0` 到 `3.20.1`）。

| 宿主 | `appendPluginRecord` 所在包 | `./surface` | 断言 |
| --- | --- | --- | --- |
| `0.2.2-rc.1` | `@deepseek-ai/dsh-session` | 有 | 通过 |
| `0.2.2-rc.5` | `@deepseek-ai/dsh-session` | 有 | 通过 |
| `0.2.3-alpha.4` | `@deepseek-ai/dsh-session-store` | 无 | 通过 |
| `0.3.0-alpha.1` | `@deepseek-ai/dsh-session-store` | 无 | 通过 |
| `0.3.0-rc.1` | `@deepseek-ai/dsh-session-store` | 无 | 通过 |
| `0.3.0-rc.4` | `@deepseek-ai/dsh-session-store` | 无 | 通过 |

`compatibility.json` 已更新：
- `verifiedUpstream`: `"0.3.0-rc.4"`
- `snapshotSha256`: `"79beac32279a727eb87dff00d0711b0ab993bd2ce079a93c503144692b28f92a"`（对应 `test/fixtures/ptc-0.3.0-rc.4.patch.yml`）
- `verifiedHosts`: 纳入 `"0.3.0-rc.4"`

## 2. 官方预设基线变更（`0.2.2-rc.5` → `0.3.0-rc.4`）

已拉取并纳入真实快照：
- `test/fixtures/base-0.3.0-rc.4.patch.yml`（SHA-256: `846fdee7e4847b661d906fdd6fc08c0d267bdade2826da06679a91c91ad7e3fb`）
- `test/fixtures/ptc-0.3.0-rc.4.patch.yml`（SHA-256: `79beac32279a727eb87dff00d0711b0ab993bd2ce079a93c503144692b28f92a`）
- `lib/preset/preset.json`、`lib/preset/base-snapshot.json` 已通过 `scripts/sync-snapshot.mjs` 从上述快照重新生成（保留 Deeper PTC persona 与 `order: 5`）。

`ptc.patch.yml` 差异核对：
- 官方 `ptc` 预设 `order`: `2` → `3`（Deeper PTC 发布时仍使用自身 `PRESET_META.order = 5`）。
- `@deepseek-ai/dsh-tool-executor-ptc` (`tool-executor-ptc`) → `@deepseek-ai/dsh-tool-registry-ptc` (`tool-registry-ptc`)：
  - `lib/preset/model.mjs` 的 `sdkProvider` 查找同时匹配 `tool-registry-ptc` 与旧名 `tool-executor-ptc`，默认值改为 `@deepseek-ai/dsh-tool-registry-ptc`。
  - `lib/tools/tool-compatibility.mjs` 的默认 `sdkProvider` 改为 `@deepseek-ai/dsh-tool-registry-ptc`；`lib/tools/sdk-provider.mjs` 仍按新→旧顺序探测，保持对 `0.2.x` 的兼容。
- `@deepseek-ai/dsh-tool-office` (`tool-office`) → `@deepseek-ai/dsh-tool-document` (`tool-document`)：自动继承。
- `tool-fs` 移除 `config.applyPatch: false`：实测 `dsh-tool-fs@0.3.0-rc.4` 中 `applyPatch` 默认继承 `config.edit`（`true`），因此 `apply_patch` 默认启用。
- `skill-filesystem` 新增 `config.customSkillDirs`（`!!js` 通过 `createRequire(baseUrl).resolve('@deepseek-ai/dsh-agent-preset/package.json')` 指向 `skills/`，含 `dsh-doc`、`dsh-upgrade-plugin`）：
  - **发现并修复真实 bug #1**：当 Deeper PTC 在用户 profile 或临时目录注册派生预设时，`baseUrl` 并非 `@deepseek-ai/dsh-web-app/`，原样保留该 `!!js` 表达式会导致 `skill-filesystem` 挂载失败。已在 `lib/preset/preset-build.mjs` 增加 `pinHostSkillDirs()`，注册前通过 `resolveHost('@deepseek-ai/dsh-agent-preset/package.json')` 固定为真实 `skills/` 绝对路径（`model.mjs` 保持纯函数以便离线推导断言）。
  - `lib/creative/creative.mjs` 合并创意模式 skill 目录时会保留基线中的官方 `dsh-agent-preset/skills` 目录项并追加创意目录。
- `tool-plugin-manager`: `disabled: true` → `disabled: !!js "!ctx.get('profileContext')"`：自动继承。

### 对旧版本宿主的兼容策略

- `lib/preset/preset.json` 与 `lib/preset/base-snapshot.json` 仅在宿主声明不可解析时用作回退快照。
- 运行在 `0.2.2-rc.1` / `0.2.2-rc.5` / `0.2.3-alpha.4` / `0.3.0-alpha.1` / `0.3.0-rc.1` 上时，Deeper PTC 仍优先读取宿主实时声明（`agentPresets.readDocument('ptc')` 或已安装的 `@deepseek-ai/dsh-web-app/presets/ptc.patch.yml`），保留旧宿主自身的包名与配置。
- `lib/core/host-records.mjs` 仍按 `dsh-session-store` → `dsh-session` 探测；`lib/tools/sdk-provider.mjs` 仍按 `dsh-tool-registry-ptc` → `dsh-tool-executor-ptc` 探测；`lib/tools/tool-service.mjs` 按 `visible` / `registered` → `getAll` / `get` → `definitions` → `list` 探测。

## 3. 在真实 `0.3.0-rc.4` 上发现并修复的运行时 bug

1. **`lib/preset/preset-build.mjs` (`pinHostSkillDirs`)**：未固定 `0.3.0-rc.4` `ptc.patch.yml` 中 `skill-filesystem.config.customSkillDirs` 的 `createRequire(baseUrl)` 表达式，在非宿主目录挂载时导致 `skill-filesystem` 报 `Cannot find module '@deepseek-ai/dsh-agent-preset/package.json'`。已修复。
2. **`lib/tools/tool-service.mjs` (`listTools` / `getTool`)**：`0.3.0-rc.4` 的 PTC 根从 `getAll(scope)` 仅返回 `['run_code']`、从 `get(name, scope)` 对作用域内工具返回 `undefined`，需通过 `visible(scope)` 与 `registered(name, scope)` 读取真实作用域工具；且不得让无作用域 `visible(undefined)`/`getAll(undefined)` 以“数量更多”覆盖非空作用域结果（否则会丢失 `ask_user_question`、重新暴露被 `tool-overrides` 隐藏的 `bash`/`todo_write`）。已修复并补测。
3. **`lib/cards/card-runner.mjs` 与 `lib/environment/approval-jobs.mjs` (`ToolExecutionPipeline`)**：`0.3.0-rc.4` 的 `new ToolExecutionPipeline(ctx, source)` 强制要求第二个参数 `source` 提供 `get(name, agent, toolStep)`，否则卡片按钮执行命令与审批作业会直接抛出 `Cannot read properties of undefined (reading 'get')`。已传入 `{ get: (name, target) => getTool(ctx.tools, name, target) }`（`0.2.x` 会忽略多余参数）。
4. **`lib/interaction/mutating.mjs` (`CUA_READS`)**：对照 `@deepseek-ai/dsh-cua@0.3.0-rc.4/lib/protocol.js` 与 `guidance.js`，补充了 3 个遗漏的纯只读 CUA 方法：`findApps`、`listActions`、`getActionSchema`（合计 9 个只读方法），避免在等待卡片时被 `tools/pre-execute` 误拦。

## 4. `0.3.0-rc.2` ~ `0.3.0-rc.4` 宿主行为核查

- **rc.4（`bash` 省略 `description`）**：
  - 核查 `@deepseek-ai/dsh-tool-bash@0.3.0-rc.4/lib/index.js`：
    - `validateCommandArgs` 允许 `args.description === undefined`，仅拒绝空/纯空白字符串。
    - `presentBashCall` 与 `startJob` 均对 `args.description !== void 0` 做条件渲染。
    - **事实备注**：该包第 1217 行导出的工具 JSON schema 覆盖仍保留 `required: ["description", "command"]`。
  - 核查本仓 `lib/fl-bash.js`：`parameters.required` 为 `["command"]`，`description` 标为可选。
  - 实测 `0.3.0-rc.4`：`bashTool.execute({ command: "echo no-desc-ok" })` 与 `runCardCommand(ctx, { agent, commandId, signal, command: "echo rc4-nodesc-ok" })`（不传 `description`）均成功执行并返回预期 stdout。
- **rc.3（CUA 默认开启与 30s 审批阻塞超时）**：
  - 核查 `@deepseek-ai/dsh-cua@0.3.0-rc.4`：
    - `enabled` 默认 `true`；`approvalTimeoutMs` 默认 `30000`（30s），在存在 `cuaInputPreference` 时生效。
    - 首次使用提示（`confirmFirstUse`）、应用访问授权（`select`）与系统输入审批（`SystemInputControl`）均直接通过宿主 `ctx.get('userQuestions').ask({ ..., timeoutMs })` 发起；不经过 Deeper PTC 的 `agent/pre-step` 账本等待流，无通道冲突或卡死。
    - `lib/interaction/unconfirmed-policy.mjs` 按既有策略在任务卡未确认前拒绝全部 `cua`（已由 `task-gate-allowlist.test.mjs` 固定）；等待卡片门禁放行 9 个只读方法、拒绝写方法。
    - `lib/preset/preset-compat.mjs` 对官方插件（含 `@deepseek-ai/dsh-cua`）默认返回基础预设 ID `ptc`。
- **rc.2（会话面板展开修复与旧版 `agents` 兼容）**：
  - `dsh-agent-loop@0.3.0-rc.4` 的 `Config.agents` 已标记弃用并忽略空数组（非空才告警）；本仓通过 `ctx.agents.create(...)` 创建会话，不受影响。
  - 本仓客户端通过 `conversation.session.panel.section` 槽位（`id: 'deeper-ptc'`, `order: 5`）接入原生会话面板；`dsh-client-ui-session-panel@0.3.0-rc.4` 继续导出该槽位。
  - **环境限制**：本机无 Electron/浏览器桌面 GUI，未做真实桌面像素级面板展开交互点击验证。

## 5. 端到端冒烟与回归结果（真实 `0.3.0-rc.4`）

### `scripts/check-parity.mjs`（`PTC_RUNTIME_MODULES=.../host-rc4-full/node_modules`）
- `plain`：**通过**（26 个共享工具的名称、参数与描述一致；`board` / `context` / `project_cards` / `task` / `ui_card` / `deep_ptc_tools` 正常挂载）
- `deep-skills`：**通过**（注：0.3.0-rc.4 官方 `ptc` 预设本身已启用 `dsh-agent-preset/skills`，故 `dsh-doc` 在普通与 Deeper PTC 下均可见）
- `tool-overrides`：**通过**
- `own-row-fails`：**通过**
- `runtime-update`：**未通过（测试前提差异）** — `0.3.0-rc.4` 的 `dsh-base` 自身也全局挂载了未设 `applyPatch: false` 的 `tool-fs`，导致即使预设侧 `tool-fs` 设了 `applyPatch: false`，`deep.tools.has('apply_patch')` 仍为 `true`。
- `misbehaving`：**未通过（待独立排查）** — `misbehaving_crash` / `flaky` / `healthy` / `huge` 未被 `sdk-fold` 从 SDK 中按需折叠。
- `cards` / `guide`：**未通过（既有断言文案过期）** — 停在 `check-parity.mjs` 对 `deeper-ptc:project-cards` 的旧文案断言 `/Start setup yourself/u`（与本次 `0.3.0-rc.4` 变更无关）。

### 真实 `0.3.0-rc.4` 隔离宿主端到端冒烟（`dsh-app-boot` + `dsh-base` + `dsh-web-app/presets/ptc`）
- 插件加载、图标导出（`./icon` → `assets/icon.jpg`）与 Deeper PTC 预设挂载：**通过**
- 卡片工具 `ui_card`（`show` / `question`）入账与等待门禁（`ToolExecutionPipeline` 拦截 `bash`）：**通过**
- `runCardCommand` 经真实 `0.3.0-rc.4` `ToolExecutionPipeline` 执行 `bash`（含传/不传 `description`）：**通过**
  - **额外发现（已由 #34 修复）**：独立验证 #35 时，通过 `/deeper-ptc-card` 直接触发一个尚处于 `open` 状态的卡片按钮，`card-handlers.mjs` 先将阶段设为 `stopping`，而 `ledger-state.mjs` 中 `isWaiting()` 仍将 `stopping` 视为等待中，导致 `gate.mjs` 拒绝了该按钮自身发起的 `bash` 调用（报 `A card waits for the user.`）。合入 #34 后，`lib/interaction/card-execution.mjs` 与 `gate.mjs` / `card-handlers.mjs` 已对该唯一 `stopping` 按钮命令提供一次性放行并覆盖 `fl_bash`。
- 任务卡门禁（调用 `task.file` 创建草稿后，`ToolExecutionPipeline` 拒绝 `bash`，放行 `board.list`）：**通过**
- 共享看板 `board`（`list` 读取）：**通过**
- 项目卡片 `project_cards`（`submit` + `propose` + `approve`）：**通过**

### 未覆盖 / 环境限制
- 当前 VM 为 Linux x64 + Node.js `v22.23.5`（非 `package.json` 声明的 `>=24`），无 Electron GUI、无桌面版 DSH CLI、无真实模型 API Key：
  - 未进行真实模型多轮对话与 UI 像素级渲染（会话面板展开、插件图标 UI 显示、CUA 系统原生权限弹窗）验证。
  - `scripts/check-compatibility.cjs` 在 `0.3.0-rc.4` 下尚未适配新依赖布局（`dsh-session-projection` 新增注入 `sessionData`、`dsh-tool-working-directory` 已移除、包名改为 `dsh-tool-registry-*`）。
  - `scripts/contract.mjs` 基线快照录制于 `win32`，在 Linux 下存在既有环境差异（`discoveredShells`、`sshClient`、`FUSION_PERSONA`、`fl-bash` vs `bash-sandbox`）。
  - `fusion-preset/` 为独立 bundle（`engines.dsh = ^0.2.3-alpha.4`），不在本次 `0.3.0-rc.4` 基线更新范围内。
