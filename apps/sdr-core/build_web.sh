#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/apps/sdr-app"
cd "$ROOT/apps/sdr-core"

docker run --rm --network host -v "$PWD:/work" -w /work emscripten/emsdk:latest bash -lc '
em++ -O3 -std=c++17 -msimd128 sdr_core.cpp \
  -sMODULARIZE=1 -sEXPORT_NAME=createSdrModule -sEXPORT_ES6=1 -sENVIRONMENT=web,worker \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1073741824 -sNO_EXIT_RUNTIME=1 \
  -sEXPORTED_FUNCTIONS="[\"_malloc\",\"_free\",\"_sdr_init\",\"_sdr_set_mode\",\"_sdr_set_offset\",\"_sdr_set_squelch\",\"_sdr_set_volume\",\"_sdr_process_rtl\",\"_sdr_audio_ptr\",\"_sdr_audio_count\",\"_sdr_audio_clear\",\"_sdr_fft_ptr\",\"_sdr_fft_size\",\"_sdr_fft_seq\",\"_sdr_iqbus_enable\",\"_sdr_iqbus_disable\",\"_sdr_iqbus_set_offset\",\"_sdr_iqbus_rate\",\"_sdr_iqbus_ptr\",\"_sdr_iqbus_count\",\"_sdr_iqbus_seq\",\"_sdr_iqbus_clear\"]" \
  -sEXPORTED_RUNTIME_METHODS="[\"HEAP8\",\"HEAPF32\"]" \
  -o sdr_core.mjs
'

cp sdr_core.mjs sdr_core.wasm "$OUT/"
