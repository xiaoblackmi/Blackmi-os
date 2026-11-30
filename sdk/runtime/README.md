# V3.5 Runtime SDK 2.0 P0-A

现阶段为独立实验。[Runtime Lab 单文件](../../labs/Blackmi_Runtime_Lab.html) 自包含，可在获授权的目标 WebView 打开。正式发布仍是 V3.4 AI Arena RC2。实验基于 Runtime 分支 `93c5570`，参考 `research/mc-game-runtime` 的 RFC。内核在现有 [core.js](core.js) 上扩展，CommonJS 或普通脚本加载，浏览器名为 `BlackmiRuntimeCore`。

### Fixed Step

`createFixedStep({stepMs=20,maxSteps=5,maxDeltaMs=1000,onStep,onDraw,onOverrun})`

- `advance(now,dt)` 用调用方提供的毫秒时钟。返回 `{steps,droppedMs,alpha}`。先限制单帧输入，再最多运行 `maxSteps` 次。多余的整步累计到 `droppedMs`，小数余量供插值，`alpha` 范围为 [0,1)。
- `onStep(stepMs,tickIndex)` 同步执行固定逻辑。索引从 1 开始，回调失败也计入已消费的步数，不回滚应用状态。异常交给调用方，内部追帧状态归一。 `onDraw(alpha,now)` 和 `onOverrun(droppedMs)` 可选。
- 时钟倒退、无效时间戳、负或非有限间隔不推进，计入 `invalidFrames`。相等时间戳允许由夹具传入等效的独立 `dt`。 `stats()` 同时给出累计 tick、累计丢弃、峰值积压、剩余积压与生命周期状态。
- `pause()` 清空积压，`resume()` 忽略恢复首帧间隔，`reset()` 清余量与时间基线，`dispose()` 永久结束。等效时间序列在没有过载或暂停时产生相同逻辑步。只能用于单机或视觉模拟，房主权威 tick 使用自己的时钟。

### Scheduler

`createTaskQueue({maxQueued=64,maxOps=32,maxSliceMs=4,clock,onError})`

- `enqueue(key,priority,step[,generation])` 按 key 去重、先检查容量；数字优先级 −8 到 8。运行机会推动 aging，同分让更早等待的任务先运行。
- `step(deadline,token)` 同步返回 true 完成或 false 继续。长计算自行拆为小单元，按同一个时钟检查截止时间。 `runSlice([budgetMs])` 返回执行步数、错误、待处理数、耗时、超预算次数、最慢任务和 ≥50 ms 的任务数。同一执行步结束后才能检查是否超预算，JS 无硬实时抢占。
- `cancel(key)` 删除任务。 `generation()` 读当前代，`invalidate()` 换代并清队列；旧代显式入队遭拒。 `token.isCurrent()` 检查当前 key 是否仍是本任务，取消、完成、同 key 替换、换代、销毁后为 false。只在回调仍有效时提交计算结果。 `dispose()` 禁止后续工作。
- 抛错、非布尔值、Promise 都按单任务故障处理，`onError(key,error)` 可选。 `stats()` 返回当前/峰值待处理数、拒绝与累计超预算。时钟倒退钳制，非有限时钟值抛出。

### Profiler

`createProfiler({capacity=240,enabled=false,metrics,clock})`

- 默认指标 `frame`、`step`、`render`、`queue`、`pending`、`task`。 `sample(name,value)` 收非负有限值。有样本才分配对应环形缓冲。 `measure(name,fn)` 包裹同步计算，关闭时直接执行且不读时钟。
- `summary()` 对保留样本给出 P50/P95/Max/count。 `stats()` 以环内平均帧间隔算 FPS，并提供自 reset 起的 ≥50 ms 慢帧数与显式采入的长任务数。 `setEnabled()` 控制是否采样，`reset()` 清样本和计数，`dispose()` 释放引用。
- CPU 值是 JS 执行时间。Lab 的浏览器长任务单独来自可用的 PerformanceObserver，协作任务长尾来自调度器；画面抖动以 RAF 时间戳为准。

### Lab 接入与导出

独立页面的最小宿主原样嵌入 V3.4 RC2 的 App Framework。运行用 `ctx.onFrame`，低频面板用 `ctx.onRender`，资源用 `ctx.cleanup`。手动暂停或页面转后台停帧与长任务观测，回来时跳过该段时间。关闭释放回调、任务、观察器、画布缓冲和导出 URL。Profiler 在 Core 默认关闭，Lab 开始后显式启用。测试全程只有本地 Canvas 与合成任务。

报告支持 JSON 文本、Blob 下载与二维码；宿主阻止下载时可拍二维码。二维码复用已归档编码器，单张 V10/M。文本 `BMRT1:` 后依次为：对象、目标 TPS、切片 ms、采样秒、FPS×10、帧 P50/P95/Max×10、逻辑 P95×10、绘制 P95×10、峰值队列、超预算数、累计丢帧时间 ms、浏览器长任务数、协作长任务数、宽、高。缺失值 -1，定点数最多 999999。完整值以 JSON 为准；报告无用户标识、聊天或网络数据。

```sh
node sdk/runtime/build-lab.cjs
node --test --test-concurrency=1 tests/*.test.cjs
CHROMIUM_PATH=/path/to/chromium80 PUPPETEER_PATH=/path/to/puppeteer-core node sdk/runtime/browser-test.cjs
```

### 后续风险

设备 CPU/GPU、WPS 的前后台通知和宿主下载行为仍需实际 PAD 复测。公共 API 需等两个不同的复用场景证明契约与成本后再定。下一阶段的触控和资源作用域要优先验证输入冲突与监听回收，真实规则或联网能力另行评审。查看 [测试报告](../../TESTING.md#v35-runtime-sdk-p0-a)。
