# SHA-5 证据：在用 profile 未被改动

取样时间：开工前 17:00 前后、收尾 17:2x（同一进程内两次读取，中间经历了 fork 创建、两次虚拟 DSH 安装、一次修复与重装）。

| 文件 | SHA256（前后一致） |
| --- | --- |
| `.dsh/profiles/desktop/cordis.patch.yml` | `45A55DAED3A7110E7739FD3A0AB9D1E9BC1BD716D5719128573173970FA7A6FA` |
| `.dsh/profiles/desktop/package.json` | `9E55D7609A32E802C606196E222CE6C92CB21215D1975E705B30FD3C45E9F0F1` |
| `.dsh/profiles/desktop/pnpm-lock.yaml` | `3887310E5181CACAF27DED91D068C32360462C5A372963E38B92B3451AEF4801` |
| `node_modules/dsh-deep-ptc-mode/package.json` | `4F040557DC555CE9AEAC39DF26C1E9CD3890921C0F6C672E2450B9BC378F9008` |

四次读取结果完全相同；桌面 profile 下也没有出现在本次运行时窗内被改写的文件。

## 需要知悉的副作用（非 desktop profile）

第一次用 `virtual_dsh` 工具启动时，桌面版 `dsh.cmd` 硬编码 `DSH_HOME`，导致安装写进了**真实 home 里的临时 profile `~/.dsh/profiles/virtual`**（该目录 12-09 就存在，本次被更新为含本 fork tgz 的 `package.json` 与 `node_modules`）。它不属于日常 `desktop` profile，也不是本次要验证的对象；鉴于它可能来自更早一次虚拟 DSH 测试，这里只记录、不擅自删除。详见 `02-virtual-dsh-environment.md`。

修正 `DSH_HOME` 之后的所有安装与运行都发生在 `%TEMP%` 之外的虚拟 home（`C:\Users\charl\.dsh-virtual\deep-ptc-preview-*`），不再触碰真实 home。
