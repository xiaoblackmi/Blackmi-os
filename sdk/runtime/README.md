# V3.5 Runtime SDK 2.0 — P0 实验内核

状态：2026-11-30 启动，独立工具实现；尚未接入任何正式客户端，未发布。

基线：V3.4 AI Arena RC2，`client/Blackmi_OS_V3.4_AI_Arena_RC2.html`，blob `b8244de87346556ee0a79f6bbd9631189e5826f4`。参考研究分支 `research/mc-game-runtime` 的 RFC，及 main 的 SDK.md、PERFORMANCE_BUDGET.md、PAD_CAPABILITIES.md。C5 实验暂停且不合并。

## 已有原型

[core.js](core.js)：独立、无依赖、无自建 RAF/定时器、无网络。CommonJS 或普通脚本可加载，浏览器试验名 BlackmiRuntimeCore，不是已发布公共 SDK API。开发期间出现两份独立草案，选用已有 core.js，重复 kernel 草案保留于历史提交 f20bfcc，不同时打包两套实现。

- createFixedStep({stepMs,maxSteps,onStep,onDraw,onOverrun})：由现有 ctx.onFrame 驱动。advance(now,dt) 返回 steps、droppedMs、alpha；reset/dispose。只适用单机或视觉模拟，不可丢弃房主权威 tick。
- createTaskQueue({maxQueued,maxOps,maxSliceMs,clock,onError})：enqueue(key,priority,step) 返回是否接纳；step(deadline) 返回 true 完成、false 继续；按 key 去重、容量及操作数上限、优先级与 aging；runSlice(budgetMs) 返回统计；cancel/pending/dispose。同步 JS 无抢占能力。
- createProfiler({capacity,enabled,metrics})：默认关闭，有界环形样本，sample/summary/reset/setEnabled/dispose；p50/p95/max/count。仅记录调用方提供的数值，不代表 GPU 完成、网络延迟或真实内存。

现有 core.js 6,668 ASCII bytes（未打包、未压缩）。12 项逻辑夹具用隔离 JS 环境执行通过（node:test/assert 的简化替身），不是实际 Node 测试运行或浏览器测试。复测命令：

```sh
node --test tests/runtime-core.test.cjs
node --test --test-concurrency=1 tests/*.test.cjs
```

## 下一步任务（P0）

先补齐异常恢复、浮点边界、任务过期/版本校验、时钟异常及取消测试；核对生命周期绑定。制作独立 Canvas2D 合成 demo，基于 ctx.onFrame 驱动固定步长与任务切片，以低频诊断面板展示实际数据。背景切片目标 2–4ms，常规任务≤8ms，>16ms 拆分；不承诺硬实时。A 阶段原始 JS 打包增量目标≤12KiB。

保持 V3.4 客户端不变。新输出只能使用独立实验 HTML。Chromium 80 834×360/960×600、DPR1/2，生命周期、20 次开关、30 分钟测试，区分虚拟时钟与实机。现有 86 项测试、15 款游戏、5 款 AI 及冻结区域全量回归。后续 B 阶段实现容器输入与资源作用域、两个原创复用原型；C 阶段才评估图形辅助。不得承诺新游戏、3D 或通用实时协议。仅获授权场景运行。正式发布、公共接口和合并需独立复审。
