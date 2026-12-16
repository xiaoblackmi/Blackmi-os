# 技术审查与架构

## 依据与边界

- 参考项目共 454 个跟踪文件，已逐文件程序读取并扫描。[统计表](reference-index.csv) 汇总其中 418 个文本文件的行数和关键词命中行数。重点复核网络、管理、资源和双芯片链路及测试记录，未逐行人工通读无关业务、生成代码和全部测试，也未复跑原项目。V1.0 独立实现，未修改或引入参考项目代码。
- [官方 Wi-Fi Router](https://github.com/espressif/esp-iot-bridge/tree/master/examples/wifi_router) 的支持表包含 C5。采用更小的 [ESP-IDF softap_sta](https://github.com/espressif/esp-idf/tree/v5.5.5/examples/wifi/softap_sta) 所用的公共 API，避免引入 bridge、PlatformIO 或额外转发任务。上游 STA 默认路由优先级高于 AP，本机 AP 子网通过直连路由访问。官方示例等到上游就绪才继续，本网关先提供本地服务。
- SDK 固定 [v5.5.5](https://github.com/espressif/esp-idf/tree/b774170ff46c393eeb5e495ea37936038d3f4f4f)，lwIP 子模块 fd432e4ee2cfb7f7f1c7eb7227e0173412e7b84e。v5.5.2 的 components/esp_wifi/include/local/esp_wifi_types_native.h 对 C5 定义 10，故切换到 5.5.5。后者的同名头、[Wi-Fi 指南](https://github.com/espressif/esp-idf/blob/v5.5.5/docs/en/api-guides/wifi.rst) 及本工程编译断言给出 15。ESP-NOW 加密配额设 0，DHCP 客户数从默认 8 设为 15。软件上限无法证明 15 台同时关联或稳定工作。

## 参考项目取舍

| 模块 | 设计决定 |
|---|---|
| Wi-Fi 管理 | 使用原生 ESP-NETIF，关闭 Wi-Fi 驱动重复凭据存储。 |
| STA 恢复 | 借鉴事件重试、NVS 和获 IP 后保存的做法。避免在定时器里阻塞或频繁复位整部射频。 |
| DNS 和管理 | 通过 DHCP 下发实际 DNS，管理鉴权在统一路由入口进行。HTTP 请求解析使用 SDK。 |
| 转发与并发 | 双芯片需要处理分片重组、缓冲回收、链路恢复和 TCP 线程归属。V1.0 让 lwIP 直接转发，使用 esp_netif_napt_enable 经 TCP/IP 线程操作，不更改原始 PCB。 |
| 性能评估 | 其他设备的运行记录无法证明 C5 的 NAT 带宽或 24 小时稳定性。采用最低空闲、最大连续块、重启和超时共同观察。 |

## 运行结构

```text
平板 / 管理机 ─ WPA2-CCMP ─ SoftAP 192.168.77.1/24
                            ├─ DHCP，分发上游主 DNS
                            ├─ TCP 80 本地 HTTPD ─ 导航 / 管理 / 自有跳转
                            └─ lwIP IPv4 转发 + NAPT ─ STA ─ 上游 AP
```

- **数据面。** 同一射频共享信道。默认 2.4 GHz，自动模式下 STA 信道优先。扫描和重连会占用空口，信道迁移可能使旧客户端掉线。IPv4 单栈，未做 IPv6 转发、端口映射或透明代理。HTTPS 的 TLS 会话由终端与原服务器建立，证书校验由终端执行。IP 转发不赋予浏览器跳转或宿主授权。
- **恢复。** Wi-Fi 回调只写原子事件。main 任务每 200 ms 消费状态和最多 3 条排队命令。连接尝试期限 30 秒，失败后等待 2、4、8、16、32、60 秒，封顶 60 秒。先有可用 AP 再开 NAPT，只有上游获得不重叠的地址才放行外网。IP 不代表上游互联网可用。上游和 192.168.77.0/24 重叠时记录冲突并断开重试，需选其他上游或同时修改 LAN 常量、过滤和页面后重编译。断网保留本地服务和上次 DNS 信息。首次无 DNS 时不下发选项 6；获得地址后启动 DNS 选项，地址变化让终端重新关联刷新租约。只发布主 IPv4 DNS，不接管 DoH 或私有 DNS。上游认证门户、按设备限制、特殊 DNS 或内网策略仍可能影响访问。
- **管理面。** 通过 [IDF lwIP 自定义 hook](https://github.com/espressif/esp-idf/blob/v5.5.5/docs/en/api-guides/lwip.rst) 在 NAPT 前过滤 STA 入站的热点子网与 TCP 80，再由 HTTPD open_fn 验证本地地址和客户地址。管理仅接受本机 IP Host，API 校验独立 128 位密钥。不设 CORS、无 cookie，POST 才能改动。登录壳与启用的导航可公开给热点客户端。HTTPD 使用 SDK 的通配监听，限制在入站过滤和连接准入处执行。上游端口隔离必须实测。没有组网级防火墙、终端间隔离、管理 TLS 或防物理读取能力。
- **网站。** HTTPD 单任务独占网站表，16 个固定槽，PSRAM 存储，NVS 单 blob 提交失败时回退 RAM。网站批量变化会产生 Flash 写放大，不适合高频自动写入。Host 不区分大小写，可带 :80，路径按原始请求精确区分大小写。拒绝通配、带查询的源规则、控制字符、凭据和重定向链循环。仅 GET，302 不带入访客查询。域名授权由部署者负责，勾选确认不能证明所有权。配置更新后对下一次请求生效。
- **并发与内存。** 采用原生 TCP/IP 线程处理数据，hook 只计数与过滤。HTTPD 9 KiB 栈、7 个会话，接收和发送各 3 秒超时，最大 JSON 请求 1536 字节，拒绝嵌套结构。管理请求串行，慢客户端仍会影响其他管理请求。状态快照有短互斥区，JSON 分配和站点表置于 PSRAM。按需创建 4 KiB 的诊断任务，单任务一次检测一个保存的网站，仅首个 IPv4，过滤常见私网，不读取 HTTP 响应。TCP 连接等候上限 4 秒，解析时间另计。多管理机共用最近检测结果，避免同时编辑或检测。
- **监控口径。** 终端数取 AP 关联列表。CPU 为单核约一秒内非 Idle 时间比例估计，含部分系统开销。AP / STA 入站按 IPv4 pbuf 长度计，包含协议头、本机和背景流量。策略丢包为 hook 丢弃计数。NAPT 指使能 API 返回值及上游状态。管理耗时为浏览器请求到解析状态 JSON 的往返。以上均不能替代端到端吞吐、空口丢包和 P95 额外延迟。事件日志保留本次启动最近 10 条，含复位原因、断线码、配置和 DNS 异常，不保存访问记录。
- **资源基线。** NAPT 使用 SDK 默认 512 项，UDP 默认超时 2 秒，须关注 QUIC 空闲重建。TCP/UDP 映射不占用本地套接字。LWIP_MAX_SOCKETS 为 16。Wi-Fi 保留默认静态 RX 10、动态 RX/TX 各 32，PSRAM Quad 40 MHz，普通分配阈值 2048 字节，内部预留 32 KiB。关闭 STA 省电换取响应一致性，会增加功耗。没有无线实测前不盲目加大缓冲和表容量。
