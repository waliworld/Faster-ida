// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const net = require('net');
const EventEmitter = require('events');

const SOCKETS = ['/run/mgu-render/render.sock', '/run/mgu-renderd/renderd.sock'];
const M = { HELLO: 1, PLACE: 2, SHOW: 3, ATLAS: 4, FRAME: 7, READY: 101, ERROR: 103,
    MODE: 0x4d520001, CAPABILITIES: 0x4d520101 };
const WIDTH = 1600, HEIGHT = 520;
const INK = 0x0d1920ff, PANEL = 0x172a34ff, BORDER = 0x2e4954ff;
const WHITE = 0xf0f8fbff, MUTED = 0xb4cbd4ff, MINT = 0x64edc1ff, BLUE = 0x8eccffff;

/* A compact, original font atlas for the overview's fixed labels. Each letter is seven rows of five bits. */
const FONT = {
    A: [14,17,17,31,17,17,17], B: [30,17,17,30,17,17,30], C: [14,17,16,16,16,17,14],
    D: [30,17,17,17,17,17,30], E: [31,16,16,30,16,16,31], F: [31,16,16,30,16,16,16],
    G: [14,17,16,19,17,17,14], H: [17,17,17,31,17,17,17], I: [31,4,4,4,4,4,31],
    J: [7,2,2,2,2,18,12], K: [17,18,20,24,20,18,17], L: [16,16,16,16,16,16,31],
    M: [17,27,21,21,17,17,17], N: [17,25,21,19,17,17,17], O: [14,17,17,17,17,17,14],
    P: [30,17,17,30,16,16,16], Q: [14,17,17,17,21,18,13], R: [30,17,17,30,20,18,17],
    S: [15,16,16,14,1,1,30], T: [31,4,4,4,4,4,4], U: [17,17,17,17,17,17,14],
    V: [17,17,17,17,17,10,4], W: [17,17,17,21,21,27,17], X: [17,17,10,4,10,17,17],
    Y: [17,17,10,4,4,4,4], Z: [31,1,2,4,8,16,31],
    0: [14,17,19,21,25,17,14], 1: [4,12,4,4,4,4,14], 2: [14,17,1,2,4,8,31],
    3: [30,1,1,14,1,1,30], 4: [2,6,10,18,31,2,2], 5: [31,16,16,30,1,1,30],
    6: [14,16,16,30,17,17,14], 7: [31,1,2,4,8,8,8], 8: [14,17,17,14,17,17,14],
    9: [14,17,17,15,1,1,14], '%': [17,2,4,4,4,8,17], '-': [0,0,0,31,0,0,0]
};
const CHARS = Object.keys(FONT);
const ATLAS_WIDTH = 16 * 8, ATLAS_HEIGHT = Math.ceil(CHARS.length / 16) * 9;

function packet(type, payload) {
    const out = Buffer.alloc(8 + Math.ceil(payload.length / 4) * 4);
    out.writeUInt32LE(type, 0);
    out.writeUInt32LE(out.length - 8, 4);
    payload.copy(out, 8);
    return out;
}

function words() {
    const values = Array.from(arguments);
    const out = Buffer.alloc(values.length * 4);
    values.forEach((value, i) => out.writeUInt32LE(value, i * 4));
    return out;
}

function atlas() {
    const data = Buffer.alloc(ATLAS_WIDTH * ATLAS_HEIGHT);
    CHARS.forEach((char, i) => {
        const [u, v] = glyphOrigin(i);
        FONT[char].forEach((row, y) => {
            for (let x = 0; x < 5; x++) {
                if (row & (16 >> x)) data[(v + y) * ATLAS_WIDTH + u + x] = 255;
            }
        });
    });
    return packet(M.ATLAS, Buffer.concat([words(1, ATLAS_WIDTH, ATLAS_HEIGHT), data]));
}

function glyphOrigin(i) {
    return [(i % 16) * 8 + 1, Math.floor(i / 16) * 9 + 1];
}

function drawFrame(model) {
    const ops = [words(1, INK)];
    const draw = (op, coords, color) => {
        const part = Buffer.alloc((coords.length + 2) * 4);
        part.writeUInt32LE(op, 0);
        coords.forEach((n, i) => part.writeFloatLE(n, (i + 1) * 4));
        part.writeUInt32LE(color, part.length - 4);
        ops.push(part);
    };
    const rect = (x, y, w, h, r, color) => draw(4, [x, y, w, h, r], color);
    const line = (a, b, c, d, w, color) => draw(9, [a, b, c, d, w], color);
    const text = (value, x, y, size, color) => {
        const glyphs = [];
        Array.from(value).forEach((ch, i) => {
            const at = CHARS.indexOf(ch);
            if (at < 0) return;
            const [u, v] = glyphOrigin(at);
            glyphs.push([x + 6 * size * i, y, 5 * size, 7 * size, u, v, u + 5, v + 7]);
        });
        ops.push(words(11, 1, color, glyphs.length));
        glyphs.forEach((coords) => {
            const glyph = Buffer.alloc(32);
            coords.forEach((n, i) => glyph.writeFloatLE(n, i * 4));
            ops.push(glyph);
        });
    };

    text('MAPS ON CLUSTER', 36, 25, 7, WHITE);
    rect(36, 106, 472, 387, 24, PANEL);
    rect(532, 106, 1032, 387, 24, PANEL);
    text('MAP ZOOM', 66, 142, 4, MUTED);
    text(model.zoom === null ? '--' : model.zoom + '%', 64, 188, 14, WHITE);
    rect(66, 315, 412, 8, 4, BORDER);
    if (model.zoom !== null) rect(66, 315, Math.max(8, 412 * (model.zoom - 100) / 60), 8, 4, MINT);
    text('100%', 66, 343, 3, MUTED);
    text('160%', 406, 343, 3, MUTED);
    text(model.state, 66, 432, 3, model.state === 'MAP ACTIVE' ? MINT : MUTED);

    text('LAYOUT PREVIEW', 564, 142, 4, WHITE);
    text(model.hosted ? 'STYLE WINDOW' : 'STANDALONE', 1300, 150, 3, MINT);
    rect(570, 203, 955, 251, 22, BORDER);
    rect(578, 211, 939, 235, 17, INK);
    line(609, 346, 663, 281, 6, BLUE);
    line(663, 281, 748, 268, 6, BLUE);
    line(1371, 268, 1432, 281, 6, BLUE);
    line(1432, 281, 1486, 346, 6, BLUE);
    const scale = model.size / 100;
    const w = 540 * scale, h = 182 * scale;
    const x = (WIDTH + 494 - w) / 2 + model.dx * (540 - w) / 2;
    const y = 329 - h / 2 + model.dy * (182 - h) / 2;
    rect(x, y, w, h, 10, 0x234953ff);
    line(x + w * 0.18, y + h * 0.77, x + w * 0.81, y + h * 0.23, 2, BORDER);
    line(x + w * 0.16, y + h * 0.3, x + w * 0.85, y + h * 0.72, 2, BORDER);
    line(x + w * 0.35, y + h * 0.75, x + w * 0.51, y + h * 0.52, 5, MINT);
    line(x + w * 0.51, y + h * 0.52, x + w * 0.64, y + h * 0.52, 5, MINT);
    line(x + w * 0.64, y + h * 0.52, x + w * 0.74, y + h * 0.27, 5, MINT);
    return packet(M.FRAME, Buffer.concat(ops));
}

function placement(screen, area) {
    if (!area || area.w <= 0 || area.h <= 0 || screen.w * 3 !== screen.h * 8) return null;
    const scale = Math.min(screen.w / 1920, area.w / WIDTH, area.h / HEIGHT);
    const w = Math.floor(WIDTH * scale), h = Math.floor(HEIGHT * scale);
    const x = Math.max(area.x, Math.round((screen.w - w) / 2));
    const y = Math.max(area.y, Math.round(82 * scale));
    if (w < 680 || x < 0 || y < 0 || x + w > Math.min(screen.w, area.x + area.w) ||
        y + h > Math.min(screen.h - Math.round(110 * scale), area.y + area.h)) return null;
    const box = words(x, y, w, h, 0, 0, 0);
    box.writeFloatLE(scale, 16);
    return box;
}

class MguOverview extends EventEmitter {
    constructor(log, paths) {
        super();
        this.log = log;
        this.paths = paths || SOCKETS;
        this.ready = false;
        this.socket = null;
        this.connecting = null;
        this.visible = false;
    }

    probe(appId) {
        if (this.ready) return Promise.resolve(true);
        if (this.connecting) return this.connecting;
        const socketPath = this.paths.find((file) => fs.existsSync(file));
        if (!socketPath) return Promise.resolve(false);
        const socket = net.createConnection(socketPath);
        this.socket = socket;
        let area = null, buffer = Buffer.alloc(0);
        this.connecting = new Promise((resolve) => {
            const timer = setTimeout(() => socket.destroy(), 300);
            socket.on('error', (err) => this.log.warn('Maps overview connection: ' + err.message));
            socket.once('close', () => {
                clearTimeout(timer);
                if (this.socket === socket) this.close();
                resolve(false);
            });
            socket.once('connect', () =>
                socket.write(packet(M.HELLO, Buffer.from(appId + '\0proto=mgu-render/1\0'))));
            socket.on('data', (chunk) => {
                buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
                while (buffer.length >= 8) {
                    const type = buffer.readUInt32LE(0), length = buffer.readUInt32LE(4);
                    if (length > 8192) { socket.destroy(); return; }
                    if (buffer.length < length + 8) return;
                    const body = buffer.slice(8, length + 8);
                    buffer = buffer.slice(length + 8);
                    if (type === M.ERROR) {
                        this.log.warn('Maps overview renderer: ' + body.toString('utf8', 0, length).replace(/\0+$/, ''));
                        socket.destroy();
                        return;
                    }
                    if (type === M.CAPABILITIES && length >= 44 && body.readUInt32LE(0) === 1 &&
                        (body.readUInt32LE(4) & 1) && (body.readUInt32LE(8) & 4)) {
                        area = { x: body.readInt32LE(28), y: body.readInt32LE(32),
                            w: body.readInt32LE(36), h: body.readInt32LE(40) };
                    }
                    if (type === M.READY && length >= 16 && !this.ready) {
                        const box = placement({ w: body.readUInt32LE(4), h: body.readUInt32LE(8) }, area);
                        if (!box) { socket.destroy(); return; }
                        clearTimeout(timer);
                        this.connecting = null;
                        this.ready = true;
                        socket.write(Buffer.concat([packet(M.MODE, words(1)), packet(M.PLACE, box), atlas()]));
                        this.emit('ready', true);
                        resolve(true);
                    }
                }
            });
        });
        return this.connecting;
    }

    update(model) {
        if (!this.ready) return;
        const key = JSON.stringify(model);
        if (this.visible && key === this.key) return;
        this.key = key;
        this.socket.write(drawFrame(model));
        if (!this.visible) {
            this.visible = true;
            const show = packet(M.SHOW, words(1));
            this.socket.write(show);
            this.heartbeat = setInterval(() => this.socket.write(show), 1500);
            this.heartbeat.unref();
        }
    }

    hide() {
        clearInterval(this.heartbeat);
        if (this.visible && this.ready) this.socket.write(packet(M.SHOW, words(0)));
        this.visible = false;
    }

    close() {
        const wasReady = this.ready;
        const socket = this.socket;
        this.hide();
        this.socket = null;
        this.ready = false;
        this.connecting = null;
        if (socket) socket.destroy();
        if (wasReady) this.emit('ready', false);
    }
}

module.exports = MguOverview;
