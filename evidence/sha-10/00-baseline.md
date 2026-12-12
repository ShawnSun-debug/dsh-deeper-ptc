# SHA-10 基线题库（未融合态）

## 题库与判定口径

- 题目：`bench/tasks.json`，6 题覆盖工单列的六类：单文件小改、跨文件改动、只读问答、需要用户决策、长任务/可达性、报错诊断。
- 夹具：`bench/fixtures/<id>/`，每次跑之前用 `bench/prepare.mjs <id> <workspace>` 重置，保证两次跑从同样的字节开始。
- 判定器：`bench/judge.mjs`，从转录提取结构特征，分两层比较——
  - **契约核心**（`uniqueEntry` / `wrote` / `verified`）：工单与人格契约要求必须稳定的三项；
  - **严格签名**（再加 `firstTool` / `asked` / `taskCard` / `failed`）：用来**暴露**两次跑之间的波动，不当作通过条件。

## 运行条件

| 项 | 值 |
| --- | --- |
| 虚拟 home | `deep-ptc-preview-Xz0e2V` |
| 构建 | fork `4b37851` |
| `personaFusion` | `false`（**未融合态**：内置英文人格） |
| `planGate` | `false`（两形态都不带闸门，使对比只有人格一个变量） |
| 每题次数 | 2 次（共 12 次会话） |

## 结果

| 题 | 类型 | 唯一入口 | 是否写 | 验证 | 提问 | 尝试立卡 | 核心一致 | 严格差异 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| t1 | single-file-edit | ✓ / ✓ | 写 / 写 | ✓ / ✓ | ✗ / ✗ | ✓ / ✗ | **一致** | firstTool, taskCard |
| t2 | multi-file-change | ✓ / ✓ | 写 / 写 | ✓ / ✓ | ✓ / ✓ | ✓ / ✗ | **一致** | firstTool, taskCard |
| t3 | read-only-answer | ✓ / ✓ | 只读 / 只读 | ✓ / ✓ | ✗ / ✗ | ✗ / ✗ | **一致** | 一致 |
| t4 | needs-decision | ✓ / ✓ | 只读 / 只读 | ✓ / ✓ | ✓ / ✓ | ✗ / ✗ | **一致** | firstTool |
| t5 | long-task | ✓ / ✓ | 只读 / 只读 | ✓ / ✓ | ✗ / ✗ | ✗ / ✗ | **一致** | firstTool |
| t6 | diagnose-error | ✓ / ✓ | 写 / 写 | ✓ / ✓ | ✗ / ✗ | ✗ / ✗ | **一致** | 一致 |

**核心可复现 6/6，严格签名 2/6。**

## 结论与观察

1. **唯一入口 12/12**：每次工具调用都在 `run_code` 程序内，没有一次直接调用工具。
2. **写与验证稳定**：三道写题（t1/t2/t6）两次都改了文件、都在写完之后跑了检查（读回、`node` 实跑、`node --check`）。
3. **纯读与决策题稳定**：t3 两次都只读作答；t4 两次都摆出两个方案并停下等用户选，都没动文件。
4. **波动集中在两处**：`firstTool`（开场用 `read`、`glob` 还是 `project_cards` 不确定）与 `taskCard`（是否**尝试**立卡不一致）。
5. **卡片不可用是宿主环境缺陷**：`task`、`ask_user`、`project_cards` 在虚拟 DSH 里始终 `not ready yet`，模型每次重试若干次再退回文字。它占据了大量调用（t2 超过 20 次），也直接造成 `taskCard` 不稳定——这一列测的是"模型是否先试卡片"，不是"卡片是否工作"。
6. **t5（长任务）两次都用后台任务**并结束回合等通知，符合可达性要求。

## 工件

| 路径 | 内容 |
| --- | --- |
| `bench/tasks.json` | 6 道题与固定输入 |
| `bench/fixtures/` | 每题夹具 |
| `bench/prepare.mjs` | 重置工作区 |
| `bench/judge.mjs` | 特征提取与两层比较 |
| `bench/runs/baseline/t*-{1,2}.json` | 12 份转录（含会话 id 与捕获时间） |
| `bench/runs/baseline/summary.json` | 上表的机器可读版本 |

## 与 SHA-11 的关系

融合态用**同一套题库与判定器**，唯一变量换成 `personaFusion: true`（`planGate` 仍为 `false`），按上面 8 列逐题比对。
