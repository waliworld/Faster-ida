// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const { packageDir } = require('./i18n.js');
const EventEmitter = require('events');

const SOCKETS = ['/run/mgu-render/render.sock', '/run/mgu-renderd/renderd.sock'];
const M = { HELLO: 1, PLACE: 2, SHOW: 3, ATLAS: 4, FRAME: 7, READY: 101, ERROR: 103,
    MODE: 0x4d520001, CAPABILITIES: 0x4d520101 };
const WIDTH = 1600, HEIGHT = 520;
const INK = 0x0a111eff, PANEL = 0x162337ff, BLACK = 0x060d19ff;
const WHITE = 0xf4f8ffff, MUTED = 0xa5b9d4ff, LINE = 0x344964ff;
const MINT = 0x65eac2ff, BLUE = 0x50b7ffff, GOLD = 0xffbf69ff;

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

// The optional preview has one pre-rendered mask texture. All updates after
// opening are small draw lists, including a zoom or position change.
function readAtlas(data) {
    const split = data.indexOf(10);
    if (split < 0 || split > 4096) throw new Error('Invalid preview header');
    const { width, height, boxes } = JSON.parse(data.toString('ascii', 0, split));
    const pixels = data.slice(split + 1);
    if (width !== 512 || height > 512 || width * height !== pixels.length || !boxes || !boxes.streets)
        throw new Error('Invalid preview texture');
    return { boxes, header: words(M.ATLAS, pixels.length + 12, 1, width, height), pixels };
}

function drawFrame(model, boxes) {
    const ops = [words(1, INK)];
    const rect = (x, y, w, h, r, color) => {
        const op = Buffer.alloc(28);
        op.writeUInt32LE(4, 0);
        [x, y, w, h, r].forEach((v, i) => op.writeFloatLE(v, 4 + 4 * i));
        op.writeUInt32LE(color, 24);
        ops.push(op);
    };
    const sprite = (key, x, y, w, h, color, zoom) => {
        const [u, v, sw, sh] = boxes[key];
        const margin = zoom ? (1 - 100 / zoom) / 2 : 0;
        const coords = [x, y, w, h, u + margin * sw, v + margin * sh,
            u + (1 - margin) * sw, v + (1 - margin) * sh];
        const glyph = Buffer.alloc(32);
        coords.forEach((n, i) => glyph.writeFloatLE(n, i * 4));
        ops.push(words(11, 1, color, 1), glyph);
    };
    const label = (key, x, y, color, right) => {
        const [, , w, h] = boxes[key];
        sprite(key, right ? x - w : x, y - h / 2, w, h, color);
    };
    const percent = (value, y) => {
        if (value == null) {
            rect(301, y - 2, 42, 4, 2, MUTED);
            return;
        }
        let x = 388;
        for (const ch of (value + '%').split('').reverse()) {
            const [, , w, h] = boxes[ch];
            x -= w;
            sprite(ch, x, y - h / 2, w, h, WHITE);
            x -= 6;
        }
    };

    rect(24, 19, 54, 54, 16, 0x1763caff);
    sprite('arrow', 34, 27, 34, 34, WHITE);
    label('Layout preview', 99, 46, WHITE);
    const state = boxes[model.state] ? model.state : 'Waiting for map';
    const light = state === 'Map active' ? MINT : state === 'Map frozen' || state === 'Unavailable' ? GOLD : MUTED;
    rect(1538 - boxes[state][2], 39, 14, 14, 7, light);
    label(state, 1570, 46, light, true);

    rect(24, 95, 398, 400, 26, PANEL);
    label('Map zoom', 56, 158, MUTED);
    percent(model.zoom, 158);
    rect(56, 212, 332, 9, 4, LINE);
    if (model.zoom != null) {
        const fill = 314 * (model.zoom - 100) / 60;
        rect(56, 212, fill + 9, 9, 4, BLUE);
        rect(56 + fill, 207, 19, 19, 9, WHITE);
    }
    label('Window size', 56, 298, MUTED);
    percent(model.size, 298);
    rect(56, 355, 332, 2, 1, LINE);
    label('Position', 56, 423, MUTED);
    for (let row = -1; row <= 1; ++row) {
        for (let col = -1; col <= 1; ++col) {
            const selected = col === model.dx && row === model.dy;
            rect(328 + col * 38, 415 + row * 23, 30, 16, 5, selected ? BLUE : LINE);
        }
    }

    rect(446, 95, 1130, 400, 26, PANEL);
    rect(463, 112, 1096, 366, 17, BLACK);
    label(model.hosted ? 'Style window' : 'Cluster', 490, 145, MUTED);
    sprite('left', 495, 180, 114, 266, 0x79abecff);
    sprite('right', 1413, 180, 114, 266, 0x79abecff);

    // The service puts a compact map at 1/4, 1/2 or 3/4 of the free
    // space on each axis. Zoom samples a centered crop of that same view.
    const width = 672, height = 292;
    const scale = model.size / 100;
    const w = width * scale, h = height * scale;
    const x = 675 + (width - w) * (2 + model.dx) / 4;
    const y = 149 + (height - h) * (2 + model.dy) / 4;
    rect(670, 144, width + 10, height + 10, 8, LINE);
    rect(672, 146, width + 6, height + 6, 6, INK);
    rect(x, y, w, h, 3, 0x1c2e45ff);
    sprite('streets', x, y, w, h, 0x91add2ff, model.zoom);
    sprite('route', x, y, w, h, 0x35c6ffff, model.zoom);
    const cx = x + w * (0.5 - 0.0125 * (model.zoom || 100) / 100);
    const cy = y + h * (0.5 + 0.11 * (model.zoom || 100) / 100);
    const dot = 48 * scale;
    rect(cx - dot / 2, cy - dot / 2, dot, dot, dot / 2, 0x1166dcff);
    sprite('arrow', cx - dot / 3, cy - dot / 3, dot * 2 / 3, dot * 2 / 3, WHITE);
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
        let area = null, buffer = Buffer.alloc(0), loading = false;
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
                    if (type === M.READY && length >= 16 && !this.ready && !loading) {
                        const box = placement({ w: body.readUInt32LE(4), h: body.readUInt32LE(8) }, area);
                        if (!box) { socket.destroy(); return; }
                        loading = true;
                        fs.readFile(path.join(packageDir(), 'config', 'preview.r8'), (err, data) => {
                            if (socket !== this.socket || socket.destroyed) return;
                            try {
                                if (err) throw err;
                                const atlas = readAtlas(data);
                                this.boxes = atlas.boxes;
                                // Send the file slice directly. Only the small headers need packing.
                                socket.write(Buffer.concat([packet(M.MODE, words(1)), packet(M.PLACE, box), atlas.header]));
                                socket.write(atlas.pixels);
                            } catch (error) {
                                this.log.warn('Map preview unavailable: ' + error.message);
                                socket.destroy();
                                return;
                            }
                            clearTimeout(timer);
                            this.connecting = null;
                            this.ready = true;
                            this.emit('ready', true);
                            resolve(true);
                        });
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
        this.socket.write(drawFrame(model, this.boxes));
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
        if (this.visible && this.ready && !this.socket.destroyed) this.socket.write(packet(M.SHOW, words(0)));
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
