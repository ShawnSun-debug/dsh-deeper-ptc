# SHA-5 基线证据 · 阶段 0（前置状态）

记录时间：2026-12-12T17:05:00+08:00

## 1. 在用 profile 的哈希（验证前后必须一致）

| 文件 | SHA256 |
| --- | --- |
| `.dsh/profiles/desktop/cordis.patch.yml` | `45A55DAED3A7110E7739FD3A0AB9D1E9BC1BD716D5719128573173970FA7A6FA` |
| `.dsh/profiles/desktop/package.json` | `9E55D7609A32E802C606196E222CE6C92CB21215D1975E705B30FD3C45E9F0F1` |
| `.dsh/profiles/desktop/pnpm-lock.yaml` | `3887310E5181CACAF27DED91D068C32360462C5A372963E38B92B3451AEF4801` |
| `node_modules/dsh-deep-ptc-mode/package.json` | `4F040557DC555CE9AEAC39DF26C1E9CD3890921C0F6C672E2450B9BC378F9008` |

取样命令：`Get-FileHash <file> -Algorithm SHA256`。

## 2. fork 的来源与身份

- 目录：`D:\Inbox\deep-ptc-fusion`
- 分支：`fusion`（新建，独立仓库）
- `upstream` = https://github.com/lishize20040802-rgb/dsh-deep-ptc-mode.git
- HEAD = `cdaeeb21c3d7beb82c02cd916c4c84376a254864` = tag `v2.8.8` = 上游 `refs/heads/main`
- 包版本：`2.8.8`
- 依据：在用 profile 里安装的就是 `dsh-deep-ptc-mode@2.8.8`，而上游 `main` 与 tag `v2.8.8` 指向同一 commit，故基线钉在该 commit 可与在用行为对齐。

## 3. 依赖与测试

- `node -v` = v26.13.1（满足 `engines.node >= 24`）
- `npm ci`：13 packages，exit 0
- 测试：见 `test-run.log`（本轮）
