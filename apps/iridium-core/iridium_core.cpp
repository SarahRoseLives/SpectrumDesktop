/*
 * Spectrum Iridium clean-room WASM core.
 *
 * The current milestone is local IQ ingest, spectrum/waterfall, and burst
 * candidate detection. Iridium demodulation, FEC, message parsing, and voice
 * are intentionally absent from this build while the clean-room decoder is
 * being implemented.
 */

#include <algorithm>
#include <cmath>
#include <complex>
#include <cstdint>
#include <string>
#include <vector>

namespace {
constexpr int MIN_FFT = 2048;
constexpr int MAX_FFT = 16384;

std::vector<float> spectrum(MAX_FFT, -120.0f);
std::vector<std::complex<float>> frame;
std::vector<std::complex<float>> work;
int fft_size = 8192;
int frame_pos = 0;
double sample_rate = 10'000'000.0;
double center_hz = 1'621'000'000.0;
uint32_t spectrum_seq = 0;
uint64_t bursts = 0;
uint64_t frames = 0;
uint64_t messages = 0;
float peak_db = -120.0f;
float noise_db = -95.0f;
bool burst_open = false;
std::string empty_json;

void fft(std::vector<std::complex<float>>& data) {
	const size_t n = data.size();
	for (size_t i = 1, j = 0; i < n; ++i) {
		size_t bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) std::swap(data[i], data[j]);
	}
	for (size_t len = 2; len <= n; len <<= 1) {
		const float angle = -2.0f * 3.14159265358979323846f / float(len);
		const std::complex<float> step(std::cos(angle), std::sin(angle));
		for (size_t i = 0; i < n; i += len) {
			std::complex<float> w(1.0f, 0.0f);
			for (size_t j = 0; j < len / 2; ++j) {
				const auto u = data[i + j];
				const auto v = data[i + j + len / 2] * w;
				data[i + j] = u + v;
				data[i + j + len / 2] = u - v;
				w *= step;
			}
		}
	}
}

void reset_state() {
	frame.assign(fft_size, {0.0f, 0.0f});
	work.assign(fft_size, {0.0f, 0.0f});
	frame_pos = 0;
	bursts = 0;
	frames = 0;
	messages = 0;
	peak_db = -120.0f;
	noise_db = -95.0f;
	burst_open = false;
	spectrum_seq = 0;
	std::fill(spectrum.begin(), spectrum.end(), -120.0f);
}

void compute_spectrum() {
	std::copy(frame.begin(), frame.end(), work.begin());
	for (int i = 0; i < fft_size; ++i) {
		const float x = 2.0f * 3.14159265358979323846f * i / float(fft_size - 1);
		const float window = 0.42f - 0.5f * std::cos(x) + 0.08f * std::cos(2.0f * x);
		work[i] *= window;
	}
	fft(work);
	peak_db = -120.0f;
	float mean_db = 0.0f;
	for (int i = 0; i < fft_size; ++i) {
		const int shifted = (i + fft_size / 2) & (fft_size - 1);
		const float power = std::norm(work[shifted]);
		const float db = 10.0f * std::log10(std::max(power, 1e-12f));
		spectrum[i] = db;
		peak_db = std::max(peak_db, db);
		mean_db += db;
	}
	mean_db /= float(fft_size);
	noise_db = noise_db * 0.98f + mean_db * 0.02f;
	const float threshold = noise_db + 16.0f;
	int run = 0;
	int widest = 0;
	for (int i = 0; i < fft_size; ++i) {
		if (spectrum[i] > threshold) {
			++run;
			widest = std::max(widest, run);
		} else {
			run = 0;
		}
	}
	const bool active = widest >= 16;
	if (active && !burst_open) ++bursts;
	burst_open = active;
	++spectrum_seq;
	frame_pos = 0;
}
} // namespace

extern "C" {

void ir_init(double rate, double center) {
	sample_rate = rate > 100000.0 ? rate : 10'000'000.0;
	center_hz = center > 0 ? center : 1'621'000'000.0;
	int next = MIN_FFT;
	while (next < int(sample_rate / 1000.0) && next < MAX_FFT) next <<= 1;
	fft_size = std::max(MIN_FFT, std::min(MAX_FFT, next));
	reset_state();
}

void ir_reset() { reset_state(); }

void ir_process_u8(const uint8_t* iq, int count) {
	if (!iq || count <= 0) return;
	for (int i = 0; i < count; ++i) {
		const float re = (float(iq[i * 2]) - 127.5f) / 128.0f;
		const float im = (float(iq[i * 2 + 1]) - 127.5f) / 128.0f;
		frame[frame_pos++] = {re, im};
		if (frame_pos == fft_size) compute_spectrum();
	}
}

const float* ir_spectrum_ptr() { return spectrum.data(); }
int ir_spectrum_size() { return fft_size; }
uint32_t ir_spectrum_seq() { return spectrum_seq; }
uint64_t ir_bursts() { return bursts; }
uint64_t ir_frames() { return frames; }
uint64_t ir_messages() { return messages; }
const char* ir_messages_json_ptr() { return empty_json.c_str(); }
int ir_messages_json_size() { return 0; }

}
