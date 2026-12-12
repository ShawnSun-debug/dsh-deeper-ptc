# 宿主兼容：0.2.2-rc.1 → 0.3.0-alpha.1（卡片与记录链路）

## 结论

1. **根因是一个搬家了的宿主函数**：alpha 线把 `appendPluginRecord` 从 `@deepseek-ai/dsh-session` 移到了 `@deepseek-ai/dsh-session-store`。插件取不到它，交互账本装不上，`ledgerRuntime.store` 永远为空，于是 `ui_card`/`ask_user`/`task`/`project_cards` 一律报 `Cards are not ready yet`（任务卡还报 `The task card is not ready yet`）。
2. **影响面不止卡片**：所有记录型功能共用 `sessionRecords()`（账本、任务、项目卡、深睡、技能快照、工具状态、Deep Group），所以它们在 alpha 上一起哑火。
3. **修复按能力回落，不按版本号**：新文件 `lib/core/host-records.mjs` 依次尝试 `dsh-session-store` → `dsh-session`，取到函数即用；两处调用点改用它。宿主以后再搬，只加一行。
4. **验证是三层**：四档宿主导出表快照做离线断言；四档宿主各起一套全新环境跑卡片冒烟；最终产物在桌面 App 的真实 profile 路径上补验四类卡片。
5. **门禁**：`npm run check` 退出 0，`npm test` 592 项全过（新增 5 条兼容单测 + 4 条矩阵断言）。

## 根因证据（解包 core.asar 的导出表）

| 事实 | 0.2.2-rc.1 | 0.2.2-rc.5 | 0.2.3-alpha.4 | 0.3.0-alpha.1 |
| --- | --- | --- | --- | --- |
| `@deepseek-ai/dsh-session` 导出 `appendPluginRecord` | 是 | 是 | **否** | **否** |
| `@deepseek-ai/dsh-session` 导出 `./surface` 子路径 | 是 | 是 | **否** | **否** |
| `@deepseek-ai/dsh-session-store` 存在并导出它 | 不存在 | 不存在 | **是** | **是** |
| `dsh-tools/pipeline`、`dsh-llm`、`dsh-scope`、`dsh-skill` | 在 | 在 | 在 | 在 |

同一族证据：本次跑分的启动日志里 `better-sidebar` 因 `@deepseek-ai/dsh-session/surface` 子路径被删而整行不激活（`evidence` 里引用的 `better-sidebar` 报错）。

快照来源：`scripts/host-fixture.mjs` 从 npm 安装的真实宿主读取，落盘为 `test/fixtures/hosts/<version>.json`。

## 修复

- `lib/core/host-records.mjs`（新文件）：`RECORD_SOURCES = ['@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-session']`，`pluginRecordWriter()` 返回第一个真正导出该函数的包；都没有时抛出列出每一处尝试的错。
- `lib/core/layer.mjs` 的 `sessionRecords()` 改为委托它（这是所有记录型层的公共入口）。
- `lib/creative/virtual-dsh.mjs` 的虚拟 DSH 状态写入改用它。
- 不引入版本判断：RC 与 alpha 走同一份代码，判定依据是「宿主给了什么」，不是「宿主自称哪个版本」。

## 验证一：离线快照（进测试，不进下载）

- `test/host-matrix.test.mjs` 读四份快照断言：每档都能解析到写入函数；写入函数只在一个包里；RC 在 `dsh-session`、alpha 在 `dsh-session-store`；`./surface` 只在 RC。
- `test/host-compat.test.mjs` 断言回落顺序、跳过「包在但没导出」、两者都没有时报出全部尝试、账本经同一解析器取写入函数。

## 验证二：四档端到端（同一份插件代码，构建 `a6ef024a…`）

每档：全新 `DSH_HOME` → 用内置 web 模板生成 profile → 装入插件 → 起 web → 一个会话发同一句话（展示卡 + 提问卡）→ 读转录。

| 宿主 | `ui_card` 成功/调用 | `ask_user` 成功/调用 | not-ready 行 | 回合结局 | 结论 |
| --- | --- | --- | --- | --- | --- |
| `0.2.2-rc.1` | 1/1 | 1/1 | 0 | input-required | 通过 |
| `0.2.2-rc.5` | 1/1 | 1/1 | 0 | input-required | 通过 |
| `0.2.3-alpha.4` | 1/1 | 1/1 | 0 | input-required | 通过 |
| `0.3.0-alpha.1` | 1/1 | 1/2 | 0 | input-required | 通过（提问卡第一次调用被 schema 拒绝后重试成功） |

`input-required` 是正确结局：提问卡在等用户回答。

## 验证三：最终产物（`aaa6df1e…`）+ 桌面 App 真实路径 + 四类卡片

最终包与上面那轮的差别只有一句：删掉 `layer.mjs` 里已不在使用的 `importHost` 导入。重打包后复验：

| 场景 | 结果 |
| --- | --- |
| `0.2.2-rc.1` 全新 home | 通过（`ui_card` 1/1、`ask_user` 1/1、not-ready 0） |
| `0.2.2-rc.5` 全新 home | 通过（1/1、1/1、0） |
| 桌面 App 路径（alpha.4 的 `core.asar` + 真实 desktop profile 副本 + env-aware shim） | 通过（1/1、1/1、0） |
| 桌面 App 路径 · 四类卡片 | 通过：`ui_card` 1/1、`project_cards` 1/1、`task` 2/2、not-ready 0 |

四类卡片为什么分两次跑：提问卡与任务卡都会挂住回合，放进同一句话会互相挡住。基础冒烟验 `ui_card`+`ask_user`，四类冒烟验 `ui_card`+`project_cards`+`task`（顺序固定，任务卡放最后）。

未在最终包上重跑的格子（并说明原因）：

- `0.2.3-alpha.4` 的全新 home：宿主用内置模板建 profile 时，Windows 对 `.main.staging-*` 目录 `rename` 返回 `EPERM`（环境性失败，重试即可），本轮未重跑；该档在构建 `a6ef024a…` 上已通过。
- `0.3.0-alpha.1` 的全新 home：负载较高时宿主已监听端口但迟迟不打印 URL（它要等全部 entry 激活后才打印），等待上限内未出现；该档在构建 `a6ef024a…` 上已通过。

## 兼容口径

- 支持 `>=0.2.2-rc.1`，实测四档：`0.2.2-rc.1`、`0.2.2-rc.5`、`0.2.3-alpha.4`、`0.3.0-alpha.1`。
- 未逐档验证：`0.2.2-alpha.*`、`0.2.3-alpha.1..3`。形状未测，不承诺。
- `package.json` 的 `engines.dsh` 与 peer 依赖仍是 `>=0.2.2-rc.1`（无上限）；`compatibility.json` 新增 `verifiedHosts` 记录这四档。
- `dsh-session/surface` 在 alpha 线不存在：依赖它的第三方插件（如 `better-sidebar` 0.33.0）需要各自适配，这不在本插件范围内。

## 复跑

```bash
# 1) 记录一档宿主的导出表（npm 安装前缀里含 node_modules/@deepseek-ai）
node scripts/host-fixture.mjs --host <prefix> --version <version> --out test/fixtures/hosts/<version>.json
# 2) 离线断言
node --test test/host-matrix.test.mjs test/host-compat.test.mjs
# 3) 起一档宿主并跑卡片冒烟（全新 home，结束后删除）
node bench/host-matrix.mjs --host <prefix> --label <version> --tgz build/dsh-deep-ptc-mode-2.8.8.tgz \
  --work <tmp> --out <report.json>
# 4) 桌面 App 路径（本机 shim）与四类卡片
node bench/host-run.mjs --cli build/dsh-env-aware.cmd --tgz build/dsh-deep-ptc-mode-2.8.8.tgz \
  --kinds all --work <tmp> --out <report.json>
```

## 限制

- 矩阵用全新 profile，不是桌面 App 的完整插件组合；桌面那一档单独用预览环境验（真实 profile 副本 + 真实 shim）。
- 冒烟的模型配置由 `bench/host-matrix.mjs` 从本机桌面 profile 的 `llm-pi-ai`/`agent-default-model` 抄成 `--patch` 叠加层，换机器要自带可用账号。
- 每档一个会话、一句话；这是通道冒烟，不是完整产品回归。完整回归仍是 `npm run check` + `npm test`。
- 没有验证界面渲染（屏幕上的像素），只验证卡片是否入账、回合是否按预期被挂住。
