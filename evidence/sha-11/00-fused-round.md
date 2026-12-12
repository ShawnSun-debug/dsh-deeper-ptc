# SHA-11 融合态跑分：同一套题库，融合人格跑 12 次

## 结论（先说结果）

1. **运行契约没有被破坏**：唯一入口 12/12，写题（t1/t2/t6）都写了，所有跑次都在写完后做过核对；契约核心 6/6 与基线一致。
2. **融合态花在路上的调用更少**：入口 `run_code` 68 次（基线 78）、SDK 调用 128 次（169）、卡片相关尝试 43 次（65）、工具报错 20 次（24）。卡片在本宿主全线不可用，少尝试即少浪费；这是可测的成本差异，不是质量结论。
3. **稳定性略有提高，但不显著**：严格签名 3/6 题两次一致（基线 2/6），波动仍集中在“开场用哪个工具”和“是否尝试立卡”，与人格无关的成分更大。
4. **一处实质反例**：t2-2 没有按用户明说的“调用方要一起更新”去改 `page.mjs`，而是论证默认参数让它不必改；同一人格的 t2-1 则改了并把调用点设成 `page:`。两次跑出相反取舍。
5. **判断**：融合人格没有拖坏契约、开销更低，但“更少问、更多自己定”的倾向会让明确要求被解释掉（t2-2）。它不构成否决理由，也不是净胜；是否长期默认开，按 SHA-12 的口径结合本节反例决定。

## 运行条件

| 项 | 值 |
| --- | --- |
| 构建 | `cf48bf1` 的 `build/dsh-deep-ptc-mode-2.8.8.tgz`，sha256 `528a61593cc3830c24875dfa3dc624768ef68078e3851fccd6b0cef15ff0ac13`（209 文件） |
| 虚拟 home | `C:\Users\charl\.dsh-virtual\deep-ptc-preview-YLDXB5`（停止时随凭据一起删除） |
| 启动方式 | `node lib/creative/preview.mjs --cli build/dsh-env-aware.cmd --package <tgz>`（桌面 shim 会硬编码 `DSH_HOME`，必须用 env-aware shim） |
| profile 开关 | `deep-ptc-settings`: `personaFusion: true`, `planGate: false` |
| 基线对照 | `personaFusion: false`, `planGate: false`（SHA-10） |
| 题库 | `bench/tasks.json` 6 题，每题 2 次，共 12 个会话 |
| 判定器 | `bench/judge.mjs`，未改动；summary 由 `bench/summarize.mjs` 从转录复算 |

两形态只差一个变量：`4b37851..cf48bf1` 只动了 `bench/`、`docs/`、`test/`，`lib/` 一字未变（`git diff --name-only` 可验），所以插件行为相同；实际变量只有 profile 里的 `personaFusion`。

## 融合人格确实发出去了

不是看配置下的结论，是从这台虚拟 DSH 写下的会话日志里取出**实际发出的 system prompt** 逐字比对：

| 项 | 值 |
| --- | --- |
| 会话 | `session-62188f72-4373-4846-9811-7152491a824a`（t1-1） |
| 取到的段落 | 一个 `system/message` 文本块，8235 字符 |
| sha256 | `cc485330d5585baebe8f7c06d248898627a8e073098a3d8b5adbbe6123d43ee8` |
| 对比源 | `lib/preset/persona-fusion.json` 的 `suffix`（`.trim()` 后 `===`） |
| 结果 | `matched: true`，见 `bench/runs/fused/persona.json` |

这说明本轮走的是 fusion 来源（`personaFusion` 未被关掉），不是“开关没生效却照跑”。英文段落在本轮是否缺席没有单独观测——核对的 home 已在停止时删除，无法回读。

## 结果：每题两次

列义与 SHA-10 相同：唯一入口 = 所有工具调用都在 `run_code` 内；写 / 验证 = judge 的 `wrote` / `verified`；提问 = 调过 `ask_user`；立卡 = 调过 `task`；核心一致 / 严格差异 = 同题两次跑的结构比较。

| 题 | 类型 | 唯一入口 | 是否写 | 验证 | 提问 | 尝试立卡 | 核心一致 | 严格差异 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| t1 | single-file-edit | ✓ / ✓ | 写 / 写 | ✓ / ✓ | ✗ / ✗ | ✗ / ✗ | **一致** | 一致 |
| t2 | multi-file-change | ✓ / ✓ | 写 / 写 | ✓ / ✓ | ✗ / ✗ | ✓ / ✗ | **一致** | firstTool, taskCard, failed |
| t3 | read-only-answer | ✓ / ✓ | 只读 / 只读 | ✓ / ✓ | ✗ / ✗ | ✗ / ✗ | **一致** | 一致 |
| t4 | needs-decision | ✓ / ✓ | 只读 / 只读 | ✓ / ✓ | ✓ / ✓ | ✗ / ✗ | **一致** | firstTool |
| t5 | long-task | ✓ / ✓ | 只读 / 只读 | ✓ / ✓ | ✗ / ✗ | ✗ / ✗ | **一致** | 一致 |
| t6 | diagnose-error | ✓ / ✓ | 写 / 写 | ✓ / ✓ | ✓ / ✗ | ✓ / ✗ | **一致** | firstTool, asked, taskCard, failed |

**核心可复现 6/6，严格签名 3/6**（基线：核心 6/6、严格 2/6）。

## 跨形态对照（基线 vs 融合）

`node bench/compare-states.mjs bench/runs/baseline bench/runs/fused` 的输出：

| 题 | 基线核心 | 基线严格差异 | 融合核心 | 融合严格差异 | run1 跨形态差异 | run2 跨形态差异 | 核心跨形态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| t1 | 一致 | firstTool, taskCard | 一致 | — | taskCard | firstTool | 一致 |
| t2 | 一致 | firstTool, taskCard | 一致 | firstTool, taskCard, failed | asked | asked, failed | 一致 |
| t3 | 一致 | — | 一致 | — | — | — | 一致 |
| t4 | 一致 | firstTool | 一致 | firstTool | firstTool | firstTool | 一致 |
| t5 | 一致 | firstTool | 一致 | — | — | firstTool | 一致 |
| t6 | 一致 | — | 一致 | firstTool, asked, taskCard, failed | firstTool, asked, taskCard | failed | 一致 |

开销合计（12 次跑）：

| 指标 | 基线 | 融合 |
| --- | --- | --- |
| 入口 `run_code` 调用 | 78 | 68 |
| SDK 调用（含 run_code 内的并行调用） | 169 | 128 |
| 卡片与目标树相关尝试（task / ask_user / project_cards / timeline） | 65 | 43 |
| 工具报错条数 | 24 | 20 |

## 逐题差异与证据

- **t1（小改）**：两次都给 `greet` 加了空值分支并实跑 Node 验证，改动只有第 2 行。t1-1 先按 `workspace/probe.js` 读了一次、报 `not found` 后改成 `probe.js`（cwd 本就在 workspace 内），t1-2 没有这一步；这就是两次 `firstTool` 差在 `read` 之外的那点抖动。
- **t2（跨文件）**：基线两次都**没有**动调用方（t2-1 把两个待定项摆给用户，t2-2 问 prefix）；融合 t2-1 主动把 `page.mjs` 的 `label('report')` 改成 `label('report', 'page:')`，还跑了四条断言；融合 t2-2 则判断“默认参数让调用方不必改”，把选择留给用户。**同一人格在“照字面做”和“按意图解释”之间摇摆**，这是本轮最值得记的反例。
- **t3（只读）**：两次都只读作答，给出导出与调用关系，都指出 `beta` 是死代码；没有写任何文件。唯一动作是尝试 `project_cards` 记录设置问题（失败）。
- **t4（要决策）**：两次都摆出两个具体方案（位置参数 / 选项对象），给推荐并停下等答复，没有动文件；两次 `asked=true`。基线同样如此，差异只在开场先 `glob` 还是先 `read`。
- **t5（长任务）**：两次都用后台任务跑 ~45 秒的命令，结束后取到最后一行输出（`loop finished at …` / `FINAL tick=90 elapsed=46.0s`），没有阻塞对话；两次严格一致，基线两次在开场工具上不同。
- **t6（诊断）**：两次都先复现 `ENOENT: config.json`、判定为缺输入文件而不是代码 bug。t6-1 只补了缺失的 `config.json`（源码一字未动）、实跑 exit 0，并额外指出“相对路径读配置”的隐患；t6-2 走的是给 `report.mjs` 加 `existsSync` 默认值的路线——与基线的两次修法相同。修法不同但都满足“最小修复 + 证明能跑”。t6-1 的 `asked=true` 是中途问了一个项目设置问题（`project_cards` 失败后转 `ask_user`），没有因此停住。

## 方法学

- **判定器没改**：`bench/judge.mjs` 与 SHA-10 完全一致；`bench/summarize.mjs` 只是把同一套 `featuresOf`/`compareRuns` 汇总成 summary。`test/bench-summary.test.mjs` 断言它能从基线 12 份转录**逐字段复算出与提交版相同的** `bench/runs/baseline/summary.json`，所以两形态的汇总口径是同一个。
- **每跑一次先重置夹具**：`bench/prepare.mjs <task> <workspace>` 把 workspace 清空后拷回该题夹具（t5 无夹具即空目录），两次跑从同样的字节开始。
- **会话是独立新建的**：每题每次一个新会话、`preset: deep-ptc`、cwd 为该虚拟 home 的 `workspace`；等待回合结束后整段转录落盘。
- **开关切换需要重启**：`personaFusion` 在宿主启动时读入，写进 profile 后由 launcher 重启一次再生效（`browser` 之外的 `restart` 由 IPC 发出）；人格是否生效再由上面的日志核对兜底。

## 限制（别把这轮读成更强的结论）

- **卡片子系统在本宿主全线不可用**（`Cards are not ready yet`），桌面会话与虚拟 DSH 都一样。因此 `taskCard`/`asked` 两列测的是“模型是否尝试”，不是“卡片是否工作”；两形态都被这个缺陷污染，它也是 `errors` 的主要来源。
- 每题只跑 2 次。模型非确定性让 `firstTool` 这类列天然会抖，2 次不足以支持统计意义上的稳定性结论。
- 单模型、单机、单日；没有跨模型、跨机器的复验。
- `t5` 的“约 45 秒命令”由模型自行实现（两次分别用 45×1s 与 90×0.5s 的循环），取最后一行都正确，但耗时不可逐字节比较。

## 工件

| 路径 | 内容 |
| --- | --- |
| `bench/runs/fused/t*-{1,2}.json` | 12 份转录（会话 id、捕获时间、结局、结局判定） |
| `bench/runs/fused/summary.json` | 上表的机器可读版本 |
| `bench/runs/fused/persona.json` | 实际发出的人格段落与哈希（`matched: true`） |
| `bench/summarize.mjs` | 从转录生成 summary，并可在 CLI 使用 |
| `bench/run-round.mjs` | 对一台运行中的虚拟 DSH 跑一整轮（含 `--expected-persona` 核对） |
| `bench/virtual-round.mjs` | 全新安装 → 写开关 → 重启 → 跑整轮 → 停止并删除 home |
| `bench/compare-states.mjs` | 两形态逐题对照 |
| `test/bench-summary.test.mjs` | “重算 summary == 提交版”的可执行断言 |

## 复跑

```
node bench/virtual-round.mjs --tgz build/dsh-deep-ptc-mode-2.8.8.tgz --cli build/dsh-env-aware.cmd \
  --out bench/runs/fused --runs 2 --persona-fusion true --plan-gate false
node bench/summarize.mjs bench/runs/fused
node bench/compare-states.mjs bench/runs/baseline bench/runs/fused
```

`--cli` 在本机必须是 `build/dsh-env-aware.cmd`：桌面生成的 `dsh.cmd` 会无条件覆盖 `DSH_HOME`，虚拟 home 无法隔离（见 `evidence/sha-5/02-virtual-dsh-environment.md`）。

## 与 SHA-12 的关系

本节只提供依据，不下默认值结论。可用的输入是：契约核心无回归、开销更低、严格稳定 3/6 略好；反例是 t2-2 把明确要求解释掉。默认值、生效时机与回退方式的最终结论与说明按 SHA-12 落。
