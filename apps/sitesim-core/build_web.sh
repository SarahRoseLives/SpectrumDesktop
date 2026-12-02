#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/apps/sitesim-app"
cd "$ROOT/apps/sitesim-core"
docker run --rm --network host -v "$PWD:/work" -w /work emscripten/emsdk:latest bash -lc '
em++ -O3 -std=c++20 sitesim_tx.cpp C4FM.cpp Frame.cpp TSBK.cpp \
  -sMODULARIZE=1 -sEXPORT_NAME=createSiteSimModule -sEXPORT_ES6=1 -sENVIRONMENT=web,worker \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1073741824 -sNO_EXIT_RUNTIME=1 \
  -sEXPORTED_FUNCTIONS="[\"_malloc\",\"_free\",\"_sitesim_configure\",\"_sitesim_start\",\"_sitesim_stop\",\"_sitesim_pull\",\"_sitesim_frame_count\",\"_sitesim_last_message\"]" \
  -sEXPORTED_RUNTIME_METHODS="[\"UTF8ToString\",\"HEAP16\"]" \
  -o sitesim_core.mjs
'
cp sitesim_core.mjs sitesim_core.wasm "$OUT/"
