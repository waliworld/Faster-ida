/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Synthetic command replay on the fake display. Run after building host_service:
 * node js/test/cadence_replay.js build/host/host_service
 * Optional third argument off, standard or large for the iDrive 8.5
 * window under 64 synthetic layers. Append pan for full-field motion,
 * bands for motion with fixed margins, or light for the moving stripe.
 * An optional final effects, mesh or
 * grouped replaces 27 static effects with the synthetic labels. */
'use strict';

const assert = require('assert');
const { spawn } = require('child_process');
const { once } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { performance } = require('perf_hooks');
const { ClusterRender } = require('../cluster_render_client');

const seconds = 7;
const mode = process.argv[3];
const stress = ['off', 'standard', 'large'].includes(mode);
const textMode = stress && process.argv[5];
const fw = !stress ? 480 : mode === 'large' ? 916 : 720;
const fh = !stress ? 240 : mode === 'large' ? 602 : 472;
const windowRect = stress ? { x: 500, y: 62, w: 916, h: 602 } : { x: 675, y: 180, w: fw, h: fh };
const source = stress ? { src_x: 184, src_y: 0, src_w: 720, src_h: 472 }
    : { src_x: 300, src_y: 120, src_w: fw, src_h: fh };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const shader = '#version 100\nprecision mediump float;\nuniform float u_level;' +
    'void main(){gl_FragColor=vec4(u_level,0.3,0.6,0.4);}';

function mapAtlas(step) {
    const pixels = Buffer.alloc(fw * (fh + fh / 2), 128);
    pixels.fill(42, 0, fw * fh);
    if (stress && ['pan', 'bands'].includes(process.argv[4])) {
        // A moving grid crossing every tile, deliberately beyond a 5500 KB/s
        // link at 30 exact updates per second. No phone frames are captured.
        const margin = process.argv[4] === 'bands' ? 100 : 0;
        for (let y = margin; y < fh - margin; ++y) {
            for (let x = 0; x < fw; ++x)
                if ((x + y + step * 4) % 48 < 5) pixels[y * fw + x] = 204;
        }
        return pixels;
    }
    for (let y = 20; y < fh - 20; ++y) {
        const x = (step * 19 + y) % (fw - 24);
        pixels.fill(110 + y % 60, y * fw + x, y * fw + x + 12);
    }
    return pixels;
}

async function play(bin, mapOn, forceArrangement = false) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-cadence-'));
    const sock = path.join(dir, 'socket');
    const status = path.join(dir, 'status.txt');
    const svc = spawn(bin, [sock], { env: { ...process.env, CR_TEST_STATUS_PATH: status },
        stdio: ['pipe', 'pipe', 'ignore'] });
    const exited = once(svc, 'exit');
    const clients = [];
    const shown = new Set();
    const failures = [];
    let losses = 0;
    async function connect(name) {
        const c = new ClusterRender(name, sock);
        clients.push(c);
        c.on('refused', (op, ref, reason) => failures.push({ op, ref, reason }));
        const ready = once(c, 'ready');
        c.connect();
        await ready;
        return c;
    }
    try {
        await Promise.race([once(svc.stdout, 'data'), exited.then(() => { throw new Error('host_service exited'); })]);
        const theme = await connect('replay-style');
        theme.on('layer', (ref, state) => {
            if (state === 'shown') shown.add(ref);
            else if (shown.delete(ref)) ++losses;
        });
        const refs = Array.from({ length: textMode ? 37 : stress ? 64 : 48 }, (_, i) =>
            theme.effect({ target: 'panel', x: 75 + (i % 8) * 210, y: 40 + Math.floor(i / 8) * (stress ? 75 : 100),
                w: 205, h: stress ? 70 : 92, z: i, fs: shader }));
        const labels = textMode && require('./text_scene')(theme, textMode);
        const layers = refs.length + (labels ? labels.layers : 0);
        let map, ref;
        const atlases = mapOn ? Array.from({ length: 12 }, (_, i) => mapAtlas(i)) : [];
        if (mapOn) {
            map = await connect('replay-map');
            assert(theme.host('panel', { target: 'map', ...windowRect, ...source }));
            ref = map.video({ target: 'panel', hosted: 'map', ...windowRect, vw: fw, vh: fh, fps: 30 });
            assert(map.frame(ref, atlases[0], 1));
        }
        await sleep(500);

        if (stress) {
            assert.deepStrictEqual(failures, []);
            assert.strictEqual(shown.size, layers);
        }
        const gaps = [];
        const start = performance.now();
        let prior = start;
        for (let i = 0; i < seconds * 60; ++i) {
            await sleep(Math.max(0, start + i * 1000 / 60 - performance.now()));
            const at = performance.now();
            if (i) gaps.push(at - prior);
            prior = at;
            theme.sock.cork();
            theme.uniform(refs[0], 'u_level', [(i % 30) / 29]);
            if (i % 180 < 12) {
                for (let j = 0; j < refs.length; ++j) {
                    const move = { x: 75 + (j % 8) * 210 + (i % 2) * 3 };
                    if (forceArrangement)
                        move.z = j; // Same z-order, full arrangement path.
                    theme.set(refs[j], move);
                }
            }
            if (labels) labels.update(i);
            theme.sock.uncork();
            if (mapOn && i % 2 === 0)
                assert(map.frame(ref, atlases[(i / 2) % atlases.length], i + 2));
        }
        const snapshot = fs.readFileSync(status, 'utf8');
        assert(snapshot.includes('host loop passes'));
        if (mapOn) {
            assert(snapshot.includes('replay-style hosts map from its layers'));
            assert(/^layer .* video of replay-map on panel, .*: shown/m.test(snapshot), snapshot);
        }
        if (stress) {
            await sleep(200);
            const result = once(theme, 'status');
            theme.status();
            const [text] = await result;
            assert.deepStrictEqual(failures, []);
            assert.strictEqual(losses, 0);
            assert.strictEqual(shown.size, layers);
            if (labels) labels.check(text);
            const video = text.split('\n').filter(line => line.includes('superseded'));
            if (mapOn) assert.strictEqual(video.length, 1);
            gaps.sort((a, b) => a - b);
            console.log(JSON.stringify({ mode, layers, textMode, motion: process.argv[4] || 'light', pan: process.argv[4] === 'pan', losses,
                clientIntervals: gaps.length, clientP99: gaps[Math.ceil(gaps.length * 0.99) - 1],
                clientMax: gaps[gaps.length - 1], clientLate: gaps.filter(g => g > 1000 / 30).length,
                video: video[0], loop: snapshot.slice(snapshot.indexOf('host loop passes')).trimEnd() }));
            return;
        }
        if (forceArrangement)
            console.log('\nMap off, forced arrangement reference');
        else
            console.log(mapOn ? '\nMoving hosted map' : '\nMap off');
        console.log(snapshot.slice(snapshot.indexOf('host loop passes')).trimEnd());
    } finally {
        for (const c of clients)
            c.close();
        svc.stdin.end();
        await exited;
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

(async () => {
    assert(process.argv[2], 'Pass the path to the built host_service binary');
    if (stress) return play(process.argv[2], mode !== 'off');
    await play(process.argv[2], false, true);
    await play(process.argv[2], false);
    await play(process.argv[2], true);
})().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
