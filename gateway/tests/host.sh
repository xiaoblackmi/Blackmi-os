#!/bin/sh
set -eu
export ASAN_OPTIONS=detect_leaks=1:halt_on_error=1 UBSAN_OPTIONS=halt_on_error=1
cd "$(dirname "$0")/.."
: "${IDF_PATH:?path to ESP-IDF 5.5.5}"
CJSON="$IDF_PATH/components/json/cJSON"
mkdir -p build/host
python3 - <<'PY'
import pathlib
html=pathlib.Path('main/admin.html').read_bytes()+b'\0'
pathlib.Path('build/host/page.c').write_text('const unsigned char _binary_admin_html_start[] = {'+','.join(map(str,html))+'};')
PY
cc -std=gnu11 -g -O1 -Wall -Wextra -Wno-unused-parameter -Werror -no-pie -fsanitize=address,undefined -Itests/mock -I"$CJSON" tests/host.c main/policy.c build/host/page.c "$CJSON/cJSON.c" -lm -o build/host/server
TEST_SESSIONS=1 build/host/server
python3 tests/routes.py
cc -std=gnu11 -g -O1 -Wall -Wextra -Werror -no-pie -fsanitize=address,undefined -Imain tests/dns_host.c -o build/host/dns_host
build/host/dns_host
python3 tests/ingress.py
python3 tests/tools.py
cc -Imain -std=gnu11 -g -O1 -Wall -Wextra -Werror -no-pie -fsanitize=address,undefined tests/recovery.c main/storage.c -o build/host/recovery
build/host/recovery
python3 tests/controller.py
python3 tests/probe.py
