// SPDX-License-Identifier: GPL-3.0-or-later
#include "turn_card_setting.h"

#include <fcntl.h>
#include <unistd.h>

#include <fstream>

#include "log.h"

namespace woc {

namespace {

const char kKey[] = "turn_card";

bool known(const std::string &value, TurnCardSetting::Mode *out)
{
    if (value == "off")
        *out = TurnCardSetting::Off;
    else if (value == "bottom")
        *out = TurnCardSetting::Bottom;
    else if (value == "top")
        *out = TurnCardSetting::Top;
    else
        return false;
    return true;
}

/* A mode's name as the mode; anything else counts as off, with a warning
 * naming where it came from. */
TurnCardSetting::Mode parse(const std::string &value, const std::string &from)
{
    TurnCardSetting::Mode m = TurnCardSetting::Off;
    if (!known(value, &m))
        log_warn("%s: %s must be off, bottom or top, not \"%s\": no turn card", from.c_str(), kKey, value.c_str());
    return m;
}

}  // namespace

TurnCardSetting::TurnCardSetting(const std::string &conf, const std::string &state_path) : path_(state_path)
{
    conf_mode_ = parse(conf, "settings");
    std::ifstream style_file(path_ + ".view");
    std::string key, setting;
    while (style_file >> key >> setting)
        style_.set(key, setting);
    if (access(path_.c_str(), F_OK) != 0)
        return;
    saved_ = true;
    std::ifstream f(path_);
    if (!f) {
        log_warn("%s: cannot read it: no turn card", path_.c_str());
        saved_mode_ = Off;
        return;
    }
    std::string line, value = "(none)";
    const std::string prefix = std::string(kKey) + " = ";
    while (std::getline(f, line))
        if (line.compare(0, prefix.size(), prefix) == 0)
            value = line.substr(prefix.size());
    saved_mode_ = parse(value, path_);
}

bool MapStyle::set(const std::string &key, const std::string &value)
{
    if (key == "scale" && (value == "80" || value == "100" || value == "110" || value == "125"))
        scale = value == "80" ? 80 : value == "100" ? 100 : value == "110" ? 110 : 125;
    else if (key == "align" && (value == "0" || value == "1" || value == "2"))
        align = value[0] - '0';
    else if (key == "upper_panel" && (value == "0" || value == "1"))
        upper_panel = value == "1";
    else if (key == "shape" && value.size() == 1 && value[0] >= '0' && value[0] <= '3')
        shape = value[0] - '0';
    else if (key == "feather" && (value == "0" || value == "36" || value == "52" || value == "84" || value == "160"))
        feather = value == "0" ? 0 : value == "36" ? 36 : value == "52" ? 52 : value == "84" ? 84 : 160;
    else
        return false;
    return true;
}

bool TurnCardSetting::adjust(const std::string &key, const std::string &value)
{
    MapStyle next = style_;
    if (!next.set(key, value))
        return false;
    if (next.scale == style_.scale && next.align == style_.align && next.feather == style_.feather &&
        next.shape == style_.shape && next.upper_panel == style_.upper_panel)
        return true;
    style_ = next;
    const std::string file = path_ + ".view", tmp = file + ".tmp";
    const std::string text = "scale " + std::to_string(next.scale) + "\nalign " + std::to_string(next.align) +
                             "\nfeather " + std::to_string(next.feather) + "\nshape " + std::to_string(next.shape) +
                             "\nupper_panel " + (next.upper_panel ? "1\n" : "0\n");
    const int fd = open(tmp.c_str(), O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644);
    const bool whole = fd >= 0 && write(fd, text.data(), text.size()) == (ssize_t)text.size();
    const bool closed = fd >= 0 && close(fd) == 0;
    if (!whole || !closed || rename(tmp.c_str(), file.c_str()) != 0) {
        unlink(tmp.c_str());
        log_warn("map appearance: change active for this session only");
    }
    return true;
}

const char *TurnCardSetting::name() const
{
    const Mode m = mode();
    return m == Bottom ? "bottom" : m == Top ? "top" : "off";
}

bool TurnCardSetting::set_android_auto(bool aa)
{
    const Mode was = mode();
    android_auto_ = aa;
    return mode() != was;
}

bool TurnCardSetting::set(const std::string &value)
{
    Mode m;
    if (!known(value, &m))
        return false;
    saved_ = true;
    saved_mode_ = m;
    const std::string text = std::string(kKey) + " = " + value + "\n", tmp = path_ + ".tmp";
    const int fd = open(tmp.c_str(), O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644);
    const bool whole = fd >= 0 && write(fd, text.data(), text.size()) == (ssize_t)text.size() && fsync(fd) == 0;
    if (fd >= 0)
        close(fd);
    if (!whole || rename(tmp.c_str(), path_.c_str()) != 0) {
        unlink(tmp.c_str());
        log_warn("turn card: cannot write %s; the choice (%s) lasts until the service stops", path_.c_str(), name());
    }
    return true;
}

}  // namespace woc
