// SPDX-License-Identifier: GPL-3.0-or-later
#ifndef WOC_CLUSTER_LAYOUT_H
#define WOC_CLUSTER_LAYOUT_H

namespace woc {

/* Stored and sent over the control socket. 0 is Standard, 1–5 are the
 * original 85% presets. 6–95 encode the 50–95% sizes in 5% steps with
 * nine positions at each size. Keep old settings valid across upgrades. */
constexpr unsigned kClusterLayoutMax = 95;
constexpr unsigned kPanelWidth = 1920, kPanelHeight = 720, kStripTop = 646;

inline bool upper_panel_source(unsigned w, unsigned h)
{
    return w == kPanelWidth && h == kStripTop;
}

struct ClusterPlacement {
    unsigned size;
    unsigned x_quarters;
    unsigned y_quarters;
};

inline ClusterPlacement cluster_placement(unsigned layout)
{
    if (!layout || layout > kClusterLayoutMax)
        return {100, 2, 2};
    static constexpr unsigned x[] = {2, 1, 3, 2, 2, 1, 3, 1, 3};
    static constexpr unsigned y[] = {2, 2, 2, 1, 3, 1, 1, 3, 3};
    const unsigned position = layout < 6 ? layout - 1 : (layout - 6) % 9;
    const unsigned size = layout < 6 ? 85 : 50 + ((layout - 6) / 9) * 5;
    return {size, x[position], y[position]};
}

}  // namespace woc

#endif
