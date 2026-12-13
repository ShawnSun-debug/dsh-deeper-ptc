# 提示词裁剪：桌面实测（2026-12-13）

## 结论

1. **裁剪已生效。** 本会话实际发出的系统提示词 129,990 字符，其中 `tools:sdk` 分段 66,270。上一轮离线复算的预期是约 68,000，按「从 `## Writing code for run_code` 切到下一个标题」量是 68,883。三种口径都在同一量级，差异只来自切分边界，不是裁剪失效。
2. **裁剪的形态可以直接在发出的文本里数出来**：`tools:sdk` 分段里 362 条 javadoc、26 处 `…` 截断，正是「工具级一句 + 目录提示、参数级只留第一句」。
3. **`mcpMask: hide` 判定为不必再做。** 整份提示词里唯一的长 MCP 工具名只剩 3 个，就是三个 `mcp__<server>__load_tools`——也就是 on-demand 机制自身。没有可隐藏的对象，再做文本级删除只能省掉这几个名字本身。
4. **总账**：起点 459,486 → 现在 129,990，降 72%。

## 实测数据

会话 `session-f94c1cca-ef0f-4c5b-876d-6d0bfc8a33c5`（`--D-Inbox--`，2026-12-13 03:38 启动），取 50 个分段里最长的五段：

| 分段 | 字符 |
| --- | --- |
| `tools:sdk` | 66,270 |
| `mcp:linear:tools` | 11,634 |
| `deployment:persona-suffix` | 8,237 |
| `mcp:agent-desktop:tools` | 7,654 |
| `mcp:craft-anything:tools` | 4,733 |
| 合计（50 段） | 129,948 |

发出的 `system/message` 是 129,990，比分段合计多 42，来自分段拼接的分隔符。

三个 on-demand 目录段加起来 24,021，是 `tools:sdk` 以下最大的一块；`deployment:persona-suffix` 是融合人格，8,237 与 `lib/preset/persona-fusion.json` 的 suffix 长度一致。

## 复算

不要再用 `build/dump-current.mjs`：它对会话的锚点是上一轮对话的独有文字（`你这样给我看系统提示词原文`），新会话不匹配。稳定的量法是读会话里的 `plugin:dsh-deeper-ptc-mode/prompt-baseline` 事件——`tools:sdk` 是插件自己冻结的分段，名字和边界唯一，不依赖怎么切标题。

```powershell
$code = @'
import { readFileSync } from 'node:fs';
import zlib from 'node:zlib';
const p = process.argv[2];
const rows = zlib.zstdDecompressSync(readFileSync(p)).toString('utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const base = rows.filter((r) => r.type === 'plugin:dsh-deeper-ptc-mode/prompt-baseline').at(-1).data.sections;
const sum = base.map((s) => ({ name: String(s.name), n: String(s.text ?? '').length }));
console.log('sections', sum.length, 'total', sum.reduce((a, s) => a + s.n, 0));
for (const s of sum.slice().sort((a, b) => b.n - a.n).slice(0, 5)) console.log(String(s.n).padStart(7), s.name);
'@
$code | node --input-type=module - 'C:\Users\charl\.dsh\sessions\--D-Inbox--\<会话目录>\session.v4.jsonl.zstd'
```

`%TEMP%\sys-size.mjs <会话文件>` 仍然可用，但它按标题切分，`tools:sdk` 会被切成两半，读数偏小且不唯一；报数用上面这段。

## 与上一轮表格的衔接

| 状态 | 系统提示词 | `tools:sdk` |
| --- | --- | --- |
| 起点（rea 548 个工具） | 459,486 | 409,884 |
| 停用 rea | — | 159,228 |
| agent-desktop 切 on-demand | — | 107,266 |
| craft-anything 切 on-demand | 约 24 万 | 92,002 |
| 就地压注释（本轮实测） | 129,990 | 66,270 |

上一轮前四行的读数是 `measure-trim2.mjs` 的「从 `## Writing code for run_code` 切到文本末尾」口径，它把标题以下的所有段落都算进去了（本轮同口径是 95,023，因为后面还挂着三个 on-demand 目录段）。所以这一行不能和上一轮逐行相减；能逐行相减的只有 `tools:sdk` 这一列，而它只有本轮有确切值。

## 限制

- **没有做「关掉裁剪」的同会话对照**，所以裁剪单独的贡献量没有直接差分。形态证据是直接的（26 处截断就在发出的文本里），幅度证据来自上一轮离线复算（92,002 → 68,376），两者符合同一个量级。
- 头条数字 459,486 → 129,990 跨了会话，工具集不同的会话会浮动几十个工具；同一个会话内可比的是分段表。
- `mcpMask: hide` 的判定只针对当前配置（三个 MCP 服务器全部 on-demand）。若哪个服务器改回 `eager`，长名会整片回来，这条结论要重算。
