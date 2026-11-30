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
- `step(deadline,token)` 同步返回 true 完成或 false 继续。长计算自行拆为小单元，按同一个时钟检查截止时间。`runSlice([budgetMs])` 的耗时包含任务选择。每次优先级遍历结束后，若时钟已到截止时间，选中的任务留在队列等待下一片。返回值包含执行步数、错误、待处理数、耗时、超预算执行步数、最慢任务和 ≥50 ms 的任务数。执行步开始后只能协作让出，超预算在返回后记录，JS 无硬实时抢占。
- `cancel(key)` 删除任务。 `generation()` 读当前代，`invalidate()` 换代并清队列；旧代显式入队遭拒。 `token.isCurrent()` 检查当前 key 是否仍是本任务，取消、完成、同 key 替换、换代、销毁后为 false。只在回调仍有效时提交计算结果。 `dispose()` 禁止后续工作。
- 抛错、非布尔值、Promise 都按单任务故障处理，`onError(key,error)` 可选。 `stats()` 返回当前/峰值待处理数、拒绝与累计超预算。时钟倒退钳制，非有限时钟值抛出。

### Profiler

`createProfiler({capacity=240,enabled=false,metrics,clock})`

- 默认指标 `frame`、`step`、`render`、`queue`、`pending`、`task`。 `sample(name,value)` 收非负有限值。有样本才分配对应环形缓冲。 `measure(name,fn)` 包裹同步计算，关闭时直接执行且不读时钟。
- `summary()` 对最近 `capacity` 个样本给出 P50、P95、Max 和 count。`stats().fps` 以同一滚动窗口的平均帧间隔换算。
- `runSummary()` 给出自上次 `reset()` 起每个指标的 `{count,max}`，空指标的最大值为 `null`。每个指标只额外维护两个标量，环覆盖早期值后全程统计仍保留。`stats().slowFrames` 和 `stats().longTasks` 分别累计 ≥50 ms 的 `frame` 和 `task` 样本。`recordOverruns(count)` 接收调度切片的非负整数超预算步数，`stats().overruns` 给出全程累计。`setEnabled(false)` 冻结采样和累计值，`reset()` 清空两种口径，`dispose()` 释放引用。
- Lab 的 `step`、`render` 记录 JS 回调内的运行时间，`task` 记录每个实际执行过任务的切片内最长执行步。浏览器长任务来自 PerformanceObserver。帧间隔来自 RAF 时间戳，包含浏览器和操作系统调度等因素。

### Lab 接入与导出

独立页面的最小宿主原样嵌入 V3.4 RC2 的 App Framework。运行用 `ctx.onFrame`，低频面板用 `ctx.onRender`，资源用 `ctx.cleanup`。手动暂停或页面转后台停帧与长任务观测。暂停时调整尺寸可补绘单帧，补绘不写入样本。恢复首个 RAF 的逻辑和绘制 CPU 正常采样，下一次 RAF 才产生帧间隔。关闭释放回调、任务、观察器、画布缓冲和导出 URL。Profiler 在 Core 默认关闭，Lab 开始后显式启用。测试全程只有本地 Canvas 与合成任务。

报告支持 JSON 文本、Blob 下载与二维码。JSON schema 2 的 `metrics` 为滚动窗口，`runMetrics` 为全程统计。`tails` 分别保留全程最长的 8 项 ≥50 ms 帧间隔、任务步和浏览器长任务。时间戳使用页面单调时钟。帧记录带前一帧回调内的逻辑、绘制和切片耗时。任务步记录的 `startMs` 是所属切片起点。三种事件可用于关联长尾，JS 计时无法直接区分 GC、系统调度或 CPU 执行。

二维码复用已归档编码器，单张 V10/M。`BMRT2:` 后依次编码对象、目标 TPS、切片 ms、采样秒、滚动 FPS×10、帧滚动 P50/P95×10、全程帧时间 Max×10、全程帧样本数、全程慢帧数、逻辑和绘制滚动 P95×10、峰值队列、累计超预算步数、累计丢弃模拟时间 ms、浏览器和调度器累计长任务数、宽和高。缺失值为 -1，定点数最多 999999，完整值见 JSON。报告无用户标识、聊天或网络数据。

```sh
node sdk/runtime/build-lab.cjs
node --test --test-concurrency=1 tests/*.test.cjs
CHROMIUM_PATH=/path/to/chromium80 PUPPETEER_PATH=/path/to/puppeteer-core node sdk/runtime/browser-test.cjs
CHROMIUM_PATH=/path/to/chromium80 PUPPETEER_PATH=/path/to/puppeteer-core node sdk/runtime/browser-test.cjs --benchmark-only
```

### 后续风险

设备 CPU/GPU、WPS 的前后台通知和宿主下载行为仍需实际 PAD 复测。公共 API 需等两个不同的复用场景证明契约与成本后再定。下一阶段的触控和资源作用域要优先验证输入冲突与监听回收，真实规则或联网能力另行评审。查看 [测试报告](../../TESTING.md#v35-runtime-sdk-p0-a)。
