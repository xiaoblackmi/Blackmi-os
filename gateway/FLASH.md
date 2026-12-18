# Blackmi Gateway V1.0.3 快速烧录

仅用于 ESP32-C5 N16R8，芯片修订 v1.0 至 v1.99。断电接好外置天线。开启了安全启动或 Flash 加密的设备请勿使用通用明文镜像。将 PORT 换成实际串口，在解压目录执行。

```sh
python -m pip install esptool==4.14.0
python tools/verify.py
python -m esptool --chip esp32c5 --port PORT flash_id
```

核对芯片和 16 MB Flash。已有数据时先备份并保管好文件，其中可能含密钥。

```sh
python -m esptool --chip esp32c5 --port PORT -b 460800 read_flash 0x0 0x1000000 backup-private.bin
```

**下列两种方式只选一种。**

## 从兼容布局、从 ota_0 启动的 V1.0.1 / V1.0.2 保留配置升级

仅限使用原分区表、从 ota_0 启动的板。保持 NVS 和 OTA 选择不变。不要擦除 Flash。原网站列表会保留；首次升级如果没有 `entry` 记录，会采用默认启用的固定入口和星光目标。

```sh
python -m esptool --chip esp32c5 --port PORT -b 460800 --after no_reset write_flash 0x20000 firmware/blackmi.bin
python -m esptool --chip esp32c5 --port PORT verify_flash 0x20000 firmware/blackmi.bin
```

## 新板首刷或全量重置

**将覆盖整片 Flash，清除原有设置。** 写完后先校验再启动，以免首次启动写入 NVS 影响整片比对。

```sh
python -m esptool --chip esp32c5 --port PORT -b 460800 --after no_reset write_flash 0x0 firmware/blackmi-full-16MB.bin
python -m esptool --chip esp32c5 --port PORT verify_flash 0x0 firmware/blackmi-full-16MB.bin
```

## 启动

用 `python -m serial.tools.miniterm PORT 115200` 打开串口后按复位。首刷先记下 AP password 和 Admin key。升级使用原密码和密钥。若下载失败，按载板说明进入下载模式并将速率降至 115200。

可信手机或电脑连接热点，首刷默认名为 **Blackmi Gateway**。按 DHCP 显示的网关打开 `http://192.168.77.1/admin`，冲突时使用 `http://172.29.77.1/admin`。配置上游后核对 IPv4、DNS、NAPT 和后台底部 V1.0.3。导航在同地址的根路径。

在后台“网站 → 固定入口”确认或修改目标 URL（默认 `https://www.sparklight.cn/`）及启停状态，保存后新 DNS 查询和 HTTP 请求即可采用新配置，无需重启或重烧。连接此热点的受支持终端访问 `http://www.iflytek.com/` 时，设计路径为热点 DNS 将该主机解析到当前网关，再由网关返回 302 到目标地址。其他路径、停用状态或未命中规则不会返回该跳转。

**本版只完成交叉编译和主机模拟，未在真实 C5、Android 9 平板或现场网络联调。** 固定的 HTTP 根入口不等于站点已授权、宿主 WebView 已放行或星光业务已验收；DoH、私有 DNS、旧 DNS/TLS 缓存、HSTS、HTTPS 自动升级及 WebView 白名单/混合内容策略均可能影响结果。详见[实测边界与验收步骤](docs/acceptance.md)。

[完整说明](README.md) · [实机验收](docs/acceptance.md) · [镜像 SHA-256](firmware/SHA256SUMS)
