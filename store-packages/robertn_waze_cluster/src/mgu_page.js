// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/**
 * The app's own page over the whole screen, drawn by the head unit's GPU
 * renderer (mgu-render/1) and worked by touch and by the iDrive controller.
 *
 * It is the app's first page, and what the tile opens: what goes on the
 * cluster as one choice (the phone's map in its window, the map over the whole
 * upper panel, off; the video row shows while a media source holds the map),
 * the HUD switch, the map's zoom, size, place, shape and soft edges, the turn
 * card, and a preview beside them of where the map sits on the cluster's
 * glass. The preview draws no instrument: a glass, a light at each side where
 * the dials are, and the map's window. "General" has what is set once:
 * CarPlay's and Android Auto's patch with its state, a driver's own settings,
 * the restart a change waits for, the media handoff and the logs.
 * All options leads to the presets and the iDrive list (HUD, Android Auto
 * zoom and other settings).
 *
 * The screen, touch routing and foreground gate are required. A missing
 * controller leaves touch available while Maps tries again in the background.
 *
 * The page is 1600x600 logical px (1.2 screen px each, as MGU Styles' page).
 * A frame is one small draw list (three operations: clear, rounded rectangles
 * and atlas quads), built only when
 * something changed and sent only when it differs from the last one. Words
 * come ready-made from the page's atlas (tools/page_atlas.py bakes each
 * language's), one quad a word.
 *
 *   const page = new MguPage(log);
 *   page.on('action', (id, value) => ...);   // a choice was made (see ACTIONS)
 *   page.on('back', () => ...);              // explicit iDrive settings link
 *   page.on('logs', () => ...);              // "Logs"
 *   page.on('ready', (ok) => ...);           // false: the renderer went away
 *   if (await page.probe(appId)) page.show(model);
 *   page.update(model);                      // whenever the app's state changed
 *   page.hide();
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const zlib = require('zlib');
const EventEmitter = require('events');
const { packageDir, language, t } = require('./i18n.js');

const SOCKETS = ['/run/mgu-render/render.sock', '/run/mgu-renderd/renderd.sock'];
const M = { HELLO: 1, PLACE: 2, SHOW: 3, ATLAS: 4, FRAME: 7, CLAIM: 9, READY: 101, ERROR: 103, TOUCH: 105, CLOSED: 106,
    MODE: 0x4d520001, GRAB: 0x4d520002, CAPABILITIES: 0x4d520101, STATE: 0x4d520102, CCU: 0x4d520103 };
const CAP_CONTROLLER = 2, CAP_FRONT = 4;
const SCREEN = { w: 1920, h: 720 };
const WIDTH = 1600, HEIGHT = 600, SCALE = SCREEN.w / WIDTH;
// A ceiling, never a delay. Complete on the last required response.
const RETRY_MS = [1500, 8000, 30000];
const REASONS = {
    'no-socket': 'Display service missing', connect: 'Display connection failed', closed: 'Display disconnected',
    timeout: 'Display timed out', 'no-caps': 'Missing display capabilities', 'no-ready': 'Display not ready',
    unsupported: 'Incompatible display service', screen: 'Unsupported screen size',
    'touch-routing': 'Touch unavailable', foreground: 'Foreground gate missing',
    assets: 'Page graphics unavailable', refused: 'Display request refused', 'bad-reply': 'Invalid display reply'
};
const PROBE_MS = 1500, KEEPALIVE_MS = 900, GRAB_MS = 500, REOPEN_MS = 300, TAP_MS = 120;
/* the controller's push directions (its deflection byte) */
const BODY_TOP = 88;     // below the top bar
const TILT = { 1: 'N', 2: 'N', 4: 'E', 5: 'E', 7: 'S', 8: 'S', 10: 'W', 11: 'W' };

/* The page's colours are MGU Styles' own page's: a near-black ground, dark
 * cards, one red for what is chosen and switched on, green for "showing". */
const INK = 0x070b11ff, PANEL = 0x121b25ff, RAISED = 0x1c2835ff, PRESSED = 0x2b3a4aff, BLACK = 0x05090fff;
const WHITE = 0xe8f0f6ff, MUTED = 0x8d9aa6ff, DIM = 0x55626eff, LINE = 0x1e2a36ff, EDGE = 0x2a3846ff;
const OK = 0x3ddc84ff, ACCENT = 0xff263dff, GOLD = 0xffb020ff, CHOSEN = 0x1f1319ff, ROUTE = 0x62b4eaff;

const TABS = [['cluster', 'Cluster'], ['map', 'Map display'], ['card', 'Turn card'], ['general', 'General']];
/* the patch's rows on "General": the model's key, and the name (a product's, the same in every language) */
const PATCHES = [['carplay', 'CarPlay'], ['aa', 'Android Auto']];
const SHAPES = ['Standard', 'Square', 'Rounded', 'Capsule'];
const CARD_MODES = [['off', 'Off'], ['bottom', 'Below the arrow'], ['top', 'At the top']];
const ALIGNS = ['Move left', 'Centre', 'Move right'];
/* the 3x3 grid's cells as the service counts positions: centre, left, right, up, down, then the corners */
const POSITIONS = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
/**
 * What 'action' carries:
 *   'source' 'map' | 'full' | 'off' | 'fit'      'hud' (toggle)
 *   'preset' 70 | 85 | 100    'moveMap' left | right | up | down    'handoff' | 'resume'
 *   'zoom' -1 | 1    'size' -1 | 1    'feather' -1 | 1    'shape' 0..3    'position' 0..8    'reset'
 *   'card' 'off' | 'bottom' | 'top'    'cardSize' -1 | 1    'cardAlign' 0..2    'example'    'guide' (toggle)
 *   'patch' 'carplay' | 'aa'    'unpatch' 'carplay' | 'aa'    'own' (toggle)    'restart'
 */

/* The page's own words, in the atlas by their English (tools/page_words.json);
 * named here so tools/test_i18n.js keeps every language's translation of them. */
const OWN_WORDS = () => [t('Phone map'), t('Full screen'), t('Video')];

function packet(type, payload) {
    const out = Buffer.alloc(8 + Math.ceil(payload.length / 4) * 4);
    out.writeUInt32LE(type, 0);
    out.writeUInt32LE(out.length - 8, 4);
    payload.copy(out, 8);
    return out;
}

function words() {
    const out = Buffer.alloc(arguments.length * 4);
    for (let i = 0; i < arguments.length; i++) out.writeUInt32LE(arguments[i] >>> 0, i * 4);
    return out;
}

/* A draw list in one growing buffer: the frame's header, then clear (1),
 * rounded rectangle (4) and atlas quads (11; quads of one atlas and colour
 * in a row share one operation). */
class Draw {
    constructor() {
        this.b = Buffer.allocUnsafe(1 << 15);
        this.n = 8;
        this.run = null;
    }

    _room(bytes) {
        if (this.n + bytes <= this.b.length) return;
        const b = Buffer.allocUnsafe(this.b.length * 2);
        this.b.copy(b, 0, 0, this.n);
        this.b = b;
    }

    clear(color) {
        this._room(8);
        this.b.writeUInt32LE(1, this.n);
        this.b.writeUInt32LE(color, this.n + 4);
        this.n += 8;
        this.run = null;
    }

    rect(x, y, w, h, r, color) {
        if (!(w > 0 && h > 0)) return;
        this._room(28);
        const b = this.b, n = this.n;
        b.writeUInt32LE(4, n);
        b.writeFloatLE(x, n + 4);
        b.writeFloatLE(y, n + 8);
        b.writeFloatLE(w, n + 12);
        b.writeFloatLE(h, n + 16);
        b.writeFloatLE(Math.max(0, Math.min(r, w / 2, h / 2)), n + 20);
        b.writeUInt32LE(color, n + 24);
        this.n += 28;
        this.run = null;
    }

    quad(atlas, color, x, y, w, h, u0, v0, u1, v1) {
        if (!(w > 0 && h > 0)) return;
        if (!this.run || this.run.atlas !== atlas || this.run.color !== color) {
            this._room(16);
            this.b.writeUInt32LE(11, this.n);
            this.b.writeUInt32LE(atlas, this.n + 4);
            this.b.writeUInt32LE(color, this.n + 8);
            this.run = { atlas, color, at: this.n + 12, count: 0 };
            this.n += 16;
        }
        this._room(32);
        const b = this.b, n = this.n;
        b.writeFloatLE(x, n);
        b.writeFloatLE(y, n + 4);
        b.writeFloatLE(w, n + 8);
        b.writeFloatLE(h, n + 12);
        b.writeFloatLE(u0, n + 16);
        b.writeFloatLE(v0, n + 20);
        b.writeFloatLE(u1, n + 24);
        b.writeFloatLE(v1, n + 28);
        this.n += 32;
        this.b.writeUInt32LE(++this.run.count, this.run.at);
    }

    frame() {
        const out = Buffer.allocUnsafe(this.n);
        this.b.copy(out, 0, 0, this.n);
        out.writeUInt32LE(M.FRAME, 0);
        out.writeUInt32LE(this.n - 8, 4);
        return out;
    }
}

/* One atlas file: the header's boxes and the pixels, with the id the
 * renderer knows it by. The renderer shares atlases by id between apps and
 * keeps them until it restarts, so the id is the file's own (a hash of it):
 * the same file is the same atlas, a new build's is a new one. */
function readAtlas(data) {
    const split = data.indexOf(10);
    if (split < 0 || split > 16384) throw new Error('no header');
    const head = JSON.parse(data.toString('ascii', 0, split));
    const pixels = zlib.inflateSync(data.slice(split + 1));
    if (head.width !== 1024 || !(head.height > 0 && head.height <= 512) || pixels.length !== head.width * head.height ||
        !(head.scale > 0) || !head.boxes) throw new Error('not a page atlas');
    let hash = 0x811c9dc5;
    for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data[i], 0x01000193);
    const id = (hash | 1) >>> 0;
    return { id: id === 1 ? 3 : id, width: head.width, height: head.height, scale: head.scale, boxes: head.boxes, pixels };
}

/* The shapes' and one language's atlas as the page uses them: boxes by key,
 * each [which atlas, x, y, w, h]. */
function joinAtlases(shapes, wordsAtlas) {
    const boxes = {};
    [shapes, wordsAtlas].forEach((a, i) => Object.keys(a.boxes).forEach((k) => { boxes[k] = [i].concat(a.boxes[k]); }));
    return { ids: [shapes.id, wordsAtlas.id], scale: wordsAtlas.scale, boxes, parts: [shapes, wordsAtlas] };
}

function loadAtlases(code, done) {
    const dir = path.join(packageDir(), 'config', 'page');
    const read = (name, next) => fs.readFile(path.join(dir, name + '.bin'), (err, data) => {
        if (err) return next(err);
        try {
            next(null, readAtlas(data));
        } catch (e) {
            next(new Error(name + '.bin: ' + e.message));
        }
    });
    // Both files are independent. Decode each once and finish when both
    // are available, even if the language read completes first.
    let shapes, text, settled = false;
    const got = (err, atlas, name) => {
        if (settled) return;
        if (err) {
            settled = true;
            return done(err);
        }
        if (name === 'shapes') shapes = atlas;
        else { text = atlas; code = name; }
        if (shapes && text) {
            settled = true;
            done(null, joinAtlases(shapes, text), code);
        }
    };
    read('shapes', (err, atlas) => got(err, atlas, 'shapes'));
    read(code, (err, atlas) => {
        if (!err || code === 'en') return got(err, atlas, code);
        read('en', (e, english) => got(e, english, 'en'));
    });
}

/* ---- the page ---- */

/* The preview: a dark glass the size of the cluster's panel (1096x366
 * here, at any place and scale) with the map where the app puts it - its
 * place, size, zoom, shape, soft edges and turn card. It draws no dials and
 * no figures of the car's: what shows is the map's own part of the panel.
 * The map's streets are rectangles, so they stay sharp at any zoom and take
 * no atlas. s: { mode: 'map' | 'full' | 'video' | 'off' | 'hidden', zoom,
 * size, dx, dy, window, shape, feather, card, cardScale, align, windowWidth,
 * hosted }. */
function preview(p, s, ox, oy, k) {
    const d = p.d;
    const R = (x, y, w, h, r, c) => d.rect(ox + x * k, oy + y * k, w * k, h * k, r * k, c);
    const S = (key, x, y, w, h, c) => p.sprite(key, ox + x * k, oy + y * k, w * k, h * k, c);
    /* a sprite h high at its own proportions, its left at x and its middle at cy */
    const G = (key, x, cy, h, c) => {
        const w = h * p.aspect(key);
        S(key, x, cy - h / 2, w, h, c);
        return w;
    };
    // the glass: a hairline round a deep field, and a mark at each corner
    R(0, 0, 1096, 366, 24, LINE);
    R(1.5, 1.5, 1093, 363, 22.5, BLACK);
    for (const [cx, cy] of [[26, 26], [1070, 26], [26, 340], [1070, 340]]) {
        const sx = cx < 548 ? 1 : -1, sy = cy < 183 ? 1 : -1;
        R(sx > 0 ? cx : cx - 22, sy > 0 ? cy : cy - 3, 22, 3, 1.5, EDGE);
        R(sx > 0 ? cx : cx - 3, sy > 0 ? cy : cy - 22, 3, 22, 1.5, EDGE);
    }
    // a light at each side, in BMW M's blue and red: where the car's own
    // instruments are, with nothing of them drawn
    S('s:glow', 10, 48, 250, 270, 0x0f2a40ff);
    S('s:glow', 836, 48, 250, 270, 0x3d1017ff);
    R(70, 118, 4, 130, 2, 0x62b4eaff);
    R(1022, 118, 4, 130, 2, 0xd2343cff);
    // where the map goes: its window in the middle, or (full) the whole upper panel
    const full = s.mode === 'full';
    let x, y, w, h;
    if (full) {
        const box = s.window || { x: 0, y: 0, w: 1920, h: 646 };
        x = 1096 * box.x / 1920; y = 366 * box.y / 720; w = 1096 * box.w / 1920; h = 366 * box.h / 720;
    } else {
        const size = (s.size || 100) / 100;
        w = 672 * size; h = 292 * size;
        x = 212 + (672 - w) * (2 + (s.dx || 0)) / 4;
        y = 37 + (292 - h) * (2 + (s.dy || 0)) / 4;
    }
    const under = BLACK;
    if (s.mode === 'off' || s.mode === 'hidden' || s.mode === 'video') {
        const cx = ox + 548 * k, cy = oy + 183 * k;
        if (s.mode === 'hidden') {
            p.text('small', 'Hidden by style', cx, cy, MUTED, 'c', 620 * k);
            return;
        }
        const video = s.mode === 'video', word = video ? 'Video' : 'Off';
        if (video) S('s:glow', 548 - 240, 183 - 150, 480, 300, 0x3a0d16ff);
        d.rect(cx - 34, cy - 50, 68, 68, 34, video ? ACCENT : RAISED);
        if (video) p.sprite('s:play', cx - 13, cy - 30, 30, 30, WHITE);
        else p.icon('i:off', cx, cy - 16, 36, MUTED);
        p.text('label', word, cx, cy + 44, video ? WHITE : MUTED, 'c', 620 * k);
        return;
    }
    // a soft light under the map, then the sample map: the middle of the
    // phone's view, closer as the zoom goes up
    if (!full) S('s:glow', x - w * 0.18, y - h * 0.28, w * 1.36, h * 1.56, 0x1b2d45ff);
    const mag = (s.zoom || 100) / 100;
    R(x, y, w, h, 3, 0x141d28ff);
    const part = (u0, v0, u1, v1, r, c) => {
        const ax = Math.max(0, 0.5 + (u0 - 0.5) * mag), bx = Math.min(1, 0.5 + (u1 - 0.5) * mag);
        const ay = Math.max(0, 0.5 + (v0 - 0.5) * mag), by = Math.min(1, 0.5 + (v1 - 0.5) * mag);
        if (bx > ax && by > ay) R(x + ax * w, y + ay * h, (bx - ax) * w, (by - ay) * h, r, c);
    };
    part(-0.2, -0.2, 0.3, 0.2, 10, 0x143a58ff);                        // water
    part(0.66, 0.6, 0.97, 0.9, 8, 0x17382fff);                         // park
    [0.24, 0.52, 0.8].forEach((v) => part(-1, v - 0.018, 2, v + 0.018, 0, 0x33414fff));
    [0.12, 0.36, 0.62, 0.88].forEach((u) => part(u - 0.009, -1, u + 0.009, 2, 0, 0x33414fff));
    part(0.36 - 0.016, 0.52 - 0.032, 0.36 + 0.016, 2, 3, ROUTE);        // the route: up, right, up
    part(0.36 - 0.016, 0.52 - 0.032, 0.62 + 0.016, 0.52 + 0.032, 3, ROUTE);
    part(0.62 - 0.016, -1, 0.62 + 0.016, 0.52 + 0.032, 3, ROUTE);
    const ax = x + w * (0.5 + (0.36 - 0.5) * mag), ay = y + h * Math.min(0.9, 0.5 + (0.74 - 0.5) * mag);
    const dot = 34 * Math.max(0.6, Math.min(w / 672, 1.3));
    if (ax > x + dot / 2 && ax < x + w - dot / 2) {
        R(ax - dot / 2 - 2, ay - dot / 2 - 2, dot + 4, dot + 4, dot / 2 + 2, WHITE);
        R(ax - dot / 2, ay - dot / 2, dot, dot, dot / 2, ACCENT);
        S('s:arrow', ax - dot * 0.3, ay - dot * 0.32, dot * 0.6, dot * 0.6, WHITE);
    }
    // its shape and soft edges: the field's colour over the corners and edges
    const shape = s.shape || 0;
    const source = s.windowWidth || (s.hosted ? 1632 : 1088) * (s.size || 100) / 100;
    const fade = Math.min(h / 4, (s.feather || 0) * w / source);
    const radius = [2 * fade, 0, h / 6, h / 2][shape];
    const corner = Math.max(radius, fade);
    if (corner > 0) {
        if (radius > 0) {
            // fade <= h/4. For rounded corners the ratio is at most
            // 1.5 (ties go to 1), for the other curves at most 0.5.
            const levels = [0, 0.25, 0.5, 1], ratio = fade / radius;
            const level = levels.reduce((best, v, i) => (Math.abs(v - ratio) < Math.abs(levels[best] - ratio) ? i : best), 0);
            const tile = 's:corner' + level;
            S(tile + 'tl', x, y, corner, corner, under);
            S(tile + 'tr', x + w - corner, y, corner, corner, under);
            S(tile + 'bl', x, y + h - corner, corner, corner, under);
            S(tile + 'br', x + w - corner, y + h - corner, corner, corner, under);
        }
        const inset = radius > 0 ? corner : 0;
        if (fade > 0 && h > 2 * inset) {
            S('s:fadeL', x, y + inset, fade, h - 2 * inset, under);
            S('s:fadeR', x + w - fade, y + inset, fade, h - 2 * inset, under);
        }
        if (fade > 0 && w > 2 * inset) {
            S('s:fadeT', x + inset, y, w - 2 * inset, fade, under);
            S('s:fadeB', x + inset, y + h - fade, w - 2 * inset, fade, under);
        }
    }
    if (s.card === 'top' || s.card === 'bottom') {
        const f = Math.min((w - 28) / 232, (s.cardScale || 100) / 100);
        const cw = 232 * f, ch = (s.card === 'top' ? 46 : 38) * f;
        const cx = x + 10 + (w - cw - 20) * (s.align == null ? 1 : s.align) / 2;
        const cy = s.card === 'top' ? y + 9 : y + h - ch - 9;
        R(cx, cy, cw, ch, 10 * f, LINE);
        R(cx + 1.5, cy + 1.5, cw - 3, ch - 3, 8.5 * f, PANEL);
        const mid = cy + ch / 2;
        G('s:turn', cx + 12 * f, mid, 26 * f, ACCENT);
        G('s:200 m', cx + 50 * f, mid, 17 * f, WHITE);
        R(cx + 138 * f, cy + 8 * f, 1.5, ch - 16 * f, 0, EDGE);
        G('s:14:08', cx + 152 * f, mid, 17 * f, OK);
    }
}

/**
 * Draws the page for model and ui, and lists what can be touched.
 *   model (the app's state; see _pageModel in robertn_waze_cluster.js)
 *   ui    { tab, focus, showFocus, pressed }
 * Returns { frame, targets: [{ id, x, y, w, h, action, value }] }.
 */
function compose(model, ui, atlas) {
    const d = new Draw();
    const targets = [];
    const p = {
        d,
        sprite(key, x, y, w, h, color) {
            const b = atlas.boxes[key];
            if (b) d.quad(atlas.ids[b[0]], color, x, y, w, h, b[1], b[2], b[1] + b[3], b[2] + b[4]);
        },
        size(style, key, max) {
            const b = atlas.boxes[style + ':' + key];
            if (!b) return [0, 0];
            let w = b[3] / atlas.scale, h = b[4] / atlas.scale;
            if (max > 0 && w > max) { h *= max / w; w = max; }
            return [w, h];
        },
        /* a word, its middle at y; align 'l' (from x), 'c' or 'r'; never wider than max */
        text(style, key, x, y, color, align, max) {
            const b = atlas.boxes[style + ':' + key];
            if (!b) return 0;
            const [w, h] = p.size(style, key, max);
            const left = align === 'r' ? x - w : align === 'c' ? x - w / 2 : x;
            d.quad(atlas.ids[b[0]], color, left, y - h / 2, w, h, b[1], b[2], b[1] + b[3], b[2] + b[4]);
            return w;
        },
        /* figures and %, centred on x */
        number(value, x, y, color) {
            const glyphs = String(value).split('').map((c) => atlas.boxes['value:' + c]).filter(Boolean);
            const total = glyphs.reduce((sum, b) => sum + b[3] / atlas.scale + 1, -1);
            let at = x - total / 2;
            glyphs.forEach((b) => {
                const w = b[3] / atlas.scale, h = b[4] / atlas.scale;
                d.quad(atlas.ids[b[0]], color, at, y - h / 2, w, h, b[1], b[2], b[1] + b[3], b[2] + b[4]);
                at += w + 1;
            });
        },
        /* a sprite's width for a height of one */
        aspect(key) {
            const b = atlas.boxes[key];
            return b && b[4] > 0 ? b[3] / b[4] : 1;
        },
        icon(key, cx, cy, size, color) {
            p.sprite(key, cx - size / 2, cy - size / 2, size, size, color);
        }
    };
    const caption = (key, x, y, color, max) => {
        const ratio = p.aspect('s:' + key), h = Math.min(20, max / ratio);
        p.sprite('s:' + key, x, y - h / 2, h * ratio, h, color);
    };
    const focused = (id) => ui.showFocus && ui.focus === id;
    /* something to touch: listed when enabled, ringed when the controller is on it */
    const target = (id, x, y, w, h, r, under, enabled, action, value) => {
        if (!enabled) return false;
        targets.push({ id, x, y, w, h, action, value });
        if (focused(id)) {
            d.rect(x - 5, y - 5, w + 10, h + 10, r + 5, WHITE);
            d.rect(x - 2, y - 2, w + 4, h + 4, r + 2, under);
        }
        return ui.pressed === id;
    };
    const pill = (id, x, y, w, h, o) => {
        const down = target(id, x, y, w, h, h / 2, o.under, o.enabled !== false, o.action, o.value);
        /* (chosen: the one red, whole - as the tab in use on MGU Styles' page) */
        const fill = o.selected ? ACCENT : down ? PRESSED : o.enabled === false ? o.under : RAISED;
        d.rect(x, y, w, h, h / 2, fill);
        const color = o.enabled === false && !o.selected ? DIM : o.selected || down || o.action === 'back' ? WHITE : MUTED;
        if (o.resolution) {
            const cx = x + w / 2, cy = y + h / 2;
            p.number(o.resolution[0], cx - 32, cy, color);
            p.number(o.resolution[1], cx + 42, cy, color);
            // The two size choices reuse a single atlas glyph.
            p.sprite('s:times', cx + 1, cy - 6, 12, 12, color);
            if (o.received) d.rect(x + 14, cy - 5, 10, 10, 5, OK);
        } else if (o.icon) {
            const tw = p.size('label', o.label, w - 76)[0];
            const left = x + (w - tw - 34) / 2;
            p.icon(o.icon, left + 12, y + h / 2, 24, color);
            p.text('label', o.label, left + 34, y + h / 2, color, 'l', w - 76);
        } else {
            p.text('label', o.label, x + w / 2, y + h / 2, color, 'c', w - 28);
        }
    };
    const toggle = (x, y, on, enabled) => {
        d.rect(x, y, 84, 44, 22, !enabled ? RAISED : on ? ACCENT : EDGE);
        d.rect(on ? x + 44 : x + 4, y + 4, 36, 36, 18, enabled ? WHITE : DIM);
    };
    /* [-] value [+] at the right of a row; value(cx, cy, color) draws what is between */
    const stepper = (id, y, label, can, value, note) => {
        p.text('label', label, 52, y, can.down || can.up ? WHITE : MUTED, 'l', 330);
        if (note) p.text('small', note, 52, y + 26, MUTED, 'l', 380);
        const right = 760;
        [[-1, right - 268, can.down], [1, right - 60, can.up]].forEach(([step, x, enabled]) => {
            const bid = id + (step < 0 ? ':down' : ':up');
            const down = target(bid, x, y - 26, 60, 52, 16, PANEL, enabled, id, step);
            d.rect(x, y - 26, 60, 52, 16, down ? PRESSED : enabled ? RAISED : 0x161f2aff);
            const c = enabled ? WHITE : DIM;
            d.rect(x + 20, y - 2, 20, 4, 2, c);
            if (step > 0) d.rect(x + 28, y - 10, 4, 20, 2, c);
        });
        value(right - 134, y, can.down || can.up ? WHITE : MUTED);
    };

    d.clear(INK);

    /* ---- the top bar ---- */
    let tabX = 1256;
    const tabRects = TABS.slice().reverse().map(([id, label]) => {
        const w = Math.min(214, p.size('label', label)[0] + 52);
        tabX -= w;
        const rect = { id, label, x: tabX, w };
        tabX -= 12;
        return rect;
    }).reverse();
    const titleWidth = tabRects[0].x - 32 - 28;
    p.text('title', 'MGU Maps', 32, model.alternate ? 29 : 44, WHITE, 'l', titleWidth);
    if (model.alternate) caption('legacy', 32, 63, GOLD, titleWidth);
    tabRects.forEach((r) => pill('tab:' + r.id, r.x, 16, r.w, 56,
        { label: r.label, selected: ui.tab === r.id, under: INK, action: 'tab', value: r.id }));
    const light = model.light === 'ok' ? OK : model.light === 'warn' ? GOLD : MUTED;
    const stateW = p.text(model.handoff ? 'label' : 'small', model.handoff ? 'Video' : model.state, 1576, 44, light, 'r', 262);
    d.rect(1576 - stateW - 24, 37, 14, 14, 7, light);

    /* ---- the choices, on the left ---- */
    const top = BODY_TOP, bottom = 584;
    if (model.handoff) {
        // Only the Beem-Net player knows when a video may be displayed.
        // This screen acknowledges release of the Maps control connection.
        d.rect(24, top, 760, bottom - top, 26, PANEL);
        p.icon('i:video', 81, 146, 44, ROUTE);
        caption('Beem-Net', 123, 146, WHITE, 256);
        for (let i = 0; i < 4; i++) {
            const cy = 221 + 74 * i;
            d.rect(58, cy - 22, 44, 44, 22, RAISED);
            p.number(i + 1, 80, cy, ROUTE);
            caption('media' + (i + 1), 126, cy, WHITE, 608);
        }
        d.rect(808, top, 768, 376, 26, PANEL);
        preview(p, Object.assign({}, model.sketch, {mode: 'video'}), 824, 150, 736 / 1096);
        pill('resume', 808, 484, 768, 100, {label: 'Phone map', under: INK, action: 'resume'});
        return { frame: d.frame(), targets };
    }
    if (ui.tab === 'options') {
        // Presets only touch size, anchor and zoom for the current view.
        d.rect(24, top, 760, bottom - top, 26, PANEL);
        p.text('label', 'All options', 52, 134, WHITE, 'l', 460);
        p.text('small', model.hosted ? 'Style window' : 'Cluster', 756, 134, MUTED, 'r', 220);
        const m = model.map, can = m.size.can;
        [70, 85, 100].forEach((v, i) => {
            const x = 48 + i * 241, id = 'preset:' + v;
            const chosen = m.size.v === v && (m.zoom.v === 100 || m.zoom.v == null) && m.position.i === 0;
            const down = target(id, x, 179, 229, 159, 20, PANEL, can, 'preset', v);
            d.rect(x, 179, 229, 159, 20, chosen ? CHOSEN : down ? PRESSED : RAISED);
            d.rect(x + 29, 203, 171, 69, 10, BLACK);
            d.rect(x + 114.5 - 74 * v / 100, 237.5 - 28 * v / 100, 148 * v / 100, 56 * v / 100, 6,
                !can ? DIM : chosen ? ACCENT : 0x265276ff);
            p.icon('i:map', x + 114.5, 237, 28, can ? WHITE : MUTED);
            p.number(v + '%', x + 114.5, 303, can ? WHITE : DIM);
        });
        [['map', 'Map display'], ['card', 'Turn card'], ['general', 'General']].forEach(([key, label], i) =>
            pill('go:' + key, 48 + i * 241, 366, 229, 70, {label, under: PANEL, action: 'tab', value: key}));
        d.rect(48, 460, 712, 1, 0, LINE);
        pill('optionsLogs', 48, 485, 218, 70, {label: 'Logs', under: PANEL, action: 'logs'});
        const down = target('classic', 280, 485, 480, 70, 35, PANEL, true, 'back');
        d.rect(280, 485, 480, 70, 35, down ? PRESSED : RAISED);
        caption('classic', 312, 520, WHITE, 86);
        p.text('label', 'All options', 573, 520, MUTED, 'c', 311);
    } else if (ui.tab === 'map') {
        d.rect(24, top, 760, bottom - top, 26, PANEL);
        const m = model.map;
        stepper('zoom', top + 44, 'Map zoom', { down: m.zoom.can && m.zoom.v > 100, up: m.zoom.can && m.zoom.v < 160 },
            (cx, cy, c) => (m.zoom.v == null ? d.rect(cx - 16, cy - 2, 32, 4, 2, DIM) : p.number(m.zoom.v + '%', cx, cy, c)));
        stepper('size', top + 116, 'Size', { down: m.size.can && m.size.v > 50, up: m.size.can && m.size.v < 100 },
            (cx, cy, c) => (m.size.v == null ? d.rect(cx - 16, cy - 2, 32, 4, 2, DIM) : p.number(m.size.v + '%', cx, cy, c)),
            m.note);
        stepper('feather', top + 188, 'Soft edges', { down: m.feather.can && m.feather.i > 0, up: m.feather.can && m.feather.i < 4 },
            (cx, cy, c) => (m.feather.i == null ? d.rect(cx - 16, cy - 2, 32, 4, 2, DIM)
                : m.feather.i === 0 ? p.text('label', 'Standard', cx, cy, c, 'c', 132) : p.number(m.feather.v, cx, cy, c)));
        d.rect(48, top + 232, 712, 1, 0, LINE);
        p.text('label', 'Map shape', 52, top + 262, m.shape.can ? WHITE : MUTED, 'l', 600);
        SHAPES.forEach((label, i) => pill('shape:' + i, 48 + i * 181, top + 288, 169, 52,
            { label, selected: m.shape.i === i, enabled: m.shape.can, under: PANEL, action: 'shape', value: i }));
        d.rect(48, top + 358, 712, 1, 0, LINE);
        p.text('label', 'Position', 52, top + 400, m.position.can ? WHITE : MUTED, 'l', m.fine ? 176 : 420);
        if (m.fine) {
            // Repeated taps advance one step. The nine original anchors
            // remain absolute shortcuts, including centre.
            const at = m.fine;
            const dirs = [['left', at.x > 0], ['up', at.y > 0], ['down', at.y < 20], ['right', at.x < 20]];
            dirs.forEach(([dir, can], i) => {
                const x = 238 + 76 * i, y = top + 393;
                const down = target('move:' + dir, x, y, 66, 68, 18, PANEL, can, 'moveMap', dir);
                d.rect(x, y, 66, 68, 18, down ? PRESSED : RAISED);
                p.icon('i:' + dir, x + 33, y + 34, 26, can ? WHITE : DIM);
            });
        }
        if (m.positionNote) p.text('small', m.positionNote, 52, top + 432, MUTED, 'l', 440);
        // row by row, so the knob walks the grid as it reads
        POSITIONS.map((at, i) => [at, i]).sort((u, v) => u[0][1] - v[0][1] || u[0][0] - v[0][0]).forEach(([[dx, dy], i]) => {
            const x = 628 + dx * 72, y = top + 411 + dy * 40, id = 'position:' + i;
            const down = target(id, x, y, 64, 32, 10, PANEL, m.position.can, 'position', i);
            d.rect(x, y, 64, 32, 10, m.position.i === i ? ACCENT : down ? PRESSED : m.position.can ? RAISED : 0x161f2aff);
        });
    } else if (ui.tab === 'card') {
        d.rect(24, top, 760, bottom - top, 26, PANEL);
        const c = model.card;
        p.text('label', 'Turn card', 52, top + 36, c.can ? WHITE : MUTED, 'l', 600);
        CARD_MODES.forEach(([mode, label], i) => pill('card:' + mode, 48 + i * 241, top + 62, 229, 52,
            { label, selected: c.mode === mode, enabled: c.can, under: PANEL, action: 'card', value: mode }));
        d.rect(48, top + 134, 712, 1, 0, LINE);
        stepper('cardSize', top + 178, 'Size', { down: c.adjust && c.size.i > 0, up: c.adjust && c.size.i < 3 },
            (cx, cy, col) => (c.size.v == null ? d.rect(cx - 16, cy - 2, 32, 4, 2, DIM) : p.number(c.size.v + '%', cx, cy, col)));
        d.rect(48, top + 222, 712, 1, 0, LINE);
        p.text('label', 'Position', 52, top + 252, c.adjust ? WHITE : MUTED, 'l', 600);
        ALIGNS.forEach((label, i) => pill('cardAlign:' + i, 48 + i * 241, top + 278, 229, 52,
            { label, selected: c.align === i, enabled: c.adjust, under: PANEL, action: 'cardAlign', value: i }));
        d.rect(48, top + 350, 712, 1, 0, LINE);
        if (model.guide) {
            const g = model.guide;
            const down = target('guide', 36, top + 360, 736, 68, 18, PANEL, g.can, 'guide');
            if (down) d.rect(36, top + 360, 736, 68, 18, PRESSED);
            p.text('label', "Hide BMW's turn box", 52, top + 394, g.can ? WHITE : MUTED, 'l', 580);
            toggle(676, top + 372, g.on, g.can);
        }
        if (c.note) p.text('small', c.note, 52, top + 462, MUTED, 'l', 700);
    } else if (ui.tab === 'general') {
        d.rect(24, top, 760, bottom - top, 26, PANEL);
        const g = model.general;
        /* a patch: its name, Patch and Remove patch beside it, its state under them */
        PATCHES.forEach(([key, name], i) => {
            const y = top + 16 + i * (g.phoneSize ? 194 : 118), row = g[key];
            p.text('label', name, 52, y + 30, WHITE, 'l', 250);
            pill('patch:' + key, 320, y + 4, 212, 52,
                { label: 'Patch', enabled: row.patch, under: PANEL, action: 'patch', value: key });
            pill('unpatch:' + key, 544, y + 4, 216, 52,
                { label: 'Remove patch', enabled: row.remove, under: PANEL, action: 'unpatch', value: key });
            if (row.state) {
                const c = row.light === 'ok' ? OK : row.light === 'warn' ? GOLD : MUTED;
                d.rect(52, y + 76, 12, 12, 6, c);
                p.text('small', row.state, 76, y + 82, row.light === 'idle' ? MUTED : c, 'l', 680);
            }
            if (!i && g.phoneSize) {
                const size = g.phoneSize;
                p.text('label', 'Size', 52, y + 144, WHITE, 'l', 250);
                [[1088, 480], [1632, 720]].forEach((resolution, index) => {
                    const large = index === 1;
                    pill('phoneSize:' + index, 320 + 224 * index, y + 118, 212, 52,
                        { resolution, under: PANEL, selected: size.large === large,
                            received: size.received === resolution[0], enabled: size.can && size.large !== large,
                            action: 'phoneSize', value: large });
                });
            }
            d.rect(48, y + (!i && g.phoneSize ? 184 : 108), 712, 1, 0, LINE);
        });
        const oy = top + (g.phoneSize ? 328 : 252);
        const down = target('own', 36, oy, 736, 68, 18, PANEL, g.own.can, 'own');
        if (down) d.rect(36, oy, 736, 68, 18, PRESSED);
        p.text('label', 'Own settings for this driver', 52, oy + (g.own.note ? 22 : 34), g.own.can ? WHITE : MUTED, 'l', 590);
        if (g.own.note) p.text('small', g.own.note, 52, oy + 50, GOLD, 'l', 590);
        toggle(676, oy + 12, g.own.on, g.own.can);
        d.rect(48, oy + 80, 712, 1, 0, LINE);
        /* the last row: the restart a change waits for (only then), the logs, and the settings list */
        const last = [g.restart && { id: 'restart', label: 'Restart head unit', enabled: g.restart.can, action: 'restart' },
            { id: 'logs', label: 'Logs', action: 'logs' },
            { id: 'list', label: 'All options', action: 'tab', value: 'options' }].filter(Boolean);
        const lw = (712 - 12 * (last.length - 1)) / last.length;
        last.forEach((b, i) => pill(b.id, 48 + i * (lw + 12), bottom - 76, lw, 56,
            { label: b.label, enabled: b.enabled, under: PANEL, action: b.action, value: b.value }));
    } else {
        const rows = [
            { id: 'map', icon: 'i:map', title: 'Phone map', sub: model.hosted ? 'Style window' : 'Standard', enabled: model.canChoose },
            model.full === 'style'
                ? { id: 'fit', icon: 'i:full', title: 'fit', sub: 'Set by cluster style',
                    enabled: model.canChoose && model.canFit, shown: true }
                : model.full && { id: 'full', icon: 'i:full', title: 'Full screen',
                    sub: model.full === 'failed' ? 'Unavailable' : 'Upper panel (covers gauges)',
                    enabled: model.canChoose },
            model.video && { id: 'video', icon: 'i:video', title: 'Video', sub: 'Paused for media', enabled: false, shown: true },
            { id: 'off', icon: 'i:off', title: 'Off', enabled: model.canChoose }
        ].filter(Boolean);
        const rowH = Math.min(150, (bottom - top - 16 * (rows.length - 1)) / rows.length);
        rows.forEach((row, i) => {
            const y = top + i * (rowH + 16), chosen = model.source === row.id, id = 'source:' + row.id;
            const pending = model.pendingSource === row.id;
            const reverse = chosen && model.pendingSource && !pending;
            if (pending) row.sub = 'Starting…';
            const down = target(id, 24, y, 760, rowH, 24, INK, row.enabled && !pending && (!chosen || reverse), 'source', row.id);
            // the chosen row stays a place the controller can rest on
            if (row.enabled && (pending || (chosen && !reverse))) target(id, 24, y, 760, rowH, 24, INK, true, null);
            if (chosen) d.rect(24, y, 760, rowH, 24, ACCENT);
            d.rect(chosen ? 26 : 24, chosen ? y + 2 : y, chosen ? 756 : 760, chosen ? rowH - 4 : rowH, chosen ? 22 : 24,
                chosen ? CHOSEN : down ? PRESSED : PANEL);
            const live = row.enabled || row.shown || chosen;
            const side = Math.min(76, rowH - 28), cy = y + rowH / 2;
            d.rect(48, cy - side / 2, side, side, 20, chosen ? ACCENT : RAISED);
            p.icon(row.icon, 48 + side / 2, cy, 44, chosen ? WHITE : live ? MUTED : DIM);
            const tx = 48 + side + 26;
            p.text(row.id === 'fit' ? 'guide' : 'label', row.title, tx, row.sub ? cy - 15 : cy, live ? WHITE : DIM, 'l', 500);
            if (row.sub) p.text('small', row.sub, tx, cy + 17, live ? MUTED : DIM, 'l', 520);
            if (chosen) {
                d.rect(716, cy - 20, 40, 40, 20, ACCENT);
                p.icon('i:check', 736, cy, 24, WHITE);
            } else if (row.id === 'fit' && model.fitted) {
                p.number('100%', 706, cy, OK);
            } else if (row.enabled) {
                d.rect(716, cy - 20, 40, 40, 20, EDGE);
                d.rect(719, cy - 17, 34, 34, 17, down ? PRESSED : PANEL);
            }
        });
    }

    /* ---- the cluster, on the right, and the tab's one more control under it ---- */
    const extra = ui.tab === 'map' ? { id: 'reset', label: 'Reset map view', enabled: model.map.reset }
        : ui.tab === 'card' ? { id: 'example', label: 'Show an example', enabled: model.card.example }
        : ui.tab === 'cluster' ? { id: 'cluster' } : { id: 'media' };
    const cardBottom = 464;
    d.rect(808, top, 768, cardBottom - top, 26, PANEL);
    if (ui.tab === 'general' && model.general.phoneSize) {
        // The requested size and the live feed can differ after a change.
        // Match the selection and receipt indicators on the left.
        const size = model.general.phoneSize;
        p.text('guide', 'quality', 840, 130, WHITE, 'l', 694);
        [1088, 1632].forEach((width, i) => {
            const y = 196 + i * 82, chosen = size.large === !!i;
            d.rect(836, y - 32, 712, 64, 16, chosen ? CHOSEN : RAISED);
            if (chosen) d.rect(836, y - 19, 5, 38, 2, ACCENT);
            p.number(width, 901, y, chosen ? WHITE : MUTED);
            p.text('guide', i ? 'large' : 'standard', 963, y, WHITE, 'l', 562);
        });
        d.rect(840, 339, 704, 1, 0, LINE);
        d.rect(844, 369, 12, 12, 6, OK);
        p.text('guide', 'live', 875, 375, WHITE, 'l', 663);
        p.text('guide', 'zoom', 844, 421, MUTED, 'l', 698);
    } else {
        p.text('small', model.hosted ? 'Style window' : 'Cluster', 836, top + 27, MUTED, 'l', 400);
        const k = 736 / 1096;
        preview(p, model.sketch, 824, top + 48 + Math.max(0, (cardBottom - top - 64 - 366 * k) / 2), k);
    }
    if (extra.id === 'cluster') {
        // The native list must be reachable even when the service is missing
        // or the General page cannot open. It owns the same settings.
        const h = model.hud;
        if (h) {
            const down = target('hud', 808, 484, 472, 100, 26, INK, h.can, 'hud');
            d.rect(808, 484, 472, 100, 26, down ? PRESSED : PANEL);
            p.icon('i:hud', 844, 534, 32, h.can ? MUTED : DIM);
            p.text('label', 'HUD (experimental)', 876, h.note ? 518 : 534, h.can ? WHITE : MUTED, 'l', 280);
            if (h.note) p.text('small', h.note, 876, 553, MUTED, 'l', 280);
            toggle(1172, 512, h.on, h.can);
        }
        pill('options', h ? 1296 : 808, 484, h ? 280 : 768, 100,
            { label: 'All options', under: INK, action: 'tab', value: 'options' });
    } else if (extra.id === 'media') {
        const can = model.canHandoff && !model.video;
        const pressed = target('beem', 808, 484, 768, 100, 26, INK, can, 'handoff');
        d.rect(808, 484, 768, 100, 26, pressed ? PRESSED : can ? RAISED : PANEL);
        p.icon('i:video', 856, 534, 42, can ? ROUTE : MUTED);
        caption('Beem-Net', 900, 534, WHITE, 174);
        p.text('label', 'Video', 1090, 534, can ? WHITE : MUTED, 'l', 188);
        if (can) {
            p.text('label', 'Cluster', 1486, 534, WHITE, 'r', 183);
            p.icon('i:right', 1526, 534, 26, WHITE);
        } else p.text('small', model.video ? 'Paused for media' : 'Unavailable', 1548, 534,
            model.video ? GOLD : MUTED, 'r', 260);
    } else {
        pill(extra.id, 808, 484, 768, 100, { label: extra.label, enabled: extra.enabled, under: INK, action: extra.id });
    }
    return { frame: d.frame(), targets };
}

class MguPage extends EventEmitter {
    constructor(log, paths) {
        super();
        this.log = log;
        this.paths = paths || SOCKETS;
        this.visit = 0;
        this.pending = null;
        this.controller = false;
        this.status = null;
        this.ready = false;
        this.socket = null;
        this.connecting = null;
        this.visible = false;
        this.wanted = false;
        this.model = null;
        this.atlas = null;
        this.targets = [];
        this.ui = { tab: 'cluster', focus: null, showFocus: false, pressed: null };
        this.last = null;
        this.ccu = null;
        this.front = true;
        this.tapped = { id: null, at: 0 };
    }

    /* Whether a renderer's socket is there at all (what the tile opens is chosen by it at start). */
    present() {
        return this.paths.some((f) => fs.existsSync(f));
    }

    // Keep the last decoded language across visits, not the socket or its
    // grab. The first disk reads run in parallel with HELLO.
    _words(code) {
        if (this.atlas && this.code === code) return Promise.resolve({ atlas: this.atlas, code });
        return new Promise((resolve) => {
            loadAtlases(code, (err, atlas, got) => resolve(err ? null : { atlas, code: got }));
        });
    }

    report() {
        return this.status ? { status: this.status, ms: this.probeMs, retries: this.retries } : null;
    }

    get why() {
        return REASONS[this.status] || null;
    }

    probe(appId) {
        if (this.ready) return Promise.resolve(true);
        if (this.connecting) return this.connecting;
        this.status = null;
        this.retries = this.probeMs = 0;
        this.appId = appId;
        const visit = ++this.visit;
        const start = Date.now();
        const files = this.paths.filter((f) => fs.existsSync(f));
        this.wantCode = language();
        const labels = files.length && this._words(this.wantCode);
        const open = async () => {
            let reason = 'no-socket';
            for (const file of files) {
                const result = await this._connect(file, labels, false);
                if (this.visit !== visit) return false;
                if (result === 'ready' || result === 'touch') {
                    reason = result;
                    break;
                }
                reason = result;
                // An obsolete socket can remain beside a live one.
                if (reason !== 'connect' && reason !== 'closed') break;
            }
            this.probeMs = Math.max(0, Math.min(60000, Date.now() - start));
            this.status = reason;
            if (this.ready) this.emit('ready', true);
            return this.ready;
        };
        this.connecting = open().then((ok) => {
            if (visit !== this.visit) return false;
            this.connecting = null;
            return ok;
        });
        return this.connecting;
    }

    // An optional controller check uses HELLO only. Keep the working
    // touch session until a replacement has passed every gate.
    _connect(file, labels, retry) {
        return new Promise((resolve) => {
            const socket = net.createConnection(file);
            this.pending = socket;
            let caps = null, screen = false, input = Buffer.alloc(0), loading = false, done = false;
            let foreground = null;
            const finish = (status) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                if (this.pending === socket) this.pending = null;
                if (this.socket !== socket) socket.destroy();
                resolve(status);
            };
            const timer = setTimeout(() => finish(loading ? 'assets' : screen ? 'no-caps' :
                caps !== null ? 'no-ready' : 'timeout'), PROBE_MS);
            socket.on('error', () => finish('connect'));
            socket.once('close', () => {
                finish('closed');
                if (this.socket === socket) {
                    this.status = 'closed';
                    this._lost();
                }
            });
            socket.once('connect', () => socket.write(packet(M.HELLO, Buffer.from(this.appId + '\0proto=mgu-render/1\0'))));
            socket.on('data', (chunk) => {
                if (socket !== this.pending && socket !== this.socket) return;
                input = input.length ? Buffer.concat([input, chunk]) : chunk;
                while (input.length >= 8) {
                    const type = input.readUInt32LE(0), length = input.readUInt32LE(4);
                    if (length > 8192) {
                        if (done) socket.destroy();
                        else finish('bad-reply');
                        return;
                    }
                    if (input.length < length + 8) return;
                    const body = input.slice(8, length + 8);
                    input = input.slice(8 + length);
                    if (done) {
                        if (socket === this.socket) this._message(type, body);
                        continue;
                    }
                    if (type === M.ERROR) return finish('refused');
                    if (type === M.CAPABILITIES) {
                        if (length < 12 || body.readUInt32LE(0) !== 1 || !(body.readUInt32LE(4) & 1))
                            return finish('unsupported');
                        caps = body.readUInt32LE(8);
                        if (!(caps & CAP_FRONT)) return finish('foreground');
                        if (retry && !(caps & CAP_CONTROLLER)) return finish('touch');
                    } else if (type === M.READY) {
                        if (length < 16) return finish('bad-reply');
                        if (body.readUInt32LE(4) !== SCREEN.w || body.readUInt32LE(8) !== SCREEN.h)
                            return finish('screen');
                        if (!body.readUInt32LE(12)) return finish('touch-routing');
                        screen = true;
                    } else if (type === M.STATE && length >= 12) {
                        foreground = !!body.readUInt32LE(8);
                    }
                    if (!screen || caps === null || loading) continue;
                    loading = true;
                    labels.then((wordsReady) => {
                        if (done || this.pending !== socket || socket.destroyed) return;
                        if (!wordsReady) return finish('assets');
                        if (retry && (!this._canRetry() || foreground === false)) return finish('touch');
                        const prior = this.socket;
                        this.socket = socket;
                        this.file = file;
                        this.controller = !!(caps & CAP_CONTROLLER);
                        this.front = foreground !== false;
                        const place = words(0, 0, SCREEN.w, SCREEN.h, 0, 0, 0);
                        place.writeFloatLE(SCALE, 16);
                        socket.write(Buffer.concat([packet(M.MODE, words(1)), packet(M.PLACE, place)]));
                        this.sent = new Set();
                        this.loading = false;
                        this._useAtlas(wordsReady.atlas, wordsReady.code);
                        this.ready = true;
                        this.status = this.controller ? 'ready' : 'touch';
                        finish(this.status);
                        if (retry) {
                            // Re-send only to the new connection. No navigation,
                            // HMI state change or map placement request.
                            this.visible = false;
                            this.last = null;
                            this.ccu = null;
                            this.ui.pressed = null;
                            this._paint();
                            prior.destroy();
                        }
                        if (language() !== this.wantCode) this.relabel();
                    });
                }
            });
        });
    }

    _canRetry() {
        return this.ready && this.wanted && this.visible && this.front && !this.controller;
    }

    _retryController() {
        if (!this._canRetry() || this.retryTimer || this.pending || this.retries >= RETRY_MS.length) return;
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            if (!this._canRetry()) return;
            this.retries++;
            const visit = this.visit;
            this.wantCode = language();
            this._connect(this.file, this._words(this.wantCode), true).then(() => {
                if (visit === this.visit) this._retryController();
            });
        }, RETRY_MS[this.retries]);
        this.retryTimer.unref();
    }

    _stopRetry() {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
        if (this.pending && this.ready) this.pending.destroy();
    }

    _useAtlas(atlas, code) {
        this.atlas = atlas;
        this.code = code;
        atlas.parts.forEach((a) => {
            if (this.sent.has(a.id)) return;
            this.sent.add(a.id);
            // the pixels go as they are: only the header is packed
            this.socket.write(words(M.ATLAS, a.pixels.length + 12, a.id, a.width, a.height));
            this.socket.write(a.pixels);
        });
    }

    /* The head unit's language changed: the words in the new one. */
    relabel() {
        if (!this.ready || this.loading || language() === this.wantCode) return;
        const socket = this.socket, code = this.wantCode = language();
        this.loading = true;
        loadAtlases(code, (err, atlas, got) => {
            if (socket !== this.socket || !this.ready) return;
            this.loading = false;
            if (err) { this.log.warn('Maps page words: ' + err.message); return; }
            this._useAtlas(atlas, got);
            this._paint();
            if (language() !== code) this.relabel();
        });
    }

    show(model) {
        this.wanted = true;
        this.model = model;
        this._paint();
    }

    update(model) {
        this.model = model;
        if (this.wanted) this._paint();
    }

    /* Which of the targets the controller starts on: where it was, else the chosen source, else the first. */
    _settle() {
        const ids = this.targets.map((x) => x.id);
        if (ids.indexOf(this.ui.focus) >= 0) return false;
        const wish = this.ui.tab === 'cluster' && this.model ? 'source:' + this.model.source : 'tab:' + this.ui.tab;
        const next = ids.indexOf(wish) >= 0 ? wish : ids.indexOf('tab:' + this.ui.tab) >= 0 ? 'tab:' + this.ui.tab : ids[0] || null;
        if (next === this.ui.focus) return false;
        this.ui.focus = next;
        return this.ui.showFocus;
    }

    _paint() {
        if (this.acting || !this.ready || !this.wanted || !this.model) return;
        let made = compose(this.model, this.ui, this.atlas);
        this.targets = made.targets;
        if (this._settle()) {
            made = compose(this.model, this.ui, this.atlas);
            this.targets = made.targets;
        }
        if (!this.last || !made.frame.equals(this.last)) {
            this.socket.write(made.frame);
            this.last = made.frame;
        }
        if (!this.visible) this._appear();
    }

    _appear() {
        this.visible = true;
        const claim = Buffer.alloc(20);
        claim.writeUInt32LE(1, 0);
        claim.writeFloatLE(WIDTH, 12);
        claim.writeFloatLE(HEIGHT, 16);
        const show = packet(M.SHOW, words(1));
        this.socket.write(Buffer.concat([packet(M.CLAIM, claim), show]));
        clearInterval(this.showTimer);
        // SHOW also raises a layer. A quiet touch-only page keeps its
        // connection alive without taking focus back from another app.
        const idle = packet(M.GRAB, words(0));
        this.showTimer = setInterval(() => {
            if (this.socket && !this.grabbing && !this.socket.destroyed) this.socket.write(idle);
        }, KEEPALIVE_MS);
        this.showTimer.unref();
        this._grab(this.front && this.controller);
        this._retryController();
    }

    /* The controller to the page alone, renewed while it shows (the renderer drops a grab that goes quiet). */
    _grab(on) {
        clearInterval(this.grabTimer);
        this.grabTimer = null;
        if (!this.socket || this.socket.destroyed) return;
        const hold = packet(M.GRAB, words(on ? 1 : 0));
        if (on || this.grabbing) this.socket.write(hold);
        this.grabbing = on;
        if (on) {
            this.grabTimer = setInterval(() => this.socket && this.socket.write(hold), GRAB_MS);
            this.grabTimer.unref();
        }
    }

    hide() {
        this.wanted = false;
        clearInterval(this.showTimer);
        this._stopRetry();
        clearTimeout(this.reopenTimer);
        if (this.visible && this.ready && this.socket && !this.socket.destroyed) {
            this._grab(false);
            this.socket.write(packet(M.SHOW, words(0)));
        }
        clearInterval(this.grabTimer);
        this.grabbing = false;
        this.visible = false;
        this.last = null;
        this.ccu = null;
        this.ui.pressed = null;
        this.ui.showFocus = false;
        this.pageTouch = null;
    }

    _lost() {
        ++this.visit;
        if (this.pending) this.pending.destroy();
        this.pending = null;
        const was = this.ready;
        const socket = this.socket;
        this.hide();
        this.socket = null;
        this.ready = false;
        this.controller = false;
        this.connecting = null;
        this.loading = false;
        this.wantCode = null;
        this.front = true;
        if (socket) socket.destroy();
        if (was) this.emit('ready', false);
    }

    close() {
        this._lost();
    }

    /* ---- what the renderer says once the page runs ---- */
    _message(type, body) {
        if (type === M.TOUCH && body.length >= 12) {
            this._touch(body.readUInt32LE(0), body.readFloatLE(4), body.readFloatLE(8));
        } else if (type === M.CCU && body.length >= 5 && this.grabbing && this.front) {
            this._controller(body.readUInt16BE(1), body[3], body[4]);
        } else if (type === M.STATE && body.length >= 12) {
            this._front(!!body.readUInt32LE(8));
        } else if (type === M.CLOSED) {
            // A burst of close notifications must not postpone the same
            // recovery indefinitely, or show the page after the user left.
            if (!this.visible || !this.wanted) return;
            // hidden by the renderer (a touch it gave to the HMI): shown again unless the page was left
            this._stopRetry();
            this._grab(false);
            this.visible = false;
            this.ccu = null;
            this.ui.pressed = null;
            this.last = null;
            clearInterval(this.showTimer);
            clearTimeout(this.reopenTimer);
            this.reopenTimer = setTimeout(() => this._paint(), REOPEN_MS);
        } else if (type === M.ERROR) {
            // A refused atlas or frame can leave the previous image on
            // screen while the app is already using another set of targets.
            this.log.warn('Maps page renderer: ' + body.toString('utf8').replace(/\0+$/, ''));
            this.status = 'refused';
            this._lost();
        }
    }

    _front(front) {
        if (this.front === front) return;
        const release = this.ui.pressed !== null;
        this.front = front;
        this.ccu = null;
        this.ui.pressed = null;
        if (!front) this._stopRetry();
        if (this.visible) this._grab(front && this.controller);
        if (front) this._retryController();
        if (release && this.visible) this._paint();
    }

    _at(x, y) {
        return this.targets.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) || null;
    }

    _touch(phase, x, y) {
        if (!this.visible || !this.front) return;
        const hit = this._at(x, y);
        const before = this.ui.pressed, shown = this.ui.showFocus;
        if (phase === 1) {
            // All options and a different action can occupy the same
            // coordinates. Don't pass a second tap on to the new page.
            const last = this.pageTouch;
            if (last && Date.now() - last.time < 450 && Math.abs(x - last.x) < 48 && Math.abs(y - last.y) < 36) {
                this.ui.pressed = null;
                return;
            }
            this.ui.pressed = hit ? hit.id : null;
            this.ui.showFocus = false;
        } else if (phase === 2) {
            if (!hit || hit.id !== this.ui.pressed) this.ui.pressed = null;
        } else if (phase === 3) {
            this.ui.pressed = null;
            if (hit && hit.id === before) {
                this.ui.focus = hit.id;
                if (hit.action === 'handoff' || (hit.action === 'tab' && hit.value === 'options'))
                    this.pageTouch = { x, y, time: Date.now() };
                this._act(hit);
                return;
            }
        }
        if (this.ui.pressed !== before || this.ui.showFocus !== shown) this._paint();
    }

    /* The knob, its press and its pushes (rotary counter, push button, deflection). */
    _controller(knob, push, tilt) {
        if (!this.visible) return;
        // A report can carry a valid rotary count without push/tilt data.
        // Missing fields neither cancel a held button nor start a new one.
        const last = this.ccu;
        const previous = last && last.knob;
        const count = knob === 0xffff ? previous : knob;
        const down = push === 1 || push === 2;
        const direction = TILT[tilt];
        this.ccu = { knob: count, down: down || (push !== 0 && !!(last && last.down)),
            dir: direction || (tilt === 0 ? null : last && last.dir) };
        let turn = previous != null && count != null ? ((count - previous + 32768) & 0xffff) - 32768 : 0;
        if (Math.abs(turn) > 64) turn = 0;
        const pressed = down && !(last && last.down);
        const pushed = direction && !(last && last.dir === direction) ? direction : null;
        if (!turn && !pressed && !pushed) return;
        if (!this.ui.showFocus) {
            // the first touch of the controller shows where it is
            this.ui.showFocus = true;
            this._settle();
            if (!pressed) { this._paint(); return; }
        }
        const at = this.targets.findIndex((r) => r.id === this.ui.focus);
        if (turn && this.targets.length) {
            const next = Math.max(0, Math.min(this.targets.length - 1, (at < 0 ? 0 : at) + turn));
            this.ui.focus = this.targets[next].id;
        }
        if (pushed) {
            const to = this._toward(at < 0 ? null : this.targets[at], pushed);
            if (to) this.ui.focus = to.id;
        }
        if (pressed) {
            const hit = this.targets.find((r) => r.id === this.ui.focus);
            if (hit) return this._act(hit);
        }
        this._paint();
    }

    /* The nearest target that way; what is off to the side counts double. A
     * push sideways stays in the top bar or below it: from a row, right is the
     * card beside it, not a tab above. */
    _toward(from, way) {
        if (!from) return this.targets[0] || null;
        const cx = from.x + from.w / 2, cy = from.y + from.h / 2;
        const inBar = (r) => r.y + r.h <= BODY_TOP;
        const sideways = way === 'E' || way === 'W';
        let best = null, score = Infinity;
        this.targets.forEach((r) => {
            if (r === from || (sideways && inBar(r) !== inBar(from))) return;
            // from the nearest point of the target, so a wide row is as near as it looks
            const px = Math.max(r.x, Math.min(cx, r.x + r.w)), py = Math.max(r.y, Math.min(cy, r.y + r.h));
            const dx = px - cx, dy = py - cy;
            const along = way === 'E' ? dx : way === 'W' ? -dx : way === 'S' ? dy : -dy;
            const aside = Math.abs(way === 'E' || way === 'W' ? dy : dx);
            const beyond = way === 'E' ? r.x >= from.x + from.w - 1 : way === 'W' ? r.x + r.w <= from.x + 1
                : way === 'S' ? r.y >= from.y + from.h - 1 : r.y + r.h <= from.y + 1;
            if (!beyond || along <= 0) return;
            const s = along + 2 * aside;
            if (s < score) { score = s; best = r; }
        });
        return best;
    }

    _act(hit) {
        // One action may emit several synchronous model updates. Paint
        // only once, after the command and the new focus have settled.
        this.acting = true;
        try { this._dispatch(hit); }
        finally {
            this.acting = false;
            this._paint();
        }
    }

    _dispatch(hit) {
        const now = Date.now();
        if (hit.id === this.tapped.id && now >= this.tapped.at && now - this.tapped.at < TAP_MS) return;
        this.tapped = { id: hit.id, at: now };
        if (!hit.action) return;
        if (hit.action === 'tab') {
            this.ui.tab = hit.value;
            if (this.model.handoff) this.emit('action', 'resume');
            this.ui.focus = hit.id;
        } else if (hit.action === 'back' || hit.action === 'logs') {
            this.emit(hit.action);
        } else {
            this.emit('action', hit.action, hit.value);
        }
    }
}

module.exports = MguPage;
module.exports.compose = compose;
module.exports.readAtlas = readAtlas;
module.exports.joinAtlases = joinAtlases;
module.exports.OWN_WORDS = OWN_WORDS;
module.exports.SIZE = { width: WIDTH, height: HEIGHT, scale: SCALE };
