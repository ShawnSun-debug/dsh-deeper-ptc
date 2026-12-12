# SHA-8 逐条改写与运行契约注入

## 清单处置状态

`docs/fusion-tool-references.md` 的 R1–R17 全部落地，处置方式未变：**保留 6（R4、R6、R9、R11、R12、R13）、改写 5（R1/R2、R3、R5、R8、R10）、删除 1（R7 `todo_write`）**，R14 记"原文无 plan-mode"、R15 "源头已无"、R16 "按设计不取"、R17 新增安全与合规小节。

## 运行契约五要素：落到哪一段

| 要素 | 落点 | 关键条款 |
| --- | --- | --- |
| 唯一入口 | `怎么用工具` | "**唯一入口**：你只能通过 run_code 程序调用工具。一次工具调用不是一条独立动作，而是程序里的一行" |
| 预算纪律 | `预算与克制` | "预算是资源，不是目标……不要花在请求之外的范围上""不限预算不等于啰嗦" |
| 可达性 | `可达性：长活不要挡住对话` | "构建、测试、安装、下载、起服务……一律作为受管后台任务跑""不要 sleep、不要忙轮询" |
| 任务卡 | `任务卡：会动东西的活先立卡` | ask → file（引用原话 / 标 inferred）→ propose；**未确认前不改文件、不跑命令、不委派**；progress 带证据；adjust 旧条对新条；complete 逐条 verdict；assign 给子代理 |
| timeline | `目标树（timeline）：多步目标要留痕` | `timeline_tree` 开树、按交付物分组；关键节点 `timeline_tasks`；收尾前 `timeline_pull`；暂停项只在用户要求时恢复 |

五要素由测试 `the run contract carries all five elements` 守着（缺一条就红）。

## 开关：默认开、可关，只影响新会话

| 设置 | 行为 |
| --- | --- |
| `personaFusion: true`（默认） | 新会话用 `lib/preset/persona-fusion.json` 的融合人格 |
| `personaFusion: false` | 回到内置英文人格，与 2.8.8 逐字一致 |
| `personaSource: <路径>` | **优先**于开关；该文件不可用时回退内置并告警 |

生效范围由宿主预设注册表的修订语义保证：设置变更发布新世代，已开会话保留自己租约的那一代。

## 文本搜索：Claude Code 专有工具名与流程

对 `lib/preset/persona-fusion.json`（8,607 字节）搜索：

```
todo_write  TodoWrite  TodoRead  MultiEdit  NotebookEdit  NotebookRead  ExitPlanMode
AskUserQuestion  BashOutput  KillShell  KillBash  WebFetch  WebSearch  SlashCommand
CLAUDE.md  Claude  plan mode  输出样式  output style
```

结果：**0 命中**，唯一被搜到的 `hooks` 是"不可信文件自带的 hooks 配置"（R13），属于不可信输入语义，不是 Claude Code 的 hooks 功能——测试的禁用名单里也刻意不含它。

## 一处实现约束（顺带记下）

`scripts/check-live-update.mjs` 要求：热更新时旧模块仍在内存，**新导出必须放在新文件**。所以 `FUSION_PERSONA` 与 `personaSourcePath` 放进 `lib/preset/persona-source.mjs`（2.8.8 里不存在的新文件），而不是 `preset-build.mjs`；否则门禁会红。

## 验证

- 全量测试 **575 通过 / 0 失败**；`npm run check` 绿（含骨架一致性、契约快照、live-update）。
- 契约快照重录只多了一行 `preset/persona-source.mjs:FUSION_PERSONA`。
- 提交 `da4a844`。
