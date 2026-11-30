/*
 * MeshCoreTRX browser core.
 *
 * Uses the MIT MeshCoreTRX PHY/mesh/engine work. The native libiio Pluto
 * transport, Dear ImGui GUI, filesystem persistence, and WAV writer are not
 * included. The SpectrumDesktop shell DeviceBroker supplies Pluto IQ and TX.
 */
#include "app/engine.h"
#include "decimator.h"
#include "mesh/identity.h"
#include "mesh/meshcore_build.h"
#include "mesh/meshcore.h"
#include "phy/lora_demod.h"
#include "phy/lora_mod.h"

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <complex>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <deque>
#include <memory>
#include <string>
#include <vector>

namespace {

constexpr double kDemodRate = 250000.0;
constexpr size_t kPreRollMax = 200000;

std::string errorText;

std::string hexBytes(const uint8_t* data, size_t len) {
    static const char* hex = "0123456789abcdef";
    std::string out;
    out.reserve(len * 2);
    for (size_t i = 0; i < len; ++i) {
        out.push_back(hex[data[i] >> 4]);
        out.push_back(hex[data[i] & 0x0f]);
    }
    return out;
}

std::string jsonEscape(const std::string& value) {
    std::string out;
    out.reserve(value.size() + 8);
    for (unsigned char c : value) {
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\f': out += "\\f"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) {
                    char buf[7];
                    std::snprintf(buf, sizeof(buf), "\\u%04x", c);
                    out += buf;
                } else out.push_back(static_cast<char>(c));
        }
    }
    return out;
}

std::string number(double value) {
    if (!std::isfinite(value)) return "0";
    char buf[40];
    std::snprintf(buf, sizeof(buf), "%.8g", value);
    return buf;
}

// In-channel energy detector from the MeshCoreSniffer live receiver. A plain
// broadband RMS detector misses a 62.5 kHz LoRa signal inside the 250 kHz
// decimated stream; this DC blocker plus one-pole low-pass has an equivalent
// noise bandwidth close to the LoRa channel.
struct BandDetector {
    std::complex<double> prev{};
    std::complex<double> hp{};
    std::complex<double> lp{};
    double hpCoeff = 0.99;
    double lpCoeff = 0.1;

    void init(double fs, double bw) {
        if (fs <= 0.0 || bw <= 0.0) return;
        const double hpHz = std::max(500.0, bw / 64.0);
        hpCoeff = std::exp(-2.0 * M_PI * hpHz / fs);
        const double r = std::min(0.5, bw / fs);
        lpCoeff = 2.0 * r / (1.0 + r);
    }

    void reset() { prev = hp = lp = 0.0; }

    double process(std::complex<double> x) {
        const std::complex<double> blocked = x - prev + hpCoeff * hp;
        prev = x;
        hp = blocked;
        lp += lpCoeff * (blocked - lp);
        return std::norm(lp);
    }
};

struct State {
    std::unique_ptr<mctrx::Identity> identity;
    std::unique_ptr<mctrx::Engine> engine;
    mctrx::LoraModParams mod;
    mc::LoraParams demod;
    mctrx::RationalDecimator decimator{kDemodRate * 384.0 / 25.0, kDemodRate};
    BandDetector detector;
    bool initialized = false;
    bool receiving = false;

    std::deque<std::complex<double>> preRoll;
    std::vector<std::complex<double>> capture;
    std::deque<double> noiseHistory;
    double noiseFloor = 1e-6;
    bool active = false;
    int quietBlocks = 0;
    double thresholdDb = 3.0;
    uint64_t captures = 0;
    uint64_t decoded = 0;
    uint64_t triggers = 0;
    uint64_t decimatedSeen = 0;
    uint64_t triggerAt = 0;
    uint64_t sinceDecode = 0;

    std::deque<std::vector<uint8_t>> txQueue;
    std::vector<uint8_t> txIq;
    std::vector<uint8_t> inputScratch;
    std::string json;
};

State state;

void resetReceiver() {
    state.preRoll.clear();
    state.capture.clear();
    state.noiseHistory.clear();
    state.noiseFloor = 1e-6;
    state.active = false;
    state.quietBlocks = 0;
    state.captures = 0;
    state.decoded = 0;
    state.triggers = 0;
    state.decimator.reset();
}

double median(std::deque<double> values) {
    if (values.empty()) return 1e-6;
    std::sort(values.begin(), values.end());
    return std::max(1e-6, values[values.size() / 2]);
}

bool decodeCapture() {
    mc::LoraPacket packet;
    std::string why;
    ++state.captures;
    if (!mc::decodeLora(state.capture, state.demod,
                        packet, why, false, state.demod.sf >= 8 ? 4 : 2)) {
        errorText = "capture " + std::to_string(state.capture.size()) + " samples: " + why;
        return false;
    }
    const int length = packet.header.payloadLen;
    if (length <= 0 || static_cast<size_t>(length) > packet.data.size()) {
        errorText = "decoded packet has invalid payload length";
        return false;
    }
    std::vector<uint8_t> raw(packet.data.begin(), packet.data.begin() + length);
    state.engine->handleRaw(raw, 0.0f, packet.quality);
    ++state.decoded;
    return true;
}

void processDecimatedBlock(const std::complex<double>* data, size_t count) {
	if (!count) return;
	state.decimatedSeen += count;
	double energy = 0.0;
	for (size_t i = 0; i < count; ++i) energy += state.detector.process(data[i]);
	const double level = std::sqrt(energy / static_cast<double>(count));
	state.noiseHistory.push_back(level);
	while (state.noiseHistory.size() > 200) state.noiseHistory.pop_front();
	state.noiseFloor = median(state.noiseHistory);
	const double trigger = std::pow(10.0, state.thresholdDb / 20.0);

	// Keep a rolling capture large enough for a full MeshCore packet.  The
	// detector only decides when to decode; it does not trim the preamble.
	state.capture.insert(state.capture.end(), data, data + count);
	const size_t captureMax = state.demod.sf >= 11 ? 1000000 : state.demod.sf >= 10 ? 600000 : state.demod.sf >= 9 ? 400000 : state.demod.sf >= 8 ? 300000 : 150000;
	if (state.capture.size() > captureMax) {
		state.capture.erase(state.capture.begin(),
		                    state.capture.begin() + static_cast<std::ptrdiff_t>(state.capture.size() - captureMax));
	}

	state.sinceDecode += count;
	if (state.active) {
		if (level < state.noiseFloor * 1.35) ++state.quietBlocks;
		else state.quietBlocks = 0;
	}

	// Decode one completed burst at a time. Decoding the rolling window every
	// 40 ms keeps the WASM worker permanently busy on noise and makes real
	// messages appear seconds late. Fall back to a one-second scan only when
	// no trigger was seen, so weak or unusual packets are still recoverable.
	const bool burstComplete = state.active && state.quietBlocks >= 4;
	const bool stalled = state.active && state.sinceDecode >= 250000;
	const bool fallback = !state.active && state.sinceDecode >= 250000;
	const bool shouldDecode = (burstComplete || stalled || fallback) &&
		state.capture.size() >= 50000;
	if (shouldDecode) {
		state.sinceDecode = 0;
		if (decodeCapture()) {
			state.capture.clear();
			state.active = false;
			state.quietBlocks = 0;
			return;
		}
		if (state.active) {
			state.capture.clear();
			state.active = false;
			state.quietBlocks = 0;
		}
	}

	if (!state.active) {
		if (state.noiseHistory.size() > 30 && level > state.noiseFloor * std::max(1.35, trigger)) {
			state.active = true;
			state.quietBlocks = 0;
			state.sinceDecode = 0;
			state.triggerAt = state.decimatedSeen;
			if (state.capture.size() > kPreRollMax) {
				state.capture.erase(
					state.capture.begin(),
					state.capture.begin() +
						static_cast<std::ptrdiff_t>(state.capture.size() - kPreRollMax));
			}
			++state.triggers;
		}
	}
}

void processDecimated(const std::vector<std::complex<double>>& block) {
	// Feed in native-style small blocks so the noise floor and burst
	// detector do not treat a large Pluto transfer as one block.
	constexpr size_t kBlockSamples = 1024;
	for (size_t offset = 0; offset < block.size(); offset += kBlockSamples) {
		processDecimatedBlock(block.data() + offset,
		                      std::min(kBlockSamples, block.size() - offset));
	}
}

void txCallback(std::vector<uint8_t> raw, int) {
    if (state.engine) state.txQueue.push_back(std::move(raw));
}

void pumpTx() {
    if (state.txQueue.empty()) return;
    auto raw = std::move(state.txQueue.front());
    state.txQueue.pop_front();
    std::string err;
    auto iq = mctrx::modulateLoraWithPad(raw, state.mod,
                                         static_cast<int>(state.mod.fs * 0.01),
                                         static_cast<int>(state.mod.fs * 0.02), &err);
    if (iq.empty()) {
        errorText = "modulate: " + err;
        return;
    }
    state.txIq.resize(iq.size() * 4);
    auto* out = reinterpret_cast<int16_t*>(state.txIq.data());
    constexpr double scale = 0.55 * 32767.0;
    for (size_t i = 0; i < iq.size(); ++i) {
        out[i * 2] = static_cast<int16_t>(std::llround(std::max(-1.0, std::min(1.0, iq[i].real())) * scale));
        out[i * 2 + 1] = static_cast<int16_t>(std::llround(std::max(-1.0, std::min(1.0, iq[i].imag())) * scale));
    }
}

std::string buildState() {
    if (!state.engine || !state.identity) return "{}";
    std::string out = "{\"pub\":\"" + state.identity->pubHex() + "\",\"messages\":[";
    const auto messages = state.engine->messages();
    for (size_t i = 0; i < messages.size(); ++i) {
        const auto& message = messages[i];
        if (i) out += ',';
        out += "{\"outgoing\":" + std::string(message.outgoing ? "true" : "false");
        out += ",\"direct\":" + std::string(message.direct ? "true" : "false");
        out += ",\"acked\":" + std::string(message.acked ? "true" : "false");
        out += ",\"channel\":\"" + jsonEscape(message.channel) + "\"";
        out += ",\"sender\":\"" + jsonEscape(message.sender) + "\"";
        out += ",\"text\":\"" + jsonEscape(message.text) + "\"";
        out += ",\"timestamp\":" + std::to_string(message.timestamp);
        out += ",\"hops\":" + std::to_string(message.hops);
        out += ",\"snr\":" + number(message.snr) + "}";
    }
    out += "],\"contacts\":[";
    const auto contacts = state.engine->contacts();
    for (size_t i = 0; i < contacts.size(); ++i) {
        const auto& contact = contacts[i];
        if (i) out += ',';
        out += "{\"name\":\"" + jsonEscape(contact.name) + "\",\"pub\":\"" +
               hexBytes(contact.pub.data(), 8) + "...\",\"hasLocation\":" +
               (contact.hasLocation ? "true" : "false") + ",\"lat\":" + number(contact.lat) +
               ",\"lon\":" + number(contact.lon) + ",\"lastSeen\":" + number(contact.lastSeen) + "}";
    }
    out += "],\"packets\":[";
    const auto packets = state.engine->packets();
    const size_t first = packets.size() > 200 ? packets.size() - 200 : 0;
    for (size_t i = first; i < packets.size(); ++i) {
        const auto& packet = packets[i];
        if (i != first) out += ',';
        out += "{\"type\":\"" + jsonEscape(mc::meshcorePayloadName(packet.type)) + "\",\"route\":\"" +
               jsonEscape(mc::meshcoreRouteName(packet.route)) + "\",\"hops\":" +
               std::to_string(packet.hops) + ",\"quality\":" + number(packet.quality) + "}";
    }
    const auto stats = state.engine->stats();
    out += "],\"stats\":{\"rx\":" + std::to_string(stats.rxPackets) + ",\"tx\":" +
           std::to_string(stats.txPackets) + ",\"dropped\":" + std::to_string(stats.dropped) +
           ",\"captures\":" + std::to_string(state.captures) + ",\"decoded\":" +
           std::to_string(state.decoded) + ",\"triggers\":" + std::to_string(state.triggers) +
           ",\"noise\":" + number(state.noiseFloor) + "}}";
    return out;
}

} // namespace

extern "C" {

int mcx_init(const uint8_t* seed, int seedLen, const char* name, int role,
             double lat, double lon, int hasLocation, int sf, double bw, int cr, double thresholdDb) {
    if (!seed || seedLen != 32) return 0;
    std::array<uint8_t, 32> material{};
    std::memcpy(material.data(), seed, 32);
    state.identity = std::make_unique<mctrx::Identity>(mctrx::Identity::fromSeed(material));
    state.engine = std::make_unique<mctrx::Engine>();
    state.engine->setPersistence(false);
    state.engine->init(*state.identity, name ? name : "MeshCoreTRX", hasLocation != 0, lat, lon,
                       role == 1 ? mctrx::Role::Repeater : mctrx::Role::Companion);
    state.engine->setTx(txCallback);
    state.mod.sf = sf;
    state.mod.bw = bw;
    state.mod.fs = 3840000.0;
    state.mod.cr = std::min(8, std::max(5, cr));
    state.mod.preambleLen = sf <= 8 ? 32 : 16;
    state.mod.syncWord = 0x12;
    state.thresholdDb = thresholdDb;
    state.decimator = mctrx::RationalDecimator(state.mod.fs, kDemodRate);
    std::string err;
    state.demod = mc::LoraParams{};
    state.demod.sf = sf;
    state.demod.bw = bw;
    state.demod.fs = kDemodRate;
    if (!mc::initLora(state.demod, err)) {
        errorText = err;
        return 0;
    }
    state.detector.init(kDemodRate, bw);
    resetReceiver();
    state.initialized = true;
    return 1;
}

int mcx_configure(int sf, double bw, int cr, double thresholdDb) {
    if (!state.initialized) return 0;
    state.mod.sf = sf;
    state.mod.bw = bw;
    state.mod.fs = 3840000.0;
    state.mod.cr = std::min(8, std::max(5, cr));
    state.mod.preambleLen = sf <= 8 ? 32 : 16;
    state.mod.syncWord = 0x12;
    state.thresholdDb = thresholdDb;
    state.decimator = mctrx::RationalDecimator(state.mod.fs, kDemodRate);
    state.demod = mc::LoraParams{};
    state.demod.sf = sf;
    state.demod.bw = bw;
    state.demod.fs = kDemodRate;
    std::string err;
    if (!mc::initLora(state.demod, err)) {
        errorText = err;
        return 0;
    }
    state.detector.init(kDemodRate, bw);
    resetReceiver();
    return 1;
}

int mcx_set_role(int role) {
    if (!state.engine) return 0;
    state.engine->setRole(role == 1 ? mctrx::Role::Repeater : mctrx::Role::Companion);
    return 1;
}

const char* mcx_pub() {
    static std::string value;
    value = state.identity ? state.identity->pubHex() : "";
    return value.c_str();
}

const char* mcx_error() { return errorText.c_str(); }

void mcx_reset() {
    resetReceiver();
    state.txQueue.clear();
    state.txIq.clear();
}

int mcx_add_channel(const char* name, const uint8_t* key, int keyLen) {
    if (!state.engine || !key || (keyLen != 16 && keyLen != 32)) return 0;
    return state.engine->addChannel(name ? name : "Private",
                                   std::vector<uint8_t>(key, key + keyLen)) ? 1 : 0;
}

void mcx_send_group(int channelIndex, const char* text) {
    if (state.engine && text) state.engine->sendGroupText(channelIndex, text);
}

void mcx_send_advert() {
    if (state.engine) state.engine->sendAdvert(true);
}

void mcx_feed_iq16(const uint8_t* raw, int bytes) {
    if (!state.initialized || bytes < 8) return;
    const int samples = bytes / 4;
    std::vector<std::complex<double>> input(static_cast<size_t>(samples));
    const auto* values = reinterpret_cast<const int16_t*>(raw);
    for (int i = 0; i < samples; ++i) {
        input[static_cast<size_t>(i)] = {values[i * 2] / 2048.0, values[i * 2 + 1] / 2048.0};
    }
    std::vector<std::complex<double>> decimated;
    state.decimator.process(input.data(), input.size(), decimated);
    processDecimated(decimated);
}

void mcx_poll_tx() {
    pumpTx();
}

int mcx_tx_len() { return static_cast<int>(state.txIq.size()); }

const uint8_t* mcx_tx_ptr() { return state.txIq.data(); }

void mcx_clear_tx() { state.txIq.clear(); }

const char* mcx_state() {
    state.json = buildState();
    return state.json.c_str();
}

} // extern "C"
