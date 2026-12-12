// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// One local viewport per run of ordered, opaque, fixed-color rectangles.
// Preserves painter order and keeps all unsupported nodes as barriers.
// Never combine across a change to target, clipping, blend, z or transform.
// Caller supplies one such group and reserves its physical layer budget.
const vs = '#version 100\nattribute vec3 a_position; attribute vec4 a_color; uniform vec4 u_accent; varying mediump vec4 color;' +
    'void main(){gl_Position=vec4(a_position,1.0);color=mix(a_color,vec4(u_accent.rgb,1.0),u_accent.a);}';
const fs = '#version 100\nprecision mediump float; varying mediump vec4 color; void main(){gl_FragColor=color;}';
const MAX_QUADS = 2048;
function compile(nodes, w, h, layerBudget) {
    if (![w, h, layerBudget].every(Number.isInteger) || w < 1 || w > 1920 || h < 1 || h > 720 ||
        layerBudget < 1 || layerBudget > 64 || !Array.isArray(nodes)) throw Error('invalid group');
    const layers = [];
    let g;
    function add(l) {
        if (layers.length === layerBudget) throw Error('group needs more layers');
        layers.push(l);
    }
    for (const n of nodes) {
        if (!n || n.kind !== 'solid') {
            if (!n || n.kind !== 'external') throw Error('unknown node');
            g = null;
            add(n);
            continue;
        }
        if (Object.keys(n).some(k => ['kind','x','y','w','h','rgb'].indexOf(k) < 0) ||
            ![n.x,n.y,n.w,n.h].every(Number.isInteger) || n.x < 0 || n.y < 0 ||
            n.w < 1 || n.h < 1 || n.x + n.w > w || n.y + n.h > h ||
            !Array.isArray(n.rgb) || n.rgb.length !== 3 || ![0,1,2].every(i =>
                Number.isInteger(n.rgb[i]) && n.rgb[i] >= 0 && n.rgb[i] <= 255)) throw Error('unsupported solid');
        if (!g || g.indices.length === MAX_QUADS * 6) {
            g = {positions: [], colors: [], indices: []};
            add({kind:'mesh', geometry:g, w, h});
        }
        const i = g.positions.length / 3;
        const left = 2*n.x/w-1, right = 2*(n.x+n.w)/w-1, top = 1-2*n.y/h, bottom = 1-2*(n.y+n.h)/h;
        g.positions.push(left,bottom,0, right,bottom,0, right,top,0, left,top,0);
        for (let v=0; v<4; ++v) g.colors.push(n.rgb[0]/255, n.rgb[1]/255, n.rgb[2]/255, 1);
        g.indices.push(i, i+1, i+2, i, i+2, i+3);
    }
    return layers;
}
module.exports = { vs, fs, compile };
