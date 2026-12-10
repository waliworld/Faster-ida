/* SPDX-License-Identifier: MPL-2.0 */
#ifndef CRK_DURATION_STATS_H
#define CRK_DURATION_STATS_H

#include <cstdio>
#include <string>

#include "frame_clock.h"

namespace crk {

/* Wall-clock durations. The thresholds are reference periods for 60 Hz and
 * 30 Hz, independent of the actual rate. Neither count measures missed presents. */
struct DurationStats {
    Spread us;
    uint64_t over_16ms = 0, over_33ms = 0;

    void add(int64_t elapsed_us)
    {
        us.add(elapsed_us);
        over_16ms += elapsed_us > 16667;
        over_33ms += elapsed_us > 33333;
    }

    std::string text() const
    {
        char line[256];
        std::snprintf(line, sizeof line, "%llu samples, mean %.2f ms, max %.2f ms, >16.667 ms %llu, >33.333 ms %llu",
                      (unsigned long long)us.n, us.mean() / 1000.0, us.max / 1000.0,
                      (unsigned long long)over_16ms, (unsigned long long)over_33ms);
        return line;
    }
};

}  // namespace crk

#endif
