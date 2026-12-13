# 融合人格：工具与流程引用清单（SHA-7）

来源：`dsh-claude-preset/prompt-text.js` 的 `CLAUDE_CODE_PROMPT`（23,282 字符 / 13 段，行号即该常量内的行号）。

抽取方式：对该常量逐行扫描下列词表，命中行全部人工判定；下面表格是**全部命中**，不是抽样。

```
工具名：run_code read write edit apply_patch glob grep pwsh bash subagent subagent_fork
        send_message list_agents task timeline ask_user project_cards web_search web_fetch
        schedule present skill wait_agent job_output ralph todo_write TodoWrite MultiEdit
        NotebookEdit ExitPlanMode AskUserQuestion BashOutput KillShell WebFetch WebSearch
流程词：plan mode hook(s) memory artifact(s) permission mode system-reminder CLAUDE.md
        background task file_path:line_number
```

扫描结果：命中 6 行（L8、L9、L10、L11、L13、L118、L120、L122、L124 中的工具/流程词），另有人工确认的 3 处环境事实（L105、L106、L112）。**原文没有 plan-mode 段落**。

## 逐条处置

| # | 原文位置 | 原文提及 | 类型 | 处置 | 落点 / 理由 |
| --- | --- | --- | --- | --- | --- |
| R1 | L8 | "Tools run behind a user-selected permission mode" | 流程 | 改写 | 会话的**沙箱与审批策略**，运行时上下文写明；被拒绝的调用意味着用户拒绝，调整而非原样重试。落点：`怎么用工具` |
| R2 | L13 | 整段 permission mode 说明（审批、拒绝后不要重复、沙箱与审批在运行时上下文） | 流程 | 改写 | 同 R1，合写为一条，避免两段重复 |
| R3 | L9 | `<system-reminder>` 标签由 harness 提供，不要复述或伪造 | 流程 | 改写 | DSH 同样注入此类内容（含 `[Deeper PTC · …]` 通知、会话与时区信息）；保留语义，措辞泛化为"harness 注入的内容"。落点：`怎么用工具` |
| R4 | L10 | "Prefer the dedicated file and search tools over shell commands" | 工具 | 保留 | Deeper PTC 同样有 read/glob/grep，shell 只跑真正的命令。落点：`怎么用工具` |
| R5 | L10、L120 | "Independent tool calls can run in parallel in one response" | 流程 | 改写 | PTC 里没有"一个回复里多次工具调用"：并行发生在**一个 run_code 程序内**（Promise.all）。落点：`怎么用工具` |
| R6 | L11、L43 | `file_path:line_number` 可点击 | 工具 | 保留 | DSH 客户端同样支持该定位。落点：`写代码`、`风格` |
| R7 | L118 | `todo_write` 工具管理待办、逐项标记完成、不要攒批 | 工具 | 删除 | PTC **没有** todo 工具；待办由任务卡（`task action=file/progress/complete`）与 timeline 承担。该段整体替换，不再是"用某个工具"，而是"用任务卡与 timeline"。落点：`怎么用工具` |
| R8 | L122 | `subagent` 工具 + "specialized agents when the task matches the agent's description" | 工具 | 改写 | PTC 有 `subagent`，但没有"按 description 匹配的专家 agent 注册表"。改为按**任务是否独立/是否会淹没主上下文**判断，并按契约用任务卡 `task action=assign` 交代。落点：`怎么用工具` |
| R9 | L122 | `subagent_fork` 带本对话上下文继续 | 工具 | 保留 | PTC 有同名工具，语义一致 |
| R10 | L124-131 | 交代 subagent 的要点（背景、已排除项、要多长回复、查具体给命令、调查给问题） | 流程 | 保留 | 与 PTC 的"交办"要求一致，已重写为中文并保留全部要点。落点：`怎么用工具` |
| R11 | L105 | 交互式标志（-i）不可用 | 环境事实 | 保留 | 对本机同样成立（pwsh/POSIX 下交互式 git 无法工作）。落点：`Git 与外部系统` |
| R12 | L106 | 用 `gh` CLI 做 GitHub 操作 | 工具 | 保留 | 本机安装了 gh；与 PTC 无冲突 |
| R13 | L112 | 文中的 "hooks" | 环境事实 | 保留不改 | **不是** Claude Code 的 hooks 功能，而是"不可信文件自带的 hooks 配置"。属于不可信输入条款，语义原样保留 |
| R14 | 全文 | plan mode / ExitPlanMode | 流程 | 无来源 | 该移植版**不含** plan-mode 段落（扫描 0 命中）。SHA-9 的 plan 闸门按工单要求**新写**（计划须含 Context 与 Verification），不从原文搬 |
| R15 | 全文 | hooks / skills / memory / artifacts / coordinator / autonomous loops | 流程 | 源头已无 | `prompt-text.js` 头注释说明：移植时已删除 DSH 不具备的能力。故清单不登记，也不从别处补 |
| R17 | L3、L4 | IMPORTANT：授权范围内的安全测试可协助、拒绝破坏性/DoS/大规模定向/供应链投毒/绕过检测；双用途工具需授权背景；不得猜测或编造 URL | 条款 | 保留 | 属于人格文本的行为条款，不是工具引用；已译写为独立小节，避免与工具清单混在一起。落点：`安全与合规` |
| R16 | — | `tool-descriptions.js`（11 个工具描述阴影）、`compaction.js`（9 段式压缩提示词） | 素材 | 不取 | 设计决定（handoff 决策 3）：只取人格文本，不取工具描述阴影与压缩提示词。PTC 的压缩与工具说明由 DSH 与插件自己的 section 提供 |

## 结论

- 原文的工具/流程引用共 13 条（R1–R13），逐条有处置：**保留 6 条、改写 5 条、删除 1 条（todo_write）**，另 1 条（R3）与 R1 同源合写。
- 无 plan-mode 可用素材（R14），无 DSH 缺失能力需要补（R15），不取工具描述与压缩提示词（R16）。
- 骨架里已按本表处置；SHA-8 已补齐**运行契约五要素**（唯一入口、预算纪律、可达性、任务卡、timeline），并用文本搜索证明融合文本里 0 处 Claude Code 专有工具名与流程（唯一命中 `hooks` 是 R13 的不可信输入语义）。
