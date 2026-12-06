#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/apps/inmarsat-app"
cd "$ROOT/apps/inmarsat-core"

docker run --rm --network host \
	-v "$PWD:/work" \
	-w /work \
	emscripten/emsdk:latest \
	bash -lc '
		set -e
		rm -rf obj
		mkdir -p obj

		for f in vendor/mbelib/*.c; do
			emcc -O3 -msimd128 -Ivendor/mbelib -c "$f" -o "obj/mb_$(basename "$f" .c).o"
		done

		for f in vendor/jaero_dsp/libcorrect/src/convolutional/*.c; do
			emcc -O3 -msimd128 -Ivendor/jaero_dsp/libcorrect/include \
				-c "$f" -o "obj/lc_conv_$(basename "$f" .c).o"
		done
		for f in vendor/jaero_dsp/libcorrect/src/reed-solomon/*.c; do
			emcc -O3 -msimd128 -Ivendor/jaero_dsp/libcorrect/include \
				-c "$f" -o "obj/lc_rs_$(basename "$f" .c).o"
		done
		emcc -O3 -msimd128 -Ivendor/jaero_dsp/libcorrect/include \
			-c vendor/jaero_dsp/libcorrect/src/fec_shim.c -o obj/lc_fec_shim.o

		em++ -O3 -msimd128 -std=c++17 -D_USE_MATH_DEFINES \
			-Ivendor \
			-Ivendor/jaero_dsp \
			-Ivendor/jaero_dsp/libcorrect/include \
			-Ivendor/mbelib \
			inmarsat_core.cpp \
			vendor/ambe_decoder.cpp \
			vendor/jaero_dsp/DSP.cpp \
			vendor/jaero_dsp/mskdemodulator.cpp \
			vendor/jaero_dsp/oqpskdemodulator.cpp \
			vendor/jaero_dsp/burstmskdemodulator.cpp \
			vendor/jaero_dsp/burstoqpskdemodulator.cpp \
			vendor/jaero_dsp/coarsefreqestimate.cpp \
			vendor/jaero_dsp/fftwrapper.cpp \
			vendor/jaero_dsp/fftrwrapper.cpp \
			vendor/jaero_dsp/jfft.cpp \
			vendor/jaero_dsp/jconvolutionalcodec.cpp \
			vendor/jaero_dsp/aerol.cpp \
			vendor/jaero_dsp/jaero_demod.cpp \
			obj/*.o \
			-sMODULARIZE=1 \
			-sEXPORT_NAME=createInmarsatCore \
			-sEXPORT_ES6=1 \
			-sENVIRONMENT=web,worker,node \
			-sALLOW_MEMORY_GROWTH=1 \
			-sMAXIMUM_MEMORY=536870912 \
			-sSTACK_SIZE=4194304 \
			-sNO_EXIT_RUNTIME=1 \
			-sEXPORTED_FUNCTIONS="[\"_malloc\",\"_free\",\"_in_init\",\"_in_reset\",\"_in_process_u8\",\"_in_process_s16\",\"_in_input_frames\",\"_in_voice_frames\",\"_in_locked\",\"_in_ebno\",\"_in_pcm_available\",\"_in_pcm_read\",\"_in_pcm_clear\",\"_in_destroy\"]" \
			-sEXPORTED_RUNTIME_METHODS="[\"HEAPU8\",\"HEAP16\",\"HEAPF32\"]" \
			-o inmarsat_core.mjs
	'

cp inmarsat_core.mjs inmarsat_core.wasm "$OUT/"
