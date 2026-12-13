# 宿主兼容：0.3.0-rc.1 补进矩阵（2026-12-13）

## 为什么要补

在此之前矩阵只到 0.3.0-alpha.1，而用户实际运行的是 0.3.0-rc.1。那一档的支持靠「手工用过一遍没坏」，没有快照、没有断言——版本再走一步就会在无人察觉的情况下漂移。

## 做了什么

1. 快照：test/fixtures/hosts/0.3.0-rc.1.json，由 scripts/host-fixture.mjs 从真实 npm 安装导出，不是手写。

   只装快照涉及的七个包；全量 @deepseek-ai/dsh 会拉五十多个依赖而且很慢：

   node <npm-cli.js> install --prefix build/hosts/0.3.0-rc.1 --no-audit --no-fund --ignore-scripts --no-save @deepseek-ai/dsh-session@0.3.0-rc.1 @deepseek-ai/dsh-session-store@0.3.0-rc.1 @deepseek-ai/dsh-tools@0.3.0-rc.1 @deepseek-ai/dsh-llm@0.3.0-rc.1 @deepseek-ai/dsh-scope@0.3.0-rc.1 @deepseek-ai/dsh-skill@0.3.0-rc.1 @deepseek-ai/schemastery@3.20.0

   node scripts/host-fixture.mjs --host build/hosts/0.3.0-rc.1 --version 0.3.0-rc.1 --out test/fixtures/hosts/0.3.0-rc.1.json

2. 测试：test/host-matrix.test.mjs 原来用「host 名字里有 alpha」判断写入函数在哪个包。这个判断对 0.3.0-rc.1 必然错——它不在 alpha 线上，却在搬家之后。改成显式对照表 KNOWN：每进来一份新快照，必须写明它把 appendPluginRecord 放在哪个包、是否导出 ./surface。新增宿主不再能靠命名规则蒙混过关。

## 结果

| 宿主 | 写入函数所在包 | ./surface | 断言 |
| --- | --- | --- | --- |
| 0.2.2-rc.1 | dsh-session | 有 | 通过 |
| 0.2.2-rc.5 | dsh-session | 有 | 通过 |
| 0.2.3-alpha.4 | dsh-session-store | 无 | 通过 |
| 0.3.0-alpha.1 | dsh-session-store | 无 | 通过 |
| 0.3.0-rc.1 | dsh-session-store | 无 | 通过 |

## 一个值得记住的发现

0.3.0-alpha.1 与 0.3.0-rc.1 在这七个包的导出面完全一致（逐包比对符号与子路径，无差异）。rc.1 相对 alpha.1 的变化在行为层面——工具注册表的调用方式换成了 getAll(scope)（见 lib/tools/tool-service.mjs 首行注释）——这类差异不会出现在导出表快照里。

也就是说：这份矩阵能看住「包搬家 / 子路径删除 / 导出增删」，看不住「同一个函数换了调用约定」。后者只能靠端到端冒烟（bench/host-matrix.mjs）或真实会话验证。

## 门禁

node --test test/*.test.mjs：660 通过、0 失败；npm run check 退出 0。