# SHA-8 冒烟：开关的两种状态都实测过

同一套虚拟 DSH（`C:\Users\charl\.dsh-virtual\deep-ptc-preview-ABaO7D`，装入 `da4a844` 的构建），只改 profile 里的一个键就切了行为。

| | 冒烟 A：默认 | 冒烟 B：`personaFusion: false` |
| --- | --- | --- |
| 会话 | `session-724d2a3c…` | `session-6b4274cf…` |
| section 数 | 43 | 43 |
| 全部 order 有限 | 是 | 是 |
| `deployment:persona-suffix` | 8235 字符，**17 个 `##` 段** | 11094 字符，sha `7d7e98ab33599dd6` |
| 与哪个文件逐字相同 | `lib/preset/persona-fusion.json`（`.trim()` 后 `===`） | SHA-5 基线的内置英文人格（`===`） |
| `deployment:persona-prefix` | 融合 prefix，替换 `{{model}}` 后一致 | 内置 prefix，sha `b59735913691c8b2` |

结论：

- **默认开**：不设任何 persona 相关设置时，新会话拿到的就是中文融合文本（这是工单"开启开关后的新会话提示词确认为融合文本"的实测）。
- **可关**：`personaFusion: false` 精确回到 2.8.8 的内置英文人格，逐字节相同。
- 两次都只是新会话受影响：A 的会话提示词在 B 重启后重新读取，仍是融合文本。

`personaSource` 优先于开关这条由测试 `a configured persona source wins over the shipped fusion file` 守着（真实文件路径、空白串、开关关闭三种输入）。
