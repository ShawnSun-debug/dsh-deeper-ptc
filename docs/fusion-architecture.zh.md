# 融合插件架构（v1 设计）

> **历史文档（v1 融合架构设计，已被 3.x 取代）**：本文是早期方案，不是当前实现说明。现状以 [README.md](../README.md) 与 [CHANGELOG.md](../CHANGELOG.md) 为准。已知变化：计划闸门、深度创造模式、虚拟 DSH 与 TUI 后来都已实现，Deep Group 已在 3.1.0 移除；包名是 `dsh-deeper-ptc`（不是 `dsh-fusion`），HTTP 路由是 `/deeper-ptc/*`（不是 `/fusion/*`）。

目标：把 Deeper PTC 的功能搬进**一个独立插件**，去掉 preset 依赖之外的品牌名，卡片只保留 `ui_card` 一个入口。
范围决定（用户 2 轮确认）：卡片、任务系统、深度睡眠、项目卡、执行环境、后台任务可达性、工具管理、技能管理、通知/音效/手机端、设置页、输出文件/SSH、上下文自由管理。
不做：计划闸门、深度创造模式、虚拟 DSH、Deep Group、TUI（要就加）。

---

## 1. 载体：一个包，两种身份

```
dsh-fusion/                     ← 新包名，包里不出现 deeper-ptc
  package.json                  dsh.bundle.patch → cordis.patch.yml
  cordis.patch.yml              只插一行：fusion-core（profile 插件）
  lib/
    index.mjs                   profile 插件入口：发布预设 + 挂各层
    preset/                     预设生成（从本机官方 ptc 继承，追加我们的行）
    cards/ questions/ tasks/ project/ sleep/ environment/ notify/ context/
    tools/ skill/ settings/
  src/client/                   web 客户端（面板、设置页、弹窗）
  locale/ zh.json en.json
```

**为什么不是静态预设**：执行环境（auto / pwsh / bash / wsl / zsh / 自定义路径）需要按设置重建执行器行。预设必须动态生成，所以由 `fusion-core` 在启动和设置变化时通过 `agentPresets` 发布。

**风险与对策**：之前 fork 包被宿主在启动时当「孤儿预设插件」卸掉。我们保留同一机制，但：
- 包名不再落进任何已知清单；
- 预设发布失败时 `fusion-core` 写一条 error 级日志并在面板显示，不静默；
- 启动自检：包已装且预设不在注册表 → 明确报错，而不是等用户发现。

---

## 2. 卡片：只保留 `ui_card`

`ask_user` 工具删除。所有卡片（展示、提问、任务、项目、通知）走同一个工具：

```js
ui_card({
  id,                       // 同一 id 重发 = 更新
  kind: 'display' | 'question' | 'task' | 'project' | 'notice',
  title, tone, size,        // half | third | full
  blocks: [ ... ],          // 13 种块：stats rows progress bars line donut steps table tags text choice field callout
  actions: [{ id, label, style, submit }],
  fields: [{ name, label, kind, value }],
  answering, values,        // 回答内部卡（子代理提问），取代 answer_subagent
})
```

- **等待规则**：`kind: 'question'` 或带 `actions`/`fields` → 等待；纯展示 → 立即返回。
- **提问卡**：`kind:'question'` + `choice`/`field` 块；单选、多选、短文本、可标推荐。
- **子代理问答**：子代理发 `ui_card` 到主代理（内部卡），主代理用 `ui_card({ answering, values })` 回答。`answer_subagent` 工具不再注册。
- **工具描述要短**：详细块说明留在按需技能里（`fusion-card-examples`），避免每次请求都带长 schema。

取舍：单一工具的参数表比原来大；换来一种等待语义、一本账、一条渲染路径、界面只有一个「问」的入口。

---

## 3. 任务系统怎么和单卡结合

任务卡是 `kind:'task'` 的**状态机拥有的卡**：模型不能手写任务卡正文，只能调 `task` 工具改状态，宿主渲染。

状态：`draft → confirming → confirmed → working → adjusting → accepting → done | dropped`

- `task { op: 'create' | 'update' | 'confirm' | 'adjust' | 'accept' | 'finish' | 'drop' }`
- 确认卡、调整卡、验收卡都由状态推导，`ui_card` 只负责显示同一份数据
- **硬门禁**：`confirmed` 之前，写文件/shell/apply_patch 在代码层被拒（复用 fork gate）
- 档案：完成后写入项目卡（第 5 节）

这样「结合」不是把任务塞进卡片 schema，而是让卡片成为状态机的一个视图。

---

## 4. 深度睡眠

沿用 fork 语义：批量一次问完 → 确认 → 无人值守跑到完成；轮次预算；任何真实用户消息撤销 goal 回到门禁。

与单卡结合：深睡确认卡 = `kind:'notice'`；批量提问卡 = 一张 `kind:'question'` 带多个 `field`。

---

## 5. 项目卡

`project_cards` 工具保留（它是项目记忆的 CRUD，不是对话卡片）。

- 每工作区一份 `PROJECT-CARDS.md`：规则卡（不可改）+ 记录卡
- 提案 → `ui_card kind:'project'`
- 面板页签 + 跨文件夹访问树
- 命令 `/project`（显示名「项目」）

---

## 6. 执行环境

**自动探测表**（按平台）：
- Windows：PowerShell 7（`Program Files\PowerShell\7\pwsh.exe`）、Windows PowerShell 5.1、Git Bash（`Program Files\Git\bin\bash.exe`）、WSL 发行版（`wsl -l -q`）
- macOS/Linux：`/bin/zsh`、`/bin/bash`、`/usr/bin/fish`（存在才列）

**选择**：`auto` 按平台默认 + 存在性回退；也可固定某个 shell 或手填绝对路径；WSL 另选发行版。
**落点**：设置页下拉 + 手填框；侧边面板快速切换；切换后重建预设（新会话生效，旧会话保留租约）。

---

## 7. 命令（去品牌）

| 命令 | 显示名 | 作用 |
| --- | --- | --- |
| `/tools` | 工具管理 | 列出工具与来源、开关、屏蔽项、重置 |
| `/skills` | 技能管理 | 逐个技能「模型可见」开关 |
| `/project` | 项目 | 项目卡与提案 |
| `/sleep` | 深度睡眠 | 状态与开关 |
| `/card` | 卡片 | 处理等待中的卡片（TUI/命令回退用） |

命令名不带 `deeper-ptc-`；内部事件、路由（`/fusion/...`）、技能前缀（`fusion-*`）同样去品牌。

---

## 8. 上下文自由管理（新增）

给模型一个 `context` 工具，自己决定上下文里放什么：

```js
context({
  op: 'list' | 'append' | 'drop' | 'restore' | 'pin' | 'replace' | 'compact',
  name, text, confirm,
})
```

- `list`：返回各段（名称、来源、字符数、能否移除、是否 pin）
- `append`：追加一条跨轮常驻说明（**唯一不破坏前缀缓存的操作**）
- `drop` / `restore`：临时移除/恢复某段
- `replace`：改写某段（系统段默认拒绝，需要 `confirm: true`）
- `pin`：压缩时保留
- `compact`：主动请求压缩，附带摘要

**代价必须显式**：除 `append` 外，返回里带 `cacheInvalidated: <估算 token>`，让模型自己权衡。默认 append-only。

---

## 9. 设置页 / 面板 / 通知 / 输出与 SSH

照搬 fork，去品牌：

- 设置页三页签：基本 / 技能 / 卡片；功能树开关；环境与路径；诊断
- 侧边面板：环境、深睡、任务、后台任务、输出文件、SSH、工具、项目卡、访问树；可拖宽；胶囊三位置
- 通知：等待音、完成音、音量、自定义音频选段、弹窗三档、弹窗直接作答
- 手机端：卡片镜像与作答

---

## 10. 命名与兼容

- 包 `dsh-fusion`，预设 id `ptc-fusion`，显示名「融合」
- 宿主事件/存储 key 前缀 `fusion:`；HTTP 路由 `/fusion/*`
- 不修改、不依赖 `dsh-claude-preset` 与 `dsh-deeper-ptc-mode`

---

## 11. 分期与验收

| 期 | 内容 | 验收（机器判定） |
| --- | --- | --- |
| P0 | 包骨架、改名、动态发布预设 | 装后 `list_plugins` 有行且 `fiberPhase=active`；注册表出现 `ptc-fusion`；重启后仍在 |
| P1 | `ui_card` 单卡 + 提问合并 + 等待闸门 | 发提问卡→下一步停住→作答后继续；`ask_user` 不在工具表 |
| P2 | 任务状态机 + 硬门禁 + 深睡 | 未确认时写文件被拒；深睡跑完一轮 |
| P3 | 项目卡 | 建项目卡文件、提案卡、归档 |
| P4 | 环境 + 两条管理命令 | 探测到本机 shell；`/tools` `/skills` 可用 |
| P5 | 通知/音效/设置页/面板 | 面板出现；点卡片有音；设置项生效 |
| P6 | 输出文件/SSH | 产物可点开；SSH 别名列出 |
| P7 | `context` 工具 | `list`/`append`/`drop` 生效，`append` 标 `cacheInvalidated: 0` |

每期独立可验收，前一期的检查进 `npm run check`，不允许回退。

---

## 未决

- 包名最终叫 `dsh-fusion` 还是别的（可改，改名成本只在 P0）
- 预设显示名是否仍叫「融合」
- 虚拟 DSH / Deep Group / 创造模式 / TUI 要不要（现在按不做）
