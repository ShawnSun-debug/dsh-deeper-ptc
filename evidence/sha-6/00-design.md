# SHA-6 设计：人格来源可替换（默认逐字不变）

## 接缝形态

新增设置 `personaSource`（字符串，默认空）：指向插件外部的一个 JSON 文档。

```json
{ "prefix": "可选", "suffix": "可选" }
```

- 只取文档**写明的**键；没写的一侧沿用内置快照。这样实验常见的需求（只换长的那半 suffix）不必复制 prefix。
- 空字符串 = 继续用内置快照，行为与 2.8.8 完全一致。
- 空值、非对象、键不是非空字符串、两个键都没有 → 视为格式错误。

## 读取时机与生效范围

- 在 `buildPreset()` 里读：每次发布新预设世代时重新读文件。
- `preset-watch` 的 `signature()` 加入该文件的 **sha256**（不是路径），所以改文件内容会触发重新发布。
- 已开会话持有自己租约的 preset revision，不会因为新世代而改变——这正是「替换只影响新会话」的机制，不需要额外代码。

## 失败处理

`readPersonaSource()` 永不抛出，返回 `{ persona? , warning? }`：

| 情形 | 行为 |
| --- | --- |
| 路径为空 | 用内置快照，无警告 |
| 文件不存在 / 不可读 / 不是文件 | 用内置快照 + 一条警告 |
| 超过 200 000 字节 | 用内置快照 + 一条警告 |
| 不是合法 JSON / 结构不对 | 用内置快照 + 一条警告 |

警告按「同一条文本只记一次」去重（每次设置变更、每个会话都会重建预设，不能刷屏）；文件恢复正常后清空去重状态，之后再坏会重新告警。

## 改动清单（commit d206c44）

| 文件 | 改动 |
| --- | --- |
| `lib/preset/persona-source.mjs` | 新增：解析、读取、摘要（`PERSONA_KEYS`、`PERSONA_LIMIT`、`parsePersonaSource`、`readPersonaSource`、`personaDigest`） |
| `lib/preset/model.mjs` | `personaFrom(template, source)` 支持在快照之上覆盖；`deriveDeepPtc` 传 `options.persona` |
| `lib/core/settings.mjs` | 把 `personaSource` 带进设置 |
| `lib/index.mjs` | 声明 `personaSource` 设置项 |
| `lib/preset/preset-build.mjs` | 构建时读文件、去重告警、注入 `settings.persona` |
| `lib/preset/preset-watch.mjs` | signature 加文件摘要，改文件即重新发布 |
| `test/persona-source.test.mjs` | 新增 6 条测试 |
| `test/guards.test.mjs` | 设置键契约加入 `personaSource`（并注明它是偏好项） |
| `scripts/snapshots/contract.json` | 重录：本机新装的 PowerShell 7（**该漂移在 `cdaeeb2` 上就已存在**，已用 pristine worktree 复现）+ 两个新导出 |

## 与后续工单的关系

- SHA-8 的融合文本落成文件后，写 `personaSource` 即可试；是否默认开（融合）由 SHA-9/12 决定。
- 若要做到「默认开、可关」，可在 SHA-8 再加一个布尔开关指向插件自带的融合文件；`personaSource` 仍然作为实验覆盖层保留。
