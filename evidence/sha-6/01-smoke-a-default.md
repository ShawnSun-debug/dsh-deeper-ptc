# SHA-6 冒烟 A：默认（未设 personaSource）与基线逐字等价

- 虚拟 home：`C:\Users\charl\.dsh-virtual\deep-ptc-preview-OTTL2S`（SHA-6 构建，207 文件）
- 会话：`session-8b35d2f6-ae33-40a2-8c66-f331d80f7663`，预设 `deep-ptc`
- 输入：与 SHA-5 基线轮**完全相同的一条消息**（要求用工具真实执行并贴出命令）

## 人格段落比对（取自会话投影 systemSections）

| 项 | 基线（SHA-5） | 冒烟 A | 结论 |
| --- | --- | --- | --- |
| section 数 | 43 | 43 | 一致 |
| 全部 order 为有限数 | 是 | 是 | 一致 |
| `deployment:persona-prefix` 长度 | 346 | 346 | 一致 |
| prefix sha256(前16) | `b59735913691c8b2` | `b59735913691c8b2` | 一致 |
| `deployment:persona-suffix` 长度 | 11094 | 11094 | 一致 |
| suffix sha256(前16) | `7d7e98ab33599dd6` | `7d7e98ab33599dd6` | 一致 |

suffix 与 `lib/preset/preset.json` 原文逐字相同（`===` 比较为 true）；prefix 在把 `{{model}}` 替换为 `deepseek-v4.1-flash-1017` 后与原文逐字相同。

## 行为对照

| 项 | 基线轮 | 冒烟 A |
| --- | --- | --- |
| 工具调用 | 3× `run_code`（2 次落到 `pwsh`） | 3× `run_code`（4 次落到 `pwsh`，其中一次含 `cmd /c dir /a` 交叉验证） |
| 是否先声明再执行 | 是 | 是 |
| 空目录的处理 | 补计数 + `dir /a` 交叉验证，不把「无输出」当结论 | 同样补计数 + `dir /a` 交叉验证 |
| `project_cards` | 报 not ready，捕获后继续 | 报 not ready，两次重试后继续 |
| 回合结束 | idle，正常 | idle，正常 |

结论：未设 `personaSource` 时，人格文本与基线**逐字节相同**，行为同形。
