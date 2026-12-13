// SPDX-License-Identifier: GPL-3.0-or-later
#ifndef WOC_NATIVE_MAP_H
#define WOC_NATIVE_MAP_H

#include "map_geometry.h"
#include <algorithm>
#include <string>

namespace woc {

// The converter promotes only the exact, uncropped phone mode. In particular,
// the common 1280x720 Android Auto picture includes non-map content.
inline bool map_default(uint32_t w, uint32_t h)
{
    return w == crk::kMapAreaWidth && h == crk::kMapAreaHeight;
}

inline bool native_large(uint32_t w, uint32_t h, uint32_t sw, uint32_t sh, bool cropped)
{
    return map_default(w, h) && !cropped && crk::wide_map_size(sw, sh);
}

// Attached to the decoded picture. A later SPS alone cannot change what the
// style thinks it has. The full canvas precedes any host-specific GPU crop.
struct MapSource {
    uint32_t w = 0, h = 0;
    uint32_t canvas_w = 0, canvas_h = 0;

    std::string fields(bool live) const
    {
        if (!live || !w || !h || !canvas_w || !canvas_h)
            return "";
        return ",\"source_w\":" + std::to_string(std::min(w, canvas_w)) +
               ",\"source_h\":" + std::to_string(std::min(h, canvas_h)) +
               ",\"native_large\":" + (crk::wide_map_size(w, h) && crk::wide_map_size(canvas_w, canvas_h) ? "1" : "0");
    }
};

}  // namespace woc
#endif
