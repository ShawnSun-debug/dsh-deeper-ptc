# SHA-7 冒烟：骨架经 SHA-6 的接缝在真实宿主加载

- 虚拟 home：`C:\Users\charl\.dsh-virtual\deep-ptc-preview-OTTL2S`（同一套安装，`--reuse` 重启）
- 设置：`personaSource: "D:/Inbox/deep-ptc-fusion/lib/preset/persona-fusion.json"`
- 会话：`session-0be6af9f-7c9e-4ecb-8e8b-97342e3dc90b`，预设 `deep-ptc`

## 结果

| 项 | 观测 | 结论 |
| --- | --- | --- |
| section 数 | 43 | 与基线同结构 |
| 全部 order 有限 | 是 | 冻结路径正常 |
| `deployment:persona-prefix` | 164 字符，替换 `{{model}}` 后与融合文件**逐字相同** | 生效 |
| `deployment:persona-suffix` | 7211 字符，与融合文件 `suffix.trim()` **逐字相同** | 生效 |
| suffix 开头 | `## 预算与克制` | 中文融合文本 |

也就是说：`docs/fusion-persona.zh.md` → `lib/preset/persona-fusion.json` → 宿主实际发出的系统提示，这条链路在本机端到端成立。
