# 热更新后卡片层失联：排查记录（2026-12-13）

## 症状

改了 `lib/` 下任意文件之后，`task` 与 `project_cards` 开始返回 `not ready yet`，`ui_card` 也停在 `Cards are not ready yet`，会话被写盘闸门锁死（用户一发消息就要求重新确认卡，而卡片工具正好不可用）。重启桌面应用即恢复。这个循环在旧会话里也出现过，当时被当成偶发。

## 证据

`lib/core/layer-failures.mjs`（新增）把层启动失败写进 `~/.dsh/logs/deeper-ptc-layers.log`：

```
2026-12-12T20:21:19Z  Deeper PTC: conversation cards are off  no commands service
2026-12-12T20:22:31Z  Deeper PTC: conversation cards are off  no commands service
2026-12-12T20:46:49Z  Deeper PTC: the task card is off        Invalid effect
```

时间点与每次热更新严格对应。宿主 logger 原本把这类告警丢掉，桌面日志里 `deeper` 出现 0 次，所以此前无从查起。

## 结论

1. **根因作用域**：`startLayer` 用 `ctx.plugin(spec)` 挂载，`spec.inject` 里写了 `commands`／`sessionProjections`／`tools`，但在热更新重新挂载的那一刻，子作用域拿不到这些服务，`apply` 里第一次 `ctx.commands.register` 就抛 `no commands service`；旧的 `startLayer` 只试一次，失败即永久关掉这一层。
2. **症状会放大成死锁**：卡片层关掉后，任务卡闸门仍然认为「用户写过、需重新确认」，而重新确认要发卡，发卡要账本——账本正是被关掉的那一层。
3. **有效的一半**：`startLayer` 现在先等服务就位、再按 6 次指数退避重试；失败原因落盘；`taskRuntime` 等桥接对象改挂 `globalThis`，热更新后新旧模块共用同一份，工具与闸门不会再各看各的。两次真实热更新后卡片工具仍可用。

## 走过的弯路（别再走）

**把挂载挪进 `ctx.inject(names, child => child.plugin(spec))` 会把层一起弄死。** 该调用的返回值被当成层的 effect 交回宿主，宿主判定 `Invalid effect` 后直接卸载这一层——日志里 `the task card is off / Invalid effect` 就是它。层对外的返回值只能是 `undefined` 或一个 dispose 函数（`asEffect` 那段的注释已经写明了这条，我没照着做）。已回退。

## 仍未解决

每发生一次热更新，日志里仍会多一条 `conversation cards are off / no commands service`。当前的实际效果是「这一层失败，但另有一次成功的挂载」——旧模块实例仍在内存里继续服务，所以卡片可用。彻底修需要让这些层从真正持有 `commands` 的作用域挂载，而不是在插件的 apply 里现挂。

## 复跑

```powershell
Get-Content ~/.dsh/logs/deeper-ptc-layers.log -Tail 10   # 每次热更新后看有没有新行
node --test test/layer.test.mjs                             # 层的返回值语义
```

## 限制

- 这是通道级结论，不是逐档宿主的兼容矩阵；矩阵见 `evidence/host-compat/00-alpha-support.md`。
- 「另有一次成功的挂载」是从行为推断的（卡片仍可用），没有在宿主内部直接观测 fiber 表。

---

## 二次修复：挂载走 ctx.inject，句柄不外泄（同日晚）

第一次尝试把挂载整段挪进 `ctx.inject(...)` 并**返回**它的返回值，结果是 `Invalid effect`，把任务卡和虚拟 DSH 两层直接卸掉——比原问题更糟。教训在上一节。

这次改成只借用它的作用域，不借它的回值：

```js
export function startLayer(ctx, plugin, failure) {
  const names = Array.isArray(plugin?.inject) ? plugin.inject : [];
  if (names.length > 0 && typeof ctx.inject === 'function' && typeof ctx.get === 'function') {
    let mounting;
    ctx.inject(names, child => { mounting = startWithRetry(child, plugin, failure); });
    return mounting;                      // 插件自己的 effect，不是 inject 的句柄
  }
  ...                                    // 宿主没有 inject 时退回原来的路径
}
```

`test/layer.test.mjs` 新增契约用例：挂载确实发生在 `ctx.inject` 的子作用域里，且 `startLayer` 交回宿主的既不是 inject 句柄、也不是其它非函数值。

### 实测（真实会话，一次热更新）

改完 `lib/core/layer.mjs` 即触发一次热更新，随后：

| 调用 | 结果 |
| --- | --- |
| `task`（read） | 正常返回 v7 卡片 |
| `project_cards`（read） | 正常返回卡片文件 |
| `ui_card`（显示卡） | 成功投递 |

改之前这三种每种都返回「没就绪」。这是第一次热更新后卡片仍然可用。

### 那条「遗留日志」其实不存在（第三次修正，2026-12-13 15:00）

上一节说「每次热更新仍多一条失败行」，**这是错的**。给失败记录加上调用栈之后，真相一眼可见：

```
no commands service   at file:///D:/Inbox/deep-ptc-fusion/test/layer.test.mjs:19:72
                      at async startWithRetry (lib/core/layer.mjs:48:14)
```

写日志的是**测试**，不是热更新。`test/layer.test.mjs` 有一个故意让层失败的用例（fixture 里抛 `no commands service`），`startLayer` 照规矩把它记进 `~/.dsh/logs/deeper-ptc-layers.log`，而 `DSH_HOME` 默认就是用户的真实目录。我每次改完文件顺手跑测试，于是「日志行」与「编辑」在时间上严丝合缝，看起来像热更新引起的。

### 两处修正

1. `test/layer.test.mjs` 在文件顶部把 `DSH_HOME` 指向临时目录：测试产生的失败只落进垃圾桶，不碰真实诊断日志。
2. 预设诊断读错了字段：组成清单的键是 `[id,name,description,isDefault,rows]`，代码读的是 `plugins`，所以一直打 `rows=?`。改成 `row.rows.length` 后显示真实行数（本机 `rows=41`）。

### 验证

- 改一个 `lib/` 文件触发热更新、**不跑测试**：日志只多出一条 `preset deeper-ptc: rows=41 failed=[] pending=[]`，没有任何 `conversation cards are off` 行。
- 跑完整个测试套件后日志不再增长。
- `node --test test/*.test.mjs`：660 通过、0 失败；`npm run check` 退出 0。

结论：没有「一次失败但另一实例顶上」这回事，也没有需要拆掉的挂载脚手架。之前两轮里对它的判断，都建立在这条被测试污染的日志上。

### 复跑

```powershell
Get-Content "$env:USERPROFILE\.dsh\logs\deeper-ptc-layers.log" -Tail 5   # 每次热更新后看有没有新行
node --test test/layer.test.mjs                                          # 挂载与 effect 契约
node --test test/*.test.mjs && npm run check                             # 全量

---

## 第四个实例：`ledgerRuntime` 也是模块级对象

现象是最能定位问题的那一种：**同一次热更新之后，`ui_card` 能发卡，`task` 却报「Cards are not ready yet」**。

原因：`lib/interaction/ledger.mjs` 的 `ledgerRuntime` 是模块级字面量，注释还写着「共享给预设行和其它层」——但那种共享依赖模块同一性，热更新后新旧两份各存一个对象。`ui_card` 由交互层捕获自己的那份（有 store），任务卡与项目卡走默认参数拿到自己模块里那份（store 为空）。

修法与 `taskRuntime` 等四处相同：`runtimeBridge('ledger', ...)`，键在 `globalThis` 上。测试 659 全绿。

这条改完仍需一次重启才能落进正在跑的进程——旧模块还在内存里。

### 这一类问题的判据

一个模块级可变单例，只要被两个以上模块读取、且会被热更新触碰，就必须挂在 `globalThis` 上。目前已经这样处理的有五处：`task`、`project`、`group`、`virtual`、`ledger`。`lib/core/runtime-bridge.mjs` 是唯一入口，新增单例照此办理。

```


