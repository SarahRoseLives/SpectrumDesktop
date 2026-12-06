/*
 * Inmarsat Aero 8400 voice core.
 *
 * Extracted from InmarScope's GPLv3 DDC/JAERO/AeroL path and mbelib ISC
 * AMBE decoder. The browser worker supplies local WAV IQ and consumes PCM.
 */

#include "ambe_decoder.h"
#include "ddc.h"
#include "jaero_demod.h"

#include <algorithm>
#include <cstdint>
#include <cstring>
#include <deque>
#include <memory>
#include <vector>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define CORE_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define CORE_EXPORT
#endif

extern "C" {
double oqpsk_lockingbw = 6000.0;
}

namespace {

constexpr int kAero8400 = 8400;
constexpr int kPcmPerFrame = 160;

struct Core {
	std::unique_ptr<Ddc> front;
	std::unique_ptr<Ddc> channel;
	jaero_oqpsk_cont_demod_t *demod = nullptr;
	AmbeDecoder ambe;
	std::deque<int16_t> pcm;
	std::vector<float> wide;
	std::vector<double> sub;
	std::vector<double> narrow;

	uint64_t inputFrames = 0;
	uint64_t voiceFrames = 0;

	~Core() { close(); }

	void close() {
		if (demod) {
			jaero_oqpsk_cont_destroy(demod);
			demod = nullptr;
		}
		front.reset();
		channel.reset();
		pcm.clear();
	}

	void reset() {
		inputFrames = 0;
		voiceFrames = 0;
		pcm.clear();
		if (demod) jaero_oqpsk_cont_destroy(demod);
		demod = nullptr;
	}

	static void onVoice(const uint8_t *frame, int len, int, void *user) {
		Core *core = static_cast<Core *>(user);
		core->voiceFrames++;
		if (len != AmbeDecoder::kFrameBytes) return;
		int16_t samples[kPcmPerFrame];
		int errors = core->ambe.decode(frame, samples);
		if (errors > 3) return;
		for (int i = 0; i < kPcmPerFrame; ++i) core->pcm.push_back(samples[i]);
	}

	void feedWide(const float *iq, int frames) {
		if (!front || !channel || !demod || frames <= 0) return;
		inputFrames += (uint64_t)frames;
		sub.clear();
		front->process(iq, frames, sub);
		if (sub.empty()) return;
		narrow.clear();
		channel->process(sub.data(), (int)(sub.size() / 2), narrow);
		if (narrow.empty()) return;
		jaero_oqpsk_cont_feed_iq(demod, narrow.data(), (int)(narrow.size() / 2));
	}
};

Core *gCore = nullptr;

} // namespace

extern "C" {

CORE_EXPORT int in_init(double inputRate, double centerHz, double channelHz) {
	delete gCore;
	gCore = nullptr;
	if (inputRate < 250000.0) return 0;
	auto core = std::make_unique<Core>();
	core->front = std::make_unique<Ddc>(inputRate, channelHz - centerHz, 250000.0, 200000.0);
	core->channel = std::make_unique<Ddc>(core->front->outputRate(), 0.0, 48000.0, 9000.0);
	core->demod = jaero_oqpsk_cont_create(core->channel->outputRate(), (double)kAero8400, 1, nullptr, nullptr);
	if (!core->demod) return 0;
	jaero_oqpsk_cont_set_voice_callback(core->demod, &Core::onVoice, core.get());
	jaero_oqpsk_cont_set_cpu_reduce(core->demod, 0);
	gCore = core.release();
	return 1;
}

CORE_EXPORT void in_reset() {
	if (gCore) gCore->reset();
}

CORE_EXPORT void in_process_u8(const uint8_t *bytes, int frames) {
	if (!gCore || frames <= 0) return;
	gCore->wide.clear();
	gCore->wide.reserve((size_t)frames * 2);
	for (int i = 0; i < frames; ++i) {
		gCore->wide.push_back((float(bytes[i * 2]) - 128.0f) / 128.0f);
		gCore->wide.push_back((float(bytes[i * 2 + 1]) - 128.0f) / 128.0f);
	}
	gCore->feedWide(gCore->wide.data(), frames);
}

CORE_EXPORT void in_process_s16(const int16_t *samples, int frames) {
	if (!gCore || frames <= 0) return;
	gCore->wide.clear();
	gCore->wide.reserve((size_t)frames * 2);
	for (int i = 0; i < frames; ++i) {
		gCore->wide.push_back((float)samples[i * 2] / 32768.0f);
		gCore->wide.push_back((float)samples[i * 2 + 1] / 32768.0f);
	}
	gCore->feedWide(gCore->wide.data(), frames);
}

CORE_EXPORT uint64_t in_input_frames() { return gCore ? gCore->inputFrames : 0; }
CORE_EXPORT uint64_t in_voice_frames() { return gCore ? gCore->voiceFrames : 0; }
CORE_EXPORT int in_locked() { return gCore && gCore->demod && jaero_oqpsk_cont_is_locked(gCore->demod) ? 1 : 0; }
CORE_EXPORT double in_ebno() { return gCore && gCore->demod ? jaero_oqpsk_cont_get_ebno(gCore->demod) : 0.0; }
CORE_EXPORT int in_pcm_available() { return gCore ? (int)gCore->pcm.size() : 0; }

CORE_EXPORT int in_pcm_read(int16_t *out, int maxSamples) {
	if (!gCore || !out || maxSamples <= 0) return 0;
	int count = std::min<int>(maxSamples, (int)gCore->pcm.size());
	for (int i = 0; i < count; ++i) {
		out[i] = gCore->pcm.front();
		gCore->pcm.pop_front();
	}
	return count;
}

CORE_EXPORT void in_pcm_clear() {
	if (gCore) gCore->pcm.clear();
}

CORE_EXPORT void in_destroy() {
	delete gCore;
	gCore = nullptr;
}

} // extern "C"
