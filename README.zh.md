# Deeper PTC

[English](README.md) · MIT · **4.0.5**

[更新日志](CHANGELOG.md) · [兼容性](COMPATIBILITY.md) · [测试报告](TEST_REPORT.md)

Deeper PTC 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 上的一种智能体模式。它把一段对话变成你能看懂、也能改向的工作：模型先计划再动手，先问清真正含糊的地方，把你提的要求按你自己的话记成编号条目，得到你确认之后才改文件。它需要你决定的每一步都以卡片送到你面前；卡片在等你时，整段对话也一起等。

本仓库从同一份内核发布两个包：**`dsh-deeper-ptc`**（本页）与终端包 **`dsh-deeper-ptc-tui`**。

## 它从哪来

上游是 **[`dsh-deep-ptc-mode`](https://github.com/lishize20040802-rgb/dsh-deep-ptc-mode)**（npm `dsh-deep-ptc-mode`，当前 **2.9.9**），同一位作者做的 Deep PTC 模式。Deeper PTC 不是重写：它沿用同一份内核，在本仓库的 `fusion` 分支上改名、同步到上游 2.9.9，并叠加了下面这些工作。

| | 上游 `dsh-deep-ptc-mode` | 本仓库 `dsh-deeper-ptc` |
| --- | --- | --- |
| 包名 | `dsh-deep-ptc-mode`，最新 2.9.9 | `dsh-deeper-ptc`，另立版本线（4.0.5） |
| 内核 | Deep PTC 模式 | 同一份内核，起点是 2.8.8 那条线，同步到 2.9.9 |
| 人格 | 官方 PTC 人格 | 另有**融合人格**，开关 `personaFusion`，默认开 |
| 计划闸门 | 无 | **改文件之前要你批准计划**，开关 `planGate`，默认开 |
| 宿主支持 | 逐版跟进 | 按能力解析，并对 **0.2.2-rc.1 → 0.3.0-rc.4** 做断言 |
| 卡片层 | — | 热更新后不再失联：重试、共享运行时、失败原因落盘 |

### 我们在上游之上做了什么

**融合人格。** 上游用的是官方 PTC 人格。本分支把一套 Claude Code 风格的人格映射进中文 Deep PTC 骨架，放在 `personaFusion` 开关后面（`lib/preset/persona-fusion.json`），默认开启；`personaFusion: false` 就退回官方人格。它是跑过分的，不是写完就算：同一套六题题库，开关打开与关闭各跑 12 次，融合态的调用更少（入口 `run_code` 68 次对 78 次，SDK 调用 128 次对 169 次），运行契约保持一致——数字与那一次「人格把用户明说的要求解释掉」的反例都在 `evidence/sha-11/00-fused-round.md`。

**计划闸门。** 上游允许模型自己决定何时开始改。这里，会改文件的工作要等你批准计划（`planGate`，默认开）。优先级规则写进了提示词，让模型陈述它而不是自行猜测——`evidence/sha-9/` 里有冒烟记录，也包括那次闸门被忽略的版本。

**宿主兼容按能力判定，不看版本号。** 上游绑定在某个发布上。本分支解析宿主实际提供了什么：写入函数在 alpha 线上从 `@deepseek-ai/dsh-session` 搬到了 `@deepseek-ai/dsh-session-store`，工具注册表换了形状，`dsh-session/surface` 子路径被删。`lib/core/host-records.mjs` 取第一个真正导出该函数的包，宿主以后再搬，只需要一行而不是重写。六个宿主各有一份导出表快照，并在 `test/host-matrix.test.mjs` 里断言。

**能活过热更新的卡片层。** 改插件代码会让它的层在宿主重新提供服务的过程中被重挂载。以前失败一次的层会整场会话都不再启动，表现就是「卡片未就绪」，只能重启应用。现在层会等服务就位、按退避重试、遵守宿主对 effect 的契约、用 `globalThis` 共享状态让新旧模块看到同一份，真失败时把原因写进 `~/.dsh/logs/deeper-ptc-layers.log`。

**共享看板。** 每个工作区的 Deeper PTC 对话共用一块看板，入口是 `board` 工具和面板里的「共享看板」区块。对话在上下文快用完或需要交接时，把自包含的票据发到看板（标题、背景、要做什么、验收）；同工作区的其他对话可以列出、领取、更新、完成。领取前模型须先问用户，提示词要求用看板票据代替交接文档，项目卡里只留一条指针。票据存 `$DSH_HOME/storages/deeper-ptc-shared-board.json`，按工作区根目录隔离并带修订号冲突检查，`sharedBoard` 默认开启（挂在 `projectCards` 之下）。面板区块沿用上游团队进度的视觉层级，新浏览器默认把整个面板放到右侧边栏。

### 上游同步与还没并进来的

内核起点是上游 2.8.8。上游 2.9.2、2.9.6、2.9.7、2.9.8 及 2.9.9 的非 Deep Group 修复（卡片草稿会话隔离、跨入口同步提交锁、长对话 ledger 渲染索引、卡片按钮命令一次性穿越 `CARD_WAITS` 门禁）已同步到 `fusion` 线上，并补入了本仓此前仍缺的 2.9.0 / 2.9.1 修复；上游线跟到 **2.9.9**。

未并入的部分：本仓 3.1.0 已移除 Deep Group，所以 2.8.9 的 Codex 追加、2.9.0 的团队进度与桥接身份、2.9.5 的负责人/评级/容量，以及 2.9.9 新增的 Group System 团队调度、对话内团队授权卡与广播回执都没有进来。另有上游的 RC-only 宿主限制与 `isSide` 只读边聊、子代理 `run_code` SDK 隐藏 sandbox 参数（`delegatedRegistry`）、面板/TUI 的暂停恢复与「取消任务」按钮、在 fold 中同步作废等待卡（本仓沿用 `session/event` 的 unanswered 机制）。输入框粒子特效（`watchFx`）在本仓保持移除。本页写的都是本分支实际做的事。

## 环境要求

- Node.js **24** 或更高。
- DeepSeek Harness **0.2.2-rc.1** 或更高。卡片与记录链路的断言覆盖 0.2.2-rc.1、0.2.2-rc.5、0.2.3-alpha.4、0.3.0-alpha.1、0.3.0-rc.1、0.3.0-rc.4 六档。

## 安装或升级

```js
plugin_manager({ action: "install_bundle", target: "dsh-deeper-ptc@4.0.5" })
// 或者从本地检出、本地压缩包安装：
plugin_manager({ action: "install_bundle", target: "C:\\path\\to\\dsh-deeper-ptc" })
```

装同一个包就是升级。装完如果设置卡没出现，重载宿主插件或重开应用。

## 配置

设置写在当前 profile 的 Cordis patch 里：

```yaml
- id: deeper-ptc-settings
  config:
    environment: auto       # auto | fl-bash | wsl | powershell | zsh | bash
    wslDistribution: ''     # 留空用 Windows 默认发行版
    shellExecutable: ''     # 留空沿用官方查找
    personaFusion: true     # false 退回官方 PTC 人格
    planGate: true          # false 允许不经批准直接改文件
    sharedBoard: true       # false 关闭工作区共享看板与 board 工具
```

Windows x64 上，`auto` 会选择内置的 `fl_bash` 执行环境：由 `flash-sh.exe` 驱动的 Bash 兼容 `fl_bash` 工具（fl-bash 1.0.6，取自 dsh-flash-presets v0.4.2）。Windows ARM64 保持 PowerShell，macOS 保持 Zsh，Linux 保持 Bash；显式选择不变。详见[第三方声明](THIRD_PARTY_NOTICES.md)。

功能开关是一棵树——卡片、提问卡、任务系统、深度睡眠，以及挂在项目卡下的共享看板——默认全开。关掉父级会保留你对子级的选择。设置页用带版本号的原子写入，优先用它而不是手改文件。

## 你能得到什么

- **每一步都有卡片。** `ui_card` 发展示卡、提问卡、通知卡；`task` 与 `project_cards` 负责长期存在的那些。卡片对两边都有意义：你看一张卡，模型读到 id、来源与状态。
- **任务系统。** 先问清含糊处，再把你的目标、要求与验收条件按你的原话记成编号条目。你确认后才开工；中途删改工作量会走一张调整卡，新旧并排给你看。
- **项目卡。** 跨越单次对话的约定与已完成任务，存在工作区里。
- **共享看板。** 对话之间交接用的工作项：一个对话发布票据，同工作区的其他对话可以看见并领取；任务卡仍留在对话内。
- **深度睡眠。** 一次问完所有悬着的问题，然后让模型自主工作到你定的目标完成为止。
- **虚拟 DSH。** 一个隔离的 Harness，装上你的插件供你测试，不影响你正在用的那个。
- **执行环境。** `fl_bash`（Windows x64 默认）、PowerShell、bash、zsh、WSL，或你指定的 shell。
- **按需加载的技能与工具。** 本插件与宿主能加载的技能都列在设置里，各自有模型可见性开关；工具在任务需要时才加载。
- **面板、音效、产出文件。** 侧栏看运行状态，提示音可以换成你自己的，模型产出的文件可直接取用。

**任务卡闸门能看什么、看不到什么。** 闸门会按同一张白名单检查每一次工具调用；`run_code` 在确认前仍可用，只因为它是调用工具的入口：程序里的每一次工具调用都会再按同一张许可表检查一遍。程序自己直接调用的 Node 文件与进程 API（`node:fs`、`node:child_process` 等）仍然禁止；任务卡未确认时，闸门还会对 `run_code` 的程序文本做静态检查，明显直接访问 Node 的写法（`node:` 导入、`require`、动态 `import()`、`eval`、`new Function`、`fetch(` 等）会在程序运行前被拒绝。这只是静态 lint，不是安全边界：间接或混淆过的写法仍可能绕过，插件也拦不住它们（程序一旦跑起来，Node 调用无从拦截）——这一条靠模型守规则，不是一把锁。真正的强制需要宿主配合：在任务卡未确认时，宿主必须禁止程序访问文件与进程，或者干脆不放行 `run_code`。

## 兼容性

<!-- host-matrix:start -->
| 宿主 | 卡片与记录链路 | `dsh-session/surface` |
| --- | --- | --- |
| 0.2.2-rc.1 | 写入函数在 `dsh-session` | 有 |
| 0.2.2-rc.5 | 写入函数在 `dsh-session` | 有 |
| 0.2.3-alpha.4 | 写入函数在 `dsh-session-store` | 无 |
| 0.3.0-alpha.1 | 写入函数在 `dsh-session-store` | 无 |
| 0.3.0-rc.1 | 写入函数在 `dsh-session-store` | 无 |
| 0.3.0-rc.4 | 写入函数在 `dsh-session-store` | 无 |
<!-- host-matrix:end -->

这份矩阵能发现包搬家、子路径消失、导出增删；发现不了「函数名没变但调用方式变了」——那要靠端到端跑分（`bench/host-matrix.mjs`）和真实会话。

会重排、替换或裁剪上下文的插件（billion-context 一类压缩插件、`dsh-claude-style`）不支持；只读取或展示上下文的插件没问题。细节见 [COMPATIBILITY.md](COMPATIBILITY.md)。

## 终端包

`dsh-deeper-ptc-tui` 用同一份内核为 dsh-TUI 构建，并与主包同步发版（本次为 4.0.5-tui，对应主包 4.0.5）。它跳过仅桌面与 Web 的层（通知、音效、DSH Go、Web 路由），并且长期策略上不实现深度创造模式与虚拟 DSH。见 [tui/README.md](tui/README.md)。

## 开发

```powershell
node --test test/*.test.mjs    # 全量测试
npm run check                  # 契约、预设、可达性、客户端与兼容性检查
```

本仓库的结论都有 `evidence/` 下的文件支撑：宿主矩阵在 `evidence/host-compat/`，卡片链路在 `evidence/cards/`，热更新与层在 `evidence/hot-update-layers/`，跑分轮次在 `evidence/sha-*/`。

## 许可

MIT。上游是 [lishize20040802-rgb](https://github.com/lishize20040802-rgb) 的工作；本分支保留这条来源，并在其上叠加了上面描述的改动。
