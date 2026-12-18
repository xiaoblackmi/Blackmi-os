# Blackmi Gateway V1.0.3

单板 ESP32-C5-WROOM-1U-N16R8 · IPv4 无线网关 · ESP-IDF v5.5.5

**[快速烧录](FLASH.md)** · 从 V1.0.1 保留配置升级使用 `firmware/blackmi.bin` 写入 `0x20000`，需确认原布局和 ota_0。新板用整片镜像写入 `0x0`，会清除设置。

**交付状态为源码实现、编译通过、主机模拟通过、实机待验。** 已用 ESP-IDF v5.5.5 交叉编译，离线核对镜像结构、分区、整片拼装和嵌入页面，并在 Linux 主机上运行网关路由、配置、DNS 截获/转发和其他既有回归。本版未重跑浏览器 UI 套件。未接入真实 C5、目标平板、学校上游或讯飞站点，尚无真实入口链路、无线性能和 24 小时稳定性结论。请先在备用板上执行[实机验收](docs/acceptance.md)。

**唯一固定入口与动态目标。** V1.0.3 在单板 C5 上增加了本地 DNS 响应与 HTTP 入口处理。管理员在网站页的“固定入口”区修改目标地址或启停入口；保存后新 DNS 查询和 HTTP 请求立即采用新状态，无需重启或重新烧录。默认启用 `http://www.iflytek.com/` 根路径，302 到 `https://www.sparklight.cn/`。升级保留已保存的入口配置和原网站列表。普通网站规则仍单列管理，不与固定入口混用。

**实现边界。** 本版本用本地 DNS 把固定主机的 A 查询指向当前热点网关，再由网关 HTTPD 的 Host/路径匹配返回 302；不向讯飞原站转发该根的明文请求，不改写 HTTPS，不安装或伪造证书。其他名称正常递归转发。DoH/私有 DNS、客户端旧缓存、HTTPS 自动升级、HSTS、宿主白名单和跨域限制仍可能影响实际平板。本机逻辑不等于站点授权、宿主放行或真实星光业务已验收，详见[实测边界](docs/acceptance.md)。

[版本变更与回退](CHANGELOG.md) · [架构](docs/architecture.md) · [实测边界与实机步骤](docs/acceptance.md) · [固件 SHA-256](firmware/SHA256SUMS)。仓库的 `gateway/downloads/` 目录包含版本化 ZIP 和对应的 .sha256 文件。本版本部署包为 Blackmi-Gateway-V1.0.3.zip。带 -source 后缀的压缩包不含 BIN，需先执行下方构建步骤。解压后在含本说明的目录运行命令。

## 烧录

需 16 MB Flash、8 MB Quad PSRAM 的 C5 模组、合适的载板和稳定供电。断电接好匹配的 2.4/5 GHz 外置天线。检查 flash_id 输出的芯片、修订版和容量。当前构建的镜像头限定 ESP32-C5 v1.0 至 v1.99，若不匹配应停止烧录。没有在启用安全启动、Flash 加密或自定义密钥的板上验证，不要对这些板写入通用明文镜像。

在干净的 Python 3.12 虚拟环境中执行，替换 PORT 为串口，例如 COM6 或 /dev/ttyUSB0。若已激活下文的构建环境，跳过安装 esptool。

```sh
python -m pip install esptool==4.14.0
python tools/verify.py
python -m esptool --chip esp32c5 --port PORT flash_id
```

**首次安装会覆盖整片 Flash，包括 NVS、其他固件和空闲区。** 先备份有用数据。仅向匹配的、允许覆盖的板写入，完整镜像从 0x0 开始。

```sh
python -m esptool --chip esp32c5 --port PORT -b 460800 --after no_reset write_flash 0x0 firmware/blackmi-full-16MB.bin
python -m esptool --chip esp32c5 --port PORT verify_flash 0x0 firmware/blackmi-full-16MB.bin
python -m serial.tools.miniterm PORT 115200
```

如自动下载失败，按载板说明进入下载模式并尝试 115200。监视器打开后按复位。Linux 可在 firmware 目录运行 `sha256sum -c SHA256SUMS`。Windows 可用 `Get-FileHash -Algorithm SHA256`。镜像内哈希校验不提供发布者身份认证。

| 文件 | 偏移 | 说明 |
|---|---:|---|
| bootloader.bin | 0x2000 | C5 引导程序 |
| partition-table.bin | 0x8000 | 自定义分区表 |
| ota_data_initial.bin | 0x1e000 | 初始 OTA 选择 |
| blackmi.bin | 0x20000 | ota_0 应用，不能写到 0 |
| blackmi-full-16MB.bin | 0x0 | 以上四项合并，空洞填 0xff |

从 V1.0.1 或 V1.0.2 升级时，先备份，确认分区表相同、引导兼容且当前从 ota_0 启动。可仅更新应用，保留 NVS；旧配置键和记录格式兼容。新增的 `entry` 记录若不存在则采用星光默认值，已有记录中的 URL 和启停状态保留。

```sh
python -m esptool --chip esp32c5 --port PORT -b 460800 --after no_reset write_flash 0x20000 firmware/blackmi.bin
python -m esptool --chip esp32c5 --port PORT verify_flash 0x20000 firmware/blackmi.bin
```

预留两个 4 MiB 应用槽，尚无在线 OTA 服务。保留 0x820000 之后的空间。使用分件烧录时可在 firmware 目录用 `python -m esptool --chip esp32c5 --port PORT write_flash @flash_args`，会重置 OTA 选择并保留现有 NVS。陌生分区布局应先备份再使用整片镜像。

## 首次使用

1. 读取 115200 8N1 串口。默认 SSID 为 **Blackmi Gateway**，AP password 为首次生成的 20 位随机十六进制口令。Admin key 是另一个 32 位十六进制随机密钥。没有通用出厂密码。首次登录前保存两项凭据。成功鉴权并写入领取标记后，正常重启不再打印密钥。管理机可在概览页更换密钥，确认前先保存新值。保护物理串口、启动日志和备份。
2. 先只让可信手机或电脑连接热点，保留无互联网连接。访问 **http://192.168.77.1/admin**，输入管理密钥。密钥只存在页面内存，刷新或退出需要重新输入。单独的导航地址为 **http://192.168.77.1/**。如上游网段冲突，网关会尝试切换至 172.29.77.1，客户端重新关联后按 DHCP 默认网关打开 /admin 或 /。每次开机从 192.168.77.1 开始。
3. 网络页扫描或手输上游，SSID 为 1–32 个 UTF-8 字节。上游需要有效的 IPv4 地址、掩码和默认网关，支持开放网络和 WPA2 个人网络，其他认证模式需验证。口令为 8–63 位可打印 ASCII，开放网络留空。无企业认证或路由器后台依赖。确认概览显示有效上游 IPv4、DNS 和 NAPT。配置请求先排队，以实际状态与日志为准。已有可用配置时，新配置连续两次连接失败后自动回退。获得有效且不冲突的 IPv4 后才保存候选配置。取得租约仍可能需要上游登录。
4. 热点设置中密码留空保留现值，默认最多 10 台，可设 1–15 台。2.4 GHz 兼容模式只扫描该频段，5 GHz 上游需先选择自动并等候重启。更改热点、上游切信道或本地网段切换可能要求终端重新连接。仅 DNS 改变时由新租约或续租更新，无需全员断开。新租期两分钟，旧版或异常客户端可手动重连。若工作在 5 GHz 时旧设备无法连接，用双频管理机切回兼容模式。
5. 网站页的“固定入口”只接受 `http` 或 `https` 绝对目标 URL（上限 384 字节，拒绝其他业务主机名、内嵌凭据和无效语法），复选框控制是否响应。默认 `https://www.sparklight.cn/`、启用。它仅匹配大小写不敏感的完整 `www.iflytek.com` Host、默认端口和 `/` 路径的 GET；其他路径或方法不命中。保存会写入带 CRC 的双槽记录；写入失败时继续使用内存旧值并报告错误。入口 URL 变化后已有 DNS 缓存和已打开页面可能需刷新或重连才观察到变化。
6. 下方“网站”列表可继续添加名称和绝对 URL，支持默认端口 HTTP/HTTPS、ASCII 域名或点分 IPv4。国际化域名用 Punycode，中文路径做 URL 编码。名称上限 48 字节，URL 384 字节。最多 16 个网站，每个可选一条授权规则。启停同时控制链接与规则。保存后新请求立即生效，已打开的导航页需刷新。检测只测试网关 DNS 解析与第一个 IPv4 地址的 TCP 建连，遇到受限地址即停止，未检查证书、登录、页面脚本或视频。
7. **管理仅适用于可信本地网络。** API 使用 HTTP 请求头密钥，局域网中的通信没有应用层加密，NVS 也未加密。建议配网时只接入管理终端，妥善保管密钥。疑似泄露时用可信管理机更换管理密钥及热点密码。若遗失密钥，备份后在受控环境重刷完整镜像生成新凭据。出现存储异常提示时先保存记录，当前配置可能仅在内存有效。若写后读回发生 I/O 错误，会暂停对应类别的写入。重启核对最新记录后再操作。不要把此版本作为不可信多租户的管理系统。

## 固定入口的 DNS 与 HTTP 行为

- 本地 DNS 服务监听热点侧 UDP 53；DHCP 的 DNS 选项指向当前热点网关地址（首选 192.168.77.1，冲突时可能为 172.29.77.1），不再直接向下游广播上游 DNS。上游解析由网关转发。仅接受同一 /24 热点内主机 2–254 的查询。
- 入口启用时，仅对规范化后等于 `www.iflytek.com` 的 A/IN 查询返回当前网关地址（TTL 30 秒）；同名的 AAAA、HTTPS、ANY 等返回不携带该地址的 NOERROR/NODATA，以减少 IPv6 或 HTTPS 记录导致的绕行。入口停用时此类查询按普通名称转发。其他名称转发上游；上游无有效 DNS、NAPT/上游未就绪或解析超时，会返回失败而非假地址。
- 网关 HTTPD 收到 Host 为 `www.iflytek.com`（可带 `:80`）且原始 URI 为 `/` 的 GET 时，返回 302，Location 为管理页当前保存的目标 URL；目标为当前本机导航时自动跟随网段。默认入口不响应其他路径，避免接管该主机的其他 HTTP 路径。若目标需要更换主机、端口、HTTP/HTTPS 或区域跳转，由目标站点按自身策略处理，本网关不修改目标响应。
- 客户端仍必须尊重 DNS 与 HTTP 结果。Android 9/Chromium 80 的内置 WebView 可能受宿主 URL 白名单、跨域导航、混合内容、私网访问或 HSTS 影响。证书、登录、脚本、视频兼容性不属于本地 302 能保证的范围。

## 授权跳转

只使用已获授权、专门用于明文 HTTP 的主机。需要该域名的所有者在自己的 DNS 或测试客户端中把专用名称解析到当前网关地址，或由所有者直接在源站设置跳转。后台不会创建 DNS 记录。无上游路由器权限时仍可用受控测试客户端检验本机处理逻辑。

示例在管理页填写目标 `http://192.168.77.1/`、测试域名 `go.example.test`、路径 `/start`，确认授权并启用。下面仅对本次本机测试请求指定地址。

```sh
curl --noproxy '*' -i --resolve go.example.test:80:192.168.77.1 http://go.example.test/start
```

预期返回 302 和当前网关的导航地址。后台“填入本机导航地址”按钮用于填写本地目标，规则随本地网段变更而调整 Location。授权域名的解析地址须由所有者同步更新。换成 /start?x=1 或 /other 应返回 404。未命中不会代理到原站。不要将整个已有业务域名指向这里，否则同主机的其他路径和 HTTPS 将不可用。HSTS、HTTPS 自动升级、私网地址过滤、应用白名单、WebView 明文策略都可能阻止访问。

## 从源码构建

固定版本、架构和原仓库审查见 [技术报告](docs/architecture.md)。Linux x86-64 需 Python 3.12（含 venv）、Git、常规 C/C++ 构建工具、libffi、OpenSSL、压缩及证书工具和足够磁盘。SDK 和编译器在工程外安装。联网安装只需首次执行。默认路径可用 BLACKMI_SDK 覆盖。

```sh
bash tools/bootstrap.sh
source "$HOME/blackmi-sdk/env.sh"
bash tools/build.sh
```

已有对应官方 ESP-IDF 环境也可先激活 v5.5.5 再执行 build.sh。工程直接锁定 esp32c5。脚本会刷新 firmware 下的产物。干净复现可把源码解压到新目录，不带旧 build 和 sdkconfig，使用 sdkconfig.defaults。检查 [实测边界和复测命令](docs/acceptance.md)、[校验值](firmware/SHA256SUMS) 和 [链接内存报告](firmware/size.txt)。

固件使用 ESP-IDF 及其组件，主要第三方许可文本收录于 [docs/licenses](docs/licenses/)，对应源码以技术报告中的 SDK 提交及子模块为准。
