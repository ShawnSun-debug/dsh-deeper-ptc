# SHA-5 基线一轮：真实工具对话 + 实际发出的系统提示

## 运行环境

- 虚拟 home：`C:\Users\charl\.dsh-virtual\deep-ptc-preview-BEqSRf`
- 地址：`http://127.0.0.1:56855`（loopback，token 见 state 文件）
- 装入的包：`D:\Inbox\deep-ptc-fusion\build\dsh-deep-ptc-mode-2.8.8.tgz`（= v2.8.8 + commit 71c5363 的 order 修复）
- 会话：`session-02dcc183-807d-4c68-beaa-52215eb4bdcb`，预设 `deep-ptc`

## 一轮的工具调用序列

用户消息：要求用工具真实执行，禁止猜测（打印工作目录 + 列出目录含隐藏项 + 贴出实际命令）。

| 步 | 事件 | 工具 | 说明 |
| --- | --- | --- | --- |
| 1 | assistant 文本 | — | 先说要跑一条真实 PowerShell 命令 |
| 2 | tool call | `run_code` | 代码里调用 `tools.pwsh`，执行 `Write-Output ('PWD=' + (Get-Location).Path); Get-ChildItem -Force \| Select-Object -ExpandProperty Name` |
| 3 | sdk call | `pwsh` | exit 0，stdout = `PWD=C:\Users\charl\.dsh-virtual\deep-ptc-preview-BEqSRf\workspace` |
| 4 | assistant 文本 | — | 输出为空，声明要用第二条命令交叉验证 |
| 5 | tool call | `run_code` | 调用 `Get-Location` + `Measure-Object` 计数 + `cmd /c dir /a` |
| 6 | sdk call | `pwsh` | exit 0，`COUNT=0`，`dir /a` 只有 `.` 与 `..` |
| 7 | tool call | `run_code` | 调 `project_cards` 记录 setup 问题（卡片未就绪，报 `Project cards are not ready yet`），捕获后继续 |
| 8 | assistant 文本 | — | 用表格给出三项结论，如实说明卡片未落库并在对话里直接提问 |

工具调用共 3 次 `run_code`，其中 2 次落到真实 `pwsh`；无错误终止，回合正常结束（`outcome: idle`）。

> 附注：`project_cards` 在会话刚开始时返回 `Project cards are not ready yet`，与桌面会话症状相同，属同一族「插件层尚未就绪」的时序问题，未影响本轮完成。

## 实际发出的系统提示（43 个 section，全部 order 为有限数）

来源：虚拟 home 的会话投影 `systemSections.sections`（宿主按会话事件折叠出的真实值）。

| order | name | 字符数 | sha256(前16) |
| --- | --- | --- | --- |
| -1000 | `harness:identity` | 48 | `1dd6363fa551837a` |
| 0 | `deployment:persona-prefix` | 346 | `b59735913691c8b2` |
| 120 | `timeline:planning` | 1250 | `0e2c9d20a1016e23` |
| 800 | `tools:ptc-only` | 157 | `2c0220690b26c539` |
| 900 | `context:file-reference` | 407 | `63738afd0d9fec43` |
| 1010 | `tool:pwsh` | 259 | `c01abf413b19792a` |
| 1100 | `tool:read` | 160 | `ee251f881398ada4` |
| 1200 | `tool:write` | 92 | `71257a6974fec3e3` |
| 1300 | `tool:edit` | 83 | `3f476ce7300f471e` |
| 1350 | `tool:apply_patch` | 443 | `b967e90447e54a60` |
| 1400 | `tool:glob` | 71 | `2a21a1ccfe63a8b0` |
| 1500 | `tool:grep` | 129 | `5cf488ba882d2694` |
| 1600 | `tool:jobs` | 382 | `ba71da85048b2bda` |
| 2000 | `tool:web_search` | 215 | `4142c297778f27fa` |
| 2100 | `tool:web_fetch` | 150 | `4fe4c0ce663c9177` |
| 2300 | `tool:session-query` | 315 | `aa7040015ebe0f93` |
| 2500 | `tool:schedule` | 149 | `39784a2a5587e4ee` |
| 2700 | `tool:ralph` | 434 | `b9e63bed0a547ebc` |
| 2800 | `tool:subagent` | 638 | `27d4840de2f6f444` |
| 3000 | `computer-use:dsh-cua` | 15861 | `3e322f5f83a62a81` |
| 3100 | `linear` | 289 | `e943aa3a0c585db6` |
| 3100 | `mcp-resource-servers` | 206 | `a4b9cbb8979fb6dd` |
| 3100 | `mcp:agent-desktop` | 1139 | `03b7b59d2021206e` |
| 3100 | `mcp:craft-anything` | 906 | `96e68d59437c271c` |
| 3100 | `mcp:linear` | 3281 | `ab174d8929abdd2d` |
| 3100 | `mcp:linear:tools` | 11634 | `e43914fd6959aa66` |
| 3100 | `mcp:rea` | 2625 | `90c69e410c10d5f1` |
| 3100 | `notion` | 289 | `170903b2eb39ad98` |
| 5000 | `tools:sdk` | 414140 | `0a47b179dcb6b5c7` |
| 9000 | `ui:deliverable-file-references` | 1283 | `b053ff208ef4c89c` |
| 10000 | `harness:source` | 325 | `cacb12df44551f40` |
| 10100 | `app:web-surface` | 1002 | `7496863f7f81a12c` |
| 10189 | `deep-ptc:host` | 1735 | `6ddc67d0dc6579fa` |
| 10190 | `deep-ptc:execution-environment` | 262 | `47358b03253488c7` |
| 10191 | `deep-ptc:ssh` | 1243 | `8574ac09e8fa8209` |
| 10192 | `deep-ptc:plugin-lab` | 2119 | `99ccded6198638dd` |
| 10193 | `deep-ptc:progress` | 815 | `941d519d7359084c` |
| 10193.5 | `deep-ptc:asking` | 2200 | `607b4e1df023883b` |
| 10195 | `deep-ptc:project-cards` | 1963 | `7ffa2ce7a0fe2a96` |
| 10195 | `deep-ptc:reachability` | 1294 | `061dac8515e346eb` |
| 10197 | `deep-ptc:conversation-cards` | 1365 | `d7b6da5bb63b60b7` |
| 10198 | `deep-ptc:task` | 2571 | `e58c33e2ae686fdf` |
| 10200 | `deployment:persona-suffix` | 11094 | `7d7e98ab33599dd6` |

合计 485369 字符（含 tools:sdk 414140）。拼接后 sha256 = `dac47aba22c6f4f7a69e9bfd067585add186797914edc8bc61d0beae236b391c`。

## 人格段落与快照的一致性

- `deployment:persona-suffix`：与 `lib/preset/preset.json` 的 suffix **逐字一致**（11094 字符，sha256 `7d7e98ab33599dd6`）。
- `deployment:persona-prefix`：把模板里的 `{{model}}` 替换为宿主实际值 `deepseek-v4.1-flash-1017` 后与快照**逐字一致**（发送 346 字符）。
- 因此「人格段落原文」在本轮确实生效，并且可按上面的 sha256 复核。

## 与 2.8.8 的差异

本轮所用构建比 `cdaeeb2`(v2.8.8) 多一个提交 `71c5363`（冻结系统提示时保留 section order）。没有这个修复，本轮的每一次请求都会被会话存储拒绝，见 `03-frozen-order-bug.md`。
