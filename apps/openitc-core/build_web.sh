#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/apps/openitc-app"
cd "$ROOT/apps/openitc-core"

docker run --rm --network host -v "$PWD:/work" -w /work emscripten/emsdk:latest bash -lc '
em++ -O3 -std=c++20 -msimd128 dsp.cpp itc.cpp openitc_web.cpp \
  -sMODULARIZE=1 -sEXPORT_NAME=createOpenItcModule -sEXPORT_ES6=1 \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=268435456 \
  -sNO_EXIT_RUNTIME=1 \
  -sEXPORTED_FUNCTIONS="[\"_malloc\",\"_free\",\"_oitc_reset\",\"_oitc_feed\",\"_oitc_flush\",\"_oitc_stats\"]" \
  -sEXPORTED_RUNTIME_METHODS="[\"HEAP8\",\"UTF8ToString\"]" \
  -o openitc_core.mjs
'

cp openitc_core.mjs openitc_core.wasm "$OUT/"
