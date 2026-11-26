#include "audio_output.h"
namespace dedective {
AudioOutput::AudioOutput() = default;
AudioOutput::~AudioOutput() = default;
bool AudioOutput::start() { return false; }
void AudioOutput::stop() {}
void AudioOutput::write_samples(const int16_t*, size_t) {}
void AudioOutput::set_muted(bool) {}
void AudioOutput::set_volume(float) {}
}
