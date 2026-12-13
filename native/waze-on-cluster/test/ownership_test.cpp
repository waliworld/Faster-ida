// SPDX-License-Identifier: GPL-3.0-or-later
// Real local sockets, no phone, display or privileged operations.
#include "control.h"
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

struct Observer : woc::Control::Handler {
    int opened = 0, closed = 0, commands = 0;
    void on_owner_connected() override { ++opened; }
    void on_owner_gone() override { ++closed; }
    void on_command(const std::map<std::string, std::string> &) override { ++commands; }
};

static void put(int fd, const char *s)
{
    assert(send(fd, s, strlen(s), MSG_NOSIGNAL) == ssize_t(strlen(s)));
}

static std::string reply(int fd)
{
    char s[512];
    ssize_t n = recv(fd, s, sizeof s, MSG_DONTWAIT);
    assert(n >= 0);
    return std::string(s, size_t(n));
}

int main()
{
    char root[] = "/tmp/woc-controls-XXXXXX";
    assert(mkdtemp(root));
    {
        Observer h;
        woc::Control c(&h);
        const std::string path = std::string(root) + "/ctl.sock";
        std::string error;
        assert(c.listen(path, 0600, "", &error));
        auto join = [&](bool offer = true) {
            int fd = socket(AF_UNIX, SOCK_STREAM, 0);
            sockaddr_un addr = {};
            addr.sun_family = AF_UNIX;
            strcpy(addr.sun_path, path.c_str());
            assert(connect(fd, (sockaddr *)&addr, sizeof addr) == 0);
            c.on_listen_readable(10, offer);
            return fd;
        };
        const char *claim = "{\"cmd\":\"maps-owner\",\"provider\":\"faster-ida\"}\n";
        int legacy = join(), original = c.owner_fd();
        // A legacy page or a background profile cannot change the settings,
        // even if it reached the service first and is the only connection.
        put(legacy, "{\"cmd\":\"cluster\",\"on\":0}\n{\"cmd\":\"guide\",\"hide\":1}\n"
                    "{\"cmd\":\"maps-owner\",\"provider\":\"legacy\"}\n"
                    "{\"cmd\":\"hud\",\"on\":1}\n{\"cmd\":\"map-zoom\",\"zoom\":160}\n");
        c.on_owner_readable();
        assert(h.commands == 0 && c.owner_fd() == original);
        int other = join();
        assert(reply(other).find("busy") != std::string::npos);
        assert(c.limit_wait(20, 1000) == 240);
        c.check_candidate(260, false, false);
        assert(reply(other).empty() && c.candidate_fd() == -1);
        close(other);
        other = join();
        put(other, "{\"cmd\":\"cluster\",\"on\":0}\n");
        c.check_candidate(11,true,false);
        assert(c.candidate_fd() == -1 && h.commands == 0 && c.owner_fd() == original);
        close(other);
        // Both an established hold and one starting during negotiation win.
        other = join(false);
        assert(reply(other).find("maps_priority") == std::string::npos && c.candidate_fd() < 0);
        close(other);
        other = join();
        put(other, claim);
        c.check_candidate(12,true,true);
        assert(c.owner_fd() == original && c.candidate_fd() < 0);
        close(other);
        int maps = join();
        assert(reply(maps).find("maps_priority") != std::string::npos);
        put(maps, "{\"cmd\":\"maps-");
        c.check_candidate(13,true,false);
        assert(c.owner_fd() == original);
        put(maps, "owner\",\"provider\":\"faster-ida\"}\n");
        c.check_candidate(14,true,false);
        assert(h.opened == 2 && h.closed == 1 && c.candidate_fd() < 0 && reply(legacy).empty());
        close(legacy);
        for (int i = 0; i < 64; ++i) {
            int idle = join();
            assert(reply(idle).find("maps_priority") == std::string::npos);
            close(idle);
        }
        put(maps, "{\"cmd\":\"map-zoom\",\"zoom\":110}\n");
        c.on_owner_readable();
        assert(h.commands == 1 && h.opened == 2 && h.closed == 1);
        close(maps);
        c.on_owner_readable();
        assert(c.owner_fd() < 0);
        int first = join();
        put(first, claim);
        c.on_owner_readable();
        other = join();
        assert(reply(other).find("maps_priority") == std::string::npos && c.candidate_fd() < 0);
        close(other);
        close(first);
        c.on_owner_readable();
        legacy = join();
        assert(c.owner_fd() >= 0 && h.opened == 4 && h.closed == 3);
        put(legacy, "{\"cmd\":\"cluster\",\"on\":0}\n{\"cmd\":\"turn_card\",\"mode\":\"off\"}\n");
        c.on_owner_readable();
        assert(h.commands == 1);
        // Existing media peers can take, renew and release their hold, but
        // that does not give them access to map preferences.
        put(legacy, "{\"cmd\":\"hold-map\",\"on\":1}\n{\"cmd\":\"hold-map\",\"on\":1}\n"
                    "{\"cmd\":\"guide\",\"hide\":0}\n{\"cmd\":\"hold-map\",\"on\":0}\n");
        c.on_owner_readable();
        assert(h.commands == 4);
        close(legacy);
        c.on_owner_readable();
        int profile = join();
        put(profile, claim);
        put(profile, "{\"cmd\":\"hud\",\"on\":1}\n{\"cmd\":\"cluster\",\"on\":1}\n");
        c.on_owner_readable();
        assert(h.commands == 6);
        close(profile);
    }
    assert(rmdir(root) == 0);
    puts("Maps ownership, split handoff, 64 retries, expiry, media, profiles and legacy write isolation passed");
}
