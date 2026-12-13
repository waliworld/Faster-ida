// SPDX-License-Identifier: GPL-3.0-or-later
#ifndef WOC_CLUSTER_LAYOUT_H
#define WOC_CLUSTER_LAYOUT_H

namespace woc {

/* Stored and sent over the control socket. 0 is Standard, 1–5 are the
 * original 85% presets. 6–95 encode the 50–95% sizes in 5% steps with
 * nine positions at each size. Keep old settings valid across upgrades. */
// Extended codes keep the ten sizes and use the full spare space on each
// axis in twentieths. Old anchors stay at 25%, 50% or 75% of that space.
constexpr unsigned kFineLayout = 96;
constexpr unsigned kClusterLayoutMax = kFineLayout + 10 * 21 * 21 - 1;
constexpr unsigned kPanelWidth = 1920, kPanelHeight = 720, kStripTop = 646;

inline bool upper_panel_source(unsigned w, unsigned h)
{
    return w == kPanelWidth && h == kStripTop;
}

struct ClusterPlacement {
    unsigned size;
    unsigned x20;
    unsigned y20;
};

inline ClusterPlacement cluster_placement(unsigned layout)
{
    if (!layout || layout > kClusterLayoutMax)
        return {100, 10, 10};
    if (layout >= kFineLayout) {
        const unsigned n = layout - kFineLayout;
        return {50 + n / 441 * 5, n % 21, n / 21 % 21};
    }
    static constexpr unsigned x[] = {2, 1, 3, 2, 2, 1, 3, 1, 3};
    static constexpr unsigned y[] = {2, 2, 2, 1, 3, 1, 1, 3, 3};
    const unsigned position = layout < 6 ? layout - 1 : (layout - 6) % 9;
    const unsigned size = layout < 6 ? 85 : 50 + ((layout - 6) / 9) * 5;
    return {size, x[position] * 5, y[position] * 5};
}

}  // namespace woc

#endif
