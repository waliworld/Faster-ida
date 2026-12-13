/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Synthetic text workload for the socket replay. No style assets. Each
 * label has twelve glyph slots. Grouping changes only the views and local
 * coordinates, never the number of parts, geometry writes or uniforms.
 * The fake graph measures service work, not shader time or text quality. */
'use strict';

const assert = require('assert');
const vs = `#version 100
attribute vec3 a_position;
uniform mat4 u_mvp;
uniform vec4 u_quad[12], u_g[12];
varying mediump vec2 v_uv;
void main() {
    int i = int(a_position.z);
    vec4 q = u_quad[i], g = u_g[i];
    v_uv = g.xy + a_position.xy * g.zw;
    gl_Position = u_mvp * vec4(q.xy + a_position.xy * q.zw, 0., 1.);
}`;
const fs = `#version 100
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_atlas;
uniform vec4 u_color;
void main() {
    gl_FragColor = vec4(u_color.rgb, u_color.a * texture2D(u_atlas, v_uv).r);
}`;
const effect = fs.replace('void main() {', `uniform vec4 u_g[12];
void main() {
    vec2 uv = vec2(0.);
    for (int i = 0; i < 12; i++) {
        float t = v_uv.x * 12. - float(i);
        if (t >= 0. && t < 1.) uv = u_g[i].xy + vec2(t, v_uv.y) * u_g[i].zw;
    }`).replace('u_atlas, v_uv', 'u_atlas, uv');

module.exports = function textScene(theme, mode) {
    assert(['effects', 'mesh', 'grouped'].includes(mode));
    const font = theme.asset({ target: 'panel', format: 'r8', w: 64, h: 32, sampling: 'bilinear' });
    assert(theme.pixels(font, null, Buffer.alloc(64 * 32, 200)));
    const positions = [], indices = [], glyphs = [];
    for (let i = 0; i < 12; i++) {
        const n = i * 4;
        positions.push(0, 0, i, 1, 0, i, 1, 1, i, 0, 1, i);
        indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
        glyphs.push((i % 8) / 8, Math.floor(i / 8) / 4, 1 / 8, 1 / 4);
    }
    const count = mode === 'grouped' ? 9 : 1;
    const labels = [];
    let ref;
    for (let i = 0; i < 27; ++i) {
        const slot = i % count;
        const dx = (slot % 3) * 144, dy = Math.floor(slot / 3) * 42;
        const w = count === 1 ? 144 : 432, h = count === 1 ? 32 : 116;
        const part = mode === 'effects' ? 0 : slot + 1;
        if (slot === 0) {
            const x = 80 + Math.floor(i / 9) * 632 + (i % 3) * 144;
            const y = 80 + Math.floor((i % 9) / 3) * 42;
            const box = { target: 'panel', x, y, w, h, z: 37 + i };
            ref = part ? theme.mesh({ ...box, projection: 'ortho', ortho_h: h, cz: 1, near: 0.1, far: 10 })
                : theme.effect({ ...box, fs: effect });
            assert(ref);
        }
        if (part) {
            assert(theme.part(ref, part, { vs, fs, depth: false, cull: 'none', blend: 'alpha' }));
            assert(theme.geometry(ref, part, { positions, indices }));
            const quads = [];
            for (let j = 0; j < 12; ++j) quads.push(dx + j * 12 - w / 2, h / 2 - dy, 12, -32);
            theme.uniform(ref, 'u_quad', quads, { type: 'vec4', part });
        }
        theme.bind(ref, 'u_atlas', font, part);
        theme.uniform(ref, 'u_g', glyphs.slice(), { type: 'vec4', part });
        theme.uniform(ref, 'u_color', [1, 1, 1, 1], { part });
        labels.push({ ref, part });
    }
    return {
        layers: labels.length / count,
        update(i) {
            if (i % 6 === 0) {
                const { ref, part } = labels[(i / 6) % labels.length];
                glyphs[0] = (1 + i / 6) % 8 / 8;
                theme.uniform(ref, 'u_g', glyphs.slice(), { type: 'vec4', part });
            }
            if (i === 120 || i === 240) {
                for (const { ref, part } of labels)
                    theme.uniform(ref, 'u_color', [1, i === 120 ? 0.5 : 1, 1, 1], { part });
            }
        },
        check(text) {
            const uploads = Array.from(text.matchAll(/(\d+) geometry uploads/g), m => Number(m[1]));
            assert.strictEqual(uploads.reduce((a, b) => a + b, 0), mode === 'effects' ? 0 : labels.length);
        }
    };
};
