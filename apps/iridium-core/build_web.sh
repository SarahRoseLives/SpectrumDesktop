#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/apps/iridium-app"
cd "$ROOT/apps/iridium-core"
docker run --rm --network host -v "$PWD:/work" -w /work emscripten/emsdk:latest bash -lc '
em++ -O3 -std=c++20 -msimd128 iridium_core.cpp \
  -sMODULARIZE=1 -sEXPORT_NAME=createIridiumModule -sEXPORT_ES6=1 \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=536870912 \
  -sSTACK_SIZE=4194304 -sNO_EXIT_RUNTIME=1 \
  -sEXPORTED_FUNCTIONS="[\"_malloc\",\"_free\",\"_ir_init\",\"_ir_reset\",\"_ir_process_u8\",\"_ir_spectrum_ptr\",\"_ir_spectrum_size\",\"_ir_spectrum_seq\",\"_ir_bursts\",\"_ir_frames\",\"_ir_messages\",\"_ir_messages_json_ptr\",\"_ir_messages_json_size\"]" \
  -sEXPORTED_RUNTIME_METHODS="[\"HEAP8\",\"HEAPU8\",\"HEAPF32\"]" \
  -o iridium_core.mjs
'
cp iridium_core.mjs iridium_core.wasm "$OUT/"
