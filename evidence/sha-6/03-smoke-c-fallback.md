# SHA-6 冒烟 C：坏文件回退 + 只一条警告 + 旧会话不受影响

## 设置

```yaml
    personaSource: "D:/Inbox/deep-ptc-fusion/build/persona-broken.json"   # 内容：{ "suffix": "oops"   （故意缺右花括号）
```

重启（`--reuse`）后新建会话 `session-ce818f03-d880-431c-8a95-f8dc8de97a1e`，预设 `deep-ptc`。

## 结果：回退成功，预设照常挂载

| 项 | 取值 | 结论 |
| --- | --- | --- |
| 会话回合 | `收到` → `收到`，idle | 未被坏文件阻断 |
| section 数 | 43 | 与正常情况一致 |
| 全部 order 有限 | 是 | 冻结路径正常 |
| `deployment:persona-suffix` | 11094 字符，sha `7d7e98ab33599dd6` | **回退到内置文本** |
| `deployment:persona-prefix` | sha `b59735913691c8b2` | 内置，未变 |

## 「记一条警告」如何证明

虚拟 DSH 里插件日志没有落盘：把整个虚拟 home（排除 node_modules/skills）的 `.log/.json/.jsonl/.txt` 全搜过，`persona source` 与 `Deep PTC:` 都**零命中**；`dsh.log` 里只有宿主自己的 `dsh:` 前缀日志。宿主没有把 `ctx.logger.warn` 写进文件，所以这条验收不能靠翻日志。

改为**集成测试**证明（`test/persona-build.test.mjs`，直接驱动 `buildPreset`，宿主 logger 作为观察点）：

- `a broken persona document costs one warning and the preset still builds on the bundled text`：
  - 一次构建 → `persona source …` 警告**恰好 1 条**，且文案含 `is not valid JSON`；
  - 预设的 persona 行仍等于内置 `prefix`/`suffix`；
  - 再构建一次 → 警告数仍为 1（按相同文案去重，设置变更/每个会话都会重建，不能刷屏）。
- `a readable persona document reaches the preset without a warning`：好文件 → suffix 生效、prefix 保持内置、零警告。

## 「只影响新会话」

- 冒烟 A 的会话 `session-8b35d2f6…` 在两次改配置 + 两次重启之后重新读取，提示词仍是内置 suffix（11094 字符，sha `7d7e98ab33599dd6`）——已经发出的系统提示不会被追溯改写。
- 机制上由宿主预设注册表的修订保留保证：`lib/core/lifecycle.mjs` 的注释写明「The registry retains revisions used by old sessions」，换世代只影响之后新建的会话。
- **未验证**：两个会话同时在线时改设置、旧会话继续用旧世代的实时对照。本环境的配置变更通过重启生效（重启即结束会话），这条留到 SHA-11 若需要再补。
