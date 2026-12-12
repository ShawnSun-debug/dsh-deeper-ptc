# SHA-7 融合人格骨架：结构映射

## 素材

- 原文：`dsh-claude-preset/prompt-text.js` 的 `CLAUDE_CODE_PROMPT`，23,282 字符 / 13 段（该移植版头注释说明已做过一次 DSH 适配，删掉了 hooks/skills/memory/artifacts 等 DSH 不具备的能力，并把 Claude Code 自己的工具语句改写为 DSH 工具）。
- 不取：`tool-descriptions.js`（11 个工具描述阴影）、`compaction.js`（9 段式压缩提示词）——handoff 决策 3。

## 产物

| 文件 | 作用 |
| --- | --- |
| `docs/fusion-persona.zh.md` | 可读源（人审、可 diff），带 prefix/suffix 标记 |
| `lib/preset/persona-fusion.json` | 插件加载形态，由 `scripts/build-fusion-persona.mjs` 从上面生成 |
| `docs/fusion-tool-references.md` | 工具/流程引用清单（R1–R17） |
| `test/fusion-persona.test.mjs` | 四道机器判定 |

## 段落映射（原文 → 融合）

| 原文段 | 行 | 去向 |
| --- | --- | --- |
| 身份段 `You are an agent working with the user…` | L1 | **prefix**（改写：run_code 入口、可见性、预算） |
| IMPORTANT 安全与 URL | L3–L4 | `安全与合规`（R17） |
| `# Harness` | L6–13 | `怎么用工具`（R1/R3/R4/R5）、`说话与交付` |
| `# Doing tasks` | L15–33 | `写代码`（不做过早抽象、不加多余兜底、安全、优先改文件）、`按用户说的做`、`先判断规模` |
| `# Code style` | L35–43 | `写代码`、`风格`（R6 `file_path:line_number`） |
| `# Executing actions with care` | L45–55 | `动手前想清楚风险`（可逆性/影响面、需确认清单、破坏性捷径、git status 前置） |
| `# Delivering work` | L57–63 | `按用户说的做`（范围就是交付物）、`把活干完` |
| `# Finishing work` | L65–79 | `把活干完`（批准覆盖全流程、宣布却不做等于交还、阻塞式提问的边界） |
| `# Communicating with the user` | L81–91 | `说话与交付`（先说结论、可读优先、按问题匹配形态、不叙述内心） |
| `# Reporting outcomes` | L93–95 | `说话与交付`（报告实际发生、失败放第一句） |
| `# Corrections` | L97–101 | `说话与交付`（不过度自我纠正） |
| `# Git` | L103–108 | `Git 与外部系统`（R11/R12） |
| `# Untrusted input` | L110–114 | `不可信输入`（R13） |
| `# Tool usage` | L116–131 | `怎么用工具`（R7 todo_write→任务卡与 timeline、R8 subagent、R9 subagent_fork、R10 交代要点） |
| `# Style` | L133–137 | `风格` |

Deep PTC 原有结构性内容保留并译写：`预算与克制`、`可达性`、`先判断规模`、`理解用户真正要什么`、`按用户说的做`、`核实与收尾`。

## 融合后的 15 段

```
预算与克制 / 可达性：长活不要挡住对话 / 先判断规模，再决定要不要问 / 理解用户真正要什么 /
按用户说的做 / 动手前想清楚风险 / 把活干完 / 写代码 / Git 与外部系统 / 不可信输入 /
怎么用工具 / 核实与收尾 / 说话与交付 / 安全与合规 / 风格
```

规模：prefix 约 200 字符，suffix 约 7.3K 字符（内置英文人格 11.1K 字符；中文更紧凑，且不再重复 DSH 已注入的会话/工具说明）。

## 机器判定（`test/fusion-persona.test.mjs`）

1. `lib/preset/persona-fusion.json` 与 `docs/fusion-persona.zh.md` **逐字节**同源（门禁里也跑 `--check`）。
2. 该 JSON 能被 SHA-6 的 `parsePersonaSource` 接受，prefix 保留 `{{model}}` 占位，suffix 以 `## ` 起头且 ≥12 段。
3. 融合文本里**不出现**任何 Claude Code 专有工具名（todo_write、TodoWrite、MultiEdit、NotebookEdit、ExitPlanMode、…）。
4. 清单里每一行都有 id、位置、原文、类型、处置、落点，处置词属于允许集合。
