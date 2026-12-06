/*
 * OpenITC web core for SpectrumDesktop.
 * Copyright (c) 2026 Sarah Rose
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * Browser adapter around SarahRose's original ITC channelizer and PHY/FEC
 * decoder. RTL capture, USB, GUI, SQLite, and ZeroMQ from the native project
 * are intentionally not included. See README.md for provenance.
 */
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <string>
#include <unordered_set>
#include <vector>

#include <emscripten/emscripten.h>

#include "dsp.h"
#include "itc.h"

namespace openitc {
namespace {

constexpr int kChannels[] = {
    101, 102, 107, 108, 113, 114, 125, 126, 127, 128,
    131, 132, 134, 141, 142, 147, 148, 153, 154, 165,
    166, 167, 168, 171, 172, 174, 176,
};
constexpr uint32_t kBaseFrequency = 217587500u;
constexpr uint32_t kChannelStep = 25000u;
constexpr int kChunkMs = 250;

uint32_t g_center = 221050000u;
uint32_t g_sample_rate = 2304000u;
int g_max_errors = 8;
int g_scan_width = 8;
int g_scan_cursor = 0;
std::vector<uint8_t> g_pending;
std::string g_result;
unsigned long long g_chunks = 0;
unsigned long long g_packets = 0;
unsigned long long g_sync_hits = 0;

constexpr uint32_t channel_frequency(uint32_t channel) {
    return kBaseFrequency + channel * kChannelStep;
}

struct Found {
    int type = 0;
    std::vector<uint8_t> payload;
    int errors = 0;
};

std::vector<Found> decode_stream(const std::vector<cf>& baseband, int max_errors,
                                            unsigned long long& sync_hits) {
    constexpr int sps = 12;
    std::vector<Found> out;
    std::unordered_set<std::string> seen;
    for (int offset = 0; offset < sps; ++offset) {
        std::vector<uint8_t> bits;
        pi4dqpsk_demod(baseband, sps, offset, bits);
        const auto hits = find_sync(bits, max_errors);
        sync_hits += hits.size();
        for (const auto& hit : hits) {
            const auto bytes = pack_bits_msb(bits, hit.bit_pos,
                                             kUniqueWordLen + 6 * 8 + 256 * 8);
            if (bytes.size() < 14) continue;
            ItcPacket packet;
            if (!decode_packet(bytes, packet) || !packet.valid) continue;
            std::string key(reinterpret_cast<const char*>(packet.payload.data()),
                            packet.payload.size());
            key.push_back(static_cast<char>(packet.type));
            if (!seen.insert(key).second) continue;
            out.push_back({packet.type, std::move(packet.payload), hit.errors});
        }
    }
    return out;
}

void append_hex(std::string& out, const std::vector<uint8_t>& data) {
    static constexpr char kHex[] = "0123456789abcdef";
    out.reserve(out.size() + data.size() * 2);
    for (uint8_t value : data) {
        out.push_back(kHex[value >> 4]);
        out.push_back(kHex[value & 0x0f]);
    }
}

void process_chunk(const uint8_t* data, size_t bytes) {
    if (bytes < 2) return;
    std::vector<uint8_t> iq(data, data + bytes);
    const std::vector<cf> x0 = to_baseband(iq);

    const int fr_factor = static_cast<int>(g_sample_rate / 192000u);
    if (fr_factor < 1) return;
    FirDecimator decfr(fr_factor, 0.45 * 192000.0 / g_sample_rate,
                       16 * fr_factor + 1);
    FirDecimator dechr(2, 0.45 * 96000.0 / 192000.0, 33);

    unsigned long long local_hits = 0;
    std::vector<std::tuple<int, int, Found>> found;
    const int channel_count = static_cast<int>(sizeof(kChannels) / sizeof(kChannels[0]));
    const int scan_width = std::max(1, std::min(g_scan_width, channel_count));
    const int scan_start = g_scan_cursor;
    for (int n = 0; n < scan_width; ++n) {
        const int channel = kChannels[(scan_start + n) % channel_count];
        std::vector<cf> mixed = x0;
        mix_shift(mixed, static_cast<double>(channel_frequency(channel)) - g_center,
                  g_sample_rate);
        std::vector<cf> yfr;
        decfr.process(mixed, yfr);
        std::vector<cf> yhr;
        dechr.process(yfr, yhr);
        const std::vector<cf>* streams[2] = {&yfr, &yhr};
        for (int mode = 0; mode < 2; ++mode) {
            for (auto& item : decode_stream(*streams[mode], g_max_errors, local_hits))
                found.emplace_back(channel, mode, std::move(item));
        }
    }

    g_scan_cursor = (scan_start + scan_width) % channel_count;
    ++g_chunks;
    g_sync_hits += local_hits;
    g_packets += found.size();

    g_result = "{\"packets\":[";
    bool first = true;
    for (auto& [channel, mode, packet] : found) {
        if (!first) g_result.push_back(',');
        first = false;
        g_result += "{\"channel\":" + std::to_string(channel);
        g_result += ",\"mode\":" + std::to_string(mode);
        g_result += ",\"type\":" + std::to_string(packet.type);
        g_result += ",\"errors\":" + std::to_string(packet.errors);
        g_result += ",\"payload\":\"";
        append_hex(g_result, packet.payload);
        g_result += "\"}";
    }
    g_result += "],\"chunks\":" + std::to_string(g_chunks);
    g_result += ",\"syncHits\":" + std::to_string(g_sync_hits);
    g_result += ",\"totalPackets\":" + std::to_string(g_packets);
    g_result += ",\"scanStart\":" + std::to_string(scan_start);
    g_result += ",\"scanWidth\":" + std::to_string(scan_width) + "}";
}

void empty_result() {
    g_result = "{\"packets\":[],\"chunks\":" + std::to_string(g_chunks);
    g_result += ",\"syncHits\":" + std::to_string(g_sync_hits);
    g_result += ",\"totalPackets\":" + std::to_string(g_packets);
    g_result += ",\"scanStart\":" + std::to_string(g_scan_cursor);
    g_result += ",\"scanWidth\":" + std::to_string(g_scan_width) + "}";
}

}  // namespace
}  // namespace openitc

extern "C" {

EMSCRIPTEN_KEEPALIVE
void oitc_reset(int center_hz, int sample_rate_hz, int max_errors, int scan_width) {
    using namespace openitc;
    g_center = static_cast<uint32_t>(center_hz);
    g_sample_rate = static_cast<uint32_t>(sample_rate_hz);
    g_max_errors = std::max(0, std::min(max_errors, 16));
    g_scan_width = std::max(1, std::min(scan_width, 27));
    g_scan_cursor = 0;
    g_pending.clear();
    g_chunks = 0;
    g_packets = 0;
    g_sync_hits = 0;
    empty_result();
}

EMSCRIPTEN_KEEPALIVE
const char* oitc_feed(const uint8_t* data, int bytes) {
    using namespace openitc;
    if (data && bytes > 0)
        g_pending.insert(g_pending.end(), data, data + bytes);

    const size_t chunk_bytes =
        static_cast<size_t>(g_sample_rate) * kChunkMs / 1000 * 2;
    if (chunk_bytes == 0) {
        empty_result();
        return g_result.c_str();
    }

    size_t consumed = 0;
    while (g_pending.size() - consumed >= chunk_bytes) {
        process_chunk(g_pending.data() + consumed, chunk_bytes);
        consumed += chunk_bytes;
    }
    if (consumed > 0)
        g_pending.erase(g_pending.begin(), g_pending.begin() + consumed);

    if (consumed == 0) empty_result();
    return g_result.c_str();
}

EMSCRIPTEN_KEEPALIVE
const char* oitc_flush() {
    using namespace openitc;
    if (!g_pending.empty()) {
        process_chunk(g_pending.data(), g_pending.size());
        g_pending.clear();
    } else {
        empty_result();
    }
    return g_result.c_str();
}

EMSCRIPTEN_KEEPALIVE
const char* oitc_stats() {
    using namespace openitc;
    empty_result();
    return g_result.c_str();
}

}  // extern "C"
