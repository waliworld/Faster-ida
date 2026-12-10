/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Synthetic command replay on the fake display. Run after building host_service:
 * node js/test/cadence_replay.js build/host/host_service */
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
const layers = 48;
const fw = 480, fh = 240;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const shader = '#version 100\nprecision mediump float;\nuniform float u_level;' +
    'void main(){gl_FragColor=vec4(u_level,0.3,0.6,0.4);}';

function mapAtlas(step) {
    const pixels = Buffer.alloc(fw * (fh + fh / 2), 128);
    pixels.fill(42, 0, fw * fh);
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
    async function connect(name) {
        const c = new ClusterRender(name, sock);
        clients.push(c);
        const ready = once(c, 'ready');
        c.connect();
        await ready;
        return c;
    }
    try {
        await Promise.race([once(svc.stdout, 'data'), exited.then(() => { throw new Error('host_service exited'); })]);
        const theme = await connect('replay-style');
        const refs = Array.from({ length: layers }, (_, i) =>
            theme.effect({ target: 'panel', x: 75 + (i % 8) * 210, y: 40 + Math.floor(i / 8) * 100,
                w: 205, h: 92, z: i, fs: shader }));
        let map, ref;
        const atlases = mapOn ? Array.from({ length: 12 }, (_, i) => mapAtlas(i)) : [];
        if (mapOn) {
            map = await connect('replay-map');
            assert(theme.host('panel', { target: 'map', x: 675, y: 180, w: fw, h: fh,
                src_x: 300, src_y: 120, src_w: fw, src_h: fh }));
            ref = map.video({ target: 'panel', hosted: 'map', x: 675, y: 180, w: fw, h: fh, vw: fw, vh: fh, fps: 30 });
            assert(map.frame(ref, atlases[0], 1));
        }
        await sleep(500);

        const start = performance.now();
        for (let i = 0; i < seconds * 60; ++i) {
            await sleep(Math.max(0, start + i * 1000 / 60 - performance.now()));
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
    await play(process.argv[2], false, true);
    await play(process.argv[2], false);
    await play(process.argv[2], true);
})().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
