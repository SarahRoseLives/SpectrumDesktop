#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/apps/meshcore-app"
cd "$ROOT/apps/meshcore-core"
docker run --rm --network host -v "$PWD:/work" -w /work emscripten/emsdk:latest bash -lc '
emcc -O3 -std=c99 -Isrc/ed25519 -c src/ed25519/fe.c src/ed25519/ge.c src/ed25519/sc.c src/ed25519/sha512.c src/ed25519/verify.c
em++ -O3 -std=c++17 -Isrc -Isrc/ed25519 \
  src/lora.cpp src/meshcore.cpp meshcore_core_web.cpp \
  fe.o ge.o sc.o sha512.o verify.o \
  -sMODULARIZE=1 -sEXPORT_NAME=createMeshCoreModule -sEXPORT_ES6=1 \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=536870912 \
  -sNO_EXIT_RUNTIME=1 \
  -sEXPORTED_FUNCTIONS="[\"_malloc\",\"_free\",\"_mc_init\",\"_mc_reset\",\"_mc_feed\",\"_mc_poll_event\",\"_mc_stats\",\"_mc_add_key\",\"_mc_clear_keys\",\"_mc_error\"]" \
  -sEXPORTED_RUNTIME_METHODS="[\"UTF8ToString\",\"HEAP8\",\"HEAPU8\"]" \
  -o meshcore_core.mjs
'
cp meshcore_core.mjs meshcore_core.wasm "$OUT/"
rm -f fe.o ge.o sc.o sha512.o verify.o meshcore_core.mjs meshcore_core.wasm
