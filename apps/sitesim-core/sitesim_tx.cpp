#include "C4FM.hpp"
#include "Frame.hpp"
#include "TSBK.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

namespace {
struct TxConfig {
    uint16_t nac = 0x293;
    uint32_t wacn = 0xBEEF0;
    uint16_t sysid = 0x123;
    uint8_t rfssid = 1;
    uint8_t siteid = 1;
    double ccHz = 438.800e6;
    double vcHz = 438.300e6;
    double offsetMHz = -5.0;
    double deviationHz = 1800.0;
    double sampleRateHz = 1'536'000.0;
    bool minimal = false;
    uint16_t chanId = 1;
    uint16_t voiceChanId = 2;
    uint16_t bwUnits = 100;
    uint16_t chSpacUnits = 100;
    uint16_t vchanNum = 1;
    uint16_t ccChanNum = 0;
    double vcBaseHz = 438.2875e6;
    int16_t offsetUnits = -20;
};

struct TxState {
    TxConfig cfg;
    p25::C4FM c4fm;
    bool configured = false;
    bool running = false;
    uint64_t frameCount = 0;
    size_t rotation = 0;
    std::vector<int8_t> iq;
    size_t iqPos = 0;
    std::string lastMessage = "idle";
};

TxState state;

void setMessage(const std::string& message) {
    state.lastMessage = message;
}

std::array<uint8_t, 12> syncMessage() {
    return p25::BuildSyncBcast();
}

std::vector<std::array<uint8_t, 12>> rotationMessages(const TxConfig& cfg) {
    std::vector<std::array<uint8_t, 12>> rotation;
    rotation.push_back(p25::BuildIDENUp(
        uint8_t(cfg.chanId), cfg.bwUnits, cfg.offsetUnits, cfg.chSpacUnits,
        uint64_t(cfg.ccHz)
    ));
    rotation.push_back(p25::BuildIDENUp(
        uint8_t(cfg.voiceChanId), cfg.bwUnits, cfg.offsetUnits, cfg.chSpacUnits,
        uint64_t(cfg.vcBaseHz)
    ));
    rotation.push_back(p25::BuildNetStatusBcast(
        cfg.wacn, cfg.sysid, cfg.chanId, cfg.ccChanNum,
        p25::SSC_VOICE_DATA_REGISTRATION
    ));
    rotation.push_back(p25::BuildRFSSStatusBcast(
        0x00, cfg.sysid, cfg.rfssid, cfg.siteid, cfg.chanId, cfg.ccChanNum,
        p25::SSC_VOICE_DATA_REGISTRATION
    ));
    if (!cfg.minimal) {
        rotation.push_back(p25::BuildMotoBaseStationId(uint8_t(cfg.chanId), cfg.ccChanNum, ""));
        rotation.push_back(p25::BuildMotoScanMarker(0x00, 0xC0, 0x0000));
        rotation.push_back(p25::BuildMotoTrafficChannelId(0x4000C00000000800ull));
        rotation.push_back(p25::BuildSecCcBcast(
            cfg.rfssid, cfg.siteid, uint8_t(cfg.voiceChanId), cfg.vchanNum, 0x04,
            uint8_t(cfg.voiceChanId), cfg.vchanNum, 0x04
        ));
    }
    return rotation;
}

bool generateFrame() {
    if (!state.configured) return false;
    const auto rotation = rotationMessages(state.cfg);
    std::array<uint8_t, 12> tsbk;
    if (state.rotation % 4 == 0) {
        tsbk = syncMessage();
        setMessage("SYS SYNC");
    } else {
        tsbk = rotation[state.rotation % rotation.size()];
        setMessage("SYS broadcast");
    }
    const auto dibits = p25::BuildFrame(state.cfg.nac, tsbk);
    state.iq = state.c4fm.modulate(dibits);
    state.iqPos = 0;
    state.rotation++;
    state.frameCount++;
    return !state.iq.empty();
}
} // namespace

extern "C" {

int sitesim_configure(
    uint16_t nac,
    uint32_t wacn,
    uint16_t sysid,
    uint8_t rfssid,
    uint8_t siteid,
    double ccHz,
    double vcHz,
    double offsetMHz,
    double deviationHz,
    double sampleRateHz,
    int minimal
) {
    TxConfig cfg;
    cfg.nac = nac;
    cfg.wacn = wacn;
    cfg.sysid = sysid;
    cfg.rfssid = rfssid;
    cfg.siteid = siteid;
    cfg.ccHz = ccHz;
    cfg.vcHz = vcHz;
    cfg.offsetMHz = offsetMHz;
    cfg.deviationHz = deviationHz;
    cfg.sampleRateHz = sampleRateHz;
    cfg.minimal = minimal != 0;
    cfg.vcBaseHz = vcHz - double(cfg.chSpacUnits) * 125.0;
    if (cfg.vcBaseHz < 0.0) cfg.vcBaseHz = 0.0;
    cfg.offsetUnits = int16_t(std::lround(offsetMHz * 1000.0 / 250.0));
    state.cfg = cfg;
    state.c4fm.setDeviationPeakHz(deviationHz);
    state.configured = state.c4fm.configure(sampleRateHz);
    state.running = false;
    state.frameCount = 0;
    state.rotation = 0;
    state.iq.clear();
    state.iqPos = 0;
    setMessage(state.configured ? "configured" : "unsupported sample rate");
    return state.configured ? 1 : 0;
}

void sitesim_start() {
    if (!state.configured) return;
    state.running = true;
    state.iq.clear();
    state.iqPos = 0;
    state.frameCount = 0;
    state.rotation = 0;
    setMessage("transmitting control channel");
}

void sitesim_stop() {
    state.running = false;
    state.iq.clear();
    state.iqPos = 0;
    setMessage("stopped");
}

int sitesim_pull(int16_t* out, int maxComplexSamples) {
    if (!state.running || !out || maxComplexSamples <= 0) return 0;
    int written = 0;
    while (written < maxComplexSamples) {
        if (state.iqPos >= state.iq.size() && !generateFrame()) break;
        const size_t available = (state.iq.size() - state.iqPos) / 2;
        const size_t count = std::min<size_t>(size_t(maxComplexSamples - written), available);
        for (size_t i = 0; i < count * 2; ++i) {
            out[written * 2 + i] = int16_t(state.iq[state.iqPos + i]) * 256;
        }
        state.iqPos += count * 2;
        written += int(count);
    }
    return written;
}

uint64_t sitesim_frame_count() {
    return state.frameCount;
}

const char* sitesim_last_message() {
    return state.lastMessage.c_str();
}

} // extern "C"
