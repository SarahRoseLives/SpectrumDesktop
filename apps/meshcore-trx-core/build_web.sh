#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/apps/meshcore-trx-app"
cd "$ROOT/apps/meshcore-trx-core"
docker run --rm --network host -v "$PWD:/work" -w /work emscripten/emsdk:latest bash -lc '
emcc -O3 -std=c99 -Ithird_party/ed25519 -c \
  third_party/ed25519/fe.c third_party/ed25519/ge.c third_party/ed25519/sc.c \
  third_party/ed25519/sha512.c third_party/ed25519/verify.c third_party/ed25519/key_exchange.c \
  third_party/ed25519/keypair.c third_party/ed25519/seed.c third_party/ed25519/sign.c
em++ -O3 -std=c++20 -I. -Ithird_party/ed25519 \
  phy/lora_mod.cpp phy/lora_demod.cpp mesh/meshcore.cpp mesh/meshcore_build.cpp \
  mesh/identity.cpp app/engine.cpp decimator.cpp meshcore_trx_web.cpp \
  fe.o ge.o sc.o sha512.o verify.o key_exchange.o keypair.o seed.o sign.o \
  -sMODULARIZE=1 -sEXPORT_NAME=createMeshCoreTrxModule -sEXPORT_ES6=1 \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=536870912 \
  -sNO_EXIT_RUNTIME=1 \
  -sEXPORTED_FUNCTIONS="[\"_malloc\",\"_free\",\"_mcx_init\",\"_mcx_reset\",\"_mcx_configure\",\"_mcx_set_role\",\"_mcx_pub\",\"_mcx_error\",\"_mcx_add_channel\",\"_mcx_send_group\",\"_mcx_send_advert\",\"_mcx_feed_iq16\",\"_mcx_poll_tx\",\"_mcx_tx_len\",\"_mcx_tx_ptr\",\"_mcx_clear_tx\",\"_mcx_state\"]" \
  -sEXPORTED_RUNTIME_METHODS="[\"UTF8ToString\",\"HEAP8\",\"HEAPU8\",\"HEAPU16\",\"HEAP16\"]" \
  -o meshcore_trx_core.mjs
'
cp meshcore_trx_core.mjs meshcore_trx_core.wasm "$OUT/"
rm -f fe.o ge.o sc.o sha512.o verify.o key_exchange.o keypair.o seed.o sign.o meshcore_trx_core.mjs meshcore_trx_core.wasm
