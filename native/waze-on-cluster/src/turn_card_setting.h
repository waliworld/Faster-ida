// SPDX-License-Identifier: GPL-3.0-or-later
/* Whether the turn card (turn_card.h) is drawn over the cluster map and
 * where: "off", "bottom" (under the phone's own UI) or "top". The app's
 * choice, saved in the state file, which the app's setting writes
 * ({"cmd":"turn_card","mode":...} on the control socket), wherever the map
 * comes from. Without one, turn_card in the configuration over CarPlay's
 * map, and off over Android Auto's, which draws a turn card of its own.
 * Another value in either, or a state file that does not read, counts as
 * off, with a warning. The state file is written whole and renamed into
 * place; one that cannot be written leaves the choice in effect until the
 * service stops, with a warning. */
#ifndef WOC_TURN_CARD_SETTING_H
#define WOC_TURN_CARD_SETTING_H

#include <string>

namespace woc {

// Independent from the provider-specific on/off choice. Changing an edge
// while Android Auto is connected must not pin its card setting for CarPlay.
struct MapStyle {
    unsigned scale = 100;
    unsigned align = 1;  // left, centre, right
    unsigned feather = 0;
    unsigned shape = 0;  // automatic, straight, rounded, capsule
    bool upper_panel = false;  // standalone only, a style host always wins
    bool set(const std::string &key, const std::string &value);
};

class TurnCardSetting {
public:
    enum Mode { Off, Bottom, Top };

    /* conf: turn_card's value; state_path: the app's choice. */
    TurnCardSetting(const std::string &conf, const std::string &state_path);
    /* Where the card goes now. */
    Mode mode() const { return saved_ ? saved_mode_ : android_auto_ ? Off : conf_mode_; }
    const char *name() const;
    /* The app's choice, "off", "bottom" or "top"; false for any other
     * value, nothing changed. */
    bool set(const std::string &value);
    /* Whether the map is Android Auto's (not CarPlay's); true when that
     * changes mode(). */
    bool set_android_auto(bool aa);
    const MapStyle &style() const { return style_; }
    bool adjust(const std::string &key, const std::string &value);

private:
    MapStyle style_;
    std::string path_;
    Mode conf_mode_ = Off, saved_mode_ = Off;
    bool saved_ = false;   /* the app's choice is saved */
    bool android_auto_ = false;
};

}  // namespace woc

#endif
