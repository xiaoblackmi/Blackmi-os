# Archers RC2 的 ESP 兼容构建

源文件 SHA-256 为 b0c25e9fcd0d12aca925c889e9ed0d1d454b807f1f892d8b8d1ca714a90f8606。产物 766876 字节，SHA-256 为 25cd25d7e774d7e6a7f212f8241cc4fbf1d4b2af50df0494bfd66267c22f787b。

- build.py 仅在副本中接入三个适配器。聊天核心仍是原来的隔离文档。chat.js 只接受来自直接父窗口的消息，调用原 room.offer、join 和 accept，复用原编解码。game.js 调用 Lobby，不修改 Link、ICE 参数、协议、机器人或规则。panel.js 通过一次性 MessageChannel 交给工作空间请求 /api/lan，不接触 Cookie。
- 房主每次接待一位，加入者分别排队。房主处理后清除应答，加入者以应用握手完成为准。自动重试最多两次，房主退出或断线导致的局面恢复仍遵循原客户端规则。关闭面板并不会停止已创建房间的心跳。异常退出后等服务器过期回收。
- 运行 node --test tests/*.test.cjs 通过 100 项，主要覆盖原游戏模块及发布基线。兼容版另由 ESP32-Website/tests/workspace 的 Chromium 80 驱动验证，两个视口各自枚举并打开关闭 16 个游戏、消息和大厅。聊天和游戏分别在 2、4、6 个本机页面完成 WebRTC 握手和成员数同步。浏览器允许 loopback 并关闭 mDNS 隐藏，信令运行在主机。未验证实际无线网络、长期重连、全套对局与观战。无新 SDK 接口。
- 重新运行生成脚本前须保留原始 Archers RC2。回退时在管理员会话调用配套 workspace.py 的 rollback，或直接恢复原单文件。
