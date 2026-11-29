#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/apps/tv-app"
cd "$ROOT/apps/tv-core"
mkdir -p build
docker run --rm --network host -v "$PWD:/work" -w /work emscripten/emsdk:latest bash -lc '
set -e
mkdir -p build
emcc -O3 -msimd128 -std=c11 -sMODULARIZE=1 -sEXPORT_NAME=createTvModule -sEXPORT_ES6=1 \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sNO_EXIT_RUNTIME=1 \
  -sEXPORTED_FUNCTIONS="[\"_malloc\",\"_free\",\"_tv_init\",\"_tv_reset\",\"_tv_audio\",\"_tv_frame\",\"_tv_generate\"]" \
  -sEXPORTED_RUNTIME_METHODS="[\"HEAP8\",\"HEAPU8\",\"HEAPF32\"]" \
  -o build/ntsc_core.mjs ntsc_core.c
'
cp build/ntsc_core.mjs build/ntsc_core.wasm "$OUT/"
