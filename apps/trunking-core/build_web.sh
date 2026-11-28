#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/apps/trunking-app"
cd "$ROOT/apps/trunking-core"
mkdir -p build
docker run --rm --network host -v "$PWD:/work" -w /work emscripten/emsdk:latest bash -lc '
set -e
mkdir -p build
CFLAGS="-O3 -std=c11 -Icore"
for f in core/air/air_framer.c core/air/air_softmodem.c \
         core/p25/p25_unit.c core/p25/p25_tsbk.c core/p25/p25_rx.c \
         core/fec/bch63.c core/fec/golay.c core/fec/hamming.c core/fec/rs63.c \
         core/fec/trellis.c core/fec/gf64.c \
         core/mbe/imbe_dec.c core/mbe/imbe_tab.c core/mbe/mbe_dsp.c \
         core/mbe/mbe_q.c core/mbe/mbe_synth.c core/mbe/mbe_tab.c; do
  out="build/$(echo "$f" | tr / _).o"
  emcc $CFLAGS -c "$f" -o "$out"
done
em++ -O3 -std=c++17 -Icore -I. trunking_core.cpp build/*.o \
  -sMODULARIZE=1 -sEXPORT_NAME=createTrunkingModule -sEXPORT_ES6=1 \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=536870912 \
  -sNO_EXIT_RUNTIME=1 \
  -sEXPORTED_FUNCTIONS="[\"_malloc\",\"_free\",\"_tr_reset\",\"_tr_set_mode\",\"_tr_set_nac\",\"_tr_feed\",\"_tr_events\",\"_tr_stats\",\"_tr_pcm_ptr\",\"_tr_pcm_count\",\"_tr_pcm_clear\"]" \
  -sEXPORTED_RUNTIME_METHODS="[\"HEAP8\",\"HEAP16\",\"UTF8ToString\"]" \
  -o build/trunking_core.mjs
'
cp build/trunking_core.mjs build/trunking_core.wasm "$OUT/"
