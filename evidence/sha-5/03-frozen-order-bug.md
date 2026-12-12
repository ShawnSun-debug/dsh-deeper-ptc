# SHA-5 阻塞缺陷：冻结系统提示后每轮必失败（上游 2.8.8 既有 bug）

## 现象

虚拟 DSH 起来后，用 `deep-ptc` 预设发消息，回合立即失败：

```
turn ended: error session event "system/message" carries non-JSON-serializable data
```

同一实例里换 `ptc` 预设有问必答（返回「好」），换默认预设同样报错（默认预设同样是 deep-ptc 派生）。连续三次复现，非偶发。

## 根因链

1. `lib/context/prompt-baseline.mjs` 在 `system-prompt/assemble` 钩子里，把这个会话的各 section 冻结为基线，随后用冻结行**整体替换**装配结果：

   ```js
   result.sections.splice(0, result.sections.length, ...state.sections.map(row => ({ ...row, interpolate: false })));
   ```

2. 而 `state.sections` 来自 `renderSections()`，该函数只产出 `{ name, text }` —— **没有 `order`**。
3. 宿主 `@deepseek-ai/dsh-system-prompt` 用这些 section 组装系统消息：`appendSection()` 写 `{ name, order: section.order, state, contentIndex }`，于是 `order` 为 `undefined`。
4. 宿主 `@deepseek-ai/dsh-session-store` 的 `snapshotAppend()` 要求 data 能做无损 JSON 往返（`walkJsonValue` 拒绝 `undefined`），于是抛 `session event "system/message" carries non-JSON-serializable data`，该轮直接终止。

## 为什么桌面上没炸

冻结路径有前置条件：`enabled(session)` 且 `foldSettled()`（工具目录折叠行是否已 settle）。桌面这套组合里该层未 settle，钩子提前 return，冻结从不发生，所以 bug 潜伏。虚拟 DSH 组合更干净、fold 立刻 settle，于是必然触发。

## 与其他因素的排除

- fork 的源码树在 `cdaeeb2`(v2.8.8) 上打包与 npm 发布包逐字节一致（见 `01-pack-equivalence.md`），所以这不是 fork 改动引入的。
- 虚拟 home 与桌面 profile 的 121 个依赖**版本完全相同**（逐个比对），所以也不是插件版本漂移。

## 修复（commit 71c5363，分支 `fusion`）

- `renderSections()` 冻结时一并保留 `order`（有限数）与 `complete`。
- 新增 `frozenRows(rows, live)`：注入时若冻结行缺 `order`（旧版本写下的基线记录），按同名 live section 回填；再缺则用 `10200 + index` 兜底，保证可序列化。
- 两处注入点（assemble 钩子、compaction 后的 rebase）统一走 `frozenRows()`。
- 回归测试 2 条：
  - `frozen sections keep the order the host serializes` —— 冻结后 `order` 仍为 `[1001,1002]`。
  - `a saved baseline without orders is injected with the live order` —— 旧记录缺 `order` 时取实时值 4242。

全量测试：**560 通过 / 0 失败**（原 558 + 新增 2）。

## 影响面

任何 host 上 fold 层已 settle 的 Deep PTC 会话都会在冻结后发不出请求。这是 2.8.8 的既有缺陷，修复属于 SHA-5「基线可运行」的必要条件，记在此处以免与后续人格改动混为一谈。
