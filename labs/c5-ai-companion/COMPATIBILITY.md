# ESP32-C5 / Chromium 80 兼容性报告

核验日期为 2026-11-29（北京时间）。

## 官方支持与实验选择

| 项目 | 核验结果 |
|---|---|
| ESP32-C5 | `esp_peer` 变更日志从 **1.2.6** 明列 C5；当前锁定的 **1.5.8** 注册包含 `libs/esp32c5/libpeer_default.a`，已用目标 C5 完整链接。 |
| SDK | 固定 ESP-IDF **v5.5.6**（`880a203ae603d08a94d06aa01e0d6761958e5e9e`），C5 RISC-V GCC **14.2.0**。Registry 锁定 `espressif/esp_peer 1.5.8` 和其私有依赖 `espressif/esp_libsrtp 1.0.0`。mbedTLS 与证书包由 IDF 提供。 |
| 示例 | `esp-webrtc-solution` 核验提交 `dc3ab928137916d7b214a9a8ffe52e0e81794471`。组件内 peer_demo 含两个 ESP peer 的模拟 SDP 交换与 DataChannel；solutions 目录另有 AppRTC 信令方案。实验只直接使用组件 API，保留 USB 手动交换。 |
| 资源 | 乐鑫文档给出精简 peer 配置低于 60 KB RAM 的参考数据，属于库参考值。本实验无音视频，设最大 8 个候选及 4 KiB 收发缓存；实际 C5 运行堆与峰值仍待测。 |
| C5 N16R8 | 构建按 16 MiB Flash、DIO 80 MHz、Quad PSRAM 40 MHz 配置。标称 8 MiB PSRAM 需实物启动诊断确认。 |
| 浏览器 | DataChannel 通道由 Chromium 发起并设为可靠、有序。C5 用受控角色，采用单一文本通道与手动 offer/answer，不配置外部 ICE 服务。Chromium / WPS 可能给出 `.local` 候选。构建启用 lwIP mDNS 查询，C5 库依赖其地址解析 API。实际解析、候选配对和 DTLS 尚待同网实测。 |

[Espressif esp_peer 注册页](https://components.espressif.com/components/espressif/esp_peer/versions/1.5.8/readme) · [官方变更日志](https://components.espressif.com/components/espressif/esp_peer/changelog) · [组件 DataChannel 示例](https://github.com/espressif/esp-webrtc-solution/tree/dc3ab928137916d7b214a9a8ffe52e0e81794471/components/esp_peer/examples/peer_demo) · [AppRTC 示例](https://github.com/espressif/esp-webrtc-solution/tree/dc3ab928137916d7b214a9a8ffe52e0e81794471/solutions/peer_demo) · [C5 外置内存](https://docs.espressif.com/projects/esp-idf/en/v5.5.6/esp32c5/api-guides/external-ram.html) · [C5 lwIP](https://docs.espressif.com/projects/esp-idf/en/latest/esp32c5/api-guides/lwip.html)

## DeepSeek 官方 API

官方当前的 OpenAI 兼容端点为 `https://api.deepseek.com`。文档列出的 `deepseek-flash` 支持文本和图像输入，支持 JPEG、PNG、GIF 和 WebP，输入可用行内 Base64、图像 URL 或 Files API。文档列出的 `deepseek-v4-pro` 不支持图像输入。Flash 的旧视觉实验别名已由当前 Flash 接管。本实验只实现固定文本的 `POST /chat/completions` 和用于鉴别 TLS 与认证的无凭据 `GET /models`。真实请求须具备许可、可信 UTC 与账户 Key。

[官方模型清单](https://api-docs.deepseek.com/quick_start/pricing/) · [官方图像输入指南](https://api-docs.deepseek.com/guides/vision/) · [Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/) · [ESP HTTP Client 的 HTTPS 验证](https://docs.espressif.com/projects/esp-idf/en/v5.5.2/esp32c5/api-reference/protocols/esp_http_client.html)

## 证据等级

| 验证 | 结果 |
|---|---|
| 固件编译 | ESP-IDF C5 编译及链接成功。应用二进制 1,314,608 B，应用分区 1,536,000 B。链接映射的 HP SRAM 静态占用 193,090 B（60.17%），剩余 127,838 B。动态 Wi-Fi、TLS、RTC 和任务栈开销须在板上测量。 |
| 本地单元 | Python 4 项通过，涵盖私有文件写入、超长和非法输入、串口分帧以及应答脱敏。C 6 个夹具通过，涵盖合法 SDP、mDNS 形式、拒绝 relay 候选、额外媒体和缺失指纹。 |
| 浏览器模拟 | Linux Headless Chrome **80.0.3987.0**，**834×360** 与 **960×600**、DPR 2。两档均通过 20/20 模拟回显（最大 **765 B**）、损坏回显检测、应答校验、C5 信标 ACK 和关闭清理。两档无页面异常、无外部 HTTP 请求。 |
| 真实 RTC 尝试 | 同环境原生 `RTCPeerConnection` 在 15 秒内未完成 ICE 收集，0 候选。未跨设备、未建立 RTC 通道。这个现象不定位为 C5 或 WPS 的故障。 |
| 真实 C5 与 PAD | 工作环境无 USB 串口设备。芯片/Flash/PSRAM、Wi-Fi STA、证书和 DeepSeek 实际请求、PAD 双向通信与实际 RTT 未测，均待按清单执行。 |

HTML 为 11,455 B，SHA-256 为 `b78fd2a9674113856ce7f6401700994a6df3b2c37585210163d9e04251510ee2`。

## 风险与决策

手动配对使用可信电脑与当前会话的 offer/answer 文件。对应的 DTLS 指纹随 SDP 交换；应用不扩展宿主权限、不实现生产身份体系。局域网必须允许本地设备互访与候选所需的 mDNS；若 WPS 不能产生可用候选或无法按许可交换文件，记录失败并按验收清单停止。无云代理、无 NAT 穿透转发。PAD 与 C5 互通未通过前，暂停完整 Companion 集成。
