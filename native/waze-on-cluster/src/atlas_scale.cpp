// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Robert Nisipeanu
#include "atlas_scale.h"

#include <chrono>
#include <cstring>
#include <fcntl.h>
#include <unistd.h>
#ifdef __linux__
#include <sys/eventfd.h>
#include <sys/resource.h>
#include <sys/syscall.h>
#endif
#if defined(__SSE4_1__)
#include <smmintrin.h>
#elif defined(__SSSE3__)
#include <tmmintrin.h>
#elif defined(__SSE2__)
#include <emmintrin.h>
#endif

#include "yuv_atlas.h"

namespace woc {

namespace {
int64_t monotonic_us()
{
    return std::chrono::duration_cast<std::chrono::microseconds>(
               std::chrono::steady_clock::now().time_since_epoch()).count();
}

const uint32_t kOne = 1u << 12;   /* the weights of one output pixel sum to this */

bool exact_double(uint32_t w, uint32_t h, uint32_t dw, uint32_t dh)
{
    return uint64_t(w) * 2 == dw && uint64_t(h) * 2 == dh;
}

/* With the box filter at exactly 2x, each output pixel's source span
 * lies entirely in one input pixel. Write both rows from the same load. */
void scale_double(const uint8_t *src, uint32_t sp, uint8_t *out, uint32_t dp, uint32_t w, uint32_t h)
{
    for (uint32_t y = 0; y < h; ++y) {
        const uint8_t *row = src + (size_t)y * sp;
        uint8_t *top = out + (size_t)y * 2 * dp;
        uint8_t *bottom = top + dp;
        uint32_t x = 0;
#if defined(__SSE2__)
        for (; x + 16 <= w; x += 16) {
            const __m128i pixels = _mm_loadu_si128(reinterpret_cast<const __m128i *>(row + x));
            const __m128i lo = _mm_unpacklo_epi8(pixels, pixels), hi = _mm_unpackhi_epi8(pixels, pixels);
            _mm_storeu_si128(reinterpret_cast<__m128i *>(top + x * 2), lo);
            _mm_storeu_si128(reinterpret_cast<__m128i *>(top + x * 2 + 16), hi);
            _mm_storeu_si128(reinterpret_cast<__m128i *>(bottom + x * 2), lo);
            _mm_storeu_si128(reinterpret_cast<__m128i *>(bottom + x * 2 + 16), hi);
        }
#endif
        for (; x < w; ++x) {
            top[x * 2] = top[x * 2 + 1] = row[x];
            bottom[x * 2] = bottom[x * 2 + 1] = row[x];
        }
    }
}

/* With an unchanged width, the general filter's horizontal result is
 * pixel * 256 exactly. Cancel that factor out of the vertical sum so the
 * filter can read pixels directly instead of writing and rereading a strip. */
void vertical_row(const uint8_t *src, uint32_t stride, uint8_t *out, uint32_t width,
                  const uint16_t *weights, uint32_t taps)
{
    uint32_t x = 0;
#if defined(__SSE2__)
    const __m128i zero = _mm_setzero_si128();
    const __m128i half = _mm_set1_epi32(kOne / 2);
    for (; x + 8 <= width; x += 8) {
        __m128i lo = half, hi = half;
        for (uint32_t k = 0; k < taps; ++k) {
            const uint8_t *row = src + (size_t)k * stride + x;
            const __m128i pixels = _mm_unpacklo_epi8(_mm_loadl_epi64(reinterpret_cast<const __m128i *>(row)), zero);
            const __m128i weight = _mm_set1_epi32(weights[k]);
            lo = _mm_add_epi32(lo, _mm_madd_epi16(_mm_unpacklo_epi16(pixels, zero), weight));
            hi = _mm_add_epi32(hi, _mm_madd_epi16(_mm_unpackhi_epi16(pixels, zero), weight));
        }
        const __m128i packed = _mm_packs_epi32(_mm_srli_epi32(lo, 12), _mm_srli_epi32(hi, 12));
        _mm_storel_epi64(reinterpret_cast<__m128i *>(out + x), _mm_packus_epi16(packed, packed));
    }
#endif
    for (; x < width; ++x) {
        uint32_t sum = kOne / 2;
        for (uint32_t k = 0; k < taps; ++k)
            sum += src[(size_t)k * stride + x] * weights[k];
        out[x] = (uint8_t)(sum >> 12);
    }
}


#if defined(__SSE2__)
inline __m128i pack_u32_to_u16(__m128i v)
{
#if defined(__SSE4_1__)
    return _mm_packus_epi32(v, v);
#else
    const __m128i bias32 = _mm_set1_epi32(0x8000);
    const __m128i bias16 = _mm_set1_epi16((short)0x8000);
    return _mm_xor_si128(_mm_packs_epi32(_mm_sub_epi32(v, bias32), _mm_setzero_si128()), bias16);
#endif
}

struct Round16 {
    __m128i half, keep, top;
    explicit Round16(unsigned bits)
        : half(_mm_set1_epi8((char)(1u << (bits - 1)))), keep(_mm_set1_epi8((char)~((1u << bits) - 1u))),
          top(_mm_set1_epi8((char)(256 - (1u << (bits - 1)))))
    {
    }
    __m128i operator()(__m128i v) const
    {
        const __m128i over = _mm_cmpeq_epi8(_mm_max_epu8(v, top), v);
        return _mm_or_si128(_mm_and_si128(_mm_add_epi8(v, half), keep), over);
    }
};
#endif

/* The two passes have exactly equal weights at half size. Their result is
 * the sum of the four samples, rounded once to the nearest byte. */
void scale_half(const uint8_t *src, uint32_t sp, uint8_t *dst, uint32_t dp, uint32_t w, uint32_t h)
{
    for (uint32_t y = 0; y < h; y++) {
        const uint8_t *top = src + size_t(y) * 2 * sp;
        const uint8_t *bottom = top + sp;
        uint8_t *out = dst + size_t(y) * dp;
        uint32_t x = 0;
#if defined(__SSE2__)
        const __m128i low_byte = _mm_set1_epi16(0xff);
        const __m128i round = _mm_set1_epi16(2);
        for (; x + 8 <= w; x += 8) {
            const __m128i a = _mm_loadu_si128(reinterpret_cast<const __m128i *>(top + 2 * x));
            const __m128i b = _mm_loadu_si128(reinterpret_cast<const __m128i *>(bottom + 2 * x));
            const __m128i even = _mm_add_epi16(_mm_and_si128(a, low_byte), _mm_and_si128(b, low_byte));
            const __m128i odd = _mm_add_epi16(_mm_srli_epi16(a, 8), _mm_srli_epi16(b, 8));
            const __m128i mean = _mm_srli_epi16(_mm_add_epi16(_mm_add_epi16(even, odd), round), 2);
            _mm_storel_epi64(reinterpret_cast<__m128i *>(out + x), _mm_packus_epi16(mean, mean));
        }
#endif
        for (; x < w; x++) {
            const uint32_t i = 2 * x;
            out[x] = (uint8_t)((top[i] + top[i + 1] + bottom[i] + bottom[i + 1] + 2) >> 2);
        }
    }
}

/* With an unchanged height the final vertical step only rounds the
 * horizontal result. Its two rounding steps combine to a bias of 2056
 * on the original 12-bit weighted sum. */
void horizontal_two_tap_row(const uint8_t *src, uint8_t *dst, uint32_t width, const uint16_t *weights)
{
    const uint32_t bias = kOne / 2 + 8;
    uint32_t i = 0;
#if defined(__SSE2__)
    const __m128i zero = _mm_setzero_si128();
    const __m128i round = _mm_set1_epi32(bias);
    for (; i + 8 <= width; i += 8) {
        const __m128i a = _mm_unpacklo_epi8(_mm_loadl_epi64(reinterpret_cast<const __m128i *>(src + i)), zero);
        const __m128i b = _mm_unpacklo_epi8(_mm_loadl_epi64(reinterpret_cast<const __m128i *>(src + i + 1)), zero);
        const __m128i w0 = _mm_loadu_si128(reinterpret_cast<const __m128i *>(weights + 2 * i));
        const __m128i w1 = _mm_loadu_si128(reinterpret_cast<const __m128i *>(weights + 2 * i + 8));
        const __m128i lo = _mm_madd_epi16(_mm_unpacklo_epi16(a, b), w0);
        const __m128i hi = _mm_madd_epi16(_mm_unpackhi_epi16(a, b), w1);
        const __m128i p16 = _mm_packs_epi32(_mm_srli_epi32(_mm_add_epi32(lo, round), 12),
                                            _mm_srli_epi32(_mm_add_epi32(hi, round), 12));
        _mm_storel_epi64(reinterpret_cast<__m128i *>(dst + i), _mm_packus_epi16(p16, p16));
    }
#endif
    for (; i < width; ++i)
        dst[i] = (uint8_t)((src[i] * weights[2 * i] + src[i + 1] * weights[2 * i + 1] + bias) >> 12);
}
}  // namespace

/* Output pixel i covers source [i*src/dst, (i+1)*src/dst); each source pixel
 * it touches weighs the length of the overlap, in units of 1/dst of a pixel,
 * normalised so the weights sum to exactly kOne. */
void AtlasScaler::Axis::build(uint32_t src, uint32_t dst)
{
    src_len = src;
    max_k = 1;
    first.assign(dst, 0);
    count.assign(dst, 0);
    offset.assign(dst, 0);
    weight.clear();
    for (uint32_t i = 0; i < dst; i++) {
        const uint64_t a = (uint64_t)i * src, b = (uint64_t)(i + 1) * src;   /* in 1/dst units */
        const uint32_t s0 = (uint32_t)(a / dst), s1 = (uint32_t)((b + dst - 1) / dst);
        first[i] = s0;
        count[i] = s1 - s0;
        if (count[i] > max_k)
            max_k = count[i];
        offset[i] = (uint32_t)weight.size();
        uint32_t sum = 0;
        for (uint32_t s = s0; s < s1; s++) {
            const uint64_t lo = (uint64_t)s * dst > a ? (uint64_t)s * dst : a;
            const uint64_t hi = (uint64_t)(s + 1) * dst < b ? (uint64_t)(s + 1) * dst : b;
            const uint32_t wgt = (uint32_t)(((hi - lo) * kOne + src / 2) / src);
            weight.push_back((uint16_t)wgt);
            sum += wgt;
        }
        /* the rounding error goes to the largest weight, so the sum is exact */
        uint32_t big = offset[i];
        for (uint32_t k = offset[i]; k < offset[i] + count[i]; k++)
            if (weight[k] > weight[big])
                big = k;
        weight[big] = (uint16_t)(weight[big] + (int32_t)kOne - (int32_t)sum);
    }
    ring_h = 1;
    while (ring_h < max_k)
        ring_h <<= 1;
    tap_stride = max_k <= 4 ? 4 : max_k <= 8 ? 8 : 0;
    simd_end = 0;
    spans.clear();
    wt_pad.clear();
    if (tap_stride) {
        wt_pad.assign((size_t)dst * tap_stride, 0);
        for (uint32_t i = 0; i < dst; i++)
            for (uint32_t k = 0; k < count[i]; k++)
                wt_pad[(size_t)i * tap_stride + k] = (int16_t)weight[offset[i] + k];
        while (simd_end < dst && first[simd_end] + tap_stride <= src)
            simd_end++;
        simd_end &= ~3u;
    }
}

// Native Large usually shrinks by less than 2:1. For that range the
// exact box weights have at most three taps. Gather whole groups with
// byte shuffles instead of loading each overlapping pixel window again.
// Keep the old path for the tail and for larger reduction factors.
void AtlasScaler::Axis::prepare_spans()
{
#if defined(__SSSE3__)
    if (src_len < 16 || src_len <= first.size() || src_len > first.size() * 2 || max_k > 3)
        return;
    spans.reserve(simd_end / 8);
    for (unsigned i = 0; i + 8 <= simd_end; i += 8) {
        const unsigned start = std::min(first[i], src_len - 16);
        if (first[i + 7] + count[i + 7] > start + 16)
            break;
        Span span = {};
        span.start = start;
        for (unsigned j = 0; j < 8; ++j) {
            const unsigned index = first[i + j] - start, off = offset[i + j];
            span.pairs[2 * j] = index;
            span.pairs[2 * j + 1] = index + 1;
            span.weights[2 * j] = weight[off];
            span.weights[2 * j + 1] = weight[off + 1];
            if (count[i + j] == 3) {
                span.extra[2 * j] = index + 2;
                span.third[2 * j] = weight[off + 2];
            }
        }
        spans.push_back(span);
    }
#endif
}

bool AtlasScaler::configure(uint32_t w, uint32_t h, uint32_t dw, uint32_t dh, unsigned level_bits, uint32_t crop_x,
                            uint32_t crop_y, uint32_t crop_w, uint32_t crop_h)
{
    if (!crop_w) {
        crop_x = crop_y = 0;
        crop_w = w;
        crop_h = h;
    }
    const bool doubled = exact_double(crop_w, crop_h, dw, dh);
    const uint64_t rows = uint64_t(dh) + dh / 2;
    if (!w || !h || !dw || !dh || w % 2 || h % 2 || dw % 2 || dh % 2 || !crop_h || (crop_x | crop_y | crop_w | crop_h) % 2 ||
        (uint64_t)crop_x + crop_w > w || (uint64_t)crop_y + crop_h > h || (!doubled && (dw > crop_w || dh > crop_h)) ||
        rows > SIZE_MAX / dw || level_bits > 3) {
        dw_ = dh_ = 0;
        return false;
    }
    if (w == w_ && h == h_ && dw == dw_ && dh == dh_ && level_bits == bits_ && crop_x == crop_x_ && crop_y == crop_y_ &&
        crop_w == crop_w_ && crop_h == crop_h_)
        return true;
    w_ = w;
    h_ = h;
    dw_ = dw;
    dh_ = dh;
    crop_x_ = crop_x;
    crop_y_ = crop_y;
    crop_w_ = crop_w;
    crop_h_ = crop_h;
    bits_ = level_bits;
    for (int v = 0; v < 256; v++)
        rlut_[v] = (uint8_t)v;
    if (bits_)
        crk::round_levels(rlut_, rlut_, 256, bits_);
    if (doubled)
        return true;
    yx_.build(crop_w, dw);
    yy_.build(crop_h, dh);
    cx_.build(crop_w / 2, dw / 2);
    cy_.build(crop_h / 2, dh / 2);
    if (crop_w != dw && crop_w != 2 * dw && crop_h != dh) {
        yx_.prepare_spans();
        cx_.prepare_spans();
    }
    const size_t y_rows = (size_t)yy_.ring_h * dw_;
    const size_t c_rows = (size_t)cy_.ring_h * (dw_ / 2);
    rows_.resize(y_rows > c_rows ? y_rows : c_rows);
    acc_.resize(dw_);
    return true;
}

/* Horizontal into a power-of-two ring buffer of 16-bit rows (scaled 256: the
 * kOne-weighted sum over 16), then vertical row by row into 32-bit sums
 * (scaled 2^20), keeping the horizontal strip resident in L1 cache. */
void AtlasScaler::plane(const uint8_t *src, uint32_t sp, uint32_t sh, uint8_t *dst, uint32_t dp, const Axis &x,
                        const Axis &y)
{
    const uint32_t dw = (uint32_t)x.first.size(), dh = (uint32_t)y.first.size();
    if (x.src_len == dw && y.src_len == dh) {
        for (uint32_t j = 0; j < dh; j++)
            std::memcpy(dst + (size_t)j * dp, src + (size_t)j * sp, dw);
        return;
    }
    if (x.src_len == dw) {
        for (uint32_t j = 0; j < dh; ++j)
            vertical_row(src + (size_t)y.first[j] * sp, sp, dst + (size_t)j * dp, dw,
                         y.weight.data() + y.offset[j], y.count[j]);
        return;
    }

    /* If the source is one sample wider than the output (or two wider,
     * with an even output), each output spans two adjacent samples. The
     * first-sample indices are contiguous within one or two equal runs. */
    const uint32_t drop = x.src_len - dw;
    if (y.src_len == dh && x.max_k == 2 && (drop == 1 || (drop == 2 && dw % 2 == 0))) {
        const uint32_t run_width = dw / drop;
        for (uint32_t j = 0; j < dh; ++j) {
            const uint8_t *in = src + (size_t)j * sp;
            uint8_t *out = dst + (size_t)j * dp;
            for (uint32_t run = 0; run < drop; ++run) {
                const uint32_t first = run * run_width;
                horizontal_two_tap_row(in + first + run, out + first, run_width, x.weight.data() + 2 * first);
            }
        }
        return;
    }
    const uint32_t mask = y.ring_h - 1;
    uint16_t *const rows = rows_.data();

    uint32_t built = 0;
    for (uint32_t j = 0; j < dh; j++) {
        const uint32_t need = y.first[j] + y.count[j];
        const uint32_t limit = need < sh ? need : sh;
        while (built < limit) {
            const uint8_t *s = src + (size_t)built * sp;
            uint16_t *o = rows + (size_t)(built & mask) * dw;
            uint32_t i = 0;
#if defined(__SSE2__)
            const __m128i zero = _mm_setzero_si128();
            const __m128i eight = _mm_set1_epi32(8);
            const uint32_t *xf = x.first.data();
            const int16_t *xw = x.wt_pad.data();
#if defined(__SSSE3__)
            for (const auto &span : x.spans) {
                const auto load = [](const void *p) { return _mm_loadu_si128(static_cast<const __m128i *>(p)); };
                const __m128i pixels = load(s + span.start);
                const __m128i a = _mm_shuffle_epi8(pixels, load(span.pairs));
                const __m128i b = _mm_shuffle_epi8(pixels, load(span.extra));
                const __m128i lo = _mm_add_epi32(
                    _mm_madd_epi16(_mm_unpacklo_epi8(a, zero), load(span.weights)),
                    _mm_madd_epi16(_mm_unpacklo_epi8(b, zero), load(span.third)));
                const __m128i hi = _mm_add_epi32(
                    _mm_madd_epi16(_mm_unpackhi_epi8(a, zero), load(span.weights + 8)),
                    _mm_madd_epi16(_mm_unpackhi_epi8(b, zero), load(span.third + 8)));
                const __m128i left = _mm_srli_epi32(_mm_add_epi32(lo, eight), 4);
                const __m128i right = _mm_srli_epi32(_mm_add_epi32(hi, eight), 4);
#if defined(__SSE4_1__)
                _mm_storeu_si128(reinterpret_cast<__m128i *>(o + i), _mm_packus_epi32(left, right));
#else
                _mm_storeu_si128(reinterpret_cast<__m128i *>(o + i),
                                 _mm_unpacklo_epi64(pack_u32_to_u16(left), pack_u32_to_u16(right)));
#endif
                i += 8;
            }
#endif
            if (x.tap_stride == 4) {
                for (; i < x.simd_end; i += 4) {
                    uint32_t u0, u1, u2, u3;
                    std::memcpy(&u0, s + xf[i], 4);
                    std::memcpy(&u1, s + xf[i + 1], 4);
                    std::memcpy(&u2, s + xf[i + 2], 4);
                    std::memcpy(&u3, s + xf[i + 3], 4);
                    const __m128i p01 = _mm_unpacklo_epi8(
                        _mm_unpacklo_epi32(_mm_cvtsi32_si128((int)u0), _mm_cvtsi32_si128((int)u1)), zero);
                    const __m128i p23 = _mm_unpacklo_epi8(
                        _mm_unpacklo_epi32(_mm_cvtsi32_si128((int)u2), _mm_cvtsi32_si128((int)u3)), zero);
                    const __m128i m01 = _mm_madd_epi16(p01, _mm_loadu_si128(reinterpret_cast<const __m128i *>(xw + (size_t)i * 4)));
                    const __m128i m23 =
                        _mm_madd_epi16(p23, _mm_loadu_si128(reinterpret_cast<const __m128i *>(xw + (size_t)(i + 2) * 4)));
#if defined(__SSSE3__)
                    const __m128i sum = _mm_hadd_epi32(m01, m23);
#else
                    const __m128i lo = _mm_castps_si128(
                        _mm_shuffle_ps(_mm_castsi128_ps(m01), _mm_castsi128_ps(m23), _MM_SHUFFLE(2, 0, 2, 0)));
                    const __m128i hi = _mm_castps_si128(
                        _mm_shuffle_ps(_mm_castsi128_ps(m01), _mm_castsi128_ps(m23), _MM_SHUFFLE(3, 1, 3, 1)));
                    const __m128i sum = _mm_add_epi32(lo, hi);
#endif
                    const __m128i res = _mm_srli_epi32(_mm_add_epi32(sum, eight), 4);
                    _mm_storel_epi64(reinterpret_cast<__m128i *>(o + i), pack_u32_to_u16(res));
                }
            } else if (x.tap_stride == 8) {
                for (; i < x.simd_end; i += 4) {
                    const __m128i p0 = _mm_unpacklo_epi8(_mm_loadl_epi64(reinterpret_cast<const __m128i *>(s + xf[i])), zero);
                    const __m128i p1 =
                        _mm_unpacklo_epi8(_mm_loadl_epi64(reinterpret_cast<const __m128i *>(s + xf[i + 1])), zero);
                    const __m128i p2 =
                        _mm_unpacklo_epi8(_mm_loadl_epi64(reinterpret_cast<const __m128i *>(s + xf[i + 2])), zero);
                    const __m128i p3 =
                        _mm_unpacklo_epi8(_mm_loadl_epi64(reinterpret_cast<const __m128i *>(s + xf[i + 3])), zero);
                    const __m128i s0 =
                        _mm_madd_epi16(p0, _mm_loadu_si128(reinterpret_cast<const __m128i *>(xw + (size_t)i * 8)));
                    const __m128i s1 =
                        _mm_madd_epi16(p1, _mm_loadu_si128(reinterpret_cast<const __m128i *>(xw + (size_t)(i + 1) * 8)));
                    const __m128i s2 =
                        _mm_madd_epi16(p2, _mm_loadu_si128(reinterpret_cast<const __m128i *>(xw + (size_t)(i + 2) * 8)));
                    const __m128i s3 =
                        _mm_madd_epi16(p3, _mm_loadu_si128(reinterpret_cast<const __m128i *>(xw + (size_t)(i + 3) * 8)));
#if defined(__SSSE3__)
                    const __m128i sum = _mm_hadd_epi32(_mm_hadd_epi32(s0, s1), _mm_hadd_epi32(s2, s3));
#else
                    const __m128i c0 = _mm_add_epi32(_mm_unpacklo_epi32(s0, s1), _mm_unpackhi_epi32(s0, s1));
                    const __m128i c1 = _mm_add_epi32(_mm_unpacklo_epi32(s2, s3), _mm_unpackhi_epi32(s2, s3));
                    const __m128i sum = _mm_add_epi32(_mm_unpacklo_epi64(c0, c1), _mm_unpackhi_epi64(c0, c1));
#endif
                    const __m128i res = _mm_srli_epi32(_mm_add_epi32(sum, eight), 4);
                    _mm_storel_epi64(reinterpret_cast<__m128i *>(o + i), pack_u32_to_u16(res));
                }
            }
#endif
            for (; i < dw; i++) {
                const uint8_t *p = s + x.first[i];
                const uint16_t *wt = &x.weight[x.offset[i]];
                uint32_t a = 0;
                for (uint32_t k = 0; k < x.count[i]; k++)
                    a += (uint32_t)p[k] * wt[k];
                o[i] = (uint16_t)((a + 8) >> 4);
            }
            built++;
        }
        const uint16_t *wt = &y.weight[y.offset[j]];
        const uint32_t yk = y.count[j];
        const uint32_t yf = y.first[j];
        uint8_t *o = dst + (size_t)j * dp;
#if defined(__SSE2__)
        uint32_t i = 0;
        const __m128i half = _mm_set1_epi32(1 << 19);
        if (yk == 2) {
            // Shift the unsigned strip to signed lanes for pmaddwd. The
            // weights sum to 4096, so the same bias restores every pixel.
            const uint16_t *r0 = rows + (size_t)(yf & mask) * dw;
            const uint16_t *r1 = rows + (size_t)((yf + 1) & mask) * dw;
            const __m128i bias = _mm_set1_epi32((1 << 19) + (32768 * kOne));
            const __m128i sign = _mm_set1_epi16((short)0x8000);
            const __m128i weights = _mm_set1_epi32(wt[0] | (wt[1] << 16));
            for (; i + 8 <= dw; i += 8) {
                const __m128i a = _mm_xor_si128(_mm_loadu_si128(reinterpret_cast<const __m128i *>(r0 + i)), sign);
                const __m128i b = _mm_xor_si128(_mm_loadu_si128(reinterpret_cast<const __m128i *>(r1 + i)), sign);
                const __m128i lo = _mm_madd_epi16(_mm_unpacklo_epi16(a, b), weights);
                const __m128i hi = _mm_madd_epi16(_mm_unpackhi_epi16(a, b), weights);
                const __m128i result = _mm_packs_epi32(_mm_srli_epi32(_mm_add_epi32(lo, bias), 20),
                                                       _mm_srli_epi32(_mm_add_epi32(hi, bias), 20));
                _mm_storel_epi64(reinterpret_cast<__m128i *>(o + i), _mm_packus_epi16(result, result));
            }
        }
        for (; i + 8 <= dw; i += 8) {
            __m128i a0 = half, a1 = half;
            for (uint32_t k = 0; k < yk; k++) {
                const uint16_t *row = rows + (size_t)((yf + k) & mask) * dw + i;
                const __m128i r = _mm_loadu_si128(reinterpret_cast<const __m128i *>(row));
                const __m128i vw = _mm_set1_epi16((short)wt[k]);
                const __m128i lo = _mm_mullo_epi16(r, vw);
                const __m128i hi = _mm_mulhi_epu16(r, vw);
                a0 = _mm_add_epi32(a0, _mm_unpacklo_epi16(lo, hi));
                a1 = _mm_add_epi32(a1, _mm_unpackhi_epi16(lo, hi));
            }
            const __m128i p16 = _mm_packs_epi32(_mm_srli_epi32(a0, 20), _mm_srli_epi32(a1, 20));
            const __m128i p8 = _mm_packus_epi16(p16, p16);
            _mm_storel_epi64(reinterpret_cast<__m128i *>(o + i), p8);
        }
        for (; i < dw; i++) {
            uint32_t a = 1u << 19;
            for (uint32_t k = 0; k < yk; k++)
                a += (uint32_t)rows[(size_t)((yf + k) & mask) * dw + i] * wt[k];
            const uint32_t v = a >> 20;
            o[i] = (uint8_t)(v > 255 ? 255 : v);
        }
#else
        uint32_t *a = acc_.data();
        for (uint32_t i = 0; i < dw; i++)
            a[i] = 1u << 19;   /* rounds the shift below */
        for (uint32_t k = 0; k < yk; k++) {
            const uint16_t *row = rows + (size_t)((yf + k) & mask) * dw;
            const uint32_t w = wt[k];
            for (uint32_t i = 0; i < dw; i++)
                a[i] += (uint32_t)row[i] * w;
        }
        for (uint32_t i = 0; i < dw; i++) {
            const uint32_t v = a[i] >> 20;
            o[i] = (uint8_t)(v > 255 ? 255 : v);
        }
#endif
    }
}

void AtlasScaler::scale(const uint8_t *src, std::vector<uint8_t> *dst)
{
    dst->resize(dst_bytes());
    uint8_t *d = dst->data();
    /* Y, from the crop's top-left */
    const uint8_t *sy = src + (size_t)crop_y_ * w_ + crop_x_;
    /* U and V, side by side under Y */
    const uint8_t *su = src + (size_t)w_ * h_ + (size_t)(crop_y_ / 2) * w_ + crop_x_ / 2, *sv = su + w_ / 2;
    uint8_t *du = d + (size_t)dw_ * dh_, *dv = du + dw_ / 2;
    if (exact_double(crop_w_, crop_h_, dw_, dh_)) {
        scale_double(sy, w_, d, dw_, crop_w_, crop_h_);
        scale_double(su, w_, du, dw_, crop_w_ / 2, crop_h_ / 2);
        scale_double(sv, w_, dv, dw_, crop_w_ / 2, crop_h_ / 2);
    } else if (crop_w_ / 2 == dw_ && crop_h_ / 2 == dh_) {
        scale_half(sy, w_, d, dw_, dw_, dh_);
        scale_half(su, w_, du, dw_, dw_ / 2, dh_ / 2);
        scale_half(sv, w_, dv, dw_, dw_ / 2, dh_ / 2);
    } else {
        plane(sy, w_, crop_h_, d, dw_, yx_, yy_);
        plane(su, w_, crop_h_ / 2, du, dw_, cx_, cy_);
        plane(sv, w_, crop_h_ / 2, dv, dw_, cx_, cy_);
    }
    const uint8_t *round_lut = bits_ ? rlut_ : nullptr;
    const bool rounded = black_bg_ && key_background(d, round_lut);
    if (radius_) {
        const uint32_t cr = radius_ / 2;
        const uint8_t *clut = rounded ? round_lut : nullptr;
        corners(d, dw_, dw_, dh_, radius_, ycov_, 16, clut);
        if (cr) {
            corners(du, dw_, dw_ / 2, dh_ / 2, cr, ccov_, 128, clut);
            corners(dv, dw_, dw_ / 2, dh_ / 2, cr, ccov_, 128, clut);
        }
    }
    if (bits_ && !rounded)
        crk::round_levels(d, d, dst->size(), bits_);
}

/* The background is the most common Y (a night map's field covers most of
 * the frame), followed at a quarter of each frame's change so a frame with
 * a big label does not flicker it. Y up to kKeyLo above it goes black, the
 * next kKeyRamp fade in, the rest stays; U and V of each 2 x 2 block fade
 * by the most visible of its four Y. A background lighter than kKeyMaxBg
 * (a day map) is left alone.
 *
 * Green is never keyed: parks (Waze's and Google Maps' night greens are about
 * as dark as the grey-blue field) stay, and green pixels don't count towards
 * the background, so a park filling the frame can't become it. Green in
 * YUV: V well below neutral and U not above it - the field's blue has U
 * above. */
static inline bool is_green(int u, int v)
{
    return v <= 122 && u <= 130;
}
bool AtlasScaler::key_background(uint8_t *d, const uint8_t *rlut)
{
    static const int kKeyLo = 8, kKeyRamp = 28, kKeyMaxBg = 150;   /* Waze's night field is grey-blue, a day map's near white */
    const size_t n = (size_t)dw_ * dh_;
    const uint32_t half_w = dw_ >> 1;
    const uint8_t *cu = d + n;
    uint32_t hist[256] = {0};
    for (uint32_t y = 0; y < dh_; y++) {
        const uint8_t *yp = d + (size_t)y * dw_;
        const uint8_t *up = cu + (size_t)(y >> 1) * dw_;
        const uint8_t *vp = up + half_w;
        for (uint32_t x = 0; x < dw_; x += 3) {
            const uint32_t cx = x >> 1;
            if (!is_green(up[cx], vp[cx]))
                hist[yp[x]]++;
        }
    }
    int mode = 0;
    for (int v = 1; v < 256; v++)
        if (hist[v] > hist[mode])
            mode = v;
    bg_ = bg_ < 0 ? mode * 16 : bg_ + (mode * 16 - bg_) / 4;
    const int bg = bg_ / 16;
    if (bg > kKeyMaxBg)
        return false;
    uint16_t k[256];
    uint8_t y_lut[256];
    for (int v = 0; v < 256; v++) {
        const int over = v - bg - kKeyLo;
        const uint16_t kv = (uint16_t)(over <= 0 ? 0 : over >= kKeyRamp ? 256 : over * 256 / kKeyRamp);
        k[v] = kv;
        const uint8_t yv = (uint8_t)(16 + ((v - 16) * (int)kv) / 256);
        y_lut[v] = rlut ? rlut[yv] : yv;
    }
    uint8_t *u = d + n, *v = u + half_w;
#if defined(__SSE2__)
    const __m128i zero = _mm_setzero_si128();
    const __m128i all1 = _mm_set1_epi8(-1);
    const __m128i c130 = _mm_set1_epi8((char)130);
    const __m128i c122 = _mm_set1_epi8((char)122);
    const __m128i vlo = _mm_set1_epi8((char)(bg + kKeyLo));
    const __m128i vhi = _mm_set1_epi8((char)(bg + kKeyLo + kKeyRamp));
    const __m128i v16 = _mm_set1_epi8(16);
    const __m128i v128 = _mm_set1_epi8((char)128);
    const __m128i v128_16 = _mm_set1_epi16(128);
    const __m128i v255_16 = _mm_set1_epi16(255);
    const __m128i c00ff = _mm_set1_epi16(0x00ff);
    const Round16 round16(bits_ ? bits_ : 1);
#endif
    for (uint32_t y = 0; y < dh_; y += 2) {
        uint8_t *p0 = d + (size_t)y * dw_;
        uint8_t *p1 = p0 + dw_;
        uint8_t *ur = u + (size_t)(y >> 1) * dw_;
        uint8_t *vr = v + (size_t)(y >> 1) * dw_;
        uint32_t x = 0, cx = 0;
#if defined(__SSE2__)
        auto process_luma = [&](uint8_t *row, __m128i yv, __m128i green16) {
            const __m128i le_lo = _mm_cmpeq_epi8(_mm_subs_epu8(yv, vlo), zero);
            const __m128i ge_hi = _mm_cmpeq_epi8(_mm_subs_epu8(vhi, yv), zero);
            const __m128i in_ramp = _mm_andnot_si128(_mm_or_si128(le_lo, _mm_or_si128(ge_hi, green16)), all1);
            if (_mm_movemask_epi8(in_ramp) == 0) {
                const __m128i make_black = _mm_andnot_si128(green16, le_lo);
                __m128i out = _mm_or_si128(_mm_and_si128(make_black, v16), _mm_andnot_si128(make_black, yv));
                if (rlut)
                    out = round16(out);
                _mm_storeu_si128(reinterpret_cast<__m128i *>(row), out);
            } else {
                const int gm = _mm_movemask_epi8(green16);
                for (int m = 0; m < 16; m++) {
                    if (gm & (1 << m)) {
                        if (rlut)
                            row[m] = rlut[row[m]];
                    } else {
                        row[m] = y_lut[row[m]];
                    }
                }
            }
        };
        for (; x + 16 <= dw_; x += 16, cx += 8) {
            const __m128i u8 = _mm_loadl_epi64(reinterpret_cast<const __m128i *>(ur + cx));
            const __m128i v8 = _mm_loadl_epi64(reinterpret_cast<const __m128i *>(vr + cx));
            const __m128i green8 = _mm_and_si128(_mm_cmpeq_epi8(_mm_subs_epu8(u8, c130), zero),
                                                 _mm_cmpeq_epi8(_mm_subs_epu8(v8, c122), zero));
            const int gmask = _mm_movemask_epi8(green8) & 0xff;
            const __m128i y0 = _mm_loadu_si128(reinterpret_cast<const __m128i *>(p0 + x));
            const __m128i y1 = _mm_loadu_si128(reinterpret_cast<const __m128i *>(p1 + x));
            const __m128i ym = _mm_max_epu8(y0, y1);
            const __m128i ymax16 = _mm_max_epu8(_mm_and_si128(ym, c00ff), _mm_srli_epi16(ym, 8));
            const __m128i ymax8 = _mm_packus_epi16(ymax16, zero);
            const __m128i c_le_lo = _mm_cmpeq_epi8(_mm_subs_epu8(ymax8, vlo), zero);
            if (gmask == 0 && (_mm_movemask_epi8(c_le_lo) & 0xff) == 0xff) {
                _mm_storeu_si128(reinterpret_cast<__m128i *>(p0 + x), v16);
                _mm_storeu_si128(reinterpret_cast<__m128i *>(p1 + x), v16);
                _mm_storel_epi64(reinterpret_cast<__m128i *>(ur + cx), v128);
                _mm_storel_epi64(reinterpret_cast<__m128i *>(vr + cx), v128);
                continue;
            }
            const __m128i green16 = _mm_unpacklo_epi8(green8, green8);
            process_luma(p0 + x, y0, green16);
            process_luma(p1 + x, y1, green16);

            const __m128i c_ge_hi = _mm_cmpeq_epi8(_mm_subs_epu8(vhi, ymax8), zero);
            const __m128i c_ramp = _mm_andnot_si128(_mm_or_si128(c_le_lo, _mm_or_si128(c_ge_hi, green8)), all1);
            if ((_mm_movemask_epi8(c_ramp) & 0xff) == 0) {
                const __m128i make_neutral = _mm_andnot_si128(green8, c_le_lo);
                __m128i nu = _mm_or_si128(_mm_and_si128(make_neutral, v128), _mm_andnot_si128(make_neutral, u8));
                __m128i nv = _mm_or_si128(_mm_and_si128(make_neutral, v128), _mm_andnot_si128(make_neutral, v8));
                if (rlut) {
                    nu = round16(nu);
                    nv = round16(nv);
                }
                _mm_storel_epi64(reinterpret_cast<__m128i *>(ur + cx), nu);
                _mm_storel_epi64(reinterpret_cast<__m128i *>(vr + cx), nv);
            } else {
                alignas(16) uint8_t ym_arr[16];
                _mm_storel_epi64(reinterpret_cast<__m128i *>(ym_arr), ymax8);
                alignas(16) int16_t kc_arr[8];
                for (int m = 0; m < 8; m++)
                    kc_arr[m] = (gmask & (1 << m)) ? 256 : (int16_t)k[ym_arr[m]];
                const __m128i kc16 = _mm_load_si128(reinterpret_cast<const __m128i *>(kc_arr));
                auto blend_chroma = [&](__m128i c8) {
                    const __m128i d16 = _mm_sub_epi16(_mm_unpacklo_epi8(c8, zero), v128_16);
                    const __m128i prod = _mm_mullo_epi16(d16, kc16);
                    const __m128i bias = _mm_and_si128(_mm_srai_epi16(prod, 15), v255_16);
                    const __m128i res16 = _mm_add_epi16(v128_16, _mm_srai_epi16(_mm_add_epi16(prod, bias), 8));
                    __m128i res8 = _mm_packus_epi16(res16, zero);
                    return rlut ? round16(res8) : res8;
                };
                _mm_storel_epi64(reinterpret_cast<__m128i *>(ur + cx), blend_chroma(u8));
                _mm_storel_epi64(reinterpret_cast<__m128i *>(vr + cx), blend_chroma(v8));
            }
        }
#endif
        for (; x < dw_; x += 2, cx++) {
            const uint8_t uc = ur[cx], vc = vr[cx];
            if (is_green(uc, vc)) {
                if (rlut) {
                    p0[x] = rlut[p0[x]];
                    p0[x + 1] = rlut[p0[x + 1]];
                    p1[x] = rlut[p1[x]];
                    p1[x + 1] = rlut[p1[x + 1]];
                    ur[cx] = rlut[uc];
                    vr[cx] = rlut[vc];
                }
                continue;
            }
            const uint8_t y0 = p0[x], y1 = p0[x + 1], y2 = p1[x], y3 = p1[x + 1];
            const uint8_t ym = (y0 > y1 ? y0 : y1) > (y2 > y3 ? y2 : y3) ? (y0 > y1 ? y0 : y1) : (y2 > y3 ? y2 : y3);
            p0[x] = y_lut[y0];
            p0[x + 1] = y_lut[y1];
            p1[x] = y_lut[y2];
            p1[x + 1] = y_lut[y3];
            const uint32_t kc = k[ym];
            if (kc >= 256) {
                if (rlut) {
                    ur[cx] = rlut[uc];
                    vr[cx] = rlut[vc];
                }
                continue;
            }
            const uint8_t nu = (uint8_t)(128 + ((int)uc - 128) * (int)kc / 256);
            const uint8_t nv = (uint8_t)(128 + ((int)vc - 128) * (int)kc / 256);
            ur[cx] = rlut ? rlut[nu] : nu;
            vr[cx] = rlut ? rlut[nv] : nv;
        }
    }
    return rlut != nullptr;
}

/* Each pixel of the r x r top-left corner square: how much of it (0-256) lies
 * inside the circle of radius r centred at (r, r), from 4 x 4 samples. */
void AtlasScaler::coverage(uint32_t r, std::vector<uint16_t> *cov)
{
    cov->assign((size_t)r * r, 256);
    const double rr = (double)r * r;
    for (uint32_t y = 0; y < r; y++)
        for (uint32_t x = 0; x < r; x++) {
            int in = 0;
            for (int sy = 0; sy < 4; sy++)
                for (int sx = 0; sx < 4; sx++) {
                    const double dx = r - (x + (sx + 0.5) / 4), dy = r - (y + (sy + 0.5) / 4);
                    in += dx * dx + dy * dy <= rr;
                }
            (*cov)[(size_t)y * r + x] = (uint16_t)(in * 16);
        }
}

void AtlasScaler::set_corner_radius(uint32_t r)
{
    if (dw_ && (r * 2 > dw_ || r * 2 > dh_))
        r = (dw_ < dh_ ? dw_ : dh_) / 2;
    if (r == radius_)
        return;
    radius_ = r;
    ycov_.clear();
    ccov_.clear();
    if (r) {
        coverage(r, &ycov_);
        if (r / 2)
            coverage(r / 2, &ccov_);
    }
}

void AtlasScaler::corners(uint8_t *p, uint32_t dp, uint32_t pw, uint32_t ph, uint32_t r, const std::vector<uint16_t> &cov,
                          uint8_t black, const uint8_t *rlut)
{
    if (r * 2 > pw || r * 2 > ph)
        return;
    for (uint32_t y = 0; y < r; y++)
        for (uint32_t x = 0; x < r; x++) {
            const uint32_t c = cov[(size_t)y * r + x];
            if (c >= 256)
                continue;
            /* the same coverage, mirrored into each corner */
            const uint32_t xs[2] = {x, pw - 1 - x}, ys[2] = {y, ph - 1 - y};
            for (uint32_t yi = 0; yi < 2; yi++)
                for (uint32_t xi = 0; xi < 2; xi++) {
                    uint8_t &v = p[(size_t)ys[yi] * dp + xs[xi]];
                    const uint8_t nv = (uint8_t)(black + (((int)v - black) * (int)c) / 256);
                    v = rlut ? rlut[nv] : nv;
                }
        }
}

ScaleWorker::ScaleWorker()
{
#ifdef __linux__
    done_fd_ = eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC);
#else
    int p[2];
    if (pipe(p) == 0) {
        fcntl(p[0], F_SETFL, O_NONBLOCK);
        fcntl(p[1], F_SETFL, O_NONBLOCK);
        fcntl(p[0], F_SETFD, FD_CLOEXEC);
        fcntl(p[1], F_SETFD, FD_CLOEXEC);
        done_fd_ = p[0];
        done_wr_ = p[1];
    }
#endif
}

ScaleWorker::~ScaleWorker()
{
    if (thread_.joinable()) {
        {
            std::lock_guard<std::mutex> l(mu_);
            stop_ = true;
        }
        cv_.notify_one();
        thread_.join();
    }
    if (done_fd_ >= 0)
        close(done_fd_);
    if (done_wr_ >= 0)
        close(done_wr_);
}

void ScaleWorker::signal_done()
{
#ifdef __linux__
    if (done_fd_ >= 0) {
        const uint64_t one = 1;
        const ssize_t w = write(done_fd_, &one, sizeof one);
        (void)w;
    }
#else
    if (done_wr_ >= 0) {
        const char b = 1;
        const ssize_t w = write(done_wr_, &b, 1);
        (void)w;
    }
#endif
}

void ScaleWorker::drain_done()
{
    if (done_fd_ < 0)
        return;
#ifdef __linux__
    uint64_t v = 0;
    const ssize_t r = read(done_fd_, &v, sizeof v);
    (void)r;
#else
    char buf[16];
    while (read(done_fd_, buf, sizeof buf) > 0) {
    }
#endif
}

bool ScaleWorker::submit(std::vector<uint8_t> *atlas, uint64_t id, const ScaleShape &shape)
{
    const uint32_t w = shape.crop_w ? shape.crop_w : shape.w;
    const uint32_t h = shape.crop_w ? shape.crop_h : shape.h;
    if (!idle() || ((shape.dw > w || shape.dh > h) && !exact_double(w, h, shape.dw, shape.dh)) ||
        atlas->size() != (size_t)shape.w * (shape.h + shape.h / 2))
        return false;
    in_.swap(*atlas);
    id_ = id;
    shape_ = shape;
    queued_us_ = monotonic_us();
    if (!thread_.joinable())
        thread_ = std::thread(&ScaleWorker::run, this);
    {
        std::lock_guard<std::mutex> l(mu_);
        stage_.store(kQueued, std::memory_order_release);
    }
    cv_.notify_one();
    return true;
}

bool ScaleWorker::take(std::vector<uint8_t> *out, uint64_t *id, const ScaleShape &shape, std::vector<uint8_t> *in)
{
    if (stage_.load(std::memory_order_acquire) != kDone)
        return false;
    const int64_t taken_us = monotonic_us();
    drain_done();
    queue_.add(began_us_ - queued_us_);
    scale_.add(done_us_ - began_us_);
    consume_.add(taken_us - done_us_);
    last_taken_ = shape_;
    if (made_ == shape && !out_.empty()) {
        out->swap(out_);
        *id = id_;
    } else {
        ++unusable_;
        out->clear();
    }
    if (in)
        in->swap(in_);
    stage_.store(kIdle, std::memory_order_release);
    return true;
}

std::string ScaleWorker::timing_report() const
{
    if (!scale_.us.n)
        return "";
    const ScaleShape &s = last_taken_;
    char shape[160];
    std::snprintf(shape, sizeof shape, "%ux%u to %ux%u, unusable %llu",
                  s.crop_w ? s.crop_w : s.w, s.crop_h ? s.crop_h : s.h, s.dw, s.dh,
                  (unsigned long long)unusable_);
    return std::string("CPU scale (last shape ") + shape + ", totals since feed start)\n" +
           "  submit to worker: " + queue_.text() + "\n" +
           "  configure and scale: " + scale_.text() + "\n" +
           "  worker done to take: " + consume_.text() + "\n";
}

void ScaleWorker::run()
{
#ifdef __linux__
    /* below the map's threads: the HUD takes only spare CPU */
    setpriority(PRIO_PROCESS, (id_t)syscall(SYS_gettid), 10);
#endif
    for (;;) {
        {
            std::unique_lock<std::mutex> l(mu_);
            cv_.wait(l, [this] { return stop_ || stage_.load(std::memory_order_acquire) == kQueued; });
            if (stop_)
                return;
        }
        began_us_ = monotonic_us();
        if (made_ != shape_ || !scaler_.configured()) {
            made_ = ScaleShape();
            if (scaler_.configure(shape_.w, shape_.h, shape_.dw, shape_.dh, shape_.level_bits,
                                  shape_.crop_x, shape_.crop_y, shape_.crop_w, shape_.crop_h)) {
                scaler_.set_corner_radius(shape_.radius);
                scaler_.set_black_background(shape_.black);
                made_ = shape_;
            }
        }
        if (made_ == shape_)
            scaler_.scale(in_.data(), &out_);
        else
            out_.clear();
        done_us_ = monotonic_us();
        frames_++;
        stage_.store(kDone, std::memory_order_release);
        signal_done();
    }
}

}  // namespace woc
