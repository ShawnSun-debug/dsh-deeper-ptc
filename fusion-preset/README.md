# dsh-ptc-fusion

Deeper PTC × Claude 融合人格的**独立 agent 预设插件**。它只挂 `@deepseek-ai/*` 官方包，不依赖
`dsh-deeper-ptc-mode`，也不改 `dsh-claude-preset`——两个上游插件升级、卸载都不会影响它。

## 它给什么

在 agent 预设列表里多一行「Deeper PTC 融合」：

- 插件表沿用 Deeper PTC：`run_code` 执行器、预算与可达性纪律、任务卡、目标树、plan mode、委派、压缩与结果裁剪。
- 人格换成融合版：中文为主、术语留英文，骨架来自 Claude Code，规则落在 Deeper PTC 的具体工具与流程上。
- 自带名称、图标与本 bundle 的说明页。

## 装

用插件管理器装这个目录（`plugin_manager` `install_bundle`，`target` 指向本目录的绝对路径）。
它是本地目录安装，改完文件在下次 profile 重组合时生效，不必重装。

## 选 / 关 / 卸

- **开**：新建会话时在预设列表里选「Deeper PTC 融合」。
- **关**：不选它即可；要整包停用在 Plugins 页禁用 `dsh-ptc-fusion`。
- **卸**：`plugin_manager` `remove_bundle`，`target` 为 `dsh-ptc-fusion`。

## 改人格

人格的可读源是仓库里的 `docs/fusion-persona.zh.md`，`scripts/build-fusion-persona.mjs` 生成
`lib/preset/persona-fusion.json`，`scripts/build-fusion-preset.mjs` 再生成
`cordis.patch.yml`。两个脚本都支持 `--check`，手改生成物会让检查变红。

## 限制

- 插件表是 `lib/preset/preset.json` 的快照，针对 dsh `0.2.3-alpha.4` 验证；换 DSH 版本要重新核对包名。
- 预设的插件表是声明式的，运行时不再按已装包自适应（fork 里的 `preset-compat` 不走这条路）。
