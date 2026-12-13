// SPDX-License-Identifier: GPL-3.0-or-later
#ifndef CRS_RECTANGLE_GEOMETRY_H
#define CRS_RECTANGLE_GEOMETRY_H

#include "mesh_layer.h"
#include "cluster_render/protocol.h"

namespace crs {

// The record keeps integer viewport coordinates and straight RGB8. Validate
// the whole batch before allocating or exposing geometry to the compositor.
inline bool rectangle_geometry(const uint8_t *records, size_t bytes, unsigned w, unsigned h, MeshData *mesh)
{
    constexpr size_t stride = 11;
    if (!w || w > 1920 || !h || h > 720 || !bytes || bytes % stride || bytes / stride > 2048)
        return false;
    using cr::get16;
    for (size_t off = 0; off < bytes; off += stride) {
        const uint8_t *p = records + off;
        if (!get16(p + 4) || !get16(p + 6) || unsigned(get16(p)) + get16(p + 4) > w || unsigned(get16(p + 2)) + get16(p + 6) > h)
            return false;
    }
    const size_t count = bytes / stride;
    mesh->vertices = static_cast<uint32_t>(count * 4);
    mesh->position.reserve(count * 12);
    mesh->color.reserve(count * 16);
    mesh->index.reserve(count * 6);
    for (size_t i = 0; i < count; ++i) {
        const uint8_t *p = records + stride * i;
        // Match the JS compiler's binary64 operations and final Float32 storage.
        auto nx = [w](unsigned x) -> float { return static_cast<float>(2.0 * x / w - 1.0); };
        auto ny = [h](unsigned y) -> float { return static_cast<float>(1.0 - 2.0 * y / h); };
        const float left = nx(get16(p)), right = nx(get16(p) + get16(p + 4));
        const float top = ny(get16(p + 2)), bottom = ny(get16(p + 2) + get16(p + 6));
        mesh->position.insert(mesh->position.end(), {left,bottom,0, right,bottom,0, right,top,0, left,top,0});
        const float r = p[8] / 255.0, g = p[9] / 255.0, b = p[10] / 255.0;
        for (int v = 0; v < 4; ++v)
            mesh->color.insert(mesh->color.end(), {r,g,b,1});
        for (int v : {0,1,2,0,2,3})
            mesh->index.push_back(static_cast<uint16_t>(4 * i + v));
    }
    return true;
}

} // namespace crs
#endif
