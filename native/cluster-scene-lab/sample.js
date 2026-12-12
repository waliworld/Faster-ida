// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const scene = require('./scene');
const width = 96, height = 32;
const nodes = [8, 16, 24, 32, 28, 20, 12, 4].map((h, i) => ({
    kind: 'solid', x: 12 * i, y: height - h, w: 8, h, rgb: [40 + 22 * i, 196, 232 - 18 * i]
}));
const solid = '#version 100\nprecision mediump float; uniform vec4 u_color; void main(){gl_FragColor=u_color;}';

// Both paths use exactly the same integer map coordinates and RGB bytes.
// The later sample shares the map video’s z. Turn cards at z + 1 stay above it.
function draw(client, mode, x, y) {
    if (!['direct', 'batch'].includes(mode) || !Number.isInteger(x) || !Number.isInteger(y) ||
        x < 0 || x + width > 1088 || y < 0 || y + height > 480) throw Error('invalid sample');
    const base = { target: 'map', klass: 'content', z: 0, x, y, w: width, h: height };
    if (mode === 'direct') {
        return nodes.map(n => {
            const ref = client.effect(Object.assign({}, base, { x: x + n.x, y: y + n.y, w: n.w, h: n.h, fs: solid }));
            if (!ref) throw Error('effect refused');
            client.uniform(ref, 'u_color', n.rgb.map(v => v / 255).concat(1));
            return ref;
        });
    }
    const layer = scene.compile(nodes, width, height, 1)[0];
    const ref = client.mesh(base);
    if (!ref || !client.part(ref, 1, { vs: scene.vs, fs: scene.fs, depth: false, blend: 'alpha' }) ||
        !client.geometry(ref, 1, layer.geometry)) throw Error('mesh refused');
    client.uniform(ref, 'u_accent', [0, 0, 0, 0], { part: 1 });
    return [ref];
}

module.exports = { width, height, nodes, draw };
