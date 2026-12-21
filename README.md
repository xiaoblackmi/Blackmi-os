<div align="center">

# Blackmi OS

**一个 HTML 文件，一张局域网，一个属于自己的多人应用空间。**

![Version](https://img.shields.io/badge/Version-3.4%20AI%20Arena%20RC2-3478ED?style=flat-square)
![HTML](https://img.shields.io/badge/Single%20HTML-661%20KiB-526B91?style=flat-square)
![Games](https://img.shields.io/badge/Games-15-269579?style=flat-square)
![Players](https://img.shields.io/badge/Lobby-Up%20to%208-8066B5?style=flat-square)
![AI](https://img.shields.io/badge/Offline%20AI-5%20Games-269579?style=flat-square)
![Status](https://img.shields.io/badge/Status-RC2%20on%20main-3478ED?style=flat-square)

### [⬇️ 下载最新版 ZIP](https://github.com/xiaoblackmi/Blackmi-os/archive/refs/heads/main.zip) · [单 HTML](https://raw.githubusercontent.com/xiaoblackmi/Blackmi-os/main/client/Blackmi_OS_V3.4_AI_Arena_RC2.html) · [📖 查看源码](client/Blackmi_OS_V3.4_AI_Arena_RC2.html) · [🐛 反馈问题](https://github.com/xiaoblackmi/Blackmi-os/issues)

*Local-first communication, applications and multiplayer games.*

<a href="docs/assets/screenshots/Blackmi_3.1.2_client_desktop.jpg"><img src="docs/assets/screenshots/Blackmi_3.1.2_client_desktop.jpg" alt="Blackmi OS V3.1.2 用户客户端桌面预览，保留 AI 来源提示" width="90%"></a>

*V3.1.2 Refined · Notice Safe | 2026-11-27 客户端预览*

</div>

> Blackmi OS 是面向浏览器及 Android WebView 的单文件 Web 桌面应用平台，而不是 Android ROM。它无需安装额外的前端依赖或专用后端，在支持 WebRTC 且设备彼此可达的获授权网络中即可尝试使用。
>
> 当前 main 分支最新版为 V3.4 AI Arena RC2（2026-11-28 合并发布；代码复审通过，目标 PAD 实机验收待完成），优先适配 834×360 超宽屏 WebView。上图为 V3.1.2 历史客户端截图，并非新版实机验收。游戏大厅协议 321，参与者必须统一版本。

---

## 🧭 快速导航

[界面展示](#-界面实录--screenshots) · [功能介绍](#-你可以做什么) · [快速上手](#-快速上手) · [游戏图鉴](#-游戏图鉴) · [技术架构](#-技术架构) · [版本与验收](#-版本与验收)

**独立硬件项目** · [Blackmi Gateway V1.0](gateway/README.md) · [下载网关 ZIP](gateway/downloads/Blackmi-Gateway-V1.0.zip) · [固件与校验值](gateway/firmware/) · [实机验收说明](gateway/docs/acceptance.md)

## 🆕 V3.4 · AI Arena RC2

[下载 V3.4 RC2 单 HTML](https://raw.githubusercontent.com/xiaoblackmi/Blackmi-os/main/client/Blackmi_OS_V3.4_AI_Arena_RC2.html) · [RC1 历史构建](client/Blackmi_OS_V3.4_AI_Arena.html) · [人机使用与开发指南](sdk/bots/README.md) · [测试结果](TESTING.md#v34-ai-arena-rc2)

五子棋、UNO、汉末·逐鹿、德州扑克和王国争霸支持单人离线和真人与 AI 混桌。游戏中心内选择「单机人机」可直接开始。混桌使用同版 V3.4 客户端，由房主在赛前准备页增加或补足 AI，真人按正常流程就座和准备。德州积分仅供游戏内娱乐。

- 统一 Bot Manager：虚拟座位独立于真实连接，支持简单/普通难度，德州与王国另有性格选项。
- 五子棋新增有界威胁搜索；王国新增影子规划、兵营建设及有限战略记忆。
- 15 款游戏保留全真人模式；通信冻结区域、历史 HTML 和权威规则保留。
- RC2 已随 [PR #2](https://github.com/xiaoblackmi/Blackmi-os/pull/2)、[PR #3](https://github.com/xiaoblackmi/Blackmi-os/pull/3)、[PR #4](https://github.com/xiaoblackmi/Blackmi-os/pull/4) 依次合入 main。开发者报告 86/86 自动化测试及 Chromium 80 双视口通过；独立复审通过可复现构建、11 项区域比对、30 局王国与 32 局五子棋对抗（16,013 次策略决策）。真实 RTC 测试仍止于 ICE 收集超时，C6 / WPS 实机单机、混桌及长时性能待验收。

**iPad 下载提示：** 优先下载 ZIP 并在「文件」App 解压；Raw 链接可能显示为纯文本。解压后进入 `client`，找到 `Blackmi_OS_V3.4_AI_Arena_RC2.html`。

## V3.4.1 · 弓箭手们 RC2 候选

源于 V3.4 RC2 文案说明版。候选游戏中心共 16 款。弓箭手们支持同网双人对阵和大厅观战，另有本地双人及五关人机。打开「游戏中心 → 弓箭手们」，联机沿用原大厅，离线点击「本地模式」。真实 C6/WPS 待验收。

[RC2 单 HTML](client/Blackmi_OS_V3.4.1_Archers_RC2.html) · [RC1 历史构建](client/Blackmi_OS_V3.4.1_Archers.html) · [玩法与构建](games/archers/README.md) · [测试与性能](TESTING.md#v341-archers-rc2)

## 历史版本 · V3.2.1 Kingdoms Reborn

- 在 V3.2 Arcade 的 14 款游戏基础上替换旧王国争霸：48 个不规则省份、2–8 国、45 秒同步规划、每轮最多 4 条私有指令、最多 20 轮。
- 新增金币、粮食、人口、三兵种、四建筑、三条科技路线、八国特性、结盟与贸易、战争迷雾、三种胜利路径。
- 地图静态缓存与事件驱动重绘，无持续物理模拟、无外部依赖。房主统一结算；回合内只同步操作、提交与结算状态。
- 规则和大厅消息分发模拟通过，真实 C6 联机与完整浏览器视觉回归待验收。

## V3.1.2 历史桌面设计

| 桌面 | 应用与游戏 | 兼容性 |
| :--- | :--- | :--- |
| macOS 风格悬浮 Dock、渐变图标、时间与连接组件、浅深色主题 | Launchpad 中英文搜索、10 款游戏、开局前选择参赛座位或观战 | 25px 紧凑菜单栏、36px 小屏 Dock 底部间距、壁纸等比覆盖；为宿主 AI 提示保留可见空间 |

3.1.2 在 3.1.1 上仅追加 CSS 安全区并更新 HTML 标题，所有脚本逐字节一致。宿主显示的 AI 提示不属于网页 DOM，保持其可见与原样显示，不删除、遮挡或伪造来源标识。小屏 Dock 底部间距为 36px，其他视口为 40px；最大化窗口同步预留空间，键盘布局保留原处理。

## 📸 界面实录 / Screenshots

**一个桌面，多个应用。** 以下四张截图来自 2026-11-27 用户客户端预览，仅裁剪外部预览页面边缘，保留界面内容及宿主 AI 来源提示。点击图片可查看原图。

| Desktop · 桌面 | Launchpad · 应用中心 |
| :---: | :---: |
| <a href="docs/assets/screenshots/Blackmi_3.1.2_client_desktop.jpg"><img src="docs/assets/screenshots/Blackmi_3.1.2_client_desktop.jpg" alt="桌面、时间组件与悬浮 Dock" width="100%"></a> | <a href="docs/assets/screenshots/Blackmi_3.1.2_client_launchpad.jpg"><img src="docs/assets/screenshots/Blackmi_3.1.2_client_launchpad.jpg" alt="应用中心与搜索" width="100%"></a> |
| 时间组件 · 悬浮 Dock · 局域网状态 | 应用网格 · 中英文搜索 |

| Messages · 即时通信 | Game Center · 游戏中心 |
| :---: | :---: |
| <a href="docs/assets/screenshots/Blackmi_3.1.2_client_messages.jpg"><img src="docs/assets/screenshots/Blackmi_3.1.2_client_messages.jpg" alt="公共聊天室与联系人" width="100%"></a> | <a href="docs/assets/screenshots/Blackmi_3.1.2_client_game-center.jpg"><img src="docs/assets/screenshots/Blackmi_3.1.2_client_game-center.jpg" alt="游戏大厅与游戏入口" width="100%"></a> |
| 公共聊天室 · 联系人 · 消息输入 | 10 款游戏 · 联机大厅 |

> 客户端预览中，桌面、应用中心、消息与游戏中心均可打开，宿主 AI 提示位于 Dock 下方。消息截图仅显示单人成员，不能作为跨设备联机验收。目标 Android 9 / Chromium 80 PAD 仍待实机复测。

<details>
<summary><b>查看开发机运行截图（834×360 Chromium）</b></summary>

<img src="docs/assets/screenshots/Blackmi_3.1.2_desktop.jpg" alt="开发机桌面运行截图" width="100%">

| Launchpad | Game Center |
| :---: | :---: |
| <img src="docs/assets/screenshots/Blackmi_3.1.2_launchpad.jpg" alt="开发机应用中心" width="100%"> | <img src="docs/assets/screenshots/Blackmi_3.1.2_game-center.jpg" alt="开发机游戏中心" width="100%"> |

</details>

<details>
<summary><b>查看历史客户端预览与底部安全区对比</b></summary>

| V3.1.1 用户客户端预览 | V3.1.2 开发机模拟提示 |
| :---: | :---: |
| <img src="docs/assets/screenshots/Blackmi_client_preview.jpg" alt="历史客户端截图，提示与 Dock 重叠" width="100%"> | <img src="docs/assets/screenshots/Blackmi_3.1.2_notice_preview.jpg" alt="开发机模拟提示，Dock 上移" width="100%"> |
| 原 AI 提示保留，仅裁剪外部预览 | 模拟提示仅用于测试，不属于发布 HTML |

真实宿主提示的位置、字体与高度可能随客户端版本变化。

</details>

## ✨ 你可以做什么？

| 💬 即时通信 | 🎮 游戏中心 | 🖥️ 桌面体验 |
| :--- | :--- | :--- |
| 群聊、私聊、频道、图片、引用回复、@成员、消息搜索 | 15 款游戏（5 款离线 AI / 混桌），最多 8 名真实在线成员，支持观战与对局评论 | Dock、窗口管理、主题、通知中心、活动监视器、应用内黑屏 |

| 🔗 本地连接 | 🧩 应用框架 | 🛟 会话恢复 |
| :--- | :--- | :--- |
| WebRTC 点对点传输，二维码与文本交换信令 | 独立应用注册、生命周期、事件总线、帧循环管理 | 公共聊天历史内存复制、检查点、哈希链与人工恢复 |

## 🚀 快速上手

**准备工作：** 单机 AI 仅需一台设备及 HTML；联机需要两台或更多设备、同一个版本的 HTML、设备之间能够通信的获授权局域网。普通现代浏览器可作为开发或测试环境；受限 WebView 的功能取决于宿主权限。

### 01｜下载并打开

1. 点击上面的 **下载最新版 ZIP**，解压后进入 `client` 文件夹，打开 `Blackmi_OS_V3.4_AI_Arena_RC2.html`。
2. 在支持 WebRTC 的浏览器或管理方允许的 WebView 中打开该 HTML。文件预览器不一定执行 JavaScript。
3. 看到 Blackmi OS 桌面后，点击「消息」或「游戏中心」。

> [!TIP]
> 所有参与者使用相同版本。无需 npm、Python 服务或 ESP32；本地文件能打开不代表设备之间一定能够建立 WebRTC 连接。

### 单机人机 / 混桌

单机：游戏中心选择五子棋、UNO、汉末·逐鹿、德州扑克或王国争霸，点击「单机人机」直接以最低人数开局。结束后可在准备页调整人数、难度或性格。

混桌：房主先创建大厅并完成真人配对，在准备页安排真人座位，再增加 AI 或自动补位。真人确认准备，AI 自动准备；总参赛人数遵守原游戏限制，AI 不占用真实连接名额。德州混桌的首席必须为真人。

### 02｜两台设备开始聊天

| 🖥️ 房主 A | 📱 成员 B |
| :--- | :--- |
| 打开「消息」，输入昵称和房间名，点击「创建房间」 | 打开「消息」，输入昵称，点击「导入邀请」 |
| 在「连接中心」点击「生成成员邀请」 | 使用「拍照/选择二维码」或「手动导入连接码」导入 A 的邀请 |
| 等待 B 生成应答 | 展示应答二维码，或提供完整连接码 |
| 导入 B 的应答，等待连接确认 | 等待成员身份确认和公共历史同步 |
| 发送第一条消息 | 收到消息后回复 |

### 03｜理解双向配对（很重要）

```mermaid
sequenceDiagram
    participant A as 房主 A
    participant B as 成员 B
    A->>A: 创建房间并生成邀请
    A-->>B: 邀请二维码 / 完整连接码
    B->>B: 导入邀请，生成应答
    B-->>A: 应答二维码 / 完整连接码
    A->>A: 导入应答，建立连接
    A->>B: WebRTC DataChannel 消息
    B->>A: WebRTC DataChannel 回复
    Note over A,B: 成功后即可发送消息或同步游戏状态
```

**扫码不是单向登录。** 邀请和应答必须成对交换，缺少最后一步就可能一直停留在等待连接状态。

- 二维码可能被拆为多张，使用「上一张」「下一张」逐一识别，直至分片收齐。
- 不方便拍照时，展开完整连接码，复制并导入对方设备。
- 每加入一名新成员，房主应生成新的邀请并完成对应配对。不要混用不同邀请的分片或旧应答。
- 本项目默认不配置 STUN/TURN，连接是否成功取决于网络可达性与 WebView 能力。

### 04｜创建第一场联机游戏

```mermaid
flowchart TD
    A["打开游戏中心"] --> B["房主：创建游戏大厅"]
    B --> C["生成邀请 ↔ 成员导入并返回应答"]
    C --> D["房主导入应答，成员加入大厅"]
    D --> E["房主选择游戏，成员选择座位或观战"]
    E --> F["参赛者准备，房主开始对局"]
    F --> G["玩家操作 / 其他成员观战与评论"]
    G --> H["房主结束对局"]
    H --> E
```

| 操作 | 在哪里点击 |
| :--- | :--- |
| 创建大厅 | 游戏中心 → 创建游戏大厅 |
| 邀请成员 | 生成邀请 → 邀请二维码 / 完整连接码 |
| 加入大厅 | 拍照识别 / 导入连接码，生成应答并交回房主 |
| 开始对局 | 房主选择游戏 → 成员选择参赛座位或观战 → 参赛者准备 → 房主开始对局 |
| 旁观朋友 | 已有对局 → 进入观战 |
| 换一种游戏 | 房主「结束对局」→ 选择新的游戏 |
| 离开 | 退出大厅 |

> [!NOTE]
> 游戏大厅和聊天房间是独立连接。加入聊天不等于加入游戏大厅；游戏大厅只需配对一次，正常结束一局后可以继续在同一大厅开新游戏。

---

## 🎮 游戏图鉴

**15 款游戏，5 款支持单机 AI 和混桌。**

| 人数 | 推荐 |
| :--- | :--- |
| 2 人 | 五子棋、中国象棋、八球台球、UNO、坦克大战、太空足球、王国争霸、合作生存 |
| 3 人 | 斗地主、你画我猜、UNO、王国争霸、合作生存 |
| 4–8 人 | 汉末·逐鹿、传话画画、谁是卧底、你画我猜、UNO、德州扑克、坦克大战、躲猫猫、王国争霸、合作生存；偶数人数可玩太空足球 |

### 🆕 多人聚会与竞技游戏

| 游戏 | 人数 | 怎么玩 |
| :--- | :---: | :--- |
| ⚔️ **汉末·逐鹿** | 4–8 | 四身份、12 武将、108 张牌、军势与快速/标准节奏；支持 AI |
| 🖍️ **传话画画** | 4–8 | 所有人同时写句子、画图、猜图，最后揭晓完整传话作品链 |
| 🕵️ **谁是卧底** | 4–8 | 获取秘密词语，轮流描述，秘密投票找出卧底 |
| 🌈 **UNO 彩色纸牌** | 2–8 | 匹配颜色或数字，使用功能牌，率先出完手牌 |
| 🕹️ **坦克大战** | 2–8 | 虚拟坦克竞技，实时操控与对局状态同步 |
| ⚽ **太空足球** | 2/4/6/8 | 平衡分队、移动射门、5球或120秒结算 |
| 🌿 **躲猫猫** | 4–8 | 10秒准备、视野过滤、接触抓捕 |
| 👑 **王国争霸** | 2–8 | 同步规划、发展经济、征兵、科技、外交、领土争夺 |
| 🛡️ **合作生存** | 2–8 | 自动攻击、冲刺躲避、全队生存120秒 |

### 👑 王国争霸新手教程

1. 创建游戏大厅，选择「王国争霸」，参赛者入座并确认准备。
2. 开局后每国拥有一座首都与一个相邻省份。点击省份查看地形、驻军和建筑。
3. 在「领土」栏征兵、建设，或选择「半军出征 / 主力出征」，再点击高亮相邻省份。
4. 「科技」栏研究农业、军事、经济；「外交」栏发起或接受结盟和贸易邀请。每轮最多四条指令，提交前可以通过指令列表撤销。
5. 点击「提交本轮」，全员提交或45秒到期后，房主统一结算外交、建设与征兵、军事行动和收入。进入下一轮后继续操作。
6. 占领32省或成为最后一个存活国家可获得军事胜利；拥有至少8省、100金、100粮且经济科技满级可获得经济胜利；20轮结束按战略积分排名。

> 步兵克骑兵、骑兵克弓兵、弓兵克步兵。山地、森林、河谷和城墙增强防御。战争迷雾隐藏远方军队、建筑和其他国家资源，但公开领土归属和排名。房主仍需可信，断线参赛者将触发现有中止机制。

```mermaid
flowchart LR
  A[45秒全员规划] --> B[私有指令与提交]
  B --> C[外交结算]
  C --> D[建设 科技 征兵]
  D --> E[调兵与战斗]
  E --> F[收入与胜负判定]
  F --> A
```

### 经典游戏

| 游戏 | 人数 | 实现范围 |
| :--- | :---: | :--- |
| ⚫ 五子棋 | 2 | 15×15 棋盘、自由规则判胜、认输、重开 |
| 🎨 你画我猜 | 3–8 | 600 词库、实时笔迹、轮换画师、限时计分 |
| 🃏 斗地主 | 3 | 发牌、叫地主、牌型校验、虚拟积分 |
| ♠️ 德州扑克 | 2–8 | 公共牌、私有手牌、最佳牌型、边池结算 |
| ♟️ 中国象棋 | 2 | 合法走子、将军、将死、困毙 |
| 🎱 八球台球 | 2 | 二维碰撞、进球、犯规、简化八球规则 |

**规则说明：** UNO 不叠加罚抽，暂不包含漏喊惩罚及质疑；象棋未覆盖赛事级长将、长捉裁决；八球暂不支持高级旋转球。纸牌积分仅用于休闲娱乐，没有现金价值，不提供充值、提现或兑换。

观战者能够查看公开状态和评论，但不应收到其他玩家的隐藏手牌或秘密答案。房主仍是可信裁判。

## 🛠️ 常见问题 FAQ

<details>
<summary><b>一直显示等待连接 / ICE disconnected？</b></summary>

确认设备在同一获准网络内且相互可达、双方版本相同、邀请和应答已完整导入。部分网络存在客户端隔离或本地通信限制，可在管理方允许的测试网络中复测。打开游戏大厅的「连接诊断」查看实际状态。不要反复导入已失效的应答。

</details>

<details>
<summary><b>二维码扫描失败，或者无法直接使用摄像头？</b></summary>

使用系统文件选择器拍照或选择清晰图片。检查是否还有未识别的分片；混入另一组二维码时使用「重置分片」（游戏大厅）或「清除分片」（聊天）。直接摄像头访问可能被宿主禁止。

</details>

<details>
<summary><b>复制消息时卡住，或者提示宿主不允许复制？</b></summary>

使用复制弹窗的系统文本选择菜单；选中后直接复制，避免拖拽已选文字。当前网页层防拖拽补丁无法保证阻止宿主原生拖放。如果仍有异常，记录设备和 WebView 版本，报告问题。完全退出页面可能丢失会话数据。

</details>

<details>
<summary><b>为什么游戏不能开始？其他人只能观战？</b></summary>

只有房主能够开始对局，且已准备人数必须满足游戏要求。双人游戏需明确选择两位参赛者的座位，未入座成员可观战。当前一个游戏大厅同时仅支持一场对局。

</details>

<details>
<summary><b>房主离开后，聊天和游戏会怎样？</b></summary>

游戏对局可能中止。聊天公共历史具备会话内副本与人工恢复能力，但不是自动选主、自动重连或永久存储。全部设备退出后不能保证恢复。

</details>

<details>
<summary><b>一键黑屏是真的关屏吗？</b></summary>

不是。右上角屏幕图标启用应用内黑色遮罩，点击恢复原界面，不主动断开连接；不控制设备电源或宿主 UI。

</details>

<details>
<summary><b>如何反馈兼容性问题？</b></summary>

打开「活动监视器 → 兼容诊断」，记录版本、设备、视口、操作步骤、预期与实际结果，再提交 Issue。不要公开真实连接码、SDP、个人聊天内容、设备唯一标识或密钥。

</details>

---

## 🏗️ 技术架构

```mermaid
flowchart TD
    A["Blackmi OS · Web Desktop"] --> B["App SDK / Window Manager"]
    B --> C["Messages / Contacts"]
    B --> D["Game Center / 15 Games"]
    C --> E["Connect Core / Replica Engine"]
    D --> F["Game Session Engine / GameLink"]
    D --> I["Bot Manager / 5 AI Policies"]
    I --> F
    E --> G["WebRTC DataChannel"]
    F --> G
    H["QR / SDP exchange"] --> G
    classDef shell fill:#264b72,color:#fff,stroke:#264b72
    classDef chat fill:#3478ed,color:#fff,stroke:#3478ed
    classDef game fill:#237d6d,color:#fff,stroke:#237d6d
    class A,B shell
    class C,E chat
    class D,F game
```

- **传输层：** 两套独立的 WebRTC 星型连接，房主与成员直接通信，房主负责转发或裁判。
- **应用层：** 独立窗口与生命周期、游戏状态机、公开与私有状态分离。
- **复制层：** 聊天公共历史内存副本、哈希链、检查点与人工恢复。
- **开发原则：** 核心架构继续冻结；WebRTC Transport、ICE/SDP、二维码编解码与聊天协议不随普通应用扩展重构。必要安全及兼容性修复须单独审查。

## 📋 版本与验收

| 项目 | 当前信息 |
| :--- | :--- |
| 最新构建 | V3.4 AI Arena RC2（main 发布版，实机待验） |
| 日期 | 2026-11-28 |
| 文件大小 | 677,344 bytes（661.47 KiB） |
| 技术栈 | HTML / CSS / JavaScript / Canvas / WebRTC |
| 适配目标 | 历史 C6 / Android 9 / Chromium 80 WebView；834×360、960×600 横屏 |
| 发布状态 | PR #2/#3/#4 已合入 main；代码复审及开发者浏览器测试通过，C6/WPS 实机验收待完成 |

| 测试项目 | 状态 |
| :--- | :--- |
| V1 双人聊天 | ✅ 历史实机成功（操作者报告） |
| V2 星型群聊 | ✅ 历史 8 台实机成功（操作者报告，持续时长未记录） |
| Core Lab 1.0 | ✅ 历史 7 对本机 DataChannel，112/112 ACK；非 Wi-Fi 吞吐测试 |
| V2.7 首批三款游戏 | ✅ 操作者报告可用 |
| V2.9 新游戏 | 🧪 开发记录含模拟对局与两种横屏 UI 测试，非真实联机验收 |
| V2.9 CoverFix | 🧪 三款游戏卡片配色修复；脚本比对一致，源码上传完整性校验通过 |
| V2.9 C6 多人联机 | ⏳ 待实机验收 |
| V3.1.1 视口适配 | 🧪 开发记录：三种视口模拟、应用中心启动正常，非旧版 WebView 实机测试 |
| V3.1.1 通信与游戏 | ⏳ 继承原核心，目标 PAD 实机回归待验收 |
| V3.1.2 安全区 | 🧪 834×360 Chromium 实运行：桌面、Launchpad、游戏中心可打开；模拟提示不遮挡 Dock |
| V3.1.2 脚本与来源标识 | ✅ 所有脚本与 3.1.1 逐字节一致，原 AI 来源元数据保留 |
| V3.2.1 王国重生 | ✅ 70次地图生成与起始领地检查、同步回合、外交、私有指令及14款游戏模拟开局；非实机联机 |
| V3.2.1 状态容量 | ✅ 代表性含30条评论的快照10,232字符，低于120,000字符上限 |
| V3.4 AI Arena RC2 | ✅ 开发者报告 86/86 自动化、15 款真人模拟开局、Chromium 80 双视口；独立复审通过，实机待验 |
| V3.4 真机联机 | ⏳ C6/WPS 及真实长时性能待验；开发机 RTC ICE 收集超时 |
| ESP32 常驻 Core、外部大模型 | 📝 规划或暂缓，未实现或验收 |

<details>
<summary><b>查看版本演进与文件校验值</b></summary>

| 版本 | 主要变化 |
| :--- | :--- |
| V1 / V2 | 双人通信、星型多人聊天 |
| V2.5–2.6 | 公共状态备份、桌面与应用框架 |
| V2.7–2.7.3 | 游戏大厅、四款游戏、图片聊天、退出修复、黑屏 |
| V2.8 | 象棋、八球、观战与评论 |
| V2.8.1–2.8.4 | 复制兼容、增量渲染、触屏与输入法优化 |
| V2.8.4.1–2.8.4.2 | 网页层防拖拽补丁、600 词词库 |
| V2.9 | 传话画画、谁是卧底、UNO |
| V2.9 CoverFix | 三款新增游戏卡片对比度修复 |
| V3.0 | Lite 桌面、参赛座位选择、坦克大战 |
| V3.1 | Refined 视觉重构、Launchpad 搜索 |
| V3.1.1 | Viewport Fit：超宽屏、壁纸覆盖与紧凑布局 |
| V3.1.2 | Notice Safe：宿主提示安全区与截图文档 |
| V3.1.3 | Composer Fix：聊天输入布局、统一版本 |
| V3.2 | Arcade：太空足球、躲猫猫、旧王国争霸、合作生存 |
| V3.2.1 | Kingdoms Reborn：完整同步战略重制 |
| V3.2.2 | Developer SDK：应用及回合制注册、按需绘制、稳定性修复 |
| V3.3 RC2 | 汉末·逐鹿：15 款游戏，快速/标准节奏 |
| V3.4 RC2 | AI Arena：5 款离线 AI、混桌、王国影子规划与五子棋威胁搜索 |

版本演进不代表所有中间构建均已归档至 GitHub。历史 [V2.9 CoverFix](client/Blackmi_OS_V2.9_CoverFix.html) 仍可下载。[V3.1.1 Viewport Fit](client/Blackmi_OS_V3.1.1_ViewportFit.html) 也保留。

SHA-256（V3.4 RC2，原始文件校验）：

```text
815f9fcecbbb9e75a0e4cb34ee6bf3e46e116e8fbf359abf789c4d14ee99ccef
```

SHA-256（V3.1.2，原始文件校验）：

```text
9f5e9e857fb7b6282e469ddb573f256836f5413813f5111171ccba3ece2fff36
```

Git Blob SHA（V3.2.1）：

```text
cb0630b013fdab48e5976c082509882e650dbd5b
```

</details>

## 📂 仓库导航

```text
client/      已归档客户端与最新版 HTML
archive/     历史原型与实验
labs/        能力与通信测试工具
gateway/     独立的 ESP32-C5 网关候选版、固件和验收工具
docs/        设计、历史、设备测试与安全文档
  assets/    README 插图及运行截图
sdk/         开发者 SDK、示例、Bot Manager 与策略模块
games/       独立游戏模块（汉末·逐鹿）
tests/       自动化测试与历史测试数据
```

| 想了解什么？ | 阅读 |
| :--- | :--- |
| Codex / AI 开发规范（先读） | [AGENTS.md](AGENTS.md) |
| 跨会话交接与当前基线 | [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) |
| 当前客户端架构 | [ARCHITECTURE.md](ARCHITECTURE.md) |
| 开发者 SDK、本地应用与回合制接入 | [SDK.md](SDK.md) |
| 版本及证据 | [CHANGELOG.md](CHANGELOG.md) |
| 发布与测试门槛 | [TESTING.md](TESTING.md) |
| 项目怎么发展到今天 | [开发演进与源码索引](docs/HISTORY.md) |
| 设备到底支持什么 | [设备画像、权限及历史实测](docs/DEVICE-TESTS.md) |
| PAD 最新权限与实机能力 | [Hardware Lab 能力矩阵](docs/PAD_CAPABILITIES.md) |
| 游戏与系统性能预算 | [PERFORMANCE_BUDGET.md](docs/PERFORMANCE_BUDGET.md) |
 
| AI 策略与混桌开发 | [Bot Manager 指南](sdk/bots/README.md) |
| Hardware Lab V2.0 实测摘要 | [批次 mwzt8gbr JSON](tests/Blackmi_PAD_Lab_mwzt8gbr.json) |
| WebRTC 如何建立连接 | [历史 V1/V2 通信机制](docs/RTC-ARCHITECTURE.md) |
| ESP32 与未来架构 | [常驻 Core 设计](docs/CORE-DESIGN.md) |
| 客户端交互设计 | [历史 UI 规格](docs/FRONTEND.md) |
| 后续开发与验收 | [开发路线图](docs/ROADMAP.md) |
| 原始历史测试数据 | [测试 CSV](tests/core-lab-rtc.csv) |
| 安全与公开发布 | [安全说明](docs/SECURITY.md) |

开发者可用 [V3.2.2 SDK](client/Blackmi_OS_V3.2.2_DeveloperSDK.html) 及 [计数器与取石子示例](sdk/examples) 开发应用和回合制游戏；V3.4 构建与 AI 策略见 [人机开发指南](sdk/bots/README.md)。

早期文档保留原有版本语境，以本 README 标注的最新版实现范围为准。

## 🔒 安全与使用边界

本项目仅面向获授权的设备、网络与运行环境，不改变设备管理或网络访问策略，不提供通用代理，不保证突破宿主权限限制。房主可访问裁判所需状态，系统不宣称能够防范恶意房主或实现完全防作弊。宿主存储限制可能导致退出后数据丢失。

保留 AI 来源标识与第三方代码原有授权声明。项目整体许可证尚待所有者确定；公开可见不等于采用开源许可证。

---

<div align="center">

**BLACKMI OS**

*Connect locally. Build freely. Play together.*

⭐ 如果项目对你有启发，欢迎 Star 或提交 Issue。

</div>

### V3.3 历史构建 · 汉末逐鹿

下载 [V3.3 RC2 单文件 HTML](client/Blackmi_OS_V3.3_ThreeKingdoms_RC2.html)，在游戏中心选择「汉末·逐鹿」，4–8 人入座准备后开局，可选 18 分钟快速局或 35 分钟标准局。四种身份、12 名武将、108 张牌。装备和座次影响距离，军势可换取攻击窗口或护垒。[完整规则与技能](games/three-kingdoms/README.md)

此构建通过自动化和 Chromium 80 双视口复测。真实 PAD 多机联机待验收。

## ESP Workspace 2 兼容候选版

在仓库根运行 `python workspace/build.py`，生成 [独立单文件](client/Blackmi_ESP_Workspace_2.html)。基线为 53c41d3 的 Archers RC2，历史 HTML 和默认发布指针保持不变。直接打开文件可继续用手动配对。部署到 ESP32-Website 的审核位置 0 后，从工作空间启动，点顶部「热点联机」，分别在聊天或游戏行创建、发现和加入。联机成功后点「打开」。退出房间用该行的「离开」。返回工作空间会销毁整个客户端。

信令只交换原有连接码。聊天仍用 V2.5，游戏仍用大厅修订 321，按房主单个待处理邀请的约束排队。自动配对双方都需本兼容版。请限定在获授权的 S3 热点。HTTP 无链路加密，不要在不可信网络部署。测试与限制见 [兼容说明](workspace/README.md)。
