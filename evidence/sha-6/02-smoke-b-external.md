# SHA-6 冒烟 B：外部人格文件生效

## 设置

虚拟 profile 的 `deep-ptc-settings` 行：

```yaml
    personaSource: "D:/Inbox/deep-ptc-fusion/build/persona-smoke.json"
```

文件内容：

```json
{ "suffix": "# FUSION SMOKE\n\nThe persona suffix came from a file outside the plugin.\n" }
```

重启（`--reuse`，同一虚拟 home）后新建会话 `session-d6799c07-be16-4cc8-a01a-6030f5aaf455`，预设 `deep-ptc`。

## 结果

| 项 | 取值 | 结论 |
| --- | --- | --- |
| section 数 | 43 | 结构不变 |
| 全部 order 有限 | 是 | 一致 |
| `deployment:persona-suffix` 长度 | 71（原 11094） | 已改用外部文本 |
| suffix 内容 | `# FUSION SMOKE\n\nThe persona suffix came from a file outside the plugin.` | 与文件内容相同（宿主按惯例 `trim()` 去掉结尾换行） |
| `deployment:persona-prefix` sha256(前16) | `b59735913691c8b2` | **与基线一致**：文件没写 prefix，沿用内置 |
| 会话回合 | `收到` → `收到`，idle | 正常，未受替换影响 |

## 说明

- 只覆盖写明的键：文件只给 `suffix`，`prefix` 保持内置文本。
- 替换后的内容出现在**新会话**；上一轮（冒烟 A）的会话仍在自己的租约上，不受影响。
- 宿主渲染 section 时会 `trim()`，所以文件里的结尾换行不进入提示词——这与内置人格的处理方式一致，不是替换机制的额外行为。
