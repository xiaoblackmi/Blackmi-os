# Blackmi AI Companion · Phase 0

ESP32-C5-N16R8 的独立实验。分支为 `experiment/c5-ai-companion`，基线为 Blackmi OS main `6af5b4ca639ae110983705dd31ceec19105cc2f1`。

- **C5 单独验证**：芯片、物理 Flash 和已初始化的 PSRAM，Wi-Fi STA，带 CA 与主机名验证的 HTTPS，单次 DeepSeek 固定文本请求。
- **PAD ↔ C5 验证**：[独立 HTML](pad-phase0.html) 与 C5 经本地 WebRTC DataChannel 双向回显。PAD 生成 offer，比对当前会话对应的 USB 应答文件并导入。测试的 PAD 代表后续房主角色。
- USB 是配对和操作入口；DataChannel 只接收回显与信标协议。云请求运行在 C5 上，由 USB 本地命令触发。正式 HTML、聊天和 SDK 均沿用基线。

仅在获授权且设备可互访的测试网运行。外部 AI 测试使用单独获准外联的 C5，报告只保留指标。授权与验收结果记录在 [真机清单](ACCEPTANCE.md)，工程依据和现有结果见 [兼容性报告](COMPATIBILITY.md)。

## 1. 编译与烧录

在安装了基础构建工具的电脑上使用 ESP-IDF **v5.5.6**。以下为 Linux/macOS 命令。Windows 可用 ESP-IDF 5.5.6 安装器和 ESP-IDF Terminal，跳过 `install.sh`、`source`，把设备口换成实际 COM 口。此构建默认使用 **C5 原生 USB Serial/JTAG**；若开发板有两个 USB 口，按板卡丝印或厂商针脚定义选能枚举 C5 USB CDC 的口。

```sh
git clone --branch v5.5.6 --recursive https://github.com/espressif/esp-idf.git
cd esp-idf
./install.sh esp32c5
. ./export.sh
cd /path/to/Blackmi-os/labs/c5-ai-companion
idf.py set-target esp32c5
idf.py build
idf.py size
python -m serial.tools.list_ports
```

组件由 SDK 下载，精确版本与哈希见 `dependencies.lock`。输出是 `build/blackmi_c5_phase0.bin` 及引导程序、分区表。烧录会写入这三部分；板上已有需要保留的固件或数据时，先备份。

```sh
python -m esptool --chip esp32c5 --port /dev/ttyACM0 flash_id
idf.py -p /dev/ttyACM0 flash
python tools/c5ctl.py --port /dev/ttyACM0 hw
```

正常情况下板子用 USB 重启后可直接读诊断。若无法进入下载模式，参考板卡说明用 BOOT + RESET。若曾打开串口监视器，退出后再运行 `c5ctl.py`。启动时未初始化 PSRAM 会报告 `psram=0`，需记录并核对板型。

## 2. C5 独立验证

```sh
python tools/c5ctl.py --port /dev/ttyACM0 wifi
python tools/c5ctl.py --port /dev/ttyACM0 status
python tools/c5ctl.py --port /dev/ttyACM0 tls
python tools/c5ctl.py --port /dev/ttyACM0 text
```

- `wifi` 要求 WPA2 或支持 WPA2 的混合网络，使用 STA 和 DHCP IPv4。SSID 在终端输入，密码隐藏输入，仅由板上 RAM 中的 Wi-Fi 配置使用。断线时用 `status` 看原因码，重跑 `wifi` 发起新连接。
- `tls` 通过可信电脑时钟设置板上 UTC，使用 ESP-IDF 证书包访问固定 DeepSeek HTTPS 端点。预期 HTTP 401（无凭据）或 200；验证标志须为 0。保留端点返回状态、验证标志、耗时与前后内存。
- `text` 通过隐藏提示临时读取 API Key，单次发送固定提示词请求 `deepseek-flash`，默认不思考、非流式、最多 32 输出 tokens。预期 HTTP 200、`pong=1`。结果输出只含状态、时间、尺寸和成功标记。不使用命令行参数、源码、Flash/NVS 或诊断日志保存 Key。完成后可运行 `clear` 清除板上 Wi-Fi 配置。运行云探测前退出所有 RTC 会话。
- 固件不读取图片。本阶段只核实官方模型的图像输入能力，文本探测无需发送照片或聊天。

## 3. PAD 与 C5 本地互通

1. 让 C5 和 PAD 加入同一个**已获授权且支持设备互访**的无线局域网。局域网试验无需互联网。WPS 通过操作者已获准的方式打开 [pad-phase0.html](pad-phase0.html)，点「生成邀请」。
2. 将邀请保存或复制到电脑上私有目录内的 `offer.json`。文件是当前 WebRTC 会话的信令，勿提交到 GitHub。PAD 保持当前页面，不重新生成邀请。
3. 在电脑直连 C5 USB 的终端执行下列命令。工具把 offer 喂给 C5 并写出新建的 `answer.json`，不在诊断中输出 SDP。

```sh
python tools/c5ctl.py --port /dev/ttyACM0 rtc /private/lab/offer.json /private/lab/answer.json
```

4. 用获准的文件传递方式把应答放到 PAD。打开「读取应答文件」或粘贴内容，再点「应用应答」。C5 最多等待 120 秒完成握手。连接成功后，邀请和应答从页面清空。两个设备用同一轮文件，重新配对要新建应答文件。
5. 点「回显一次」，再点「20 条完整性测试」。C5 返回的逐字节文本内容由浏览器验证，C5 每 5 秒发送自身文本信标，由 PAD 回 ACK。总计、错误、RTT p50/p95 和信标数出现在页面上；连接结束时 USB 端输出收发计数和恢复后的内存。
6. 点「断开」后观察 cleanup，再做重新连接、粗暴关闭页面及 Wi-Fi 断开。C5 无新信标 ACK 满 20 秒会清除连接。测试结束后移除本机私有信令文件。若保存按钮在 WPS 不生效，改用操作者已获准的复制和文件流转方式；两者都不可用时记录为信令交接阻塞。

## 4. 开发机复测

```sh
python -m unittest discover -s tools -p 'test_*.py'
cc -std=c11 -ffunction-sections -fdata-sections -Wl,--gc-sections \
  -I main -I managed_components/espressif__esp_peer/include \
  main/rtc.c tools/test-offer.c -o /tmp/c5-test-offer
/tmp/c5-test-offer
CHROMIUM_PATH=/path/to/chromium80 PUPPETEER_PATH=/path/to/puppeteer-core \
  node tools/browser-test.cjs --native-offer
```

C 测试命令面向 Linux，需先取到 Registry 组件头文件。浏览器工具依赖开发电脑上的 `puppeteer-core`。测试 HTML 本体为 11 KiB 级单文件。
