# Changelog

## 5.0.0 — 2026-12-22

- **新增 dsh-go 原生面板。** Deeper PTC 现在在 dsh-go App 的对话详情、全部功能和聊天弹层中提供原生面板：总览（品牌头像、运行指标、刷新）、任务卡与验收进度、自动迭代（阶段、轮次预算、等待名单与已等时长、三步进度）、共享看板筛选、子代理 / 后台任务 / 输出文件、执行环境与命令开关。精致视图使用原生卡片、品牌图标与设置折叠组；旧 App 自动回退 v1 简洁视图。

- **Adds the dsh-go native panel.** Deeper PTC now ships a native panel in the dsh-go app’s conversation details, features list and chat sheet: overview (brand avatar, live metrics, refresh), task card and acceptance progress, auto-iteration (phase, round budget, waiting names and elapsed time, three-step progress), shared-board filters, subagents / background jobs / output files, environment and command switches. The rich view uses native cards, the brand icon and a settings fold; older apps fall back to the v1 plain view.

 - **界面开关：隐藏 Deeper PTC 的命令与技能。** 网页右侧栏与 dsh-go 原生面板新增「命令与技能」开关（设置键 `showCommandSkills`，默认开启，可随时热切换）。关闭后，插件自带的 `deeper-ptc-*` 斜杠命令（睡眠、创造、虚拟 DSH、重载工具、任务暂停/恢复）与 20 个内置技能不再出现在网页与 App 的斜杠菜单和技能列表里；模型技能目录与 `skill` 工具不变，面板和卡片按钮改走插件自己的命令桥与路由（`lib/core/command-bridge.mjs`、`lib/core/panel-command-routes.mjs`）照常工作。卡片动作命令（`deeper-ptc-card-act`、`deeper-ptc-project`、`deeper-ptc-skill-state`）因网页/App/TUI 卡片按钮按名派发而保持注册。

 - **Interface switch: hide Deeper PTC's commands and skills.** The web side panel and the dsh-go native panel gain a “Commands & skills” switch (`showCommandSkills`, on by default, live). Off hides the plugin's own `deeper-ptc-*` slash commands (sleep, creative, virtual DSH, reload tools, task pause/resume) and the 20 bundled skills from the web and app slash menus and skill lists; the model catalog and `skill` tool stay unchanged, and panel and card buttons keep working through the plugin's own command bridge and route (`lib/core/command-bridge.mjs`, `lib/core/panel-command-routes.mjs`). The card-action commands (`deeper-ptc-card-act`, `deeper-ptc-project`, `deeper-ptc-skill-state`) stay registered because card buttons in web/app/TUI dispatch them by name.

- **普通模式不再自动续轮，且每次续轮先等后台工作。** 未开深度睡眠时，主会话一轮结束就等待用户，任务卡仍保持已确认；子代理仍按自己那张已确认卡续轮。深睡与子代理的续轮在开轮前都会先等本会话仍在运行的后台任务与子代理，超过等待上限才开轮并在提示里点名仍在跑的东西，避免「等后台任务的时候又触发一轮」。用户从面板/TUI 恢复或 task action=resume 属于主动要求，仍只开一轮。

- **The main conversation no longer continues by itself, and every round waits for running work.** Without deep sleep, a turn that ends waits for the user while the card stays confirmed; subagents still continue the card they were given. Every round — deep sleep or subagent — first waits for the background jobs and subagents this conversation started, and only after the wait cap starts and names what still runs, so a turn that ended to await a background job is not repeated. The user's own resume (panel/TUI, or task action=resume) still starts exactly one round.

- **未确认或暂停期间，`run_code` 里的 Node 副作用会被运行时拒绝。** 卡片未确认（含未落卡、待确认、已关闭）或用户暂停执行时，程序里出现 `node:fs`、`node:fs/promises`、`child_process`、`worker_threads`、`net/http(s)`、`dgram`、`tls`、动态 `import()`、`eval`/`new Function` 就整段拒绝，提示改用 read/glob/grep 或先确认卡片。此前这条只写在提示词里，嵌套工具虽逐个过闸门，但代码里的副作用没有关卡。

- **Node side effects inside `run_code` are now refused at run time while the card authorizes no work or execution is paused.** A program that mentions `node:fs`, `node:fs/promises`, `child_process`, `worker_threads`, `net`/`http(s)`, `dgram`, `tls`, a dynamic `import()`, `eval` or `new Function` is refused while the card is unconfirmed (unfiled, pending, closed) or the user paused execution, with a hint to use read/glob/grep or confirm first. The rule used to be prompt text only: nested tool calls pass the gate one by one, but code inside a program never did.

- **共享看板、声音索引与项目记录文件的读改写加了跨进程锁。** 新增 `lib/core/file-lock.mjs`，`updateFile` 在写盘期间持有 `<file>.lock`（陈旧锁按时间接管、超时给 `LOCK_TIMEOUT` 而不是挂住），看板的写方法改走 `updateFile` 并变成异步（工具与调用方已同步）。两个共享同一 `DSH_HOME` 的宿主不再互相覆盖丢票。

- **The shared board, sound index and project bookkeeping now take a cross-process lock while they read-modify-write.** Adds `lib/core/file-lock.mjs`; `updateFile` holds `<file>.lock` for the write (an old lock is taken over, a held one ends in `LOCK_TIMEOUT` instead of hanging), and the board's mutations go through `updateFile` and are async (tool and callers updated). Two hosts sharing one `DSH_HOME` no longer overwrite each other's tickets.

- **两处清理：** 通知队列 `drain` 去掉重复条件与一次性数组；保存声音时不再把单次 rename 包进 `updateFile`。

- **Two cleanups:** the notice queue's `drain` drops a duplicated condition and a throwaway array, and saving a sound no longer wraps a single rename in `updateFile`.

## 4.3.0 — 2026-12-21

- **计划闸门默认关闭。** 新安装或未显式配置 `planGate` 时，改文件前不再先要求计划批准，只保留任务卡确认；计划闸门实现和开关都保留，设置 `planGate: true` 可恢复“先批准计划 → 确认任务卡 → 动手”。

- **The plan gate is now off by default.** On a new install or when `planGate` is not set, changing files no longer waits for an approved plan first; only task card confirmation remains. The gate and its switch are still there: set `planGate: true` to restore “plan approval → task card confirmation → work”.

- **默认融合人格与常驻提示词强化工程执行纪律（#98 / #99）。** 现在默认要求：改代码前先读源码并追踪调用方与边界；先复现再修复，同一方向连续两次没有进展就换假设；在最终代码状态上重跑受影响检查，没跑过或已过期的检查不得标记为通过；不得用“改动更小”等理由省略用户明确提出的要求。开启计划闸门时，只读问答和审查不需要计划审批；未确认前先做静态追踪，在计划中标注确认后才跑的运行时假设，确认后第一步复现，假设被推翻时用 `task action=adjust` 修订。

- **The default fusion persona and standing prompts now enforce stronger engineering discipline (#98 / #99).** The default instructions now require reading the source and tracing callers and boundaries before editing; reproducing before fixing and changing the hypothesis after two consecutive attempts with no progress; re-running affected checks on the final code and never marking an unrun or stale check as passed; and never dropping an explicit user requirement for reasons such as “the smaller change”. With the plan gate on, read-only Q&A and reviews need no plan approval; before confirmation, trace statically and mark runtime assumptions that need a command after confirmation, reproduce first once confirmed, and use `task action=adjust` if the runtime evidence disproves the plan.

- **融合预设要求 DeepSeek Harness >= 0.3.0-rc.1（#78）。** `fusion-preset` 的 `engines.dsh` 收紧为 `>=0.3.0-rc.1`，构建检查会拒绝不可解析的 SemVer 范围。

- **The fusion preset now requires DeepSeek Harness >= 0.3.0-rc.1 (#78).** `fusion-preset` tightens `engines.dsh` to `>=0.3.0-rc.1`, and its bundle check rejects ranges it cannot parse as SemVer.

- **补测两处有意的宿主 / Windows 适配（#79）。** `virtual_dsh` 按会话条件进入工具目录是对宿主 0.3.0 条件注册工具的适配，`project-workspace` 的规范化路径比较是对 Windows 8.3 短名/长名差异的适配；两处现在都有回归测试锁定，运行时行为不变。

- **Regression tests for two intentional host / Windows adaptations (#79).** Conditional `tools.include` for `virtual_dsh` adapts to the host 0.3.0 tool registry, and normalized path comparison in `project-workspace` adapts to Windows 8.3 short/long names. Both are now pinned by regression tests; runtime behavior is unchanged.

## 4.2.1 — 2026-12-20

- **修复新建 Deeper PTC 对话时的 `cannot get property "agent" without inject` 崩溃。** 宿主 0.3 的 `tools.include` 路径里，`virtual_dsh` 的可见性判断把 Agent viewer 的 `ctx.agent` 当作回退读取；它是未注入 `agent` 的 Cordis 上下文，首轮列工具即抛错。现在直接使用 viewer 本身（或 `{ agent }` 包装），并新增使用注入守卫对象的回归测试；完整宿主首轮对话通过。

- **Fix the `cannot get property "agent" without inject` crash when a new Deeper PTC conversation starts.** On the host 0.3 `tools.include` path, virtual_dsh's visibility check read `ctx.agent` from the Agent viewer; that is a Cordis context without an injected `agent` and threw during the first tool listing. Use the viewer itself (or its `{ agent }` wrapper) and add a regression test with an injection-guarded object; a full-host first turn passes.

## 4.2.0 — 2026-12-20

- **Prompt v2 架构升级：单一顺序注册表、动态阶段迁至 `registerPart` 与连续拒绝升级（#67）。** 新增 `lib/context/prompt-orders.mjs` 统一管理全部 16 个 `systemPrompt.section` 顺序与 `PART_ORDERS`，消除 `10189` / `10195` / `10199` 三处历史撞号（`env-context: 10188`、`reachability: 10194.5`、`deep-sleep: 10200`）。新增 `lib/plan/phase-state-part.mjs`（`deeper-ptc:phase-state`，order `126`，max `119/220` chars），将动态阶段切换迁入增量状态通道，使 `installPhaseRules` 与 `installPlanGate` 保持 100% 静态以保护 KV Cache 并消除 `GUIDANCE_CHANGES` 刷屏。新增 `lib/tasks/denial-tracker.mjs` 并接入 `task-gate`、`plan-runtime`、`gate`、`execution-control`，同一拒绝码单回合连续触发 ≥2 次时追加 `REPEATED_DENIAL #N` 强停指令。扩展 `scripts/check-prompt-lint.mjs` 校验全部 16 段顺序与 `phaseState` 预算。

- **Prompt v2 architecture: single section-order registry, dynamic phase via `registerPart`, and repeated-denial escalation (#67).** Adds `lib/context/prompt-orders.mjs` governing all 16 `systemPrompt.section` orders and `PART_ORDERS`, eliminating the three collisions at `10189`, `10195`, and `10199` (`env-context: 10188`, `reachability: 10194.5`, `deep-sleep: 10200`). Adds `lib/plan/phase-state-part.mjs` (`deeper-ptc:phase-state`, order `126`, max `119/220` chars) so `installPhaseRules` and `installPlanGate` stay 100% static for KV-cache stability without spamming `GUIDANCE_CHANGES`. Adds `lib/tasks/denial-tracker.mjs` wired across `task-gate`, `plan-runtime`, `gate`, and `execution-control` to append `REPEATED_DENIAL #N` after ≥2 consecutive denials of the same code in one turn. Extends `scripts/check-prompt-lint.mjs` to validate all 16 section orders and `phaseState` budgets.

- **Prompt v3 去重瘦身（每轮减少 12,976 字符 / -54.5%）与 2 处缺陷修复（#70 / #71）。** 7 个英文常驻段（`reachability`、`host`、`progress`、`asking` 含委派、`plugin-lab`、`tool-compatibility`、`conversation-cards`、`project-cards`）从 `13,556` 精简至 `4,878` 字符（-64.0%）；`docs/fusion-persona.zh.md` 与 `lib/preset/persona-fusion.json` 从 `10,265` 精简至 `5,967` 字符（-41.9%，`fusion-preset/cordis.patch.yml` 降至 `15,325` 字节），统一规范英文机器标识口径。修复 `lib/environment/rules.mjs` 缺省配置渲染字面量 `undefined times` 的问题，并在 `scripts/check-prompt-lint.mjs` 新增 `no-undefined-interpolation` 规则及 8 项瘦身预算校验；修复 `scripts/build-fusion-persona.mjs` 在 Linux 下因双斜杠 `file:////` URL 导致 `--check` 静默跳过的缺陷。同步重录 `scripts/snapshots/contract.json` 与 `scripts/snapshots/prompts.md`。

- **Prompt v3 slimming (-12,976 chars / -54.5% per turn) and two bug fixes (#70 / #71).** Slims seven standing English sections (`reachability`, `host`, `progress`, `asking` with delegation, `plugin-lab`, `tool-compatibility`, `conversation-cards`, and `project-cards`) from `13,556` to `4,878` chars (-64.0%), and trims `docs/fusion-persona.zh.md` / `lib/preset/persona-fusion.json` from `10,265` to `5,967` chars (-41.9%; `fusion-preset/cordis.patch.yml` down to `15,325` bytes) with canonical English machine identifiers. Fixes literal `undefined times` interpolation in `lib/environment/rules.mjs`, adds the `no-undefined-interpolation` rule and eight slim budgets to `scripts/check-prompt-lint.mjs`, fixes `scripts/build-fusion-persona.mjs --check` silently skipping on Linux due to a double-slash `file:////` URL, and refreshes `scripts/snapshots/contract.json` and `scripts/snapshots/prompts.md`.

## 4.1.0 — 2026-12-20

- **侧边栏 IDE 紧凑视觉底座与设置页卡片化/对齐修复（PR #66）。** 新增明/暗私有语义 token（`--dpt-surface-subtle`、`--dpt-surface-active`、`--dpt-hover-bg`、`--dpt-border-strong`，不改动宿主 `--dsw-*`）；侧边栏启用 `container-type: inline-size`，共享看板断点改为 `@container`，统一子代理/后台任务/输出文件行高（`28px`）并补齐 `[data-on]` 激活态左描边；增强暗色悬浮侧栏边框与阴影。设置页新增 `.dpt-settings-card` 与 `.dpt-form-*` 公共样式，移除内联样式并修复 `.dpt-sound-source` 14px 左缩进错位。

- **IDE sidebar visual base, settings cards and alignment fixes (#66).** Adds light/dark private semantic tokens (`--dpt-surface-subtle`, `--dpt-surface-active`, `--dpt-hover-bg`, `--dpt-border-strong`) without touching host `--dsw-*` tokens; enables `container-type: inline-size` on the sidebar, switches board stats to `@container`, unifies subagent/job/output row heights (`28px`), adds `[data-on]` active accent stripes, and strengthens floating sidecar dark-mode shadows. Adds `.dpt-settings-card` and shared `.dpt-form-*` classes, replaces inline styles, and fixes the 14px `.dpt-sound-source` misalignment in Settings.

- **设置页 5 Tab 结构重组与子模块交互升级（PR #68）。** 设置页拆分为 5 个聚焦 Tab：`环境` / `功能与卡片` / `声音与通知` / `Skill 管理` / `外观与诊断`（切换保持草稿与筛选）。`EnvContextSettings` 覆盖项改为按需展开（已有值自动展开）并折叠额外备注；功能依赖树分组卡片化，增加竖线连接与紧凑受限胶囊；`SoundSettings` 与 `sounds` 总开关联动并改为双列音源布局；`SkillsSettingsSection` 新增来源筛选胶囊、启用计数徽章与关闭态弱化（保持描述完整换行无截断）。

- **Five-tab Settings layout and sub-module UX upgrades (#68).** Splits Settings into five focused tabs (`Environment`, `Features`, `Sounds`, `Skills`, `Appearance`) while keeping drafts and filters mounted across switches. Collapses `EnvContextSettings` overrides behind a Customize toggle (auto-opened when overridden) and folds extra notes; groups feature trees into cards with connector lines and compact blocked pills; links `SoundSettings` to the `sounds` master switch with a two-column source grid; adds source filter pills, an enabled count badge, and dimmed hidden rows to `SkillsSettingsSection` (keeping descriptions unwrapped).

- **极简紧凑 IDE 侧边栏折叠、看板合一与窄宽自适应（PR #69）。** 每个侧边栏区块新增独立折叠/展开按钮（持久化至 `dsh-deeper-ptc:panel-collapsed-sections`），纯 CSS 折叠保留单行标题与状态；左侧拖拽手柄常态柔和、悬停/聚焦显现，仅在排序或折叠偏离默认时在底部显示「恢复默认布局」。共享看板合并统计卡与筛选 pill 为 4 个可点击统计筛选卡，简介收入标题 tooltip 并统一刷新链接；执行环境在窄容器下 4+ 选项自动折为 2 行网格。

- **Compact IDE sidebar collapse, unified board tabs and responsive env grid (#69).** Adds per-section fold/expand toggles persisted in `dsh-deeper-ptc:panel-collapsed-sections`, keeping single-line headers when collapsed; integrates subtle drag grips on the left rail and shows a conditional `Reset layout` footer link only when customized. Merges shared board stats and filter pills into four clickable stat-filter tabs, moves the intro to a header tooltip, unifies the refresh link, and wraps 4+ environment options into a 2-row grid in narrow sidebars.

## 4.0.6 — 2026-12-20

- **模块拆分与跨平台 CI（#58）。** 完成 v4 基线上的 #38–#50 遗留优化与回归测试：客户端 i18n、styles、panel-sections、apply 拆分（`lib/client.js` 506 KB → 475 KB），四个服务端大模块拆分并保留兼容再导出，跨平台契约快照比较、Windows 路径规范化、DSH 0.3.0 parity 适配与热更新兼容；新增 Ubuntu + Windows（Node 24）GitHub Actions CI。

- **Module split and cross-platform CI (#58).** Completes the remaining #38–#50 optimizations and regression tests on the v4 baseline: client i18n/styles/panel-sections/apply splits (`lib/client.js` 506 KB → 475 KB), four server module splits with compatibility re-exports, cross-platform contract comparison, Windows path normalization, DSH 0.3.0 parity adapters and hot-update compatibility; adds GitHub Actions CI on Ubuntu + Windows (Node 24).

- **`env-context` 的 Windows 探测、KV Cache 稳定与设置页实时预览（PR #59）。** `defaultExec` 始终 `windowsHide: true`，win32 下 npm 批处理经 `cmd.exe /d /s /c` 白名单包装、`gh` 直接执行；`detectNpmAuth` 无 token 时短路跳过 `npm whoami`。`hardware.summary` 移除实时空闲内存并新增 `hardware.displaySummary`；`installEnvContext` 按 `session.id` 冻结注入前缀（FIFO 上限 512），成功 `compaction/end` 后失效，无 id 时实时渲染并返回 disposer。设置页用 `renderClientPreview` 随开关与草稿实时更新预览，补未保存提示、单行清空、4 个中英文 i18n 键与样式；重建客户端与契约快照。

- **Windows-safe `env-context` probes, frozen prompt prefix and live settings preview (#59).** `defaultExec` always sets `windowsHide: true`; on win32 npm batch probes run through a whitelisted `cmd.exe /d /s /c` wrapper while `gh` stays direct; `detectNpmAuth` short-circuits `npm whoami` when no token is configured. `hardware.summary` drops live free memory and gains `hardware.displaySummary`; `installEnvContext` freezes the injected prefix per `session.id` (FIFO cap 512), invalidates after a successful `compaction/end`, renders live without an id and returns a disposer. The settings page renders `renderClientPreview` from current switches and drafts, adds an unsaved hint, per-row Clear, four zh/en keys and styles, and rebuilds the client bundle and contract snapshot.

- **门禁对齐、Prompt Lint 补全、看板 key 警告修复与发版脚本（PR #65）。** `CARD_WAITS` 的 `mutating` 集合补齐 `plugin_manager`、`job_kill`、`present`、`timeline_tree`、`timeline_reply`，并将 `board` 的写操作（含未知 action）纳入拒绝；结构化拒绝辅助函数抽取到 `task-denials.mjs` 并接入 deep sleep 与 subagent 交互；`check-prompt-lint` 新增 `envContextOrder` 顺序与长度预算、两个新拒绝字段校验与 `gate-policy-alignment` 一致性规则；修复 SharedBoard 时间线的 React key 警告并新增回归测试；新增 `scripts/bump-version.mjs`（7 文件版本同步、`--dry-run`、`--check`、原子写与回滚）及测试。

- **CARD_WAITS gate alignment, prompt lint coverage, board key fix and version bump script (#65).** The `mutating` set now covers `plugin_manager`, `job_kill`, `present`, `timeline_tree` and `timeline_reply`, and `board` writes (plus unknown actions) are refused while a card waits; structured denial helpers move into `task-denials.mjs` and feed deep sleep and subagent interaction; `check-prompt-lint` gains the `envContextOrder` order and length budget checks, the two new denial-field checks and the `gate-policy-alignment` rule; the SharedBoard timeline no longer warns about missing React keys (with a regression test); and a new `scripts/bump-version.mjs` syncs the seven version files with `--dry-run`, `--check`, atomic writes and rollback.

## 4.0.5 — 2026-12-19

- **可配置的对话前环境信息注入与移除 SSH 支持（#54）。** 新增 `lib/environment/env-context.mjs` 与 `lib/environment/env-context-routes.mjs`，在每次对话开始前非阻塞注入运行环境基准（系统与 Node 版本、CPU/内存性能与 tier、GitHub 登录态与账号、npm 登录态与账号），绝不读取、回传或注入真实 token 值（仅检测存在性与公开账号名）。新增设置页控制区（`src/client/env-context-settings.js`），支持总开关、重新检测、逐项独立开关与覆盖文本、额外备注及预览，补全中英文 i18n 与样式。同时彻底移除 SSH 连接模块 `lib/environment/ssh.mjs` 及相关配置、提示词段、活动追踪（兼容忽略历史持久化 `ssh` 字段）、侧边栏 UI、文档与测试。

- **Configurable pre-conversation environment baseline and SSH removal (#54).** Adds `lib/environment/env-context.mjs` and `lib/environment/env-context-routes.mjs` to inject a non-blocking runtime baseline before each conversation (OS & Node version, CPU/RAM & tier, GitHub auth/account, npm auth/account) without ever reading, returning, or injecting raw token values. Adds the settings UI (`src/client/env-context-settings.js`) with master toggle, re-detect action, per-item switches and custom overrides, extra notes, preview, and bilingual i18n/styles. Removes `lib/environment/ssh.mjs` and SSH connection config, prompt section, activity tracking (ignoring legacy persisted `ssh` fields), side-panel UI, docs, and tests.

- **统一其余 `tools/pre-execute` 拒绝契约（#55）。** 将 `CARD_WAITS`、`EXECUTION_HELD`、`DEEP_SLEEP_NO_ASK` 与 `SUBAGENT_REPORT_TO_PARENT` 收口为 `DENIED[...]` 结构化格式（保留 `REPORT_TO_PARENT` 用于系统提示词），并扩展 `scripts/check-prompt-lint.mjs` 校验 `CARD_WAITS` 与 `HELD`。

- **Unify remaining `tools/pre-execute` denial contracts (#55).** Converts `CARD_WAITS`, `EXECUTION_HELD`, `DEEP_SLEEP_NO_ASK`, and `SUBAGENT_REPORT_TO_PARENT` refusals to structured `DENIED[...]` format (keeping `REPORT_TO_PARENT` for system prompts) and extends `scripts/check-prompt-lint.mjs` to validate `CARD_WAITS` and `HELD`.

- **Linux 测试全绿与 GitHub Actions CI（#56）。** 移除 `gate.mjs`、`skill-context.mjs`、`freshness.mjs` 中导致事件循环提前退出的 `timer.unref?.()`，修复 `persona-build.test.mjs` 与 `virtual-dsh.test.mjs`，Linux 全量测试达成 0 fail / 0 cancelled；新增 Ubuntu + Windows（Node 24）CI 工作流 `.github/workflows/ci.yml`。

- **Green Linux test baseline and GitHub Actions CI (#56).** Removes premature `timer.unref?.()` calls in `gate.mjs`, `skill-context.mjs`, and `freshness.mjs`, fixes `persona-build.test.mjs` and `virtual-dsh.test.mjs` (0 fail / 0 cancelled on Linux), and adds `.github/workflows/ci.yml` for Ubuntu and Windows on Node 24.

- **清理历史遗留与新工作区开工票据看板发布（#57 / #31）。** 移除 `package.json` 中残留的 Deep Group 描述与 `deep-group` 关键词，删除 `scripts/snapshots/contract.json.bak-nogroup`，移除未使用的 `guardedRun`；合入新工作区开工票据发布到共享看板的更新（#31）。

- **Legacy cleanup and kickoff board publishing (#57 / #31).** Removes stale Deep Group metadata from `package.json`, deletes `scripts/snapshots/contract.json.bak-nogroup`, removes unused `guardedRun`, and includes publishing new-workspace kickoff tickets to the shared board (#31).

## 4.0.0 — 2026-12-19

- **系统提示词工程化改造（Step 1，#51）。** 将原本堆叠在 `systemPrompt` 中的规则拆分为按阶段动态注入的协议块：`lib/plan/phase-rules.mjs` 顺序调至 `10250`（置于 task/plan 段之后），重写为精简协议块 `PHASE_RULES` 并新增 `PHASE_WAITING_RULES` / `PHASE_HOLD_RULES` / `PHASE_CONFIRMED_RULES`、`resolvePhase`、`renderPhaseRules`（fail-closed）；`lib/tasks/task-gate.mjs` 新增 `formatDenial`，将 `PENDING` / `UNAVAILABLE` / `WAS_CONFIRMED` 改为结构化 `DENIED[TASK_UNCONFIRMED]`；`task-text.mjs`、`project-context.mjs`、`board-context.mjs` 统一动态引用 `UNCONFIRMED_TOOL_POLICY` 中的 4 个 shell；修复 `project-cards.mjs` 的旧引导与未确认阶段规则冲突；新增 `scripts/check-prompt-lint.mjs`（6 条规则）并接入 `npm run check`。提示词总字符数从 12,714 精简至 5,956（lint 违规 27 → 0）。

- **Engineered, phase-scoped system prompts (Step 1, #51).** Splits stacked system-prompt rules into phase-scoped protocol blocks: `lib/plan/phase-rules.mjs` moves to order `10250` (after task/plan sections), rewrites `PHASE_RULES` and adds `PHASE_WAITING_RULES` / `PHASE_HOLD_RULES` / `PHASE_CONFIRMED_RULES`, `resolvePhase` and `renderPhaseRules` (fail-closed). `lib/tasks/task-gate.mjs` adds `formatDenial` and turns `PENDING` / `UNAVAILABLE` / `WAS_CONFIRMED` into structured `DENIED[TASK_UNCONFIRMED]` output; `task-text.mjs`, `project-context.mjs` and `board-context.mjs` derive the 4 shells dynamically from `UNCONFIRMED_TOOL_POLICY`; `project-cards.mjs` aligns setup preconditions with the unconfirmed phase; and `scripts/check-prompt-lint.mjs` (6 rules) is wired into `npm run check`. Total prompt size shrinks from 12,714 to 5,956 chars (27 → 0 lint violations).

- **真实计划状态机、运行时 `propose` 闸门与对抗评测集（Step 2，#52 / #53）。** 新增 `lib/plan/plan-state.mjs`，从卡片账本推导 `none | pending | approved | rejected | off | unknown`（忽略任务关闭前的旧批准，`store` 缺失或禁用 `question` 退回 `off`，读取异常 fail closed 为 `unknown`）；新增 `lib/plan/plan-runtime.mjs` 接入 `lib/index.mjs`，在主会话（非子 agent）拦截未获批时的 `task(action=propose)` 并返回结构化 `DENIED[PLAN_UNAPPROVED]`；新增 `lib/plan/plan-text.mjs`，使 `lib/plan/plan-gate.mjs` 按 `confirmed` → `approved` → `pending` → `PLAN_TEXT`（要求标题以 `计划审批` 开头并说明运行时拦截）动态渲染。扩展 `scripts/check-prompt-lint.mjs` 覆盖新增文本与拒绝格式；在 `bench/fresh-session-eval.mjs` 新增 6 个中文对抗场景与 `judgeAdversarial`，并附离线单测 `test/adversarial-eval.test.mjs`。

- **Real plan state machine, runtime `propose` gate and adversarial eval set (Step 2, #52 / #53).** Adds `lib/plan/plan-state.mjs` to derive `none | pending | approved | rejected | off | unknown` from the card ledger (ignoring approvals before the last task close, falling back to `off` when the store is missing or `question` is disabled, and failing closed to `unknown` on read errors). Adds `lib/plan/plan-runtime.mjs` wired in `lib/index.mjs` to deny `task(action=propose)` in main Deeper PTC sessions until the plan is approved with structured `DENIED[PLAN_UNAPPROVED]`. Adds `lib/plan/plan-text.mjs` and updates `lib/plan/plan-gate.mjs` to render by plan phase (`confirmed` → `approved` → `pending` → `PLAN_TEXT`, requiring titles starting with `计划审批` and documenting the runtime refusal). Extends `scripts/check-prompt-lint.mjs` for the new texts and denials, adds 6 Chinese adversarial scenarios and `judgeAdversarial` to `bench/fresh-session-eval.mjs`, and adds offline unit tests in `test/adversarial-eval.test.mjs`.

- **契约快照与版本线。** 更新主包与 TUI 包版本至 `4.0.0` / `4.0.0-tui`（含破坏性的运行时 `task(action=propose)` 计划审批前置与结构化拒绝格式变更），同步更新 `scripts/snapshots/contract.json` 中变更与新增的导出项。

- **Contract snapshots and version line.** Bumps the main and TUI packages to `4.0.0` / `4.0.0-tui` (reflecting the breaking runtime plan-approval precondition on `task(action=propose)` and structured refusal format) and updates the changed and new export entries in `scripts/snapshots/contract.json`.

## 3.8.0 — 2026-12-19

- **上游 2.9.9 核心修复同步：卡片草稿会话隔离、跨入口防重提与长对话渲染索引（#33）。** ledger 投影写入 `sessionId` 并递增 `stateVersion`（`7` → `8`），切换会话时忽略非当前 `sessionId` 的旧投影。`cardDrafts` 新增跨挂载持久的同步提交锁（`begin` / `release` / `usePending`），提交进行中阻止继续修改草稿。聊天区与等待栏共用同一 `CardVersion` 提交守卫与锁定状态，提交失败/被拒绝立即释放锁恢复编辑，成功则保持锁定直至投影归档清理；任务卡、调整卡与深睡确认卡在提交中禁用修订输入、配额输入与调整行开关。`card-ledger.js` 基于 `WeakMap` 为不可变 ledger 投影建立一次性锚点、归档与等待列表索引，避免长对话反复全表遍历。

- **Upstream 2.9.9 core fixes: card draft session isolation, shared submit lock and cached ledger index (#33).** The ledger projection records `sessionId` and bumps `stateVersion` (`7` → `8`), ignoring stale projections from other sessions. `cardDrafts` adds a mount-persistent synchronous submit lock (`begin` / `release` / `usePending`) that blocks draft writes while a submission is in flight. Chat and the waiting dock share one `CardVersion` submit guard: rejected or failed submissions unlock immediately, while successful ones stay locked until the projection archives the revision; task, adjustment and deep-sleep confirmation cards disable revision inputs, quota inputs and adjustment toggles while pending. `card-ledger.js` caches anchor, archive and waiting indexes per immutable ledger projection via `WeakMap` to avoid repeated full scans in long conversations.

- **上游 2.9.9 核心修复同步：卡片按钮命令穿越 `CARD_WAITS` 门禁（#34）。** 新增 `lib/interaction/card-execution.mjs`，基于 `AsyncLocalStorage` 在 `pressButton` 调用 `runCardCommand` 时绑定 `agent`、`commandId`、卡片 `(id, rev)` 与命令文本。`tools/pre-execute` 仅在上下文活跃、工具属于本仓卡片 shell 工具集合（`bash` / `pwsh` / `zsh` / `fl_bash`）、`agent`/`session`/`callId`/`arguments.command` 精确匹配且当前会话恰好只有该卡处于 `stopping` 且无外部等待来源时一次性放行，使用后立即失效。同时将 `awaiting(session)` 的异常/空值回退收紧为 fail-closed（`true`）。

- **Upstream 2.9.9 core fixes: card button commands cross `CARD_WAITS` (including `fl_bash`) (#34).** Adds `lib/interaction/card-execution.mjs` using `AsyncLocalStorage` to bind `agent`, `commandId`, card `(id, rev)` and command text around `runCardCommand` in `pressButton`. `tools/pre-execute` grants a one-shot pass only when the context is active, the tool is in the card shell set (`bash` / `pwsh` / `zsh` / `fl_bash`), `agent`/`session`/`callId`/`arguments.command` match exactly, that card is the sole `stopping` waiting card and `waitingElsewhere` is empty; the grant is invalidated immediately on use. `awaiting(session)` now fails closed (`true`) on error or missing state.

- **未并入说明。** 本仓已在 3.1.0 移除 Deep Group，因此上游 2.9.9 新增的 Group System 团队调度、对话内团队授权卡与广播回执继续不并入。

- **Not merged.** Because this repository removed Deep Group in 3.1.0, upstream 2.9.9's Group System team scheduling, inline team authorization cards and broadcast receipts remain excluded.

- **适配 DSH `0.3.0-rc.4` 宿主（#35）。** 从真实 npm 安装的 `0.3.0-rc.4` 核心包导出 `test/fixtures/hosts/0.3.0-rc.4.json`，纳入 `test/host-matrix.test.mjs` 与 `compatibility.json` 的 `verifiedHosts`（校验 `appendPluginRecord` 归属 `dsh-session-store` 且无 `./surface`）；引入真实 `0.3.0-rc.4` 官方 `base` 与 `ptc` 预设快照，更新 `base-snapshot.json`、`preset.json`、`verifiedUpstream` 及哈希，兼容 `dsh-tool-registry-ptc`、`dsh-tool-document`、`tool-fs` 默认 `applyPatch`、`skill-filesystem.customSkillDirs` 与 `tool-plugin-manager` 条件启用。修复 4 处真实 `0.3.0-rc.4` 运行时问题：`preset-build.mjs` 增加 `pinHostSkillDirs()` 固定宿主 `skills/` 绝对路径；`tool-service.mjs` 优先读取作用域 `visible`/`registered` 且不被无作用域结果覆盖；`card-runner.mjs` 与 `approval-jobs.mjs` 向 `ToolExecutionPipeline` 传入 `{ get }`；`mutating.mjs` 补齐 `findApps`、`listActions`、`getActionSchema` 三个只读 CUA 方法。完成 `rc.2`–`rc.4` 行为核查与隔离真实宿主冒烟，记录于 `evidence/host-compat/02-rc4-coverage.md`。

- **DSH `0.3.0-rc.4` host adaptation (#35).** Exports `test/fixtures/hosts/0.3.0-rc.4.json` from real npm packages and adds `0.3.0-rc.4` to `test/host-matrix.test.mjs` and `compatibility.json` (`appendPluginRecord` in `dsh-session-store`, no `./surface`). Updates `base-snapshot.json`, `preset.json`, `verifiedUpstream` and snapshot hashes from real `0.3.0-rc.4` `base` and `ptc` presets, covering `dsh-tool-registry-ptc`, `dsh-tool-document`, `tool-fs` default `applyPatch`, `skill-filesystem.customSkillDirs` and conditional `tool-plugin-manager`. Fixes 4 real `0.3.0-rc.4` runtime bugs: `pinHostSkillDirs()` in `preset-build.mjs`, scoped `visible`/`registered` precedence in `tool-service.mjs`, passing `{ get }` to `ToolExecutionPipeline` in `card-runner.mjs` and `approval-jobs.mjs`, and adding read-only CUA methods `findApps`, `listActions` and `getActionSchema` to `mutating.mjs`. Records `rc.2`–`rc.4` checks and isolated host smoke results in `evidence/host-compat/02-rc4-coverage.md`.

## 3.7.0 — 2026-12-18

- **Windows x64 默认使用内置 fl_bash。** 内置来自 dsh-flash-presets v0.4.2（cd0f698d）的 fl-bash 1.0.6：`lib/fl-bash.js`、`lib/fl-bash/*`、`vendor/win32-x64/flash-sh.exe` 及许可/NOTICE。Windows x64 上 `auto` 解析为 `fl-bash`，预设的隔离执行组启用 `dsh-deeper-ptc/fl-bash`；Windows ARM64 保持 PowerShell，macOS 保持 Zsh，Linux 保持 Bash，显式选择与已有会话环境不变。设置页、侧栏与预设文案显示 fl_bash；环境提示说明它没有后台模式；审批任务、卡片命令、任务卡门禁与契约快照已同步适配。

- **Bundled fl_bash is the Windows x64 default.** fl-bash 1.0.6 from dsh-flash-presets v0.4.2 (cd0f698d) is bundled: `lib/fl-bash.js`, `lib/fl-bash/*`, `vendor/win32-x64/flash-sh.exe`, and its licenses/notices. On Windows x64, `auto` resolves to `fl-bash` and the isolated execution group enables `dsh-deeper-ptc/fl-bash`; Windows ARM64 keeps PowerShell, macOS keeps Zsh, Linux keeps Bash, and explicit choices plus existing sessions are unchanged. Settings, the side panel, preset descriptions, environment guidance, approval jobs, card commands, the task gate and the recorded contract now cover fl_bash; its guidance notes that it has no background mode.

- **用户提供的插件图标。** 图标存为 `assets/icon.jpg`（512×512 JPEG q90，28,795 字节），`package.json` 增加 `./icon` 导出与 `files` 条目，来源与缩放说明记入 `THIRD_PARTY_NOTICES.md`，并新增图标格式/尺寸/大小测试。在隔离 DSH 的插件管理器中已实际渲染新图标。

- **User-supplied plugin icon.** The icon is now `assets/icon.jpg` (512×512 JPEG q90, 28,795 bytes); `package.json` exports `./icon` and lists it in `files`, `THIRD_PARTY_NOTICES.md` records its source and resize, and a test locks its format, dimensions and size. The new icon was rendered in the isolated DSH plugin manager.

- **任务卡与计划闸门的硬约束。** 阶段规则增加绝对红线、禁止绕过清单、动手前五问自检与违规后的处理；计划闸门明确“计划批准不等于任务卡确认”并覆盖 `run_code` 直接改状态；英文任务指导、pending/结束状态、首工具前提醒与 PENDING 拒绝文案同步加严。未改变许可表与闸门判定逻辑。

- **Hard task-card and plan-gate constraints in prompts.** Phase rules add the absolute red line, prohibited bypasses, the pre-call five-question check and remediation after a bypass. The plan gate states that plan approval is not task-card confirmation and covers `run_code` side effects; the English task guidance, pending/end states, first-tool reminder and PENDING refusal wording are tightened as well. Allowlists and gate decisions are unchanged.

## 3.6.0 — 2026-12-17

- **看板评审票的修复与整理（T1–T17）。** 修复虚拟 DSH 文本点击命中隐藏控件、项目提案 `unanswered` 被显示为已驳回；ledger、TUI、web 的等待/归档判定统一，卡片契约、task/plan/sleep 规则与 project/context/creative/notify 的重复 helper 收口，web client 拆成音频、命令、卡片视图/布局/问答/ledger 模块，测试 harness 与 scripts/bench 去重；补充 `verifiedHosts` 的 0.3.0-rc.1 并标注过期设计文档；TUI 版本线对齐到 3.6.0-tui。

- **Fixes and deduplication from the review tickets (T1–T17).** Virtual DSH text clicks no longer hit hidden controls and unanswered project proposals no longer read as rejected. Waiting and archived decisions are unified across the ledger, TUI and web client; card contracts, task/plan/sleep rules and duplicated project/context/creative/notify helpers move to shared modules; the web client is split into audio, command, card view/layout/questions/ledger modules, and the test harness and scripts/bench share helpers. `verifiedHosts` gains 0.3.0-rc.1 and superseded design docs are marked historical; the TUI version line is aligned at 3.6.0-tui.

- **清理未接线的 `delegatedRegistry`。** 上游 2.9.2 的子代理 SDK 隐藏 sandbox 参数 helper 此前被带入但从未接入工具运行时；删除该死实现及唯一引用它的测试。子代理 SDK 仍不隐藏 `sandbox_permissions`/`justification`，与 3.4.0 的「仍未移植」列表和 README 的 What is not merged 一致。

- **Remove the unwired `delegatedRegistry`.** The upstream 2.9.2 helper for hiding sandbox parameters from the delegated `run_code` SDK was never wired into the tool runtime; the dead implementation and its only test are removed. The delegated SDK still shows `sandbox_permissions`/`justification`, matching the 3.4.0 "Still not ported" list and the README's What is not merged.

## 3.5.0 — 2026-12-17

- **共享看板。** 每个工作区的 Deeper PTC 对话共用一块看板（`board` 工具与面板「共享看板」区块）：对话可发布自包含票据（标题、背景、要做什么、验收），同工作区的其他对话可列出、查看、领取、更新、完成，并记录发布/领取对话与时间线。票据存 `$DSH_HOME/storages/deeper-ptc-shared-board.json`，按工作区根目录隔离并带修订号冲突检查。新增 `sharedBoard` 开关，默认开启（挂在 `projectCards` 下）。提示词要求在交接或上下文不足时用票据替代交接文档，领取前先问用户；项目卡提示里只加看板指针，不改 PROJECT-CARDS.md 格式。面板区块沿用上游团队进度的视觉层级，新浏览器默认把整个面板放到右侧边栏。

- **上游 2.9.8 同步。** 桌面通知在 DSH 0.3 上改用 `dsh-app://app` 主框架的 `dshDesktop.fileActions.save` 能力判定（远程浏览器仍不跟随）；删掉通知点击时的 `openDesktop` 二次启动，按 `hostPid` 只恢复、显示并聚焦所属窗口一次。多题通知补回 WPF 翻页动画并让动画失败只降级，`Turn` 的渲染失败不再结束弹窗进程。卡片草稿按权威账本清理全部已结算版本，成功提交后保持锁定直到投影确认，只有被拒绝才解锁；聊天区与等待栏行为一致。

- **Upstream 2.9.8 is synced in.** Desktop notices accept the DSH 0.3 `dsh-app://app` main document through its `dshDesktop.fileActions.save` product API (remote browsers still do not follow); opening a notice no longer launches a second desktop app and restores, shows and focuses only the host window once via `hostPid`. Multi-question notices restore the WPF page animation with a degrading failure path, and a render failure inside `Turn` no longer ends the popup process. Card drafts clear every settled revision from the authoritative ledger, stay locked after a successful submit until the projection confirms it, and unlock only on a rejected command; the chat area and waiting dock agree.

- **Shared board.** Every Deeper PTC conversation in a workspace shares one board through the `board` tool and the panel's Shared board section. A conversation can post a self-contained ticket (title, background, what to do, acceptance); other conversations in the same workspace can list, inspect, claim, update and complete it, with authors, assignees and a timeline recorded. Tickets live in `$DSH_HOME/storages/deeper-ptc-shared-board.json`, isolated by workspace root and checked against ticket revisions. A new `sharedBoard` switch is on by default under `projectCards`. The prompt tells the model to use tickets instead of handoff documents and to ask the user before claiming, while project cards carry only a pointer and PROJECT-CARDS.md keeps its format. The panel section follows upstream's team-progress visual layering, and a fresh browser opens the whole panel in the right sidebar by default.

## 3.4.0 — 2026-12-16

- **上游 2.9.2、2.9.6、2.9.7 同步。** cherry-pick 了三个 release：2.9.2（子代理沙箱处理、宿主关闭风险改为任务修改、输入框特效跟随布局、`ui_card` 按钮只认 `actions`）、2.9.6（未发送的卡片草稿跨会话按版本保留，聊天区与等待栏共用）、2.9.7（任务卡修改意见作为独立消息保留并校验来源，整条短修订意见也可引用）。2.9.5 的 Deep Group 负责人/评级/团队功能与 2.8.9 的 Deep Group Codex 追加未并入；3.1.0 已移除 Deep Group。
- **2.9.0 / 2.9.1 缺口补齐。** 卡片选项/回复按钮的 `effect:"pause"`（选「等我」先记 hold）、`change_host` 与 worktree 工具归入会改状态调用、`cua` 只把读方法当只读、`task` 的 assign/sleep/complete(verdicts) 当作推进、progress/complete 必须有证据、任务换版结束深度睡眠并需重新确认、确认/调整/睡眠回执事件与确认新鲜度、至少保留一项验收、Windows 花括号路径镜像修正。其余已由 3.2.x 覆盖的 2.9.0/2.9.1 能力保持本仓实现。
- **仍未移植。** `isSide` 只读边聊保护、子代理 SDK 隐藏 sandbox 参数（`delegatedRegistry`）、面板/TUI 的暂停恢复与「取消任务」按钮、在 fold 中同步作废等待卡（继续用 `session/event` 的 unanswered settle）；输入框粒子特效按本仓 3.2.0 的决定保持移除。详见 README 的 What is not merged。

- **Upstream 2.9.2, 2.9.6 and 2.9.7 are synced in.** The three upstream releases were cherry-picked: 2.9.2 (delegated sandbox handling, a host-shutdown risk turns the task into a revision request, composer effects follow layout changes, `ui_card` buttons are declared only through `actions`), 2.9.6 (unsent card drafts survive conversation switches per version and are shared by chat and the waiting dock) and 2.9.7 (task revision notes survive as their own message with a validated source; a one-character revision is accepted when it is the whole message). 2.9.5 (Deep Group leadership, ratings and team capacity) and 2.8.9 (Deep Group Codex steering) are not merged: 3.1.0 removed Deep Group.
- **Gaps from 2.9.0 and 2.9.1 are filled.** `effect:"pause"` on card choices and reply buttons (a hold is recorded first), `change_host` and the worktree tools count as mutating, `cua` reads stay read-only, task assign/sleep/complete(verdicts) advance work, progress and complete require evidence, a new task version ends deep sleep for fresh confirmation, receipt events and confirmation freshness on confirm/adjust/sleep, an adjustment must keep an acceptance check, and Windows brace paths are mirrored correctly. The 2.9.0/2.9.1 features already rebuilt here (hold, receipts, explorer, native panel, skill tiers, capability-based host support) keep the local implementation.
- **Still not ported.** `isSide` read-only side chats, hiding sandbox parameters from the delegated `run_code` SDK (`delegatedRegistry`), panel/TUI pause-resume and cancel-task buttons, and synchronous waiting-card invalidation inside the fold (this branch keeps the `session/event` unanswered settle). The composer particle sparks stay removed, as decided in 3.2.0. See What is not merged in the README.

## 3.3.0 — 2026-12-15

- **任务卡门禁。** 未确认任务卡时只放行显式许可表里的只读工具、卡片提问与 `task` 的提卡/读卡动作；`pwsh`、写文件、委派、未知工具及未按 action 分类的混合工具默认拒绝，并写明下一步。新增只对 Deeper PTC 主会话生效的阶段规则与首次请求状态，让第一轮就看到尚未入卡的消息；`bench/fresh-session-eval.mjs` 行为验收 4/4。
- **确认一次就够。** 用户确认任务卡后在聊天里继续发消息，不再把卡变回“待重新确认”，确认闸门继续放行；真正改范围仍走 `task action=adjust`。同步更新了任务指引、融合人格、深睡提示、TUI 与恢复文案。
- **技能发现兜底。** `deep_ptc_tools` 的 `skills` 动作在宿主模块或官方 loader 不可用时仍从本地 skill 根目录枚举技能；`.dsh` 中不可模型调用的同名技能会让位于 `.agents` 候选，目录、加载与设置使用同一份有效列表。

- **Task-gate allowlist.** Before a task card is confirmed, only the explicit allowlist of read-only tools, card questions and the task tool’s filing/reading actions may run. `pwsh`, file writes, delegation, unknown tools and mixed tools without per-action classification are refused with the next step. Phase rules are shown only in main Deeper PTC sessions, and the first request now sees the claimed user message; the fresh-session behaviour evaluation passes 4/4.
- **Confirm once.** A user message after a confirmed task card no longer turns it back into a “needs reconfirmation” state: the gate stays open and the same card continues. Real scope changes still go through `task action=adjust`. Task guidance, the fusion persona, deep-sleep hints, TUI and resume messages were updated to match.
- **Skill discovery fallbacks.** The `skills` action of `deep_ptc_tools` can enumerate skills from the local skill roots when the host module or official loader is unavailable. A model-uninvocable `.dsh` skill now yields to its `.agents` namesake, and the catalog, loader and settings all read the same effective list.

## 3.2.2 — 2026-12-13

- **关闭理由看得见。** 任务结束导致的卡片关闭现在会写明原因（「已关闭 · 任务已结束 · dropped」），模型侧的卡片摘要也不再把这些卡整个丢掉；其它原因的关闭保持原样。
- **调整卡不再残留状态。** 从调整卡上直接放弃任务时，那张决定卡自己落成「已回答」，不再留下多余的关闭标记；其它等待中的任务卡仍会被正常关闭。

- **The dismissal reason is visible.** A card closed because its task ended now says so ("Closed · Task ended · dropped"), and the model's card digest keeps those cards instead of dropping them; other close reasons are unchanged.
- **No stray state on the deciding card.** Dropping a task from an adjustment card lets that card record its own answer, without a leftover dismissal marker; other waiting task cards still close.

## 3.2.1 — 2026-12-13

- **放弃任务时清卡。** 任务被放弃或完成时，仍在等待的任务类卡片（提问要求、确认、调整、深睡确认）一并关闭并写明「任务已结束」，不必等你再随便说一句话才消失；普通提问卡与带按钮的展示卡不受影响。
- **打断提示。** 你在聊天里直接打断一张等待中的卡片后，下一步会明确告诉模型：哪些版本已作废、你原话是什么、要在新版本的新卡上重问——聊天是上下文，不是确认。
- **同批排序。** 后台任务完成通知与你的消息同一批到达时，你的消息排在前面处理；同一来源内部的顺序不变。

- **Dismissal on a dropped task.** When a task is dropped or completed, waiting task cards (ask, confirm, adjust, sleep confirmation) close with a "task ended" reason instead of hanging until your next message; ordinary question cards and displays with buttons are untouched.
- **Interruption hint.** After you interrupt a waiting card by writing in the chat, the next step tells the model which revisions are void, quotes what you said, and requires re-asking on a fresh revision — chat is context, never a confirmation.
- **Batch order.** When a background job completion and your message arrive in the same batch, your message is handled first; relative order inside one source is unchanged.

## 3.2.0 — 2026-12-13

- **任务执行控制。** 新增持续性暂停 `hold`：用户要求等待后只能由用户解除，重启、卡片回答、重新确认都不会自动放行。hold 期间拒绝改文件、跑命令、委派、开深睡与结卡，读与提问照常。`task` 增加 `pause` / `resume`，并注册 `deep-ptc-task-control` 命令。修复还没立卡就能绕过确认执行命令的洞。
- **卡片生命周期。** 用户决定留下收据（编号、版本、来源、结果），作为独立内容块进入下一次请求；旧版本与旧通知面不能重复提交；空闲时的取消只追加一条会话消息，不另起一轮；hold 期间由外部触发的一轮（任务完成、自动续跑）会排队等用户。
- **深睡恢复。** 重启只重试未完成的回合，不重置预算、不放行已暂停、已停止、旧版本或超预算的回合。
- **技能分层。** 技能可以跟随功能启停，也可以独立管理；新增 clean-code、code-video-3d、question-cards、sleep、task-cards 五个内置技能。
- **展示层。** 新增 `explorer` 展示块（标签或滑块切换，2–6 个视图，视图内表格可筛选排序）；连续展示卡在宽屏两两配对、窄屏堆叠；接入宿主原生会话面板，有原生分栏时不再画侧边车。

- **Execution control.** A lasting hold: once the user asks to wait, only they lift it — a restart, a card answer or a re-confirmation never does. While it lasts, file writes, commands, delegation, deep sleep and closing verdicts are refused; reading and asking stay open. `task` gains `pause` / `resume` and the `deep-ptc-task-control` command. Also fixes acting before the first confirmation.
- **Card lifecycle.** A user's decision leaves a receipt (id, revision, surface, result) as its own content block for the next request; an old revision or an old notification cannot submit twice; a cancellation while idle appends one message and starts no round; a round opened from outside waits while a hold lasts.
- **Deep sleep recovery.** A restart retries an unfinished turn only: it never resets the budget or approves a held, stopped, older-version or over-budget run.
- **Skill tiers.** Skills follow their feature or stand alone; five new bundled skills: clean-code, code-video-3d, question-cards, sleep and task-cards.
- **Display.** A new `explorer` block (tabs or slider, 2–6 views, filterable and sortable tables inside); consecutive display cards pair on wide screens and stack when narrow; the host's native session panel is used when present, so no side car is drawn beside it.

## 3.1.0 — 2026-12-13

- **移除 Deep Group。** Codex / Claude Code / Antigravity 的多 CLI 协作、MCP 桥接、CLI 探测与成员页签全部删除；`deepGroup` 与 `groupCliPaths` 两个配置项一并移除，设置页里的 Deep Group 分区与相关文案不再出现。旧 profile 里残留的这两个键会被忽略。
- **宿主兼容矩阵扩到 0.3.0-rc.1。** 第五份快照加进 `test/fixtures/hosts/`，矩阵测试改为显式对照表：新增宿主要么写明事实，要么测试红。附带的发现是 0.3.0-alpha.1 与 rc.1 在兼容面的导出完全一致，差异在行为层。
- **测试环境不再写用户日志。** `test/layer.test.mjs` 把 `DSH_HOME` 指向临时目录，层失败诊断只落进垃圾桶，不再污染 `~/.dsh/logs/deeper-ptc-layers.log`。

- **Deep Group is removed.** The Codex / Claude Code / Antigravity multi-CLI collaboration, the MCP bridge, CLI detection and the member tabs are gone; the `deepGroup` and `groupCliPaths` settings went with them, and the settings page no longer shows a Deep Group section. Both keys are ignored if an older profile still carries them.
- **The host matrix now covers 0.3.0-rc.1.** A fifth fixture joins `test/fixtures/hosts/`, and the matrix test uses an explicit table: a new host has to be listed, or the test fails. The finding worth keeping: 0.3.0-alpha.1 and 0.3.0-rc.1 have identical export surfaces on the packages the plugin reads; what differs is behaviour.
- **Tests no longer write into your diagnosis log.** `test/layer.test.mjs` points `DSH_HOME` at a temporary directory, so a deliberately failing layer stops polluting `~/.dsh/logs/deeper-ptc-layers.log`.


## 2.8.8 — 2026-12-12


- **Deep Group 独立对话**。成员页签使用完整对话区，自动跟随主会话工作区。输入框左下角可选权限，右下角可选模型和推理强度。选项来自本机 CLI，支持时默认自动审查。
- **停止与恢复**。修复 CLI 启动期间停止无效、旧请求覆盖新状态、清空对话后同步缺失，以及自动续轮在后续回合出错后仍触发的问题。
- **协作与卡片**。同一张卡片从多端同时作答只提交一次。修复成员给主对话的通知正文丢失，并区分记录、排队和实际投递。
- **兼容性与存储**。同步 DSH 0.2.2-rc.5 回退预设，保留 rc.1 兼容测试。改进 Windows 文件锁重试、技能偏好保护和虚拟 DSH 启动错误提示。
 - **兼容 DSH alpha 宿主**。alpha 线把 `appendPluginRecord` 从 `@deepseek-ai/dsh-session` 移到 `@deepseek-ai/dsh-session-store`，并移除 `dsh-session/surface` 子路径。账本与虚拟 DSH 改为按能力回落（`lib/core/host-records.mjs`），在 `0.2.2-rc.1`、`0.2.2-rc.5`、`0.2.3-alpha.4`、`0.3.0-alpha.1` 四档上 `ui_card`/`ask_user` 端到端通过；矩阵见 `evidence/host-compat/00-alpha-support.md`。
- 同步发布 **2.8.8-tui**，共用新版内核。两个包的 Node.js 版本要求统一为 24 或以上。

- Deep Group member tabs use the full conversation area and follow the main workspace. Choose permissions on the left and a model and reasoning effort on the right. The menus use the installed CLI’s options and default to automatic review when available.
- Stop now cancels CLI startup. Late responses no longer roll back the conversation, and a failed turn cancels pending automatic continuation.
- Concurrent answers to the same card deliver one decision. Group notices retain their text and distinguish queued messages from delivery.
- Updated the fallback preset for DSH 0.2.2-rc.5 and retained rc.1 compatibility tests. Improved file-lock handling on Windows, skill preference recovery, and virtual DSH startup errors.
 - **DSH alpha hosts work again.** The alpha line moved `appendPluginRecord` from `@deepseek-ai/dsh-session` to `@deepseek-ai/dsh-session-store` and removed the `dsh-session/surface` subpath. The card ledger and the virtual DSH resolve the writer by capability (`lib/core/host-records.mjs`); `ui_card` and `ask_user` pass end to end on 0.2.2-rc.1, 0.2.2-rc.5, 0.2.3-alpha.4 and 0.3.0-alpha.1 - see `evidence/host-compat/00-alpha-support.md`.
- The companion **2.8.8-tui** package uses the same core. Both packages require Node.js 24 or later.

## 2.8.7 — 2026-12-11

Deep Group 稳定性版本：Codex 出沙箱的请求改成卡片由你批准，放开所有 MCP 工具，修好"卡在运行中"、并发发送和后台探测，并加上发布前的真实宿主冒烟测试。

- **Codex 出沙箱的请求改为卡片批准**：Codex 在 workspace-write 沙箱里运行，在工作区外执行命令、改文件或申请额外权限（网络、写目录）时会发批准请求（`item/commandExecution/requestApproval`、`item/fileChange/requestApproval`、`item/permissions/requestApproval`，以及旧版 `execCommandApproval` / `applyPatchApproval`）。现在每个请求变成一张"权限请求"卡片（`cli_approval`），显示命令、目录、原因和要写的路径；可选"仅批准本次""本会话允许同类请求"（对应 Codex 的 acceptForSession）或"拒绝"。Codex 在你决定前一直等待。停止、休眠、清空线程时等待中的请求按"取消"答复；DSH 重启后旧卡片无人等待，点击时标为"已失效"。这类卡片只给你看，不进 DSH 的上下文。此前旧代码按请求里的 `availableDecisions` 作答，而 Codex 0.177 的请求不带这个字段，于是这类请求全部被直接拒绝。
- **放开所有 MCP 服务的工具调用**：Codex 每次调用 MCP 工具前的确认（`mcp_tool_call`）不再只批准 `deep_group`，所有服务都批准；其他需要填表的询问仍拒绝。
- **重启后卡在"运行中"**：DSH 在 CLI 回合中途重启后，成员状态停在"运行中"，停止按钮无效、发送报"已在运行"。现在以内存里的回合锁为准：没有回合在跑时界面显示空闲，停止和唤醒会把残留状态改为空闲并注明"上一轮因 DSH 重启而中断"，发送直接可用。
- **并发发送**：两条消息几乎同时发给同一个 CLI 时，第二条会覆盖第一条的回合。现在在第一个 await 之前加锁，第二条直接被拒绝。
- **发送错误回到界面**：发送路由原先总是返回 202，忙碌、空消息等错误只写日志。现在这类错误在路由里先检查，返回 409 和原因，界面显示错误并把草稿放回输入框。
- **CLI 探测移到 worker 线程**：探测要同步运行几个子进程（约 0.9 秒），每分钟缓存过期时会卡住宿主一次。现在探测在 worker 线程里运行，CLI 列表路由等待结果，其他地方先用缓存并在后台刷新；探测结果变化时推送新状态。
- **发布前冒烟测试**（新增 `scripts/smoke-deep-group.mjs`，`npm run smoke:group <虚拟 DSH 地址> [--approval]`）：对真实宿主检查 CLI 列表路由、唤醒、一轮经 MCP 调用 `deep_group_read_state`；加 `--approval` 时让 Codex 往工作区外写文件，批准卡片后确认文件写成。单元测试直接调用各层，看不到宿主怎样处理插件；2.8.5 的问题就是单元测试全过、宿主却卸载了 Deep Group 层。之后凡是改到 Deep Group 的发布都先跑这一步。
- **TUI 同步发 2.8.7-tui**：依赖主包 2.8.7 内核；TUI 不显示 Deep Group 卡片，界面不变。
- **验证**：主包 534 项测试全部通过（新增 7 项）；虚拟 DSH 中冒烟测试（含批准写文件）通过；在网页界面上看到权限请求卡片并点击拒绝，Codex 收到拒绝、文件未写出；两次并发发送，第二次返回 409；Codex 回合进行中重启 DSH，重启后界面显示空闲，直接发送成功并接上原线程。

Deep Group reliability release: Codex's out-of-sandbox requests become cards you approve, every MCP server's tools are allowed, the stuck "running" state, concurrent sends and blocking detection are fixed, and a real-host smoke test is added for releases.

- **Codex's out-of-sandbox requests become approval cards**: Codex runs in the workspace-write sandbox and asks before running a command, changing files or taking extra permissions (network, writable folders) outside the workspace (`item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/permissions/requestApproval`, and the legacy `execCommandApproval` / `applyPatchApproval`). Each request now becomes a "Permission request" card (`cli_approval`) showing the command, folder, reason and paths to write, with Approve once, Allow similar requests this session (Codex's acceptForSession) or Reject; Codex waits until you decide. Stop, sleep and clearing the thread answer waiting requests as cancelled; after a DSH restart nothing waits for an old card, and deciding it marks it expired. These cards are for you only and stay out of DSH's context. Before, the old code answered from the request's `availableDecisions`, which Codex 0.177 does not send, so every such request was declined outright.
- **Every MCP server's tool calls are allowed**: the confirmation Codex asks before each MCP tool call (`mcp_tool_call`) is approved for all servers, not only `deep_group`. Other form questions are still declined.
- **Stuck "running" after a restart**: when DSH restarted during a CLI turn, the member stayed "running", Stop did nothing and sending failed with "already running". The in-memory turn lock now decides: with no turn in flight the view shows idle, Stop and wake settle the leftover state to idle with "The previous turn ended when DSH restarted.", and sending just works.
- **Concurrent sends**: two messages sent to one CLI at almost the same time let the second overwrite the first's turn. The lock is now taken before the first await, and the second send is refused.
- **Send errors reach the view**: the send route always answered 202, and errors such as busy or empty text only reached the log. They are now checked in the route and answered with 409 and the reason; the view shows it and puts the draft back.
- **CLI detection runs in a worker thread**: detection runs a few child processes synchronously (about 0.9 s) and blocked the host once a minute when the cache expired. It now runs in a worker; the CLI list route waits for it, everything else uses the cache and refreshes in the background, and a changed result pushes a new state.
- **Release smoke test** (new `scripts/smoke-deep-group.mjs`, `npm run smoke:group <virtual DSH URL> [--approval]`): against a real host it checks the CLI list route, wake, and one turn calling `deep_group_read_state` over MCP; with `--approval` Codex writes a file outside its workspace, the card is approved, and the file is checked. Unit tests call the layers directly and cannot see what the host does with the plugin; 2.8.5 passed every unit test while the host unloaded the Deep Group layer. Every release touching Deep Group runs it first.
- **TUI**: ships **2.8.7-tui** alongside the 2.8.7 kernel; the TUI shows no Deep Group cards, so nothing changes there.
- **Verification**: 534 main tests passed (7 new); the smoke test (with the approved write) passed in a virtual DSH; in the web view the permission card was shown and rejected, Codex got the decline and the file was not written; of two concurrent sends the second got 409; DSH was restarted during a Codex turn, the view showed idle afterwards, and a send went straight through on the same thread.

## 2.8.6 — 2026-12-11

修复 Deep Group 在真实 DSH 里探测不到任何本地 CLI（包括本机 Codex），并让 Codex 在 Deep Group 里真正可用。

- **Deep Group 核心层装好后立即被卸载（根因）**：核心层的 `apply` 直接返回了 `install()` 的 api 对象；宿主把非空、非函数的返回值判为无效 effect，把整层标为失败并卸载，卸载时清空了 manager。于是 `/deeper-ptc/group/clis` 永远返回空列表，界面上三个 CLI 都显示"未检测到"，与 CLI 装在哪里无关。改为 `apply` 不返回值；同时 `startLayer` 统一只把清理函数交给宿主，其他返回值一律丢弃，其他层不会再踩同一个坑。
- **Codex 的 Deep Group 工具调用全部被拒**：Codex 每次调用 MCP 工具前都会发批准请求（`mcpServer/elicitation/request`，`mcp_tool_call`），runner 一律回"拒绝"，所以 Codex 读不到群状态、发不出卡片。现在只批准 Deep Group 自己的 `deep_group` 服务，其他 MCP 服务仍按原样拒绝；委派任务仍走 Deeper PTC 的授权卡。
- **桌面版里 Codex 连不上 Deep Group 桥**：桌面版宿主是以 `ELECTRON_RUN_AS_NODE` 运行的 DeepSeek Harness.exe，而 Codex 只给 MCP 子进程传少量环境变量，MCP 服务因此起不来。现在在 Electron 宿主上显式传 `ELECTRON_RUN_AS_NODE=1`（Claude 的 MCP 配置同样带上）。
- **Codex 回合报错 `store.append(...).catch is not a function`**：宿主的记录函数不返回 Promise，Codex 回报线程 id 时链式调用 `.catch` 让每轮都进入错误状态。改为先包成 Promise。
- **Codex 工具列表**：不再把用户消息、推理条目显示为"工具"，MCP 调用显示工具名。
- **TUI 同步发 2.8.6-tui**：依赖主包 2.8.6 内核。
- **验证**：主包 527 项测试全部通过（新增 6 项，均先在 2.8.5 代码上确认会失败）；虚拟 DSH（隔离的 rc.5 Web 实例，真实宿主加载插件）里 Codex（MSIX 桌面版 codex.exe）被探测到、唤醒、对话两轮（同一线程、记得上一轮）、经 MCP 调用 `deep_group_read_state` 与 `deep_group_send_card` 成功；另以 DeepSeek Harness.exe 作 Node 运行同一流程，确认桌面环境下 MCP 桥可用。Claude 与 Antigravity 本次未实测。

Fixes Deep Group detecting no local CLI at all in a real DSH (including the local Codex), and makes Codex actually usable in Deep Group.

- **The Deep Group core layer was unloaded right after it installed (root cause)**: its `apply` returned `install()`'s api object; the host treats any result other than nothing or a function as an invalid effect, marks the layer failed and unloads it, which cleared the manager. `/deeper-ptc/group/clis` therefore always answered an empty list and every CLI showed "not detected", wherever it was installed. `apply` now returns nothing, and `startLayer` hands the host only a dispose function and drops any other result, so no other layer can hit the same trap.
- **Every Codex Deep Group tool call was rejected**: Codex asks for approval before each MCP tool call (`mcpServer/elicitation/request`, `mcp_tool_call`) and the runner declined all of them, so Codex could neither read the group state nor send cards. Only Deep Group's own `deep_group` server is approved now; other MCP servers are still declined, and delegation still goes through Deeper PTC's authorization card.
- **Codex could not reach the Deep Group bridge on the desktop app**: the desktop host is DeepSeek Harness.exe running with `ELECTRON_RUN_AS_NODE`, and Codex passes only a few environment variables to MCP servers, so the server never started. On an Electron host `ELECTRON_RUN_AS_NODE=1` is now passed explicitly (also in the Claude MCP config).
- **Codex turns failed with `store.append(...).catch is not a function`**: the host's record writer returns no promise, and chaining `.catch` when Codex reported its thread id put every turn into the error state. The call is wrapped in a promise first.
- **Codex tool list**: user-message and reasoning items no longer show as tools; MCP calls show the tool name.
- **TUI**: ships **2.8.6-tui** alongside the 2.8.6 kernel.
- **Verification**: 527 main tests passed (6 new, each first confirmed to fail on the 2.8.5 code); in a virtual DSH (isolated rc.5 web instance, the real host loading the plugin) Codex (the MSIX desktop codex.exe) was detected, woken, held two turns on one thread (remembering the first), and called `deep_group_read_state` and `deep_group_send_card` over MCP; the same flow under DeepSeek Harness.exe running as Node confirmed the MCP bridge works in the desktop environment. Claude and Antigravity were not real-run this time.

## 2.8.5 — 2026-12-11

Deep Group 探测与稳定性改造：跨平台（Windows / macOS / Linux）可靠发现本地 Codex / Claude Code / Antigravity CLI，支持任意自定义安装路径，并保证 Deep Group 失败时绝不拖垮 Deeper PTC 其他功能。

- **跨平台 CLI 探测重写**（新增 `lib/group/platform-probe.mjs`）：
  - Codex 桌面版 MSIX 包探测：通过 `Get-AppxPackage` 实时解析包内 `app\resources\codex.exe`（不在 PATH、无执行别名也能命中；包路径含版本号，升级后不失效）。
  - Windows 注册表 PATH（用户 + 机器）回退、macOS `path_helper` + 登录 shell PATH + Homebrew prefix 回退，解决"GUI 宿主 PATH 是启动快照、装了 CLI 却探测不到"。
  - 补 Antigravity 官方默认目录 `%LOCALAPPDATA%\agy\bin`、npm 自定义全局 prefix；候选路径按目标平台分隔符构造。
  - 所有探测可注入、带超时、**绝不抛错**。
- **自定义安装路径可用性保证**：接通持久化配置 `groupCliPaths`（设置 → Deeper PTC → 基本新增三个路径输入框），优先级高于自动探测；保留 `DEEP_GROUP_<ID>_PATH` 环境变量更高优先；成员列表显示探测来源便于排查。
- **故障隔离**：Deep Group 的 GET 路由全部容错并容忍 manager 缺失，探测失败降级为"未检测到"而非抛进宿主 webServer；`listClis` 加安全网 + 60s TTL + 配置变更失效。Deep Group 整体失败时，卡片、任务、项目、深睡、通知等其他功能照常。
- **运行时 PATH 增强**：spawn CLI 时注入增强 PATH，macOS GUI 启动下 CLI 自身子进程（node / git 等）也能解析。
- **Antigravity runner 兼容 agy 1.5+**：`--print=<prompt>` 附着避免吞 flag；无头 `--mode auto` 自动批准工具；改用无副作用的 bridge-CLI 回退（agy 无 `--mcp-config`）；重写 stream-json 解析（`init` / `step_update.text_delta` / `result.response`）正确提取会话 id 与回复。
- **TUI 同步发 2.8.5-tui**：依赖主包 2.8.5 内核。
- **验证**：Windows（Node 24）主包 521 项测试全部通过（新增 11 项跨平台探测 / 故障隔离 / agy 解析测试），`npm run check`（含 2.8.5 热更新导出记录与契约快照）与 `npm run check:tui` 通过；虚拟 DSH harness 驱动真实二进制实测 Codex（MSIX 桌面版）与 Antigravity（注册表 PATH 命中 D 盘自定义安装）端到端各跑一轮成功。Claude 与 macOS 以注入式单测覆盖（未实跑）。

Deep Group detection and reliability overhaul: cross-platform (Windows / macOS / Linux) discovery of local Codex / Claude Code / Antigravity CLIs, support for arbitrary custom install paths, and a guarantee that a Deep Group failure never takes other Deeper PTC features down with it.

- **Cross-platform CLI detection rewrite** (new `lib/group/platform-probe.mjs`): Codex desktop MSIX package discovery via `Get-AppxPackage` (resolves the bundled `app\resources\codex.exe` even when not on PATH and without an execution alias; version-bearing path resolved live so updates do not break it); Windows registry PATH (user + machine) and macOS `path_helper` + login-shell PATH + Homebrew prefix fallbacks for the "GUI host PATH is a launch-time snapshot" problem; the official Antigravity default dir `%LOCALAPPDATA%\agy\bin` and custom npm global prefix; candidate paths built with the target platform's separator. Every probe is injectable, timeout-bounded, and exception-free.
- **Custom install path guarantee**: wired the persisted `groupCliPaths` config (three path inputs under Settings → Deeper PTC → Basic), higher priority than auto-detection; the `DEEP_GROUP_<ID>_PATH` env var still wins; the member list shows the detection source for diagnosis.
- **Fault isolation**: all Deep Group GET routes are guarded and tolerate a missing manager; a failed probe degrades to "not detected" instead of throwing into the host webServer; `listClis` gains a safety net, a 60s TTL, and config-change invalidation. If Deep Group fails entirely, cards, tasks, projects, deep sleep, and notices keep working.
- **Runtime PATH augmentation**: spawned CLIs receive an augmented PATH so their own subprocess calls (node / git / ...) resolve under a GUI-launched macOS host.
- **Antigravity runner compatible with agy 1.5+**: `--print=<prompt>` attached so it cannot swallow a following flag; headless `--mode auto` auto-approves tools; side-effect-free bridge-CLI fallback (agy has no `--mcp-config`); rewritten stream-json parsing (`init` / `step_update.text_delta` / `result.response`) extracts the conversation id and reply correctly.
- **TUI**: ships **2.8.5-tui** alongside the 2.8.5 kernel.
- **Verification**: 521 unit tests passed on Windows (Node 24; 11 new cross-platform / isolation / agy-parser tests), `npm run check` (with the 2.8.5 live-update export record and contract snapshots) and `npm run check:tui` passed; a virtual-DSH harness drove the real binaries end-to-end for Codex (MSIX desktop) and Antigravity (registry PATH hitting a custom D-drive install), one turn each. Claude and macOS are covered by injected unit tests (not real-run).

## 2.8.4 — 2026-12-10

新增 **Deep Group** 多 CLI 平等协作模块：用户可直接在 DSH 顶栏唤醒本地 Codex / Claude Code / Antigravity 并在独立页签对话，各智能体以平等成员身份共享 Deeper PTC 状态与卡片能力，通过卡片跨智能体沟通，并在用户授权下互相派发任务。

- **顶栏「Deep Group」入口与动态对话页签**：
  - 在「设置 → Deeper PTC → 基本 → 模式」加入 `Deep Group` 开关（功能树独立项）。
  - 开启后在对话顶栏（与官方智能体团队按钮同区）显示「Deep Group」按钮及待授权红点；点击展开悬浮面板，自动检测本地安装的 Codex、Claude Code、Antigravity CLI。
  - 唤醒对应 CLI 后，在「对话 / 轨迹 / 统计 / 特点卡片」旁动态出现「Codex 对话」「Claude 对话」「Antigravity 对话」页签，用户可直接输入并与本地 CLI 原生持久会话实时流式交互。
- **原生持久会话与本地 MCP 自动挂载**：
  - Codex 采用常驻 `app-server --stdio` 复用 `threadId`，自动注入 MCP 配置覆盖；Claude Code 采用 `--output-format stream-json --mcp-config` 与 `--resume <session_id>`；Antigravity（`agy`）自动注入 MCP 与环境变量并区分桌面端 GUI 可执行文件。
  - 内置认证回环 HTTP 桥接与零依赖 stdio MCP Server（提供 `deep_group_read_state`、`deep_group_post_card`、`deep_group_send_card`、`deep_group_delegate_task`、`deep_group_reply_card`、`deep_group_list_cards` 六个原生工具及 `bridge-cli.mjs` 兜底脚本），按游标增量同步 Deeper PTC 任务卡、项目卡与深睡状态。
- **卡片式跨智能体沟通与用户授权任务委派**：
  - DSH 通过 `deep_group` 工具与追加式上下文模块 `deeper-ptc:group-state` 作为平等成员参与协作，不再默认接管团队领导权。
  - 智能体之间使用结构化卡片沟通（提醒卡片、Bug 报告卡片、交接卡片、提问卡片及通用 Deeper PTC `ui_card`）：高优卡片（如 Bug 报告）自动唤醒空闲接收方并镜像到主对话，提醒卡按需注入下一轮。
  - 任意智能体互相派发任务默认弹出授权卡片，提供「仅批准本次」「本会话允许 X → Y 自动派发（可随时撤销）」「拒绝」三个操作。
- **TUI 同步发 2.8.4-tui**：依赖主包 2.8.4 内核。
- **验证**：Windows（Node 24）主包 510 项测试全部通过（新增 9 项 Deep Group 测试），`npm run check`（含 2.8.4 热更新导出记录与契约快照）与 `npm run check:tui` 通过。

Adds the **Deep Group** peer multi-CLI collaboration module so users can wake local Codex, Claude Code, and Antigravity CLIs directly from the DSH conversation header, chat with each in its own tab without forcing DSH to act as team leader, share Deeper PTC state and cards via an auto-mounted local MCP server, communicate via structured cards, and delegate tasks across agents under user authorization.

- **Header Deep Group button & dynamic CLI tabs**: adds a `deepGroup` feature-tree switch, a header trigger (`conversation.session.header.actions`) with local CLI detection and pending-authorization badges, and dynamic `conversation.view` tabs (`Codex Chat`, `Claude Chat`, `Antigravity Chat`) next to Chat / Trace / Stats.
- **Persistent native CLI sessions & auto-mounted MCP bridge**: persistent `codex app-server --stdio` multi-turn threads, `claude --output-format stream-json --mcp-config` with `--resume`, and `agy` streaming with GUI-only detection; zero-dependency stdio MCP server + authenticated loopback HTTP bridge + CLI fallback exposing 6 tools and incremental Deeper PTC state sync (task card, `PROJECT-CARDS.md`, deep sleep, inbox cards).
- **Card-based inter-agent communication & user-authorized delegation**: peer `deep_group` tool and append-only `deeper-ptc:group-state` context for DSH; structured reminder, bug-report (high priority, auto-wakes idle peer), handoff, question, and `ui_card` support; cross-agent task delegation requires user approval with "Approve once", "Allow X → Y in this session" (revocable), and "Reject".
- **TUI**: ships **2.8.4-tui** alongside the 2.8.4 kernel.
- **Verification**: 510 unit tests passed on Windows (Node 24, 9 new Deep Group tests), `npm run check` and `npm run check:tui` passed.

## 2.8.3 — 2026-12-09

针对 2.8.2 核心重写的代码审查修复版：补齐跨层边界与生命周期缺陷，不改变 2.8.2 的核心设计。

- **修复多会话下子代理问答句柄被误清空**：`parentRuntime.ctx` 从按预设租约挂载的 `question-tool` 行迁回 profile 级的 `interaction` 层，关闭单个会话或切换预设租约不再把其他活跃会话的 `ask_user`（问主代理）与 `answer_subagent` 置空。
- **子代理问主代理不再触发桌面弹窗、提示音和 DSH Go 提问**：`cardDecisions` 过滤掉 `to: 'parent'` 的内部问题卡，避免后台子代理向主代理提问时打扰用户。
- **修复功能树两处生效缺口**：
  - `settingsOf` 纳入 `creativeMode`（与 `surface`）状态，开关深度创造模式时会立即触发预设刷新。
  - 在功能树中关闭 `deepSleep`（或其上层开关）后，已开启深睡的会话立刻停止拦截提问工具、不再注入深睡规则与状态部件，任务续跑也不再以深睡模式运行。
- **修复 `intervention` 队列写入重入与丢卡风险**：`session/event` 内的 `flush` 与 `passOn` 统一改为 `queueMicrotask` 异步写入，且仅在写入成功后出队，避免触发宿主 append guard 重入异常并丢弃待投递的内部卡。
- **修复任务调整卡两处边界与回归**：
  - 删除或改写带原话引用的条目时，同步把旧原话标为 `skipped`，不再在 `unfiled` 中重现（补回 2.7.6 规则）。
  - 调整结果若删光全部目标（或全部条目），拒绝应用并保持卡片打开；同时校验版本号确实推进，不再出现静默假成功。
- **其他细节收口**：
  - 带文字关闭卡片（如 DSH Go 自填关闭）通过单次 `dismiss` 命令携带 `said` 发出一条决策消息，不再连发「按用户的话执行」与「未作答直接关闭」两条矛盾消息。
  - `waitingTaskCard` 复用统一账本 `waitingCards`，并覆盖等待中的深睡确认卡（`sleep-confirm`）。
  - 深睡运行中若通过调整卡升级任务版本，同步推进 `sleep.task` 版本号并重置 `from`，避免轮次上限与提示版本号脱节。
  - 同步更新 `package.json` 描述并清理失效的 `!lib/skills/**` 排除项。
- **TUI 同步发 2.8.3-tui**：依赖主包 2.8.3 内核，继承以上全部内核修复。
- **验证**：Windows（Node 24）主包 501 项测试（新增 7 项回归）全部通过，`npm run check`（含 2.8.3 热更新导出记录与契约检查）通过，TUI 10 项测试与 manifest 检查通过。

Bug-fix release from a code review of the 2.8.2 rewrite; the 2.8.2 architecture is unchanged.

- **Keep subagent-to-parent Q&A working across conversations**: move `parentRuntime.ctx` binding from the per-preset `question-tool` row to the profile-level `interaction` layer, so closing one conversation or preset lease no longer clears `ask_user` (to parent) and `answer_subagent` for every other open conversation.
- **Keep subagent parent questions off user notices**: filter `to: 'parent'` cards out of `cardDecisions()`, so a subagent asking its parent never rings chimes, opens desktop popups, or prompts on DSH Go.
- **Close two feature-tree gaps**:
  - `settingsOf()` now reflects `creativeMode` (and `surface`), so toggling deep creative mode refreshes the preset at once.
  - Turning off `deepSleep` (or any parent above it) immediately stops blocking question tools, hides deep-sleep rules and state parts, and stops unattended continuation on already-open sessions.
- **Avoid re-entrant appends in `intervention.mjs`**: defer `flush()` and `passOn()` out of `session/event` via `queueMicrotask` and remove queued internal cards only after `append` succeeds, preventing append-guard failures and lost cards.
- **Fix two `task-adjust` edge cases (including a 2.7.6 regression)**:
  - Editing or removing quoted items now marks their retired quotes as `skipped` so they never reappear as unfiled text.
  - An adjustment that would leave no goals is refused (keeping the card open), and `adjustAnswer` now verifies the version actually advanced.
- **Polish**:
  - Dismissing a card with written text (`said`) carries the text inside the `dismiss` command and delivers one decision message instead of a contradictory pair.
  - `waitingTaskCard` reuses `waitingCards()` and includes waiting `sleep-confirm` cards.
  - A mid-run task adjustment advances `sleep.task` and resets `sleep.from` to match `task.rounds`.
  - Updated `package.json` description and removed the stale `!lib/skills/**` exclusion.
- **TUI 2.8.3-tui ships alongside**: depends on `dsh-deeper-ptc-mode@2.8.3` and inherits all kernel fixes.
- **Verification**: 501 main tests (7 new regressions) pass on Windows (Node 24), `npm run check` (with 2.8.3 live-update exports recorded) passes, and all 10 TUI tests plus the manifest check pass.

## 2.8.2 — 2026-12-09

卡片、任务、深睡、项目卡和来源标记这几块核心从零重写；Skill、运行环境、深度创造与虚拟 DSH、工具重载、特效与提示音只搬家整理，行为不变。设计与全部决定见 [docs/design-2.8.2.md](docs/design-2.8.2.md)。

- **所有卡片共用一本交互账本**：对话卡片、提问卡、任务卡和深睡确认都记在同一本账上，等待、未回答、通知、DSH Go 统一处理，不再三套状态各管各的。项目提案仍存在工作区里，通过同一个等待入口接入。
- **等待只用一种机制：步前闸门**。卡片在等你时，下一步在调用模型之前停住，不结束本轮。去掉了 run_code 里的 15 秒送达期限和根调用登记（#69 卡片没画出来整轮挂死、#84 登记没清掉后卡片工具全被拒）。放行时你的回答排在最前面，模型不会再多走一步「没看到回答」的步骤。卡片没画出来时，发任何消息即可解除（该卡记为未回答）；输入框上方的等待栏不依赖卡片渲染，直接列出在等的卡并可作答。
- **Deep 任务系统取代任务书和官方 goal**：模型先用提问卡问清目标、细节和要求，再发确认卡，每条带编号（目标 G、要求与约束 C、验收 A）和你的原话；你确认后记为任务卡 v1。要放弃、删改或追加时发调整卡，新旧并排，你勾选后写成新版本，旧版保留。交工时逐条给出「通过 + 证据」，全部通过才算完成，完成后归档进项目记录卡（T）。标进度、读任务卡不弹卡、不等待（#84 问题 1）。
- **任务卡三种状态**：待确认、被确认、曾被确认（确认后你又发了消息）。只有被确认时才续跑、才允许模型在约束内自己拿主意；其余两种状态下，写文件、编辑、shell、委派子代理、定时、虚拟 DSH 等改动类工具被代码拒绝，模型只能读、查、提问、发确认卡。普通模式和深睡模式都会续跑，区别只在遇到新问题时：普通模式发卡问你，深睡模式自己决定。
- **子代理**：主代理可以直接给子代理派任务卡（task assign），子代理收到即为已确认版本。子代理有问题时发内部问题卡给主代理，在自己的闸门上等主代理用 answer_subagent 作答；主代理收到的提醒写明子代理名字。你直接跟子代理说话时立即生效，自动记进子代理的任务卡并上报主代理。深睡、Skill 管理、项目卡写入、深度创造和虚拟 DSH 仍只在主代理。
- **来源标记**：每条进入上下文的消息标明是谁发的、有没有决定权；只有你的消息和你在卡片上的操作算有效互动，后台通知、子代理报告和主代理作答都只是信息。
- **上下文压缩**：硬性提示词和最新任务卡不参与压缩，压缩后由「压缩摘要 + 它们的最新版」组成；平时只在末尾追加变化，保住缓存。
- **设置按功能树开关**：卡片功能 → 提问卡 → 任务系统 → 深度睡眠；项目提案、DSH Go 作答、桌面通知作答挂在卡片功能下；深度创造 → 虚拟 DSH；提示音下分卡片等待提示音与完成提示音。上层关闭时下层变灰且不生效，但保留你的选择。原来关掉任务书的 profile 仍保持关闭；旧的 pluginLab 不再读取。
- **内置提示词与 skill 跟着改**：卡片 skill、项目卡 skill、内置 skill 中提到旧工具的部分、预设人设、进度提醒、可达性规则，以及任务和深睡的提示词，按新系统重写；无关的提示词不动。
- **插件兼容声明**：不适配改变上下文顺序的插件（如 billion-context）和 dsh-claude-style；dsh-context 支持。在 rc.5 隔离实例里与手机、作图、办公、金融、搜索与浏览器类 13 个插件同装验证不冲突，详见 [COMPATIBILITY.md](COMPATIBILITY.md)。
- **升级须知**：这一版接受一次性断代。更新前已打开的 Deeper PTC 对话需要重新打开或重启 DSH 一次；旧对话里的任务书和卡片照常显示但只读，从下一条消息起由新任务系统接管。
- **TUI 同步发 2.8.2-tui**：卡片改用新账本，调整卡用全屏场景逐项勾选；去掉任务书审阅（r 键与 /ptc-review）；按键为 a / c / p，命令为 /ptc、/ptc-card、/ptc-change、/ptc-project。
- **验证**：Windows 上 494 项测试全部通过（被替换模块的旧测试随模块移除，新增交互账本、闸门、任务流程、子代理等测试）；npm run check 通过；TUI 10 项测试与 manifest 检查通过；隔离的 DSH 0.2.2-rc.5 里用脚本模型走通任务流程和子代理流程，并与 13 个插件同装验证。

Rewrites the core (cards, tasks, deep sleep, project cards and provenance) from scratch. Skills, environments, deep creative mode with the virtual DSH, tool reload, effects and sounds were only moved and tidied; their behaviour is unchanged. The design and every decision are in [docs/design-2.8.2.md](docs/design-2.8.2.md).

- **One interaction ledger for every card**: conversation cards, question cards, task cards and the deep-sleep confirmation share one ledger, so waiting, unanswered cards, notices and DSH Go are handled in one place. Project proposals still live in the workspace and join through the same waiting entry.
- **One way to wait: the pre-step gate**. While a card waits, the next step stops before the model is called; the turn does not end. The 15-second delivery deadline and root-call registration inside run_code are gone (#69, a card that never rendered hung the turn; #84, a stale registration refused every card tool). On release your answer comes first, so the model no longer takes one step without it. If a card never renders, any message releases it (the card is marked unanswered); the waiting dock above the composer lists waiting cards without depending on their rendering and can answer them.
- **The Deep task system replaces the task brief and the official goal**: the model asks about goals, details and requirements on question cards, then sends a confirmation card whose items carry ids (goal G, requirement or constraint C, acceptance A) and your own words; your confirmation makes it task card v1. Dropping, changing or adding work goes through an adjustment card with old and new side by side; your choices become a new version and the old one is kept. At completion every G and A needs "pass + evidence", and only a full pass completes the task, which is then archived as a project record card (T). Recording progress and reading the card never post a card or wait (#84, item 1).
- **Three task states**: pending, confirmed, and was-confirmed (you wrote again after confirming). Only a confirmed task continues on its own and lets the model decide within its constraints. In the other two states, code refuses mutating tools (writes, edits, shell, delegating to subagents, schedules, the virtual DSH); the model can only read, search, ask and send a confirmation card. Normal and deep-sleep modes both continue; they differ only when a new question comes up: normal mode asks you on a card, deep sleep decides.
