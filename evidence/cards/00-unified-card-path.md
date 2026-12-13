# 卡片只有一个发卡入口（2026-12-13）

## 结论

1. **发卡、记录、投影与渲染各自只有一条路。** `lib/cards/card-tools.mjs` 的 `postCard` 是所有聊天卡片的落账入口；`postClarification`（项目卡澄清）与新增的 `postSessionCard`（没有工具调用上下文的调用方）都汇到它那条路上——同一个 `ledgerRuntime.store.post`、同一个 `cardGroup` 聊天节点规则、同一份 `noteCard`（DSH Go 原生卡）。
2. **两类卡片此前绕过了这条路**：虚拟 DSH 的批准卡（`lib/creative/virtual-approval.mjs`）与 Deep Group 的镜像卡（`lib/group/group-cards.mjs`）直接调 `ledgerRuntime.store.post`，因此拿不到聊天节点分组，也没走统一的就绪判断。现已改走 `postSessionCard`。
3. **客户端也只有一个渲染器**：`src/client/conversation-cards.js` 按 `card.kind` / `card.review` 分家族（`card`、`question`、`task-ask`、`brief`、`project`）渲染，各家族共享同一套题目、选项与结算视图。
4. **没有把工具入口也并成 `ui_card` 一个**（用户当面定的范围）：`ui_card`、`task`、`project_cards` 仍是三个工具，但它们建卡时都走上面那条路。

## 流水线

```
ui_card / task / project_cards / 深睡 / 虚拟 DSH 批准 / Deep Group
        ↓ postCard · postClarification · postSessionCard
lib/cards/card-tools.mjs + lib/cards/card-session-post.mjs
        ↓ cardGroup（聊天节点）· store.post（账本记录）· noteCard（DSH Go）
lib/interaction/ledger.mjs（账本与投影）
        ↓ 记录事件
src/client/conversation-cards.js（唯一渲染器，按家族分支）
```

## 门禁

`test/card-unified-path.test.mjs` 三件事：

- **静态**：扫描 `lib/` 下全部模块，除 `lib/cards/` 外任何文件出现 `.store?.post(` 即失败。以后谁再绕过统一入口，测试当场红。
- **运行**：`postSessionCard` 给没有 id 的卡生成 `card-<seq+1>`，并把调用方的 `rootCallId` 作为聊天节点交给 `cardGroup`。
- **降级**：账本未就绪时报「not ready yet」而不是 `undefined` 崩溃。

## 限制

- 这套统一是「发卡与渲染一条路」，不是「一个工具」。模型仍然按用途选工具：提问与展示用 `ui_card`，任务卡用 `task`，项目卡用 `project_cards`。
- `noteCard`（DSH Go 原生卡）只有经过 `postCard` 的调用会写；`postSessionCard` 的调用方在后台流程里，没有 `exec`，因此不写那一份。这是已知且有意的不对称。
