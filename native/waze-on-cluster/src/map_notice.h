// SPDX-License-Identifier: GPL-3.0-or-later
#ifndef WOC_MAP_NOTICE_H
#define WOC_MAP_NOTICE_H

#include "map_feed.h"
#include "native_map.h"

namespace woc {

// A style reads status.json to choose its window. Publish a change on
// the next pass, coalescing a burst of changes. Per-frame counters and
// the text shown on the settings page never cause extra writes.
class MapNotice {
public:
    void observe(const FeedStatus &s, const MapSource &source, bool live)
    {
        const unsigned w = live ? std::min(source.w, source.canvas_w) : 0;
        const unsigned h = live ? std::min(source.h, source.canvas_h) : 0;
        if (w != w_ || h != h_ || s.hosted != hosted_ || s.map_held != held_ ||
            s.window_x != x_ || s.window_y != y_ || s.window_w != width_ || s.window_h != height_) {
            pending_ = true;
            w_ = w;
            h_ = h;
            hosted_ = s.hosted;
            held_ = s.map_held;
            x_ = s.window_x;
            y_ = s.window_y;
            width_ = s.window_w;
            height_ = s.window_h;
        }
    }

    bool due(int64_t now) const { return pending_ && now >= next_ms_; }
    int limit_wait(int64_t now, int wait) const
    {
        if (!pending_ || next_ms_ >= now + wait)
            return wait;
        return next_ms_ > now ? int(next_ms_ - now) : 0;
    }
    void attempted(int64_t now)
    {
        // A failed write is retried by the regular status timer.
        if (pending_)
            next_ms_ = now + 50;
        pending_ = false;
    }

private:
    int x_ = 0, y_ = 0;
    unsigned w_ = 0, h_ = 0, width_ = 0, height_ = 0;
    bool hosted_ = false, held_ = false, pending_ = false;
    int64_t next_ms_ = 0;
};

}  // namespace woc
#endif
