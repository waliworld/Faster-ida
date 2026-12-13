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
// Bound submission size where each part covers a disjoint region. The
// backend needn't resolve cross-part ordering. Fall back to one ordered
// draw if the candidate parts' bounding boxes touch any shared area.
function parts(layer) {
    const g=layer.geometry;
    const out=[], extents=[];
    for (let off=0; off<g.indices.length/6; off+=128) {
        const end=off+128;
        const p=g.positions.slice(off*12,end*12);
        let x0=1, x1=-1, y0=1, y1=-1;
        for (let i=0; i<p.length; i+=3) {
            x0=Math.min(x0,p[i]); x1=Math.max(x1,p[i]);
            y0=Math.min(y0,p[i+1]); y1=Math.max(y1,p[i+1]);
        }
        if (extents.some(e=>x0<e.x1 && e.x0<x1 && y0<e.y1 && e.y0<y1)) return [g];
        extents.push({x0,x1,y0,y1});
        out.push({positions:p,colors:g.colors.slice(off*16,end*16),
            indices:g.indices.slice(off*6,end*6).map(i=>i-off*4)});
    }
    return out;
}
function send(client, layer, x, y, z) {
    if (layer.kind !== 'mesh') throw Error('external layer needs its own renderer');
    if (![x,y,z].every(Number.isInteger) || x<0 || y<0 || x+layer.w>1920 || y+layer.h>720)
        throw Error('outside panel');
    const batches=client.values ? parts(layer) : [layer.geometry];
    const shared=batches.length>1 ? client.value({target:'panel',type:'vec4',v:[0,0,0,0]}) : 0;
    if (!shared && batches.length>1) throw Error('value rejected locally');
    const ref = client.mesh({target:'panel', x, y, w:layer.w, h:layer.h, z});
    const opts={vs,fs,depth:false,blend:'alpha'};
    for (let i=0; i<batches.length; ++i) {
        if (!ref || !client.part(ref, i+1, opts) || !client.geometry(ref, i+1, batches[i]) ||
            (shared && !client.link(ref,'u_accent',shared,i+1))) {
            if (ref) client.drop(ref);
            if (shared) client.drop(shared);
            throw Error('mesh rejected locally');
        }
    }
    return {ref,shared,count:batches.length};
}
// Recolor every part with one message. Null restores the original palette.
function accent(client, handle, rgb) {
    if (rgb !== null && (!Array.isArray(rgb) || rgb.length !== 3 ||
        ![0,1,2].every(i=>Number.isInteger(rgb[i]) && rgb[i]>=0 && rgb[i]<=255)))
        throw Error('invalid accent');
    const color=rgb ? [rgb[0]/255,rgb[1]/255,rgb[2]/255,1] : [0,0,0,0];
    if (handle.shared) {
        if (!client.setValue(handle.shared,color)) throw Error('value update failed');
    } else client.uniform(handle.ref, 'u_accent', color, {part:1});
}
// Submit a single z/clip/blend/lifetime group. Splitting a mesh into parts is
// safe only when those parts cover disjoint bounds. Check in source pixels.
function submitSolids(client, options, nodes) {
    if (!options || !Array.isArray(nodes) || nodes.length < 1 || nodes.length > MAX_QUADS)
        throw Error('expected 1 to 2048 rectangles');
    const w = options.w, h = options.h;
    if (!Number.isInteger(w) || w < 1 || w > 1920 || !Number.isInteger(h) || h < 1 || h > 720)
        throw Error('invalid viewport');
    let chunks = [];
    if (client.values && nodes.length > 128) {
        const bounds = [];
        for (let i = 0; i < nodes.length; i += 128) {
            const chunk = nodes.slice(i, i + 128);
            let x0 = w, y0 = h, x1 = 0, y1 = 0;
            for (const n of chunk) {
                if (!n) throw Error('missing rectangle');
                x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
                x1 = Math.max(x1, n.x + n.w); y1 = Math.max(y1, n.y + n.h);
            }
            if (bounds.some(b => x0 < b.x1 && b.x0 < x1 && y0 < b.y1 && b.y0 < y1)) {
                chunks = [];
                break;
            }
            bounds.push({x0, y0, x1, y1});
            chunks.push(chunk);
        }
    }
    if (!chunks.length) chunks = [nodes];
    let ref = 0, shared = 0;
    try {
        if (chunks.length > 1) {
            shared = client.value({target: options.target, type:'vec4', v:[0,0,0,0]});
            if (!shared) throw Error('shared value refused');
        }
        ref = client.mesh(options);
        if (!ref) throw Error('mesh refused');
        for (let i = 0; i < chunks.length; ++i) {
            const part = i + 1;
            if (!client.part(ref, part, {vs, fs, depth:false, blend:'alpha'})) throw Error('part refused');
            const ok = typeof client.rectangles === 'function'
                ? client.rectangles(ref, part, w, h, chunks[i])
                : client.geometry(ref, part, compile(chunks[i], w, h, 1)[0].geometry);
            if (!ok || (shared && !client.link(ref, 'u_accent', shared, part))) throw Error('rectangle batch refused');
        }
        return {ref, shared, count:chunks.length};
    } catch (e) {
        if (ref) client.drop(ref);
        if (shared) client.drop(shared);
        throw e;
    }
}

module.exports = {vs, fs, compile, parts, send, accent, submitSolids};
