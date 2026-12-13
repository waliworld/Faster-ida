// SPDX-License-Identifier: GPL-3.0-or-later
// Byte oracle for the Scene Lab JS integration test on little-endian hosts.
#include "rectangle_geometry.h"
#include <iostream>
#include <iterator>

int main()
{
    std::vector<char> packet{std::istreambuf_iterator<char>(std::cin), std::istreambuf_iterator<char>()};
    if (packet.size() < 17 || packet[4] != 'R')
        return 1;
    const auto *p = reinterpret_cast<const uint8_t *>(packet.data());
    crs::MeshData result;
    if (!crs::rectangle_geometry(p + 17, packet.size() - 17, cr::get16(p + 13), cr::get16(p + 15), &result))
        return 2;
    auto emit = [](const auto &v) {
        std::cout.write(reinterpret_cast<const char *>(v.data()), v.size() * sizeof(v[0]));
    };
    emit(result.position);
    emit(result.color);
    emit(result.index);
    return std::cout.good() ? 0 : 1;
}
