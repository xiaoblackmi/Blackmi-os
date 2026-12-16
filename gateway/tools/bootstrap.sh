#!/usr/bin/env bash
# Run once on Linux x86-64 with Python 3.12, venv, git and system build tools.
set -euo pipefail
cd "$(dirname "$0")/.."
base="${BLACKMI_SDK:-$HOME/blackmi-sdk}"
mkdir -p "$base"
export IDF_PATH="$base/esp-idf" IDF_TOOLS_PATH="$base/tools" IDF_PYTHON_ENV_PATH="$base/venv"
if [[ ! -d "$IDF_PATH/.git" ]]; then
    git clone --recursive --depth 1 --shallow-submodules -b v5.5.5 https://github.com/espressif/esp-idf.git "$IDF_PATH"
fi
git -C "$IDF_PATH" submodule update --init --recursive --depth 1
python3.12 -m venv "$IDF_PYTHON_ENV_PATH"
source "$IDF_PYTHON_ENV_PATH/bin/activate"
python -m pip install -r tools/python-lock.txt
mkdir -p "$IDF_TOOLS_PATH"
cp tools/espidf.constraints.v5.5.txt "$IDF_TOOLS_PATH/"
python "$IDF_PATH/tools/idf_tools.py" install riscv32-esp-elf esp32ulp-elf esp-rom-elfs
cat >"$base/env.sh" <<ENV
export IDF_PATH="$IDF_PATH" IDF_TOOLS_PATH="$IDF_TOOLS_PATH" IDF_PYTHON_ENV_PATH="$IDF_PYTHON_ENV_PATH"
source "$IDF_PYTHON_ENV_PATH/bin/activate"
export ESP_ROM_ELF_DIR="$IDF_TOOLS_PATH/tools/esp-rom-elfs/20241011"
export PATH="$IDF_PATH/tools:$IDF_TOOLS_PATH/tools/riscv32-esp-elf/esp-14.2.0_20260121/riscv32-esp-elf/bin:\$PATH"
ENV
echo "source \"$base/env.sh\""
