# Blackmi Gateway V1.0.1

基线为 [V1.0 的 gateway 目录](https://github.com/xiaoblackmi/Blackmi-os/tree/53c41d33cf1ed5543b3d1953d2b3177a725c95c8/gateway)。范围限单板 ESP32-C5，仍使用 ESP-IDF 5.5.5、APSTA、lwIP NAPT、HTTPD 和 NVS。主系统、分区布局和双 OTA 预留不变。

## 使用变化

- 全新配置预置讯飞星光 https://www.sparklight.cn/ ，可编辑、停用或删除。升级保留原列表。入口来源和目标分别记录。没有预置第三方域名规则或修改正常 DNS。
- 网络错误时优先保持热点。错误新凭据连续两次失败后自动恢复已有上游。DNS 变化在租约更新时下发。上游与本网段冲突时尝试备用网关 172.29.77.1，客户端须重新关联。
- 登录前保存串口密钥。正常持久化首次鉴权标记后不再随重启打印密钥。概览页支持更换管理密钥。存储故障有提示，避免在故障状态下依赖未验证的保存结果。
- 网站规则可直接选择本机导航，切换网段后 302 目标自动适配。网站检测只报告 DNS 和 TCP，增加任务编号和上游切换识别。

## 风险、修复和证据

| 风险 | 处理 | 回归依据 |
|---|---|---|
| 事件乱序、过期租约、配网失败反复重试 | 有界队列、尝试序号、实时关联与 IP 复核、超时与回退 | tests/recovery.c、tests/controller.py |
| 改 DNS 清租约、断线保留旧 NAPT 表、局域网冲突 | 在 DHCP OFFER/ACK 追加 Option 6，重建转发状态，仅重编号时重置租约 | tests/ingress.py、tests/controller.py、SDK 钩子交叉引用 |
| 损坏配置、写入失败、旧凭据恢复 | 两槽序号和 CRC、提交读回、兼容读取旧记录、明确清除上游、异常时禁止盲目擦除 | tests/recovery.c、tests/routes.py，Flash 断电待测 |
| 管理暴露、密钥重复打印、慢请求 | 入站和会话双重地址检查、独立密钥轮换、失败限速、收发预算和请求大小限制 | tests/ingress.py、tests/host.c、tests/routes.py、tests/ui.js |
| 私网诊断和结果混淆 | 校验首个地址、修复保留段边界、网络代次与检测编号 | tests/ingress.py、tests/ui.js，真实 DNS/TCP 待测 |
| 资源压力 | 状态副本和管理缓冲分配至 PSRAM，检查建表空间，限定 HTTP 会话和诊断任务 | firmware/size.txt、主机 ASan/UBSan 回归，长稳待测 |

## 升级和回退

按 [README](README.md) 在备用板上先验证。升级前保留旧版完整备份和校验值。相同布局且从 ota_0 启动时可单刷应用。V1.0.1 写入的新槽无法由 V1.0 读取，直接回刷旧应用可能重新读取过期配置。需要回退时，在原板恢复升级前可信备份或使用 V1.0 整片镜像重新配网。整片操作会覆盖现有内容。旧版会在串口显示密钥，应保护日志并重新管理凭据。

[运行与测试报告](docs/acceptance.md)给出编译结果、可复现命令、模拟覆盖和实机验收条件。[架构与 SDK 依据](docs/architecture.md)记录当前限制。没有板端吞吐、时延、丢包或稳定性结论。受限设备的唯一入口依赖站点所有者和宿主策略。
