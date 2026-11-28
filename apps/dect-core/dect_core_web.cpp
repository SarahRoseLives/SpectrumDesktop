/*
 * DECT WebAssembly core wrapper (upstream DeDECTive)
 * MIT. The decoder core is from DeDECTive; gr-dect2 is a reference only.
 */
#include "phase_diff.h"
#include "packet_receiver.h"
#include "packet_decoder.h"
#include "dc_blocker.h"
#include <complex>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <algorithm>
#include <vector>
static std::vector<int16_t> g_pcm;
static int16_t g_mix_frame[80] = {};
static int g_mix_first_rx_id = -1;
using namespace dedective;
static PhaseDiff g_phase;
static DCBlocker g_dc;
static uint64_t g_packets = 0, g_bad = 0, g_voice = 0, g_voice_frames = 0, g_pcm_samples = 0;
static int g_active = 0;
static char g_result[512];
static PacketReceiver* g_rx = nullptr;
static PacketDecoder* g_dec = nullptr;
static void on_packet(const ReceivedPacket& pkt) { ++g_packets; if (g_dec) g_dec->process_packet(pkt); }
static void on_lost(int id) { if (g_dec) g_dec->notify_lost(id); }
extern "C" {
void nb_reset() {
  delete g_rx; delete g_dec;
  g_packets = g_bad = g_voice = 0; g_active = 0; g_voice_frames = 0; g_pcm_samples = 0; g_pcm.clear();
  std::memset(g_mix_frame, 0, sizeof(g_mix_frame));
  g_mix_first_rx_id = -1;
  g_phase.reset(); g_dc.reset();
  g_dec = new PacketDecoder([](const PartInfo parts[], int count) {
    g_active = count;
    g_voice = 0;
    for (int i = 0; i < count; ++i) if (parts[i].voice_present) ++g_voice;
  }, [](int rx_id, const int16_t* pcm, size_t count) {
    ++g_voice_frames;
    if (count == 80) {
      if (g_mix_first_rx_id < 0) {
        std::memcpy(g_mix_frame, pcm, 80 * sizeof(int16_t));
        g_mix_first_rx_id = rx_id;
      } else if (rx_id != g_mix_first_rx_id) {
        for (int i = 0; i < 80; ++i) {
          int32_t mixed = static_cast<int32_t>(g_mix_frame[i]) + static_cast<int32_t>(pcm[i]);
          g_mix_frame[i] = static_cast<int16_t>(std::max(-32768, std::min(32767, mixed)));
        }
        g_pcm.insert(g_pcm.end(), g_mix_frame, g_mix_frame + 80);
        g_mix_first_rx_id = -1;
      } else {
        g_pcm.insert(g_pcm.end(), g_mix_frame, g_mix_frame + 80);
        std::memcpy(g_mix_frame, pcm, 80 * sizeof(int16_t));
      }
    } else {
      g_pcm.insert(g_pcm.end(), pcm, pcm + count);
    }
    g_pcm_samples = (uint64_t)g_pcm.size();
  });
  g_rx = new PacketReceiver(on_packet, on_lost);
}
void nb_feed(const int8_t* raw, int nbytes) {
  int n = nbytes / 2;
  for (int i = 0; i < n; ++i) {
    std::complex<float> s(raw[i*2] / 128.0f, raw[i*2+1] / 128.0f);
    s = g_dc.process(s);
    float phase = g_phase.process(s);
    g_rx->process_sample(phase);
  }
}
const char* nb_stats() {
  std::snprintf(g_result, sizeof(g_result), "{\"packets\":%llu,\"active\":%d,\"voice\":%d,\"voiceFrames\":%llu,\"pcm\":%llu}", (unsigned long long)g_packets, g_active, (int)g_voice, (unsigned long long)g_voice_frames, (unsigned long long)g_pcm_samples);
  return g_result;
}

const int16_t* nb_pcm_ptr() { return g_pcm.empty() ? nullptr : g_pcm.data(); }
unsigned nb_pcm_count() { return (unsigned)g_pcm.size(); }
}
