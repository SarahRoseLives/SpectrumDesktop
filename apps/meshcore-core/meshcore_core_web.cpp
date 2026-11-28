/*
 * MeshCore WebAssembly wrapper.
 *
 * Uses the MIT MeshCoreSniffer PHY/FEC and MeshCore packet code. RTL-SDR USB,
 * ImGui, SQLite, and the native GUI are not included; the ForgeDesktop shell
 * DeviceBroker supplies RTL IQ instead.
 */
#include "crypto.h"
#include "lora.h"
#include "meshcore.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <complex>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <deque>
#include <string>
#include <utility>
#include <vector>

namespace {

constexpr int kMaxEvents = 512;
constexpr double kPi = 3.14159265358979323846;
constexpr int kMaxBursts = 8;

const std::vector<uint8_t> kPublicKey = {
    0x8b, 0x33, 0x87, 0xe9, 0xc5, 0xcd, 0xea, 0x6a,
    0xc9, 0xe5, 0xed, 0xba, 0xa1, 0x15, 0xcd, 0x72};

struct ChannelKey {
    std::string label;
    std::vector<uint8_t> bytes;
    uint8_t hash = 0;
    bool enabled = true;
    bool builtin = false;
};

int mod(int a, int b) {
    const int r = a % b;
    return r < 0 ? r + b : r;
}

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

std::string hexBytes(const std::vector<uint8_t>& data) {
    return hexBytes(data.data(), data.size());
}

std::string jsonNumber(double value) {
    if (!std::isfinite(value)) return "0";
    char buf[40];
    std::snprintf(buf, sizeof(buf), "%.8g", value);
    return buf;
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
                } else {
                    out.push_back(static_cast<char>(c));
                }
        }
    }
    return out;
}

uint64_t fnv1a(const uint8_t* data, size_t len) {
    uint64_t h = 1469598103934665603ULL;
    for (size_t i = 0; i < len; ++i) {
        h ^= data[i];
        h *= 1099511628211ULL;
    }
    return h;
}

double steadySeconds() {
    return std::chrono::duration<double>(
               std::chrono::steady_clock::now().time_since_epoch())
        .count();
}

struct BandDetector {
    std::complex<double> prev = 0.0;
    std::complex<double> hp = 0.0;
    std::complex<double> lp = 0.0;
    double hpCoeff = 0.99;
    double lpCoeff = 0.1;

    void init(double fs, double bw) {
        const double hpHz = std::max(500.0, bw / 64.0);
        hpCoeff = std::exp(-2.0 * kPi * hpHz / fs);
        const double ratio = std::min(0.5, bw / fs);
        lpCoeff = 2.0 * ratio / (1.0 + ratio);
    }

    double process(std::complex<double> x) {
        const std::complex<double> blocked = x - prev + hpCoeff * hp;
        prev = x;
        hp = blocked;
        lp += lpCoeff * (blocked - lp);
        return std::norm(lp);
    }
};

class Receiver {
public:
    bool init(int sf, double bw, double fs, double thresholdDb, std::string& err) {
        params_ = mc::LoraParams{};
        params_.sf = sf;
        params_.bw = bw;
        params_.fs = fs;
        if (!mc::initLora(params_, err)) return false;
        if (!mc::cryptoSelfTest()) {
            err = "internal crypto self-test failed";
            return false;
        }
        thresholdDb_ = thresholdDb;
        detector_.init(fs, bw);
        keys_.clear();
        addBuiltinKey();
        reset();
        initialized_ = true;
        return true;
    }

    void reset() {
        active_ = false;
        quietSamples_ = 0;
        noiseFloor_ = 0.0;
        noiseHistory_.clear();
        activeHistory_.clear();
        preRoll_.clear();
        capture_.clear();
        recent_.clear();
        triggers_ = 0;
        captures_ = 0;
        packets_ = 0;
        lastCaptureSec_ = 0.0;
        lastDecodeMs_ = 0.0;
        detector_ = BandDetector{};
        if (initialized_) detector_.init(params_.fs, params_.bw);
    }

    void clearKeys() {
        keys_.clear();
        addBuiltinKey();
    }

    int addKey(const std::string& label, const uint8_t* bytes, int len) {
        if (len != 16 && len != 32) return -1;
        std::vector<uint8_t> key(bytes, bytes + len);
        for (const auto& existing : keys_) {
            if (existing.bytes == key) return existing.hash;
        }
        const auto hash = mc::sha256(key.data(), key.size());
        keys_.push_back({label.empty() ? "Private" : label, std::move(key), hash[0], true, false});
        return keys_.back().hash;
    }

    void feed(const uint8_t* raw, int bytes) {
        if (!initialized_ || bytes < 4) return;
        const int pairs = bytes / 2;
        if (pairs <= 0) return;

        const int blockSize = std::max(64, static_cast<int>(params_.fs / 1000.0));
        const size_t preRollMax = static_cast<size_t>(params_.fs / 5.0);
        const size_t quietLimit = static_cast<size_t>(params_.fs * 3.0 / 20.0);
        const size_t maxCapture = static_cast<size_t>(params_.fs * 2.0);
        const double triggerFactor = std::pow(10.0, thresholdDb_ / 20.0);

        chunk_.resize(static_cast<size_t>(pairs));
        for (int i = 0; i < pairs; ++i) {
            const double iValue = (static_cast<int>(raw[i * 2]) - 127.5) / 128.0;
            const double qValue = (static_cast<int>(raw[i * 2 + 1]) - 127.5) / 128.0;
            chunk_[static_cast<size_t>(i)] = std::complex<double>(iValue, qValue);
        }

        blockLevels_.clear();
        blockLevels_.reserve(static_cast<size_t>((pairs + blockSize - 1) / blockSize));
        for (int start = 0; start < pairs; start += blockSize) {
            const int n = std::min(blockSize, pairs - start);
            double sum = 0.0;
            for (int i = start; i < start + n; ++i) sum += detector_.process(chunk_[static_cast<size_t>(i)]);
            blockLevels_.push_back(std::sqrt(sum / static_cast<double>(n)));
        }

        if (!active_) {
            int triggerBlock = -1;
            for (size_t bi = 0; bi < blockLevels_.size(); ++bi) {
                const int start = static_cast<int>(bi) * blockSize;
                const double level = blockLevels_[bi];
                noiseHistory_.push_back(level);
                while (noiseHistory_.size() > 1000) noiseHistory_.pop_front();
                noiseFloor_ = median(noiseHistory_);
                if (noiseHistory_.size() >= 50 && level > noiseFloor_ * triggerFactor) {
                    triggerBlock = start;
                    break;
                }
            }

            if (triggerBlock >= 0) {
                active_ = true;
                quietSamples_ = 0;
                activeHistory_.clear();
                capture_.assign(preRoll_.begin(), preRoll_.end());
                const int endOfTrigger = std::min(pairs, triggerBlock + blockSize);
                capture_.insert(capture_.end(), chunk_.begin(), chunk_.begin() + endOfTrigger);
                capture_.insert(capture_.end(), chunk_.begin() + endOfTrigger, chunk_.end());
                preRoll_.clear();
                ++triggers_;
            } else {
                for (const auto& sample : chunk_) preRoll_.push_back(sample);
                while (preRoll_.size() > preRollMax) preRoll_.pop_front();
            }
            return;
        }

        capture_.insert(capture_.end(), chunk_.begin(), chunk_.end());
        for (size_t bi = 0; bi < blockLevels_.size(); ++bi) {
            const int start = static_cast<int>(bi) * blockSize;
            const int n = std::min(blockSize, pairs - start);
            const double level = blockLevels_[bi];
            activeHistory_.push_back(level);
            while (activeHistory_.size() > 50) activeHistory_.pop_front();
            double activeMedian = level;
            if (activeHistory_.size() >= 50) activeMedian = median(activeHistory_);
            if (activeMedian < noiseFloor_ * 1.4) quietSamples_ += static_cast<size_t>(n);
            else quietSamples_ = 0;
        }

        if (quietSamples_ > quietLimit || capture_.size() > maxCapture) {
            lastCaptureSec_ = static_cast<double>(capture_.size()) / params_.fs;
            const auto start = std::chrono::steady_clock::now();
            decodeCapture();
            lastDecodeMs_ = std::chrono::duration<double, std::milli>(
                                std::chrono::steady_clock::now() - start)
                                .count();
            ++captures_;
            active_ = false;
            quietSamples_ = 0;
            capture_.clear();
        }
    }

    const char* stats() {
        std::snprintf(stats_, sizeof(stats_),
                      "{\"floor\":%.8g,\"triggers\":%llu,\"captures\":%llu,\"packets\":%llu,"
                      "\"active\":%s,\"lastCaptureSec\":%.4f,\"lastDecodeMs\":%.2f}",
                      noiseFloor_, static_cast<unsigned long long>(triggers_),
                      static_cast<unsigned long long>(captures_),
                      static_cast<unsigned long long>(packets_), active_ ? "true" : "false",
                      lastCaptureSec_, lastDecodeMs_);
        return stats_;
    }

    const char* pollEvent() {
        if (events_.empty()) return nullptr;
        eventOut_ = std::move(events_.front());
        events_.pop_front();
        return eventOut_.c_str();
    }

private:
    void addBuiltinKey() {
        const auto hash = mc::sha256(kPublicKey.data(), kPublicKey.size());
        keys_.push_back({"Public", kPublicKey, hash[0], true, true});
    }

    static double median(const std::deque<double>& values) {
        if (values.empty()) return 1e-9;
        std::vector<double> sorted(values.begin(), values.end());
        const size_t mid = sorted.size() / 2;
        std::nth_element(sorted.begin(), sorted.begin() + mid, sorted.end());
        return std::max(sorted[mid], 1e-9);
    }

    void pushEvent(const std::string& event) {
        events_.push_back(event);
        while (events_.size() > kMaxEvents) events_.pop_front();
    }

    bool duplicate(const mc::MeshCorePacket& packet) {
        std::vector<uint8_t> hashBytes = packet.payload;
        hashBytes.insert(hashBytes.end(), packet.path.begin(), packet.path.end());
        hashBytes.push_back(packet.pathLenByte);
        hashBytes.push_back(packet.route);
        const uint64_t h = fnv1a(hashBytes.data(), hashBytes.size());
        const double now = steadySeconds();
        while (!recent_.empty() && now - recent_.front().second > 2.0) recent_.pop_front();
        for (const auto& entry : recent_) {
            if (entry.first == h) return true;
        }
        recent_.push_back({h, now});
        return false;
    }

    void decodeCapture() {
        mc::LoraPacket packet;
        std::string log;
        if (!mc::decodeLora(capture_, params_, packet, log, false, kMaxBursts)) return;
        const int payloadLen = packet.header.payloadLen;
        if (payloadLen <= 0 || static_cast<size_t>(payloadLen) > packet.data.size()) return;
        std::vector<uint8_t> mesh(packet.data.begin(), packet.data.begin() + payloadLen);

        mc::MeshCorePacket parsed;
        std::string error;
        if (!mc::parseMeshCore(mesh, parsed, error) || !mc::isMeshCoreV1(parsed)) return;
        if (duplicate(parsed)) return;

        ++packets_;
        std::string event = "{\"kind\":\"packet\",\"header\":" + std::to_string(parsed.header) +
                            ",\"version\":" + std::to_string(parsed.version) +
                            ",\"route\":" + std::to_string(parsed.route) +
                            ",\"type\":" + std::to_string(parsed.type) +
                            ",\"typeName\":\"" + jsonEscape(mc::meshcorePayloadName(parsed.type)) +
                            "\",\"routeName\":\"" + jsonEscape(mc::meshcoreRouteName(parsed.route)) +
                            "\",\"hops\":" + std::to_string(parsed.hashCount) +
                            ",\"path\":\"" + hexBytes(parsed.path) +
                            "\",\"pathLenByte\":" + std::to_string(parsed.pathLenByte) +
                            ",\"raw\":\"" + hexBytes(mesh) +
                            "\",\"payload\":\"" + hexBytes(parsed.payload) +
                            "\",\"quality\":" + jsonNumber(packet.quality);

        bool hasChannel = false;
        if (parsed.type == 0x05 || parsed.type == 0x06) {
            uint8_t channelHash = parsed.payload.empty() ? 0 : parsed.payload[0];
            std::string channelLabel = "Unknown";
            bool macOk = false;
            bool decrypted = false;
            for (const auto& key : keys_) {
                if (!key.enabled) continue;
                std::vector<uint8_t> plaintext;
                bool keyMacOk = false;
                uint8_t expected = 0;
                if (!mc::decryptGroupPayload(parsed, key.bytes, plaintext, keyMacOk, expected))
                    continue;
                channelHash = expected;
                channelLabel = key.label;
                macOk = keyMacOk;
                decrypted = true;
                if (parsed.type == 0x05) {
                    uint32_t timestamp = 0;
                    uint8_t flags = 0;
                    std::string text;
                    if (mc::parseGroupText(plaintext, timestamp, flags, text)) {
                        std::string sender;
                        const size_t split = text.find(": ");
                        if (split != std::string::npos) {
                            sender = text.substr(0, split);
                            text = text.substr(split + 2);
                        }
                        event += ",\"text\":{\"timestamp\":" + std::to_string(timestamp) +
                                 ",\"flags\":" + std::to_string(flags) +
                                 ",\"sender\":\"" + jsonEscape(sender) +
                                 "\",\"message\":\"" + jsonEscape(text) + "\"}";
                    }
                } else {
                    uint16_t dataType = 0;
                    std::vector<uint8_t> data;
                    if (mc::parseGroupData(plaintext, dataType, data)) {
                        event += ",\"data\":{\"type\":" + std::to_string(dataType) +
                                 ",\"hex\":\"" + hexBytes(data) + "\"}";
                    }
                }
                break;
            }
            hasChannel = true;
            event += ",\"channelHash\":" + std::to_string(channelHash) +
                     ",\"channelLabel\":\"" + jsonEscape(channelLabel) +
                     "\",\"macOk\":" + (macOk ? "true" : "false") +
                     ",\"decrypted\":" + (decrypted ? "true" : "false");
        }

        if (parsed.type == 0x04) {
            mc::MeshCoreAdvert advert;
            if (mc::parseAdvert(parsed.payload, advert)) {
                event += ",\"advert\":{\"pubkey\":\"" + hexBytes(advert.publicKey, 32) +
                         "\",\"name\":\"" + jsonEscape(advert.name) +
                         "\",\"nodeType\":" + std::to_string(advert.nodeType) +
                         ",\"nodeTypeName\":\"" +
                         jsonEscape(mc::meshcoreNodeTypeName(advert.nodeType)) +
                         "\",\"hasLocation\":" + (advert.hasLocation ? "true" : "false") +
                         ",\"lat\":" + jsonNumber(advert.hasLocation ? advert.latitude / 1e6 : 0.0) +
                         ",\"lon\":" + jsonNumber(advert.hasLocation ? advert.longitude / 1e6 : 0.0) +
                         ",\"timestamp\":" + std::to_string(advert.timestamp) +
                         ",\"signatureValid\":" + (advert.signatureValid ? "true" : "false") + "}";
            }
        }

        if (!hasChannel) event += ",\"channelHash\":null,\"channelLabel\":\"\",\"decrypted\":false";
        event += "}";
        pushEvent(event);
    }

    mc::LoraParams params_{};
    double thresholdDb_ = 3.0;
    BandDetector detector_{};
    bool initialized_ = false;
    bool active_ = false;
    size_t quietSamples_ = 0;
    double noiseFloor_ = 0.0;
    double lastCaptureSec_ = 0.0;
    double lastDecodeMs_ = 0.0;
    uint64_t triggers_ = 0;
    uint64_t captures_ = 0;
    uint64_t packets_ = 0;
    std::deque<double> noiseHistory_;
    std::deque<double> activeHistory_;
    std::deque<std::complex<double>> preRoll_;
    std::vector<std::complex<double>> capture_;
    std::vector<std::complex<double>> chunk_;
    std::vector<double> blockLevels_;
    std::deque<std::pair<uint64_t, double>> recent_;
    std::vector<ChannelKey> keys_;
    std::deque<std::string> events_;
    std::string eventOut_;
    char stats_[512] = {};
    std::string error_;
};

Receiver g_receiver;
std::string g_error;

} // namespace

extern "C" {

int mc_init(int sf, double bw, double fs, double thresholdDb) {
    g_error.clear();
    std::string error;
    if (!g_receiver.init(sf, bw, fs, thresholdDb, error)) {
        g_error = error;
        return 0;
    }
    return 1;
}

void mc_reset() { g_receiver.reset(); }

void mc_feed(const uint8_t* iq, int bytes) { g_receiver.feed(iq, bytes); }

void mc_clear_keys() { g_receiver.clearKeys(); }

int mc_add_key(const char* label, const uint8_t* key, int len) {
    if (!key || len <= 0) return -1;
    return g_receiver.addKey(label ? label : "", key, len);
}

const char* mc_poll_event() { return g_receiver.pollEvent(); }

const char* mc_stats() { return g_receiver.stats(); }

const char* mc_error() { return g_error.c_str(); }

} // extern "C"
