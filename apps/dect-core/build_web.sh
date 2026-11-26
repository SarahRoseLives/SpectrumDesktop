#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SRC="${DEDECTIVE_SRC:?set DEDECTIVE_SRC to the DeDECTive checkout}/src"
OUT="$ROOT/apps/web/static/dect"
cd "$ROOT/apps/dect-core"
docker run --rm --network host -v "$PWD:/work" -v "$SRC:/src:ro" -w /work emscripten/emsdk:latest bash -lc '
emcc -O3 -std=c99 -I/src -c /src/g72x.c -o g72x.o
em++ -O3 -std=c++17 -I/src \
  /src/packet_receiver.cpp /src/packet_decoder.cpp \
  audio_stub.cpp dect_core_web.cpp g72x.o \
  -sMODULARIZE=1 -sEXPORT_NAME=createDectModule -sEXPORT_ES6=1 -sENVIRONMENT=web \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1073741824 -sNO_EXIT_RUNTIME=1 \
  -sEXPORTED_FUNCTIONS="[\"_malloc\",\"_free\",\"_nb_reset\",\"_nb_feed\",\"_nb_stats\",\"_nb_pcm_ptr\",\"_nb_pcm_count\"]" \
  -sEXPORTED_RUNTIME_METHODS="[\"ccall\",\"cwrap\",\"HEAP8\",\"HEAP16\",\"UTF8ToString\"]" \
  -o dect_core.mjs
'

cp dect_core.mjs dect_core.wasm "$OUT/"
