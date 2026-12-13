// SPDX-License-Identifier: GPL-3.0-or-later
// Host-only comparison. Build the same fixture twice per docs/turn-card-1.16.19.md.
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <string>
#include <vector>

#include "turn_card.h"

using namespace woc;

int main(int argc, char **argv)
{
    using Clock = std::chrono::steady_clock;
    std::vector<uint8_t> pixels;
    Maneuver m;
    m.road = "West 42nd Street";
    m.distance = "300 m";
    m.arrival = "14:08";
    m.remaining = "12 min";
    if (argc == 1) {
        // Cold tile and immediate reuse. Include all primary arrow kinds and both sizes.
        for (int compact = 0; compact < 2; ++compact)
            for (int kind = 1; kind <= int(Maneuver::Other); ++kind)
                for (int angle = -150; angle <= 180; angle += 30) {
                    m.kind = Maneuver::Kind(kind);
                    m.exit_deg = angle;
                    for (int n = 0; n < 2; ++n) {
                        render_turn_card(m, &pixels, compact);
                        std::fwrite(pixels.data(), 1, pixels.size(), stdout);
                    }
                }
        return std::ferror(stdout) ? 1 : 0;
    }
    if (std::string(argv[1]) == "preview") {
        for (int i = 0; i < 4; ++i) {
            m.kind = i < 2 ? Maneuver::Right : Maneuver::Roundabout;
            m.exit_deg = -90;
#ifndef LEGACY_CARD
            m.exit_number = i >= 2 ? 3 : 0;
            m.then_kind = i == 1 ? Maneuver::Left : Maneuver::None;
            m.then_distance = i == 1 ? "80 m" : "";
#endif
            render_turn_card(m, &pixels, i == 3);
            std::fwrite(pixels.data(), 1, pixels.size(), stdout);
        }
        return std::ferror(stdout) ? 1 : 0;
    }
    if (std::string(argv[1]) != "time")
        return 2;
    for (int mode = 0; mode < 5; ++mode) {
        std::vector<double> times;
        for (int i = 0; i < 2300; ++i) {
            m.kind = mode == 1 ? Maneuver::Roundabout : mode == 3 && i % 2 ? Maneuver::Left : Maneuver::Right;
            m.exit_deg = -90;
            m.distance = std::to_string(450 - i % 445) + " m";
#ifndef LEGACY_CARD
            m.then_kind = mode == 4 ? Maneuver::Left : Maneuver::None;
            m.then_distance = mode == 4 ? "80 m" : "";
#endif
            const auto start = Clock::now();
            render_turn_card(m, &pixels, mode == 2);
            const auto end = Clock::now();
            if (i >= 300)
                times.push_back(std::chrono::duration<double, std::micro>(end - start).count());
        }
        std::sort(times.begin(), times.end());
        std::printf("%d %.3f %.3f %.3f\n", mode, times[999], times[1899], times[1979]);
    }
}
