// SPDX-License-Identifier: MIT
// Spectrum Trunking WASM wrapper.
// P25 Phase 1 receive path adapted from RadioFoundry (MIT) and its IMBE decoder,
// whose dequantizer/tables are ISC-licensed mbelib work. See NOTICE-RadioFoundry.txt.

extern "C" {
#include "core/p25/p25.h"
#include "core/p25/p25_tsbk.h"
#include "core/air/air_softmodem.h"
#include "core/mbe/imbe.h"
}

#include <algorithm>
#include <cmath>
#include <complex>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

namespace {

enum Mode { MODE_CONTROL = 0, MODE_VOICE = 1 };

struct Iden {
	bool valid = false;
	uint32_t base_hz = 0;
	uint16_t spacing5 = 0;
	uint8_t slots = 1;
};

air_softmodem_t modem{};
air_framer_t framer{};
p25_rx_t receiver{};
uint8_t frame_hard[(P25_UNIT_SYMS_MAX + 3) / 4]{};
int8_t frame_soft[P25_UNIT_SYMS_MAX]{};
Iden idens[16]{};
Mode mode = MODE_CONTROL;
uint16_t nac = P25_NAC_ANY;
uint16_t nac_filter = P25_NAC_ANY;
uint32_t wacn = 0;
uint16_t sysid = 0;
uint8_t rfss = 0;
uint8_t site = 0;
uint16_t net_ch = 0;
uint16_t site_ch = 0;
uint32_t control_hz = 0;
uint32_t grant_hz = 0;
uint16_t pending_channel = 0;
uint32_t pending_group = 0;
uint32_t pending_source = 0;
bool pending_unit = false;
bool pending_encrypted = false;
bool have_pending = false;
bool encrypted = false;
bool voice_done = false;
uint64_t packets = 0;
uint64_t grants = 0;
uint64_t voice_frames = 0;
uint64_t voice_bad = 0;
uint64_t ldu1_count = 0;
uint64_t ldu2_count = 0;
uint64_t call_count = 0;
uint64_t call_frames = 0;
uint64_t call_bad = 0;
bool voice_started = false;
bool call_active = false;
bool call_reported = false;
uint32_t call_tg = 0;
uint32_t call_src = 0;
uint32_t call_dst = 0;
bool call_unit = false;
bool call_emergency = false;
uint32_t last_ldu_us = 0;
struct AdjacentKey {
	uint8_t rfss;
	uint8_t site;
	uint16_t ch;
};
struct SccbKey {
	uint8_t rfss;
	uint8_t site;
	uint16_t ch0;
	uint16_t ch1;
};
AdjacentKey adjacent_seen[32]{};
unsigned adjacent_count = 0;
SccbKey sccb_seen[16]{};
unsigned sccb_count = 0;
std::vector<std::string> events;
std::string events_json;
std::vector<int16_t> pcm;
std::string stats_json;

imbe_dec_state_t imbe_state{};
mbe_params_t imbe_params{};
mbe_state_t imbe_mbe_state{};
mbe_frame_t imbe_mbe_prev{};
mbe_frame_t imbe_mbe_cur{};
int32_t imbe_mbe_buf[MBE_BUF_WORDS]{};
imbe_mem_t imbe_mem{};

struct CirFrontEnd {
	uint64_t count = 0;
	int64_t i1r = 0, i2r = 0, i3r = 0, i4r = 0, i5r = 0;
	int64_t i1i = 0, i2i = 0, i3i = 0, i4i = 0, i5i = 0;
	int64_t p1r = 0, p2r = 0, p3r = 0, p4r = 0, p5r = 0;
	int64_t p1i = 0, p2i = 0, p3i = 0, p4i = 0, p5i = 0;
	double dc_r = 0, dc_i = 0;
	std::complex<float> prev{};
	bool have_prev = false;
	uint32_t t_us = 0;
	int16_t out[1024]{};
	int out_count = 0;
};

CirFrontEnd front{};

void add_event(const char* fmt, ...) {
	char buffer[512];
	va_list args;
	va_start(args, fmt);
	std::vsnprintf(buffer, sizeof buffer, fmt, args);
	va_end(args);
	events.emplace_back(buffer);
	if (events.size() > 128) events.erase(events.begin(), events.begin() + 32);
}

void begin_call() {
	call_active = true;
	call_reported = false;
	voice_done = false;
	voice_started = false;
	call_frames = 0;
	call_bad = 0;
	call_tg = 0;
	call_src = 0;
	call_dst = 0;
	call_unit = false;
	call_emergency = false;
	imbe_dec_init(&imbe_mem);
}

bool seen_adjacent(uint8_t adj_rfss, uint8_t adj_site, uint16_t ch) {
	for (unsigned i = 0; i < adjacent_count; ++i)
		if (adjacent_seen[i].rfss == adj_rfss && adjacent_seen[i].site == adj_site &&
		    adjacent_seen[i].ch == ch)
			return true;
	if (adjacent_count < sizeof adjacent_seen / sizeof adjacent_seen[0])
		adjacent_seen[adjacent_count++] = AdjacentKey{adj_rfss, adj_site, ch};
	return false;
}

bool seen_sccb(uint8_t sccb_rfss, uint8_t sccb_site, uint16_t ch0, uint16_t ch1) {
	for (unsigned i = 0; i < sccb_count; ++i)
		if (sccb_seen[i].rfss == sccb_rfss && sccb_seen[i].site == sccb_site &&
		    sccb_seen[i].ch0 == ch0 && sccb_seen[i].ch1 == ch1)
			return true;
	if (sccb_count < sizeof sccb_seen / sizeof sccb_seen[0])
		sccb_seen[sccb_count++] = SccbKey{sccb_rfss, sccb_site, ch0, ch1};
	return false;
}

void on_symbols(const air_chunk_t* chunk, void*) {
	air_framer_rx(&framer, chunk);
}

void on_lost(void*) {
	// A P25 voice channel can drop sync briefly in a fade or on a bad NID.
	// Let the app's no-voice timeout decide when the call is over; returning
	// to control on the first lost sync cuts speech into fragments.
}

void emit_grant(uint16_t channel, uint32_t group, uint32_t source, bool unit, bool enc) {
	uint8_t id = (uint8_t)(channel >> 12);
	uint32_t hz = 0;
	if (id < 16 && idens[id].valid)
		hz = p25_chan_hz(channel, idens[id].base_hz, idens[id].spacing5, idens[id].slots);
	if (!hz) {
		pending_channel = channel;
		pending_group = group;
		pending_source = source;
		pending_unit = unit;
		pending_encrypted = enc;
		have_pending = true;
		add_event("{\"type\":\"grant-unknown\",\"channel\":%u,\"group\":%u}", channel, group);
		return;
	}
	have_pending = false;
	++grants;
	grant_hz = hz;
	add_event("{\"type\":\"grant\",\"freq\":%u,\"channel\":%u,\"group\":%u,\"source\":%u,"
	          "\"unit\":%s,\"encrypted\":%s}",
	          hz, channel, group, source, unit ? "true" : "false", enc ? "true" : "false");
}

void handle_tsbk(const p25_tsbk_t& msg) {
	if (msg.kind == P25_TSBK_NET) {
		if (msg.u.net.wacn != wacn || msg.u.net.sysid != sysid || msg.u.net.ch != net_ch) {
			wacn = msg.u.net.wacn;
			sysid = msg.u.net.sysid;
			net_ch = msg.u.net.ch;
			add_event("{\"type\":\"network\",\"wacn\":%u,\"sysid\":%u,\"channel\":%u,\"ssc\":%u}",
			          wacn, sysid, net_ch, msg.u.net.ssc);
		}
	} else if (msg.kind == P25_TSBK_RFSS) {
		if (msg.u.site.rfss != rfss || msg.u.site.site != site || msg.u.site.ch != site_ch) {
			rfss = msg.u.site.rfss;
			site = msg.u.site.site;
			site_ch = msg.u.site.ch;
			add_event("{\"type\":\"site\",\"rfss\":%u,\"site\":%u,\"channel\":%u,\"ssc\":%u}",
			          rfss, site, site_ch, msg.u.site.ssc);
		}
	} else if (msg.kind == P25_TSBK_ADJ) {
		if (!seen_adjacent(msg.u.site.rfss, msg.u.site.site, msg.u.site.ch))
			add_event("{\"type\":\"adjacent\",\"rfss\":%u,\"site\":%u,\"channel\":%u,\"ssc\":%u}",
			          msg.u.site.rfss, msg.u.site.site, msg.u.site.ch, msg.u.site.ssc);
	} else if (msg.kind == P25_TSBK_IDEN) {
		const p25_iden_air_t& id = msg.u.iden;
		if (id.id < 16) {
			const uint32_t base_hz = id.base * 5u;
			const uint16_t spacing5 = (uint16_t)(id.spacing * 25u);
			const bool changed = !idens[id.id].valid || idens[id.id].base_hz != base_hz ||
			                     idens[id.id].spacing5 != spacing5 || idens[id.id].slots != id.slots;
			idens[id.id].valid = true;
			idens[id.id].base_hz = base_hz;
			idens[id.id].spacing5 = spacing5;
			idens[id.id].slots = id.slots;
			if (changed)
				add_event("{\"type\":\"identifier\",\"id\":%u,\"base\":%u,\"spacing\":%u,\"slots\":%u}",
				          id.id, base_hz, spacing5, id.slots);
			if (have_pending && (uint8_t)(pending_channel >> 12) == id.id)
				emit_grant(pending_channel, pending_group, pending_source, pending_unit, pending_encrypted);
		}
	} else if (msg.kind == P25_TSBK_GRANT) {
		const p25_grant_t& g = msg.u.grant;
		bool enc = (g.has_svc && (g.svc & P25_SVC_PROTECTED)) || msg.prot;
		emit_grant(g.ch, g.unit ? g.dst : g.tg, g.src, g.unit, enc);
	} else if (msg.kind == P25_TSBK_SCCB) {
		if (!seen_sccb(msg.u.sccb.rfss, msg.u.sccb.site, msg.u.sccb.ch[0], msg.u.sccb.ch[1]))
			add_event("{\"type\":\"control\",\"rfss\":%u,\"site\":%u,\"channel\":%u,\"channel2\":%u,"
			          "\"ssc\":%u,\"ssc2\":%u}",
			          msg.u.sccb.rfss, msg.u.sccb.site, msg.u.sccb.ch[0], msg.u.sccb.ch[1],
			          msg.u.sccb.ssc[0], msg.u.sccb.ssc[1]);
	}
}

void control_unit(const p25_rx_unit_t* u) {
	if (u->duid == P25_DUID_PDU) {
		uint8_t normalized[P25_TSBK_BYTES]{};
		if (!p25_mbt_status(u, normalized)) return;
		++packets;
		p25_tsbk_t msg{};
		if (p25_tsbk_parse(normalized, &msg)) handle_tsbk(msg);
		return;
	}
	if (u->duid != P25_DUID_TSDU) return;
	for (uint8_t k = 0; k < P25_TSDU_BLOCKS_MAX; ++k) {
		if (u->nsyms < p25_block_end_sym(k)) break;
		uint8_t block[P25_TSBK_BYTES]{};
		int errs = p25_block_get(u->air, k, block);
		if (errs < 0) {
			add_event("{\"type\":\"crc-fail\",\"block\":%u}", k);
			break;
		}
		++packets;
		p25_tsbk_t msg{};
		if (p25_tsbk_parse(block, &msg)) handle_tsbk(msg);
		if ((block[0] & P25_TSBK_LB) || k == P25_TSDU_BLOCKS_MAX - 1) break;
	}
}

void voice_unit(const p25_rx_unit_t* u) {
	if (u->duid == P25_DUID_TDU || u->duid == P25_DUID_TDULC) {
		call_active = false;
		if (!voice_done) {
			voice_done = true;
			add_event("{\"type\":\"call-end\",\"reason\":\"terminator\"}");
		}
		return;
	}
	if (u->duid != P25_DUID_LDU1 && u->duid != P25_DUID_LDU2) return;

	if (!call_active || (uint32_t)(u->t_us - last_ldu_us) > 1000000u) begin_call();
	last_ldu_us = u->t_us;

	if (u->duid == P25_DUID_LDU1) {
		++ldu1_count;
		uint8_t lc[P25_LC_BYTES]{};
		if (p25_ldu_lc_get(u->air, lc) >= 0) {
			p25_lc_t parsed{};
			if (p25_lc_parse(lc, &parsed)) {
				const bool unit_call = parsed.lcf == P25_LCF_UNIT;
				const uint32_t addr = unit_call ? parsed.dst : parsed.tgid;
				if (!call_reported || addr != call_tg || parsed.src != call_src ||
				    unit_call != call_unit || parsed.emergency != call_emergency) {
					call_reported = true;
					call_tg = addr;
					call_src = parsed.src;
					call_dst = parsed.dst;
					call_unit = unit_call;
					call_emergency = parsed.emergency;
					++call_count;
					add_event("{\"type\":\"call\",\"group\":%u,\"source\":%u,\"unit\":%s,"
					          "\"emergency\":%s}",
					          addr, parsed.src, unit_call ? "true" : "false",
					          parsed.emergency ? "true" : "false");
				}
			}
		}
	} else {
		++ldu2_count;
		uint8_t es[P25_ES_BYTES]{};
		if (p25_ldu_es_get(u->air, es) >= 0) {
			uint8_t algid = es[9];
			if (algid == P25_ALGID_CLEAR) {
				encrypted = false;
			} else if (!encrypted) {
				encrypted = true;
				add_event("{\"type\":\"encrypted\",\"algid\":%u}", algid);
			}
		}
	}
	if (encrypted) return;

	for (uint8_t n = 0; n < P25_VOICE_FRAMES; ++n) {
		uint8_t bits[P25_IMBE_BYTES]{};
		int errs = p25_ldu_voice_get(u->air, n, bits);
		uint8_t packed = (uint8_t)((errs & 15) | (((errs >> 4) & 3) << 4) | (((errs >> 6) & 1) << 6));
		if ((packed & 0x0F) >= 11 && ((packed >> 4) & 3) >= 2) {
			++voice_bad;
			++call_bad;
		}
		int16_t out[MBE_FRAME_LEN]{};
		imbe_dec_frame(&imbe_mem, bits, packed, out);
		pcm.insert(pcm.end(), out, out + MBE_FRAME_LEN);
		++voice_frames;
		++call_frames;
	}
	if (!voice_started && call_frames > 0) {
		voice_started = true;
		add_event("{\"type\":\"voice-start\",\"frames\":%llu,\"bad\":%llu}",
		          (unsigned long long)call_frames, (unsigned long long)call_bad);
	}
	if (pcm.size() > 24000) pcm.erase(pcm.begin(), pcm.begin() + (pcm.size() - 24000));
}

void unit_callback(const p25_rx_unit_t* u, void*) {
	if (u->nac != P25_NAC_ANY) nac = u->nac;
	if (mode == MODE_CONTROL) control_unit(u);
	else voice_unit(u);
}

void init_common(Mode next, bool reset_counts) {
	mode = next;
	events.clear();
	events_json.clear();
	pcm.clear();
	encrypted = false;
	voice_done = false;
	voice_started = false;
	call_active = false;
	call_reported = false;
	call_frames = 0;
	call_bad = 0;
	call_tg = 0;
	call_src = 0;
	call_dst = 0;
	call_unit = false;
	call_emergency = false;
	last_ldu_us = 0;
	adjacent_count = 0;
	sccb_count = 0;
	if (reset_counts) {
		packets = grants = voice_frames = voice_bad = 0;
		ldu1_count = ldu2_count = call_count = 0;
		nac = P25_NAC_ANY;
		wacn = 0;
		sysid = 0;
		rfss = 0;
		site = 0;
		net_ch = 0;
		site_ch = 0;
		control_hz = 0;
		grant_hz = 0;
		for (auto& iden : idens) iden = Iden{};
	}
	have_pending = false;
	imbe_mem.s = &imbe_state;
	imbe_mem.p = &imbe_params;
	imbe_mem.mbe.s = &imbe_mbe_state;
	imbe_mem.mbe.prev = &imbe_mbe_prev;
	imbe_mem.mbe.cur = &imbe_mbe_cur;
	imbe_mem.mbe.buf = imbe_mbe_buf;
	imbe_dec_init(&imbe_mem);
	air_softmodem_rx_open(&modem, &p25_air_mode.profile, 48000, 0, on_symbols, nullptr);
	p25_rx_init(&receiver, nac_filter, unit_callback, on_lost, nullptr);
	receiver.trunk = next == MODE_CONTROL;
	air_framer_init(&framer, &p25_air_mode, &receiver, frame_hard, frame_soft, P25_UNIT_SYMS_MAX);
	front = CirFrontEnd{};
}

void emit_sample(int16_t value) {
	front.out[front.out_count++] = value;
	if (front.out_count >= 512) {
		air_softmodem_rx(&modem, front.out, (uint16_t)front.out_count, front.t_us);
		front.t_us += (uint32_t)((front.out_count * 1000000ull) / 48000ull);
		front.out_count = 0;
	}
}

void process_iq(const uint8_t* iq, int nbytes) {
	for (int i = 0; i + 1 < nbytes; i += 2) {
		const double xr = (double)iq[i] - 127.5;
		const double xi = (double)iq[i + 1] - 127.5;
		front.i1r += (int64_t)xr;
		front.i1i += (int64_t)xi;
		front.i2r += front.i1r;
		front.i2i += front.i1i;
		front.i3r += front.i2r;
		front.i3i += front.i2i;
		front.i4r += front.i3r;
		front.i4i += front.i3i;
		front.i5r += front.i4r;
		front.i5i += front.i4i;
		if (++front.count % 50 != 0) continue;

		const int64_t c1r = front.i5r - front.p1r;
		const int64_t c1i = front.i5i - front.p1i;
		front.p1r = front.i5r;
		front.p1i = front.i5i;
		const int64_t c2r = c1r - front.p2r;
		const int64_t c2i = c1i - front.p2i;
		front.p2r = c1r;
		front.p2i = c1i;
		const int64_t c3r = c2r - front.p3r;
		const int64_t c3i = c2i - front.p3i;
		front.p3r = c2r;
		front.p3i = c2i;
		const int64_t c4r = c3r - front.p4r;
		const int64_t c4i = c3i - front.p4i;
		front.p4r = c3r;
		front.p4i = c3i;
		const int64_t c5r = c4r - front.p5r;
		const int64_t c5i = c4i - front.p5i;
		front.p5r = c4r;
		front.p5i = c4i;
		const double scale = 1.0 / 312500000.0;
		double r = c5r * scale;
		double im = c5i * scale;
		front.dc_r += 0.0002 * (r - front.dc_r);
		front.dc_i += 0.0002 * (im - front.dc_i);
		r -= front.dc_r;
		im -= front.dc_i;
		const std::complex<float> sample((float)r, (float)im);
		if (front.have_prev) {
			const float phase = std::atan2(sample.imag() * front.prev.real() -
			                                  sample.real() * front.prev.imag(),
			                              sample.real() * front.prev.real() +
			                                  sample.imag() * front.prev.imag());
			emit_sample((int16_t)std::max(-32767.0f, std::min(32767.0f, phase * 10000.0f)));
		}
		front.prev = sample;
		front.have_prev = true;
	}
}

void flush_samples() {
	if (front.out_count) {
		air_softmodem_rx(&modem, front.out, (uint16_t)front.out_count, front.t_us);
		front.t_us += (uint32_t)((front.out_count * 1000000ull) / 48000ull);
		front.out_count = 0;
	}
}

} // namespace

extern "C" {

void tr_reset(int next_mode) {
	init_common(next_mode == MODE_VOICE ? MODE_VOICE : MODE_CONTROL, true);
}

void tr_set_nac(unsigned next_nac) {
	nac_filter = (next_nac > 0xFFFu) ? P25_NAC_ANY : (uint16_t)next_nac;
	receiver.nac = nac_filter;
}

void tr_set_mode(int next_mode) {
	init_common(next_mode == MODE_VOICE ? MODE_VOICE : MODE_CONTROL, false);
}

void tr_feed(const uint8_t* iq, int nbytes) {
	if (!iq || nbytes <= 1) return;
	process_iq(iq, nbytes);
	flush_samples();
}

const char* tr_events() {
	events_json = "[";
	for (size_t i = 0; i < events.size(); ++i) {
		if (i) events_json += ',';
		events_json += events[i];
	}
	events_json += "]";
	events.clear();
	return events_json.c_str();
}

const char* tr_stats() {
	char buffer[512];
	std::snprintf(buffer, sizeof buffer,
	              "{\"mode\":\"%s\",\"nac\":%u,\"wacn\":%u,\"sysid\":%u,\"rfss\":%u,\"site\":%u,"
	              "\"grantHz\":%u,\"packets\":%llu,\"grants\":%llu,\"voiceFrames\":%llu,"
	              "\"voiceBad\":%llu,\"callFrames\":%llu,\"callBad\":%llu,"
	              "\"callActive\":%s,\"ldu1\":%llu,\"ldu2\":%llu,\"calls\":%llu,"
	              "\"encrypted\":%s,\"done\":%s,\"pcm\":%u}",
	              mode == MODE_CONTROL ? "control" : "voice", nac, wacn, sysid, rfss, site, grant_hz,
	              (unsigned long long)packets, (unsigned long long)grants,
	              (unsigned long long)voice_frames, (unsigned long long)voice_bad,
	              (unsigned long long)call_frames, (unsigned long long)call_bad,
	              call_active ? "true" : "false",
	              (unsigned long long)ldu1_count, (unsigned long long)ldu2_count,
	              (unsigned long long)call_count,
	              encrypted ? "true" : "false", voice_done ? "true" : "false",
	              (unsigned)pcm.size());
	stats_json = buffer;
	return stats_json.c_str();
}

const int16_t* tr_pcm_ptr() { return pcm.empty() ? nullptr : pcm.data(); }
unsigned tr_pcm_count() { return (unsigned)pcm.size(); }
void tr_pcm_clear() { pcm.clear(); }

} // extern "C"
