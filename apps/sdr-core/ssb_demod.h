// SpectrumDesktop SSB demodulator.
// Complex band-pass selects one sideband from the DDC's zero-IF output, then
// the real part is the recovered audio. This file is SpectrumDesktop code; no
// third-party GPL source is included.
#pragma once

#include <algorithm>
#include <cmath>
#include <complex>
#include <cstdint>
#include <vector>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

class SsbDemod
{
public:
    enum Sideband { USB, LSB };

    // rate: complex baseband sample rate (Hz), normally the audio rate.
    // bandwidthHz: audio passband width; the sideband occupies
    // 300..(300 + bandwidthHz), which removes carrier/DC thump.
    void configure(Sideband sideband, double rate, double bandwidthHz = 2400.0)
    {
        sideband_ = sideband;
        rate_ = rate > 1000.0 ? rate : 48000.0;
        bandwidth_ = std::clamp(bandwidthHz, 600.0, rate_ * 0.35);

        const int taps = 257;
        const int m = taps - 1;
        const double cutoff = (bandwidth_ * 0.5) / rate_; // low-pass prototype
        const double center = (300.0 + bandwidth_ * 0.5) / rate_;
        const double shift = (sideband == USB ? 1.0 : -1.0) * center;

        h_.resize(taps);
        double sum = 0.0;
        for (int n = 0; n < taps; ++n)
        {
            const double x = n - m / 2.0;
            const double sinc = (x == 0.0) ? 2.0 * cutoff : std::sin(2.0 * M_PI * cutoff * x) / (M_PI * x);
            const double window = 0.54 - 0.46 * std::cos(2.0 * M_PI * n / m);
            const double lowpass = sinc * window;
            const double phase = 2.0 * M_PI * shift * n;
            h_[n] = lowpass * std::complex<double>(std::cos(phase), std::sin(phase));
            sum += lowpass;
        }
        for (std::complex<double>& coefficient : h_)
            coefficient /= std::max(1e-12, sum);

        size_t capacity = 1;
        while (capacity < static_cast<size_t>(taps))
            capacity <<= 1;
        mask_ = capacity - 1;
        delay_.assign(capacity, std::complex<double>(0.0, 0.0));
        write_ = 0;
        dcPrev_ = 0.0;
        dcOut_ = 0.0;
        agc_ = 0.0;
    }

    // Process nComplex interleaved double IQ samples; append mono float audio.
    void process(const double* iq, int nComplex, std::vector<float>& out)
    {
        for (int i = 0; i < nComplex; ++i)
        {
            const std::complex<double> sample(iq[i * 2], iq[i * 2 + 1]);
            delay_[write_ & mask_] = sample;
            const uint64_t newest = write_;
            ++write_;

            std::complex<double> acc(0.0, 0.0);
            for (size_t k = 0; k < h_.size(); ++k)
                acc += delay_[(newest - k) & mask_] * h_[k];

            const double envelope = std::abs(acc);
            if (envelope > agc_)
                agc_ = agc_ * 0.25 + envelope * 0.75;
            else
                agc_ = agc_ * 0.9995 + envelope * 0.0005;
            const double gain = std::clamp(agc_ > 1e-9 ? 0.35 / agc_ : 1.0, 0.05, 20.0);

            const double demodulated = acc.real() * gain;
            dcOut_ = demodulated - dcPrev_ + 0.9995 * dcOut_;
            dcPrev_ = demodulated;
            out.push_back(static_cast<float>(std::clamp(dcOut_, -1.5, 1.5)));
        }
    }

private:
    Sideband sideband_ = USB;
    double rate_ = 48000.0;
    double bandwidth_ = 2400.0;
    std::vector<std::complex<double>> h_;
    std::vector<std::complex<double>> delay_;
    size_t mask_ = 0;
    uint64_t write_ = 0;
    double dcPrev_ = 0.0;
    double dcOut_ = 0.0;
    double agc_ = 0.0;
};
