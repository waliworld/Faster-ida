// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/**
 * A picture of the full-screen page (src/mgu_page.js) without a head unit:
 * plays the page's draw list (clear, rounded rectangles, atlas quads) into
 * a 1920x720 PNG, as the renderer would at 1.2 screen px per page px.
 *
 *   node tools/page_shot.js <out.png> [state] [tab] [language] [focus id]
 *
 * state: one of tools/page_fixtures.js (map, second, originalService, hosted, full, video, off,
 * fine, handoff, connecting, hudError, cardBlocked). Tabs include options.
 */
const fs = require('fs');
const zlib = require('zlib');
const MguPage = require('../src/mgu_page.js');
const fixtures = require('./page_fixtures.js');

const W = 1920, H = 720, K = MguPage.SIZE.scale;

function play(frame, atlas) {
    const px = new Float32Array(W * H * 3);
    const byId = {};
    atlas.parts.forEach((a) => { byId[a.id] = a; });
    const rgb = (c) => [(c >>> 24) & 255, (c >>> 16) & 255, (c >>> 8) & 255];
    const blend = (i, c, a) => {
        px[i] += (c[0] - px[i]) * a; px[i + 1] += (c[1] - px[i + 1]) * a; px[i + 2] += (c[2] - px[i + 2]) * a;
    };
    let at = 8;
    const end = 8 + frame.readUInt32LE(4);
    while (at < end) {
        const op = frame.readUInt32LE(at);
        if (op === 1) {
            const c = rgb(frame.readUInt32LE(at + 4));
            for (let i = 0; i < W * H; i++) { px[i * 3] = c[0]; px[i * 3 + 1] = c[1]; px[i * 3 + 2] = c[2]; }
            at += 8;
        } else if (op === 4) {
            const [x, y, w, h, r] = [4, 8, 12, 16, 20].map((o) => frame.readFloatLE(at + o) * K);
            const c = rgb(frame.readUInt32LE(at + 24));
            const cx = x + w / 2, cy = y + h / 2;
            for (let py = Math.max(0, Math.floor(y)); py < Math.min(H, Math.ceil(y + h)); py++) {
                for (let qx = Math.max(0, Math.floor(x)); qx < Math.min(W, Math.ceil(x + w)); qx++) {
                    const dx = Math.abs(qx + 0.5 - cx) - (w / 2 - r), dy = Math.abs(py + 0.5 - cy) - (h / 2 - r);
                    const dist = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
                    const a = Math.max(0, Math.min(1, 0.5 - dist));
                    if (a > 0) blend((py * W + qx) * 3, c, a);
                }
            }
            at += 28;
        } else if (op === 11) {
            const a = byId[frame.readUInt32LE(at + 4)], c = rgb(frame.readUInt32LE(at + 8)), count = frame.readUInt32LE(at + 12);
            if (!a) throw new Error('a quad of an atlas that was not sent');
            at += 16;
            for (let n = 0; n < count; n++, at += 32) {
                const [x, y, w, h] = [0, 4, 8, 12].map((o) => frame.readFloatLE(at + o) * K);
                const [u0, v0, u1, v1] = [16, 20, 24, 28].map((o) => frame.readFloatLE(at + o));
                for (let py = Math.max(0, Math.floor(y)); py < Math.min(H, Math.ceil(y + h)); py++) {
                    for (let qx = Math.max(0, Math.floor(x)); qx < Math.min(W, Math.ceil(x + w)); qx++) {
                        const u = u0 + (qx + 0.5 - x) / w * (u1 - u0) - 0.5, v = v0 + (py + 0.5 - y) / h * (v1 - v0) - 0.5;
                        if (u < u0 - 1 || v < v0 - 1 || u > u1 || v > v1) continue;
                        const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv;
                        const s = (i, j) => (i < 0 || j < 0 || i >= a.width || j >= a.height ? 0 : a.pixels[j * a.width + i]);
                        const cov = (s(iu, iv) * (1 - fu) + s(iu + 1, iv) * fu) * (1 - fv) +
                            (s(iu, iv + 1) * (1 - fu) + s(iu + 1, iv + 1) * fu) * fv;
                        if (cov > 0) blend((py * W + qx) * 3, c, cov / 255);
                    }
                }
            }
        } else {
            throw new Error('an operation the page should not use: ' + op);
        }
    }
    return px;
}

function png(px) {
    const raw = Buffer.alloc(H * (1 + W * 3));
    for (let y = 0; y < H; y++) {
        for (let i = 0; i < W * 3; i++) raw[y * (1 + W * 3) + 1 + i] = Math.max(0, Math.min(255, Math.round(px[y * W * 3 + i])));
    }
    const table = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
    const crc = (b) => { let c = -1; for (const v of b) c = table[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
    const chunk = (type, data) => {
        const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
        out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4);
        return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head),
        chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function shot(out, state, tab, code, focus) {
    if (!fixtures.STATES[state]) throw new Error('states: ' + Object.keys(fixtures.STATES).join(', '));
    const atlas = fixtures.atlas(code);
    const ui = { tab, focus: focus || null, showFocus: !!focus, pressed: null };
    const made = MguPage.compose(fixtures.STATES[state](), ui, atlas);
    fs.writeFileSync(out, png(play(made.frame, atlas)));
    return made;
}

if (require.main === module) {
    const [out, state, tab, code, focus] = process.argv.slice(2);
    if (!out) throw new Error('node tools/page_shot.js <out.png> [state] [tab] [language] [focus id]');
    const made = shot(out, state || 'map', tab || 'cluster', code || 'en', focus);
    console.log(`${out}: ${made.frame.length} bytes of draw list, ${made.targets.length} targets`);
}

module.exports = { shot, play };
