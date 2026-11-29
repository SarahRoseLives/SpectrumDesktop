/*
 * NTSC-M baseband generator for Spectrum TV.
 * SpectrumDesktop original code. No third-party source.
 *
 * Generates interleaved 8-bit signed I/Q. The shell DeviceBroker owns the
 * HackRF; this core only builds the baseband waveform.
 */

#include <math.h>
#include <stdint.h>
#include <stdlib.h>

#define LUT_SIZE 4096
#define LUT_SHIFT 20
#define MAX_WIDTH 1280
#define MAX_HEIGHT 720
#define LINE_SAMPLES 1017
#define FRAME_LINES 525
#define FRONT_PORCH 0
#define SYNC_SAMPLES 75
#define BACK_PORCH 72
#define ACTIVE_START (FRONT_PORCH + SYNC_SAMPLES + BACK_PORCH)
#define ACTIVE_SAMPLES 847
#define ACTIVE_END (ACTIVE_START + ACTIVE_SAMPLES)
#define BLANK_LEVEL 0.75f
#define BLACK_LEVEL 0.703125f
#define WHITE_LEVEL 0.125f
#define SYNC_LEVEL 1.0f
#define COLOR_BURST 0.40f
#define CHROMA_GAIN 0.15f
#define AUDIO_CARRIER 4500000.0
#define AUDIO_DEVIATION 25000.0
#define AUDIO_AMPLITUDE 0.08f
#define VSB_CENTER 1725000.0
#define VSB_HALF_BW 2475000.0
#define VSB_SECTIONS 0
#define VSB_TAPS 7

static float sin_lut[LUT_SIZE];
static float y_plane[MAX_WIDTH * MAX_HEIGHT];
static float i_plane[MAX_WIDTH * MAX_HEIGHT];
static float q_plane[MAX_WIDTH * MAX_HEIGHT];
static int width = 640;
static int height = 480;
static int sample_rate = 10000000;
static int audio_enabled = 1;
static int line = 0;
static int line_sample = 0;
static int active_row = -1;
static int line_kind = 0;
static int frame_counter = 0;
static uint32_t color_phase = 0;
static uint32_t audio_phase = 0;
static uint32_t tone_phase = 0;
static uint32_t color_inc = 0;
static uint32_t tone_inc = 0;
static uint32_t audio_base_inc = 0;
static uint32_t audio_dev_inc = 0;
static uint32_t vsb_inc = 0;
static uint32_t vsb_phase = 0;

typedef struct {
	float b0, b1, b2, a1, a2;
	float z1, z2;
} biquad_t;

static biquad_t vsb_i[VSB_SECTIONS];
static biquad_t vsb_q[VSB_SECTIONS];
static float vsb_taps[VSB_TAPS];
static float vsb_ring_i[VSB_TAPS];
static float vsb_ring_q[VSB_TAPS];
static int vsb_pos = 0;

static float clampf(float value, float min, float max) {
	return value < min ? min : value > max ? max : value;
}

static int active_row_for(int value) {
	if (value >= 22 && value < 262) return (value - 22) * 2;
	if (value >= 285 && value < 525) return (value - 285) * 2 + 1;
	return -1;
}

static int line_kind_for(int value) {
	if (value < 3 || (value >= 262 && value < 265)) return 1;
	if (value < 6 || (value >= 265 && value < 268)) return 2;
	if (value < 9 || (value >= 268 && value < 271)) return 1;
	return 0;
}

void tv_reset(void);

static void set_line(int value) {
	line = value;
	active_row = active_row_for(value);
	line_kind = line_kind_for(value);
}

static void biquad_reset(biquad_t *filter) {
	filter->z1 = 0.0f;
	filter->z2 = 0.0f;
}

static float biquad_process(biquad_t *filter, float input) {
	float output = filter->b0 * input + filter->z1;
	filter->z1 = filter->b1 * input - filter->a1 * output + filter->z2;
	filter->z2 = filter->b2 * input - filter->a2 * output;
	return output;
}

static void design_vsb_fir(void) {
	const int middle = VSB_TAPS / 2;
	const double fc = VSB_HALF_BW / (double)sample_rate;
	double sum = 0.0;
	for (int index = 0; index < VSB_TAPS; index += 1) {
		double t = (double)(index - middle);
		double sinc = 1.0;
		if (t != 0.0) sinc = sin(3.141592653589793 * 2.0 * fc * t) / (3.141592653589793 * 2.0 * fc * t);
		double window = 0.54 - 0.46 * cos(2.0 * 3.141592653589793 * index / (double)(VSB_TAPS - 1));
		double value = 2.0 * fc * sinc * window;
		vsb_taps[index] = (float)value;
		sum += value;
	}
	for (int index = 0; index < VSB_TAPS; index += 1) vsb_taps[index] = (float)(vsb_taps[index] / sum);
	double center_re = 0.0;
	double center_im = 0.0;
	for (int index = 0; index < VSB_TAPS; index += 1) {
		double phase = -2.0 * 3.141592653589793 * VSB_CENTER * index / (double)sample_rate;
		center_re += vsb_taps[index] * cos(phase);
		center_im += vsb_taps[index] * sin(phase);
	}
	double center_gain = sqrt(center_re * center_re + center_im * center_im);
	if (center_gain > 0.01) {
		for (int index = 0; index < VSB_TAPS; index += 1) vsb_taps[index] = (float)(vsb_taps[index] / center_gain);
	}
	for (int index = 0; index < VSB_TAPS; index += 1) {
		vsb_ring_i[index] = 0.0f;
		vsb_ring_q[index] = 0.0f;
	}
	vsb_pos = 0;
}

static void design_vsb_lowpass(void) {
#if VSB_SECTIONS > 0
	static const double q_values[VSB_SECTIONS] = {
		0.5411961001, 1.3065629649
	};
	double w0 = 2.0 * 3.141592653589793 * VSB_HALF_BW / (double)sample_rate;
	double cos_w0 = cos(w0);
	double sin_w0 = sin(w0);
	for (int index = 0; index < VSB_SECTIONS; index += 1) {
		double alpha = sin_w0 / (2.0 * q_values[index]);
		double a0 = 1.0 + alpha;
		biquad_t *left = &vsb_i[index];
		biquad_t *right = &vsb_q[index];
		float b0 = (float)((1.0 - cos_w0) * 0.5 / a0);
		float b1 = (float)((1.0 - cos_w0) / a0);
		float b2 = b0;
		float a1 = (float)(-2.0 * cos_w0 / a0);
		float a2 = (float)((1.0 - alpha) / a0);
		left->b0 = right->b0 = b0;
		left->b1 = right->b1 = b1;
		left->b2 = right->b2 = b2;
		left->a1 = right->a1 = a1;
		left->a2 = right->a2 = a2;
		biquad_reset(left);
		biquad_reset(right);
	}
#endif
}

void tv_init(int rate, int w, int h) {
	sample_rate = rate > 1000000 ? rate : 10000000;
	width = w >= 320 && w <= MAX_WIDTH ? w : 640;
	height = h >= 240 && h <= MAX_HEIGHT ? h : 480;
	color_inc = (uint32_t)((3579545.454545 / (double)sample_rate) * 4294967296.0);
	tone_inc = (uint32_t)((1000.0 / (double)sample_rate) * 4294967296.0);
	audio_base_inc = (uint32_t)((AUDIO_CARRIER / (double)sample_rate) * 4294967296.0);
	audio_dev_inc = (uint32_t)((AUDIO_DEVIATION / (double)sample_rate) * 4294967296.0);
	vsb_inc = (uint32_t)((VSB_CENTER / (double)sample_rate) * 4294967296.0);
	for (int index = 0; index < LUT_SIZE; index += 1) {
		sin_lut[index] = sinf((float)index / (float)LUT_SIZE * 6.283185307179586f);
	}
	design_vsb_fir();
	design_vsb_lowpass();
	tv_reset();
}

void tv_reset(void) {
	line = 0;
	line_sample = 0;
	active_row = -1;
	line_kind = 0;
	frame_counter = 0;
	color_phase = 0;
	audio_phase = 0;
	tone_phase = 0;
	vsb_phase = 0;
	for (int index = 0; index < VSB_SECTIONS; index += 1) {
		biquad_reset(&vsb_i[index]);
		biquad_reset(&vsb_q[index]);
	}
	for (int index = 0; index < VSB_TAPS; index += 1) {
		vsb_ring_i[index] = 0.0f;
		vsb_ring_q[index] = 0.0f;
	}
	vsb_pos = 0;
	set_line(0);
	for (int index = 0; index < width * height; index += 1) {
		y_plane[index] = 0.3f;
		i_plane[index] = 0.0f;
		q_plane[index] = 0.0f;
	}
}

void tv_audio(int enabled) {
	audio_enabled = enabled ? 1 : 0;
}

void tv_frame(const uint8_t *rgba) {
	if (rgba == 0) return;
	for (int pixel = 0; pixel < width * height; pixel += 1) {
		int index = pixel * 4;
		float red = rgba[index];
		float green = rgba[index + 1];
		float blue = rgba[index + 2];
		y_plane[pixel] = (0.299f * red + 0.587f * green + 0.114f * blue) / 255.0f;
		i_plane[pixel] = (0.596f * red - 0.274f * green - 0.322f * blue) / 255.0f;
		q_plane[pixel] = (0.211f * red - 0.523f * green + 0.312f * blue) / 255.0f;
	}
}

void tv_generate(int8_t *out, int samples) {
	if (out == 0 || samples <= 0) return;
	for (int index = 0; index < samples; index += 1) {
		float level = BLANK_LEVEL;
		if (line_kind == 1) {
			if (line_sample < 37 || (line_sample >= 508 && line_sample < 545)) level = SYNC_LEVEL;
		} else if (line_kind == 2) {
			if (line_sample < 434) level = SYNC_LEVEL;
		} else if (line_sample >= FRONT_PORCH && line_sample < FRONT_PORCH + SYNC_SAMPLES) {
			level = SYNC_LEVEL;
		} else if (active_row >= 0 && line_sample >= ACTIVE_START && line_sample < ACTIVE_END) {
			int pixel_x = ((line_sample - ACTIVE_START) * width) / ACTIVE_SAMPLES;
			if (pixel_x >= width) pixel_x = width - 1;
			int pixel = active_row * width + pixel_x;
			int color_index = (int)(color_phase >> LUT_SHIFT);
			float cos_value = sin_lut[(color_index + LUT_SIZE / 4) & (LUT_SIZE - 1)];
			float sin_value = sin_lut[color_index];
			level = BLACK_LEVEL + (WHITE_LEVEL - BLACK_LEVEL) * y_plane[pixel];
			level += CHROMA_GAIN * (i_plane[pixel] * cos_value + q_plane[pixel] * sin_value);
			level = clampf(level, 0.05f, 1.0f);
		} else if (active_row >= 0 && line_sample >= 85 && line_sample < 119) {
			int color_index = (int)(color_phase >> LUT_SHIFT);
			level = BLANK_LEVEL + (WHITE_LEVEL - BLANK_LEVEL) * COLOR_BURST * sin_lut[color_index];
		}

		color_phase += color_inc;
		tone_phase += tone_inc;
		int tone_index = (int)(tone_phase >> LUT_SHIFT);
		float tone = sin_lut[tone_index & (LUT_SIZE - 1)];
		audio_phase += audio_base_inc + (uint32_t)((float)audio_dev_inc * tone);
		float audio = 0.0f;
		if (audio_enabled) {
			audio = AUDIO_AMPLITUDE * sin_lut[(int)(audio_phase >> LUT_SHIFT) & (LUT_SIZE - 1)];
		}

		vsb_phase += vsb_inc;
		int vsb_index = (int)(vsb_phase >> LUT_SHIFT);
		float mix_sin = sin_lut[vsb_index];
		float mix_cos = sin_lut[(vsb_index + LUT_SIZE / 4) & (LUT_SIZE - 1)];
		float shifted_i = level * mix_cos;
		float shifted_q = -level * mix_sin;
		vsb_ring_i[vsb_pos] = shifted_i;
		vsb_ring_q[vsb_pos] = shifted_q;
		float filtered_i = 0.0f;
		float filtered_q = 0.0f;
		int tap_index = vsb_pos;
		for (int tap = 0; tap < VSB_TAPS; tap += 1) {
			float tap_value = vsb_taps[tap];
			filtered_i += vsb_ring_i[tap_index] * tap_value;
			filtered_q += vsb_ring_q[tap_index] * tap_value;
			tap_index = tap_index == 0 ? VSB_TAPS - 1 : tap_index - 1;
		}
		vsb_pos = vsb_pos + 1 == VSB_TAPS ? 0 : vsb_pos + 1;
		float out_i = -(filtered_i * mix_cos - filtered_q * mix_sin);
		float out_q = -(filtered_i * mix_sin + filtered_q * mix_cos);
		int sample_i = (int)(clampf(out_i + audio, -1.0f, 1.0f) * 127.0f + 0.5f);
		int sample_q = (int)(clampf(out_q, -1.0f, 1.0f) * 127.0f + 0.5f);
		if (sample_i > 127) sample_i = 127;
		if (sample_i < -128) sample_i = -128;
		if (sample_q > 127) sample_q = 127;
		if (sample_q < -128) sample_q = -128;
		out[index * 2] = (int8_t)sample_i;
		out[index * 2 + 1] = (int8_t)sample_q;

		line_sample += 1;
		if (line_sample >= LINE_SAMPLES) {
			line_sample = 0;
			set_line(line + 1);
			if (line >= FRAME_LINES) {
				set_line(0);
				frame_counter += 1;
			}
		}
	}
}
