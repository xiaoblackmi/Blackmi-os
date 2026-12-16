#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${IDF_PATH:?Set IDF_PATH to ESP-IDF v5.5.5}"
if [[ "$(git -C "$IDF_PATH" rev-parse HEAD)" != b774170ff46c393eeb5e495ea37936038d3f4f4f ]]; then
    echo "Use ESP-IDF v5.5.5" >&2
    exit 1
fi
idf.py -DIDF_TARGET=esp32c5 build
mkdir -p firmware
cp build/blackmi.bin build/bootloader/bootloader.bin build/partition_table/partition-table.bin build/ota_data_initial.bin firmware/
(cd build && python -m esptool --chip esp32c5 merge_bin --fill-flash-size 16MB -o ../firmware/blackmi-full-16MB.bin @flash_args)
python -m esptool --chip esp32c5 image_info firmware/blackmi.bin >firmware/image-info.txt
python -m esptool --chip esp32c5 image_info firmware/bootloader.bin >firmware/boot-info.txt
idf.py size >build/size.txt
sed -n '/Memory Type Usage Summary/,$p' build/size.txt >firmware/size.txt
sed 's|bootloader/||;s|partition_table/||' build/flash_args >firmware/flash_args
(cd firmware && sha256sum *.bin > SHA256SUMS && sha256sum -c SHA256SUMS)
python tools/verify.py
