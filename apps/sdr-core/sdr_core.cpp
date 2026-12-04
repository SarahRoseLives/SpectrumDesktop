// SpectrumDesktop SDR DSP core.
// The DDC and audio demodulators are reused from Sarah Rose's SignalScope DSP.
// This file, the FFT, squelch, volume, and browser C API are SpectrumDesktop code.

#include "ddc.h"
#include "am_nfm_demod.h"
#include "ssb_demod.h"
#include "wfm_demod.h"

#include <algorithm>
#include <cmath>
#include <complex>
#include <cstdint>
#include <memory>
#include <vector>

namespace {

constexpr int FFT_SIZE = 4096;
constexpr int FFT_FFT_INTERVAL_DIVISOR = 24;
constexpr float FFT_EPSILON = 1e-12f;

enum class Mode : int {
    AM = 0,
    NFM = 1,
    WFM = 2,
    USB = 3,
    LSB = 4
};

struct Core {
    double sampleRate = 2'400'000.0;
    double audioRate = 48'000.0;
    Mode mode = Mode::AM;
    double bandwidth = 10'000.0;
    double squelchDb = -120.0;
    bool squelchEnabled = false;
    bool squelchOpen = false;
    double signalDb = -120.0;
    double volume = 1.0;
    double offsetHz = 0.0;

    std::unique_ptr<Ddc> ddc;
    std::unique_ptr<Ddc> iqbusDdc;
    std::unique_ptr<AmNfmDemod> amnfm;
    std::unique_ptr<SsbDemod> ssb;
    std::unique_ptr<WfmDemod> wfm;

    std::vector<std::complex<float>> rawRing = std::vector<std::complex<float>>(FFT_SIZE);
    size_t rawWrite = 0;
    size_t rawCount = 0;
    uint64_t samplesSinceFft = 0;
    uint64_t fftInterval = 120'000;
    std::vector<float> fftDb = std::vector<float>(FFT_SIZE, -120.0f);
    uint32_t fftSeq = 0;

    std::vector<float> audio;
    std::vector<double> ddcInput;
    std::vector<double> ddcOutput;
    std::vector<double> iqbusOutput;
    std::vector<int16_t> iqbusSamples;
    double iqbusTargetRate = 25000.0;
    double iqbusBandwidth = 20000.0;
    double iqbusOffsetHz = 0.0;
    double iqbusActualRate = 25000.0;
    bool iqbusEnabled = false;
    uint32_t iqbusSeq = 0;

    void configureDemod() {
        ddc.reset();
        amnfm.reset();
        ssb.reset();
        wfm.reset();
        ddcInput.clear();
        ddcOutput.clear();
        if (mode == Mode::WFM) {
            ddc = std::make_unique<Ddc>(sampleRate, offsetHz, 240'000.0, 200'000.0);
            wfm = std::make_unique<WfmDemod>();
            wfm->configure(240'000.0, audioRate);
        } else if (mode == Mode::USB || mode == Mode::LSB) {
            // Keep enough channel bandwidth for the selected sideband; the SSB
            // complex filter rejects the opposite sideband and the carrier.
            const double channelBw = std::min(30'000.0, std::max(8'000.0, bandwidth * 2.0 + 2'000.0));
            ddc = std::make_unique<Ddc>(sampleRate, offsetHz, audioRate, channelBw);
            ssb = std::make_unique<SsbDemod>();
            ssb->configure(mode == Mode::USB ? SsbDemod::USB : SsbDemod::LSB, audioRate, bandwidth);
        } else {
            const double cutoff = mode == Mode::AM ? 10'000.0 : 12'500.0;
            ddc = std::make_unique<Ddc>(sampleRate, offsetHz, audioRate, cutoff);
            amnfm = std::make_unique<AmNfmDemod>();
            amnfm->configure(
                mode == Mode::AM ? AmNfmDemod::AM : AmNfmDemod::NFM,
                audioRate,
                5'000.0
            );
        }
        fftInterval = static_cast<uint64_t>(std::max(1.0, sampleRate / FFT_FFT_INTERVAL_DIVISOR));
    }
};

Core core;

void fftInPlace(std::vector<std::complex<float>>& data) {
    const size_t n = data.size();
    for (size_t i = 1, j = 0; i < n; ++i) {
        size_t bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) std::swap(data[i], data[j]);
    }
    for (size_t len = 2; len <= n; len <<= 1) {
        const double angle = -2.0 * M_PI / static_cast<double>(len);
        const std::complex<float> step(
            static_cast<float>(std::cos(angle)),
            static_cast<float>(std::sin(angle))
        );
        for (size_t i = 0; i < n; i += len) {
            std::complex<float> w(1.0f, 0.0f);
            for (size_t j = 0; j < len / 2; ++j) {
                const std::complex<float> u = data[i + j];
                const std::complex<float> v = data[i + j + len / 2] * w;
                data[i + j] = u + v;
                data[i + j + len / 2] = u - v;
                w *= step;
            }
        }
    }
}

void updateFft() {
    if (core.rawCount < FFT_SIZE) return;
    std::vector<std::complex<float>> frame(FFT_SIZE);
    const size_t start = (core.rawWrite + FFT_SIZE - std::min(core.rawCount, static_cast<size_t>(FFT_SIZE))) % FFT_SIZE;
    for (size_t i = 0; i < FFT_SIZE; ++i) {
        const double window = 0.42 - 0.5 * std::cos(2.0 * M_PI * i / (FFT_SIZE - 1))
            + 0.08 * std::cos(4.0 * M_PI * i / (FFT_SIZE - 1));
        frame[i] = core.rawRing[start + i] * static_cast<float>(window);
    }
    fftInPlace(frame);
    const float scale = 1.0f / static_cast<float>(FFT_SIZE);
    for (int i = 0; i < FFT_SIZE; ++i) {
        const int src = (i + FFT_SIZE / 2) % FFT_SIZE;
        const float power = std::norm(frame[src]) * scale;
        const float target = 10.0f * std::log10(power + FFT_EPSILON);
        const float current = core.fftDb[i];
        // Fast attack, slower decay keeps the trace readable without smearing
        // real signals into the noise floor.
        const float alpha = target > current ? 0.55f : 0.16f;
        core.fftDb[i] = current + (target - current) * alpha;
    }
    ++core.fftSeq;
}

void updateSquelch(const std::vector<double>& iq) {
    if (iq.empty()) return;
    double sum = 0.0;
    for (double sample : iq) sum += sample * sample;
    const double rms = std::sqrt(sum / static_cast<double>(iq.size()));
    const double db = 20.0 * std::log10(rms + 1e-12);
    core.signalDb = core.signalDb * 0.65 + db * 0.35;
    if (!core.squelchEnabled) {
        core.squelchOpen = true;
        return;
    }
    if (core.squelchOpen) {
        if (core.signalDb < core.squelchDb - 1.0) core.squelchOpen = false;
    } else if (core.signalDb > core.squelchDb + 1.0) {
        core.squelchOpen = true;
    }
}

void pushAudio(const std::vector<float>& input) {
    if (input.empty()) return;
    const bool open = !core.squelchEnabled || core.squelchOpen;
    core.audio.reserve(core.audio.size() + input.size());
    for (float sample : input) {
        float out = open ? static_cast<float>(static_cast<double>(sample) * core.volume) : 0.0f;
        out = std::clamp(out, -1.0f, 1.0f);
        core.audio.push_back(out);
    }
}

} // namespace

extern "C" {

void sdr_init(double sampleRate, double audioRate) {
    core.sampleRate = sampleRate > 1000.0 ? sampleRate : 2'400'000.0;
    core.audioRate = audioRate > 1000.0 ? audioRate : 48'000.0;
    core.rawWrite = 0;
    core.rawCount = 0;
    core.samplesSinceFft = 0;
    core.fftSeq = 0;
    core.offsetHz = 0.0;
    core.signalDb = -120.0;
    core.squelchOpen = !core.squelchEnabled;
    std::fill(core.fftDb.begin(), core.fftDb.end(), -120.0f);
    core.audio.clear();
    core.configureDemod();
}

void sdr_set_mode(int mode, double bandwidthHz) {
    switch (mode) {
        case 1: core.mode = Mode::NFM; break;
        case 2: core.mode = Mode::WFM; break;
        case 3: core.mode = Mode::USB; break;
        case 4: core.mode = Mode::LSB; break;
        default: core.mode = Mode::AM; break;
    }
    core.bandwidth = bandwidthHz > 0.0 ? bandwidthHz : core.bandwidth;
    core.configureDemod();
}

void sdr_set_offset(double offsetHz) {
    core.offsetHz = offsetHz;
    if (core.ddc) core.ddc->setOffset(offsetHz);
}

void sdr_iqbus_enable(double targetRate, double bandwidthHz, double offsetHz) {
    core.iqbusTargetRate = targetRate > 1000.0 ? targetRate : 25000.0;
    core.iqbusBandwidth = bandwidthHz > 1000.0 ? bandwidthHz : core.iqbusTargetRate * 0.8;
    core.iqbusOffsetHz = offsetHz;
    core.iqbusDdc = std::make_unique<Ddc>(
        core.sampleRate,
        core.iqbusOffsetHz,
        core.iqbusTargetRate,
        core.iqbusBandwidth
    );
    core.iqbusActualRate = core.iqbusDdc->outputRate();
    core.iqbusEnabled = true;
    core.iqbusSamples.clear();
    core.iqbusSeq = 0;
}

void sdr_iqbus_disable() {
    core.iqbusEnabled = false;
    core.iqbusDdc.reset();
    core.iqbusSamples.clear();
}

void sdr_iqbus_set_offset(double offsetHz) {
    core.iqbusOffsetHz = offsetHz;
    if (core.iqbusDdc) core.iqbusDdc->setOffset(offsetHz);
}

double sdr_iqbus_rate() {
    return core.iqbusActualRate;
}

int16_t* sdr_iqbus_ptr() {
    return core.iqbusSamples.data();
}

int sdr_iqbus_count() {
    return static_cast<int>(core.iqbusSamples.size());
}

uint32_t sdr_iqbus_seq() {
    return core.iqbusSeq;
}

void sdr_iqbus_clear() {
    core.iqbusSamples.clear();
}

void sdr_set_squelch(double db, int enabled) {
    core.squelchDb = db;
    core.squelchEnabled = enabled != 0;
    core.squelchOpen = !core.squelchEnabled || core.signalDb >= core.squelchDb;
}

void sdr_set_volume(double volume) {
    core.volume = std::clamp(volume, 0.0, 2.0);
}

void sdr_process_rtl(const uint8_t* data, int bytes) {
    if (data == nullptr || bytes < 2) return;
    const int count = bytes / 2;
    core.ddcInput.resize(static_cast<size_t>(count) * 2);
    for (int i = 0; i < count; ++i) {
        const float iSample = (static_cast<float>(data[i * 2]) - 127.5f) / 127.5f;
        const float qSample = (static_cast<float>(data[i * 2 + 1]) - 127.5f) / 127.5f;
        core.ddcInput[static_cast<size_t>(i) * 2] = iSample;
        core.ddcInput[static_cast<size_t>(i) * 2 + 1] = qSample;
        core.rawRing[core.rawWrite] = {iSample, qSample};
        core.rawWrite = (core.rawWrite + 1) % FFT_SIZE;
        core.rawCount = std::min(core.rawCount + 1, static_cast<size_t>(FFT_SIZE));
    }

    if (core.iqbusEnabled && core.iqbusDdc) {
        core.iqbusOutput.clear();
        core.iqbusDdc->process(core.ddcInput.data(), count, core.iqbusOutput);
        const size_t outputSamples = core.iqbusOutput.size();
        if (outputSamples >= 2) {
            core.iqbusSamples.resize(outputSamples);
            for (size_t i = 0; i < outputSamples; ++i) {
                const double sample = std::clamp(core.iqbusOutput[i], -1.0, 1.0);
                core.iqbusSamples[i] = static_cast<int16_t>(std::lround(sample * 32767.0));
            }
            ++core.iqbusSeq;
        } else {
            core.iqbusSamples.clear();
        }
    }

    if (!core.ddc) return;
    core.ddcOutput.clear();
    core.ddc->process(core.ddcInput.data(), count, core.ddcOutput);
    if (core.ddcOutput.size() < 2) return;
    updateSquelch(core.ddcOutput);
    const int outCount = static_cast<int>(core.ddcOutput.size() / 2);
    std::vector<float> demodulated;
    if (core.mode == Mode::WFM && core.wfm) {
        core.wfm->process(core.ddcOutput.data(), outCount, demodulated);
    } else if (core.ssb) {
        core.ssb->process(core.ddcOutput.data(), outCount, demodulated);
    } else if (core.amnfm) {
        core.amnfm->process(core.ddcOutput.data(), outCount, demodulated);
    }
    pushAudio(demodulated);

    core.samplesSinceFft += static_cast<uint64_t>(count);
    if (core.samplesSinceFft >= core.fftInterval) {
        core.samplesSinceFft = 0;
        updateFft();
    }
}

float* sdr_audio_ptr() {
    return core.audio.data();
}

int sdr_audio_count() {
    return static_cast<int>(core.audio.size());
}

void sdr_audio_clear() {
    core.audio.clear();
}

float* sdr_fft_ptr() {
    return core.fftDb.data();
}

int sdr_fft_size() {
    return FFT_SIZE;
}

uint32_t sdr_fft_seq() {
    return core.fftSeq;
}

} // extern "C"
