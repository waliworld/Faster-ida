// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const net = require('net');
const PATH = '/dev/shm/cluster-scene-lab/control.sock';
const MODES = ['', 'direct', 'batch'];

function placement(control) {
    const s = control.renderStatus, b = control.mapWindow();
    if (!s || !b || s.state !== 'showing' || s.hosted || s.map_held || s.cluster !== 1 ||
        b.target !== 'map' || b.w < 96 || b.h < 32 || b.x + b.w > 1088 || b.y + b.h > 480) return '';
    return [b.x + Math.floor((b.w - 96) / 4), b.y + Math.min(12, b.h - 32)].join(' ');
}

class SceneComparison {
    constructor(change, log, endpoint) {
        this.path = endpoint || PATH;
        this.change = change;
        this.log = log;
        this.available = false;
        this.mode = 0;
        this.results = {};
    }
    probe() {
        try { this.available = fs.statSync(this.path).isSocket(); }
        catch (e) { this.available = false; }
    }
    stop() {
        clearTimeout(this.timer);
        const socket = this.socket;
        this.socket = null;
        this.mode = 0;
        if (socket) socket.destroy();
    }
    select(mode, at) {
        if (!Number.isInteger(mode) || mode < 0 || mode >= MODES.length) return;
        this.stop();
        if (!mode || !at || !this.available) return;
        this.mode = mode;
        this.at = at;
        delete this.results[mode];
        const socket = this.socket = net.connect(this.path);
        let buffer = '';
        const finish = () => {
            if (socket !== this.socket) return;
            if (!this.results[mode]) this.results[mode] = { failed: true };
            this.stop();
            this.probe();
            this.change();
        };
        this.timer = setTimeout(finish, 21000);
        socket.once('connect', () => {
            if (socket === this.socket) socket.write(MODES[mode] + ' ' + at + '\n');
        });
        socket.setEncoding('ascii');
        socket.on('data', chunk => {
            if (socket !== this.socket) return;
            if (buffer.length + chunk.length > 64) return finish();
            buffer += chunk;
            if (!buffer.includes('\n')) return;
            const m = /^(direct|batch) (8|1) (\d{1,5}\.\d\d) (\d{1,5}\.\d\d)\n$/.exec(buffer);
            if (!m || m[1] !== MODES[mode] || Number(m[2]) !== (mode === 1 ? 8 : 1)) return finish();
            this.results[mode] = { ms: Number(m[4]) };
            this.log.info('scene comparison: ' + m[1] + ', ' + m[2] + ' layers, submit ' + m[3] + ' ms, renderer shown ' + m[4] + ' ms');
            this.change();
        });
        socket.on('error', finish);
        socket.once('close', finish);
    }
}

module.exports = { SceneComparison, placement };
