# Deeper PTC 非预设功能清单

> **历史文档（2.8.8 功能清单，已被 3.x 取代）**：以下快照的对象是当时的 `dsh-deeper-ptc-mode@2.8.8`，不是当前实现。当前包为 `dsh-deeper-ptc@3.6.0`，现状以 [README.md](../README.md) 与 [CHANGELOG.md](../CHANGELOG.md) 为准。已知变化：Deep Group 已在 3.1.0 移除（第 9 节及 `deep_group` 均不再是现状）；之后新增了共享看板 `board` 等工具；TUI 包与主包同版。

对象：本仓库 `dsh-deeper-ptc-mode@2.8.8` 内核。
范围：**不含**预设本身（persona、`agentPresets` 声明、预设身份兼容/回退、preset 行装配）。
用途：作为「把这些能力搬进一个独立插件」的范围基线。

---

## 0. 怎么读

每条功能后面标一个**载体**，决定搬运难度：

| 载体 | 含义 | 搬运代价 |
| --- | --- | --- |
| **P** profile | 插件挂在 profile 上，所有会话生效，随插件装卸 | 低：原样搬 |
| **R** preset row | 只在 Deeper PTC 预设的会话里装配（工具表、提示词段、执行器） | 中：要么加进我们自己的预设，要么改成 profile 级并接受「所有会话都看得见工具」 |
| **W** web 客户端 | 浏览器里的 UI，靠插件自己的 HTTP 路由取数 | 中：`lib/client.js` 由 `src/client/*.js` 拼装，可整块搬 |
| **N** 原生/宿主 | 桌面弹窗（Windows 桌面版）、宿主能力 | 高：要按宿主实际 API 适配 |

一句话结论：**除了预设，本内核提供 19 组子系统**；其中大部分已经是 profile 级（P），真正绑在预设行上的是「工具表」这一层。
模型可用的自研工具共 **7 个**：`ui_card`（展示卡与提问卡同一个工具）`deep_ptc_tools` `task` `project_cards` `virtual_dsh` `deep_group` `skill`
（`task_brief` 是 2.8.1 及更早的遗留工具，2.8.2 起由任务卡取代，不再注册。）

---

## 1. 对话卡片系统（`ui_card`）

模型在对话里发卡片：展示型（不等待）和交互型（按钮/选择/输入，等待用户）。

- **13 种内容块**：`stats` `rows` `progress` `bars` `line` `donut` `steps` `table` `tags` `text` `choice` `field` `callout`（`lib/cards/card-blocks.mjs:167-315`）
- 卡片账本：同一 id 重发即更新；只有最新版本可点；无条数上限（`lib/interaction/ledger.mjs`）
- 布局：卡片可并排（half / third / full），连续展示卡自动成组
- 按钮动作、`choice` / `field` 输入回传（`{name}` 引用）
- 卡片等待统一由「模型步前闸门」实现：调用立即返回，下一步停住（`lib/interaction/gate.mjs`）
- 手机端渲染成原生工具卡（`lib/notify/mobile-view.mjs`）
- TUI 里用原生对话框逐张处理

载体：P（账本、路由、命令）+ R（`ui_card` 工具本身，`lib/cards/cards.mjs:14`）

---

## 2. 提问卡（`ui_card` 的 `kind: "question"`）与子代理问答

- 替换宿主的 `ask_user_question`：单选 / 多选 / 短文本，可标推荐项（`lib/cards/card-tools.mjs`）
- 子代理问主代理：内部问题卡 + 主代理用 `ui_card({ answering, values })` 作答（`lib/interaction/parent-answers.mjs`）
- 子代理被用户直接搭话时立即生效并上报主代理（`lib/interaction/subagent-direct.mjs`）
- 入口闸门：卡片未作答时，下一模型步不开始（`lib/interaction/gate.mjs`）

载体：P（`ui_card` 的提问类型 + 内部问答账本）

---

## 3. Deep 任务系统（`task`）

把「问清楚 → 立卡 → 动手 → 逐条验收 → 归档」做成硬状态机。

- 三种状态卡：确认卡（目标 G / 约束 C / 验收 A，逐条附用户原话）、调整卡（新旧并排、逐项勾选）、交工验收卡
- **硬门禁**：任务卡未确认时，改动类工具（写文件、shell、apply_patch、workflow）在代码层被拒
- 自动续轮：只在无人值守的对话里自己往下走——深度睡眠运行中的主会话，或子代理自己那张卡；主会话没开深睡时，一轮结束就等你说话（你从面板恢复仍只会开一轮）。两种续轮都先等本会话还在跑的后台任务与子代理
- 归档进项目记录卡
- 面板与 `task_panel` 实时显示进度

载体：P（运行时 + 投影）+ R（`task` 工具行，`lib/tasks/task-tool-row.mjs`）

---

## 4. 计划闸门（planGate）

Claude Code plan mode 的等价物，顺序固定：**计划批准 → 任务卡确认 → 动手**。

- 纯提示词级（不靠分类器），只拦「会写」的步骤
- 计划必须含 Context + Verification 两段
- 用 `ui_card` 提问卡（`kind: "question"`）提交（批准 / 修改）
- 开关：`config.planGate`，默认关闭（显式设 `true` 可开启）

载体：R（提示词段，`lib/plan/plan-gate.mjs:16-28`）

---

## 5. 深度睡眠（`deepSleep`）

无人值守跑完一件任务。

- 批量一次问完 → 确认卡 → 自己跑到目标完成，中途不再打断
- 轮次预算（`runCap`，`lib/sleep/sleep-state.mjs:74`）
- 插话语义：任何真实用户消息撤销当前 goal，回到硬门禁，直到新确认
- 只读工具、任务卡、提问卡在白名单内
- 侧边栏开关 + 状态面板 + `/deeper-ptc-sleep`
- 深睡时的 lint（`lib/environment/sleep-lint.mjs`）

载体：P（`lib/sleep/*`）+ R（提示词段）

---

## 6. 项目卡（`project_cards`）

每个工作区一份 `PROJECT-CARDS.md`：规则卡（不可改）+ 记录卡（随工作更新）。

- 提案卡（在对话里出现，用户批准后写入）
- setup 卡：新项目先问一个具体问题，再落设定
- 面板「项目卡」页签：卡片、提案、编辑、引导
- **跨文件夹访问树**：本会话还能读哪些目录的项目卡（`dpt-access-*`，`src/client/panel-sections.js:531-549`）
- `/deeper-ptc-project` 命令
- 工作区绑定与提醒（`lib/project/project-workspace.mjs`）

载体：P（运行时 + 路由 + 命令）+ R（`project_cards` 工具行）

---

## 7. 深度创造模式（`creativeMode`）

每个会话单独选择进入，给「从零做作品」用。

- `creative-tool`（预设行）提供模式与状态；进入后可用 `cordis_*` 系列插件建造工具（`lib/creative/creative-state.mjs:16`）
- Lab：读一份 creative 预设插件清单并装配（`lib/creative/lab.mjs`、`plugin-lab` 行）
- 预览（`lib/creative/preview.mjs`）、状态机（`creative-state.mjs`）、`/deeper-ptc-creative`

载体：P（状态与 UI）+ R（工具行 + lab 行）；**TUI 明确不做**

---

## 8. 虚拟 DSH（`virtual_dsh`）

在本机起一份隔离的 DSH，让模型自己测插件/页面。

- 操作全集：`start` `restart` `stop` `status` `chat` `answer` `cancel` `logs` `transcript` `sessions`
- UI 操作：`ui open|reload|read|click|type|press|screenshot`（真浏览器驱动 + 截图）
- 审批流（`virtual-approval.mjs`）、配额（`sleep-virtual-quota.mjs`）、清理（`virtual-cleanup.mjs`）
- 侧边栏按钮 + 状态 + `/deeper-ptc-virtual-dsh`
- 自带 `virtual-dsh-testing` 技能

载体：P（服务端 API）+ R（工具/命令行）；**TUI 明确不做**

---

## 9. Deep Group（多 CLI 平等协作）

把本机 CLI 当成同等的对话伙伴。

- **探测**：Codex（含 MSIX）、Claude Code、Antigravity；自定义路径 `groupCliPaths` / `DEEP_GROUP_<ID>_PATH`；后台线程探测
- **界面**：顶栏按钮 → 成员页签，完整对话区；输入框可选权限、模型、推理强度（来自本机 CLI catalog）
- **MCP Server**：给外部 CLI 挂 6 个工具——`deep_group_read_state` `deep_group_post_card` `deep_group_send_card` `deep_group_delegate_task` `deep_group_reply_card` `deep_group_list_cards`（`lib/group/mcp-server.mjs:20-99`）
- **卡片式沟通**：提醒 / Bug / 交接 / 提问 / 任务委派 / CLI 审批
- **委派授权**：任意智能体互派任务要过「授权卡」（仅本次 / 本会话允许）
- 流式输出、停止、清空、休眠；`/deeper-ptc-group`

载体：P（`lib/group/*`，除 web 路由外全是服务端）

---

## 10. 执行环境与可达性

- 环境：`auto` / `wsl` / `powershell` / `bash`（Windows）、`zsh` / `bash`（其它）（`lib/preset/model.mjs:15-18`）
- 自定义 shell 可执行文件、WSL 发行版、shell 发现清单
- mapped shell / 终端 / 执行器（R 行）
- **可达性守卫**：长前台调用被拦，要求改后台任务（`lib/environment/guard.mjs`）
- 会话活动采集（输出文件、SSH 使用，`session-activity.mjs`）

载体：R（执行器/终端/守卫）+ P（面板与设置）

---

## 11. 后台任务可达性

官方 `job_*` 工具被包一层：

- `job_output` 的 `wait` 在用户发言时提前返回（`lib/environment/jobs-tool.mjs:17-23`）
- 审批类任务走同一套读取（`lib/environment/approval-jobs.mjs`）
- 面板「后台任务」显示运行中/最近

载体：R（包装官方工具行）+ P（面板）

---

## 12. 工具目录与工具管理

- **`deep_ptc_tools`**：本地元数据检索、按需加载其它插件的工具 schema（`lib/tools/tool-catalog.mjs:2`）
- 紧凑工具目录：只留摘要，省上下文（`compactToolCatalog`）
- 工具兼容层：隐藏/替换与 Deeper PTC 冲突的宿主工具（如宿主 `ask_user_question`）
- **工具开关**：逐个启用/停用、被屏蔽工具清单、`/deeper-ptc-reset-tools` 重载（`lib/tools/tool-state.mjs:33`）
- 面板「工具状态」页签：失败、重置、偏好

载体：R（目录工具 + 兼容层）+ P（状态、命令、面板）

---

## 13. Skill 管理

- `skill` 工具（`lib/skill/skill-manager.mjs:71,112`）
- **逐个 Skill 的「模型可见」开关**，含插件自带与已装技能（设置页「技能」页签）
- 压缩上下文时由用户决定保留哪些已加载 Skill：`/deeper-ptc-skill-state` + 技能卡
- **13 个自带技能**：dsh-operations、dsh-plugin-dev、frontend-design、local-web-testing、office-delivery、primary-source-research、scientific-figures、tool-evaluation、ui-visual-design、virtual-dsh-testing、windows-wsl、deeper-ptc-card-examples、deeper-ptc-project-cards
- 技能路由 `/deeper-ptc/skills`（列表 / 设置）

载体：R（工具行 + 自带技能行）+ P（设置、路由）

---

## 14. 通知、提示音、手机端

- 卡片等待时提示音、任务完成时提示音；**音量**、**自定义音频**（上传 + 选段）
- 右下角弹窗：`always` / `away` / `off`
- **直接在弹窗上回答卡片**（`noticeAnswers`）
- 从弹窗跳到对应会话
- 路由：`/deeper-ptc/sounds`、`/deeper-ptc/notices`
- **DSH Go 手机端**：卡片镜像、手机作答（`mobile-mirror` / `mobile-view`）
- 原生通知：Windows 桌面宿主走 `nativeNotices()`，否则交回 web 客户端

载体：N（原生弹窗）+ P（音效库、路由）+ W（设置页）

---

## 15. 侧边面板

对话区右侧，宽度可拖动；胶囊可放输入框下方 / 工具栏 / 隐藏。

页签/区块（`src/client/panel-sections.js`、`side-panel.js`）：

1. 执行环境（环境切换、shell、WSL 发行版）
2. 深度睡眠
3. 深度创造 + 虚拟 DSH
4. 子代理
5. 后台任务
6. 输出文件（可点击打开）
7. SSH 连接（读 `~/.ssh/config`，一键复制命令）
8. 工具状态
9. 项目卡
10. 会话访问树（还能读哪些目录的项目卡）

载体：W + P（`/deeper-ptc/cards/received`、`/deeper-ptc/task/view` 等路由）

---

## 16. 设置页

独立「Deeper PTC」设置页，三个页签：`basic` / `skills` / `cards`（`src/client/settings-page.js:294`）。

- 功能树开关（父关闭则子变灰但保留选择）：`conversationCards` `questionCards` `taskSystem` `deepSleep` `projectProposals` `mobileCards` `noticeAnswers` `projectCards` `creativeMode` `virtualDsh` `deepGroup` `sounds` `notifySound` `notifyDone`（`lib/core/features.mjs:24-39`）
- 执行环境、shell、WSL 发行版
- Deep Group CLI 路径
- 视觉特效（检测到外观插件时默认关）
- 胶囊位置、面板位置、诊断信息

载体：W + P

---

## 17. 输出文件 / SSH

- 输出文件：按会话采集产物，面板可点开（`lib/environment/terminal.mjs`、`session-activity.mjs`）
- SSH：读本机 `~/.ssh/config` 别名、检测 OpenSSH 客户端、生成可用命令并复制（`lib/environment/ssh.mjs`）

载体：P + W

---

## 18. 提示词与上下文工程

- 模块化提示词：**只追加变化**，压缩时才重排 → 前缀缓存不失效（`lib/context/context-modules.mjs`）
- 上下文差异与历史（`context-diff.mjs` / `context-history.mjs`）
- 进度提醒（`lib/context/progress.mjs`）
- prompt baseline 快照（`prompt-baseline.mjs`）
- 直觉：这是本插件性能口碑的来源之一，搬迁时不要丢

载体：R（提示词段）+ P（状态机）

---

## 19. TUI 版（平行包）

`dsh-deeper-ptc-tui@2.8.8-tui`：同一内核，终端界面。

- 侧栏四面板：Deeper PTC（任务卡/验收/等待）、项目卡、技能、PTC 状态
- 卡片用原生对话框逐张处理；调整卡用全屏场景
- 状态行 + 命令 `/ptc` `/ptc-card` `/ptc-change` `/ptc-project`
- 按键 `a` / `c` / `p`
- 不做：桌面通知、提示音、DSH Go 镜像、网页路由、深度创造、虚拟 DSH

载体：独立包（`tui/`），与主包共享内核

---

## 20. 工程性支撑（不是用户功能，但搬迁要一起带走）

- 宿主兼容矩阵：0.2.2-rc.1 / rc.5 / 0.2.3-alpha.4 / 0.3.0-alpha.1（`evidence/host-compat/`）
- 安全模式（safe mode）：预设装配失败时降级而不是卸载
- 热更新（`check-live-update.mjs`）、契约快照（`scripts/contract.mjs`）
- 分层启动：每层自己等自己的服务，不阻塞宿主启动（`lib/core/layer.mjs`）

---

## 21. 搬运归属建议（下一步用）

| 功能 | 现在载体 | 独立插件里建议 | 备注 |
| --- | --- | --- | --- |
| 卡片/提问/任务/项目/虚拟DSH/创造/DeepGroup/深睡 | P + R | 先搬 P（运行时、路由、面板、设置），工具行后补 | P 部分不依赖预设，风险最低 |
| 工具本身（`ui_card` `task` `project_cards` `virtual_dsh` `deep_group` `deep_ptc_tools`） | R | 二选一：①加进我们自己的 `ptc-fusion` 预设行；②profile 注册但接受所有会话可见 | 这是唯一真正的设计取舍 |
| 执行器/守卫/job 包装 | R | 同上 | 与 shell 绑定，改动面最大 |
| 侧边面板/设置页/弹窗/提示音 | W/N | 原样搬 `src/client/*` + 路由 | 需要宿主 web 路由与原生通知 API |
| TUI | 独立包 | 暂不搬 | 与桌面载体不同 |

---

## 未知与待确认

- 桌面版原生通知 API 在 0.2.3-alpha.4 上的具体形态（fork 用 `nativeNotices()` 探测，未在本次清点中复验）
- 虚拟 DSH 的浏览器驱动在当前宿主上是否仍可用（fork 依赖自己的 virtual-api）
- Deep Group MCP 桥在 alpha 宿主上的启动方式（`bridge-cli.mjs` vs 内嵌 server）
