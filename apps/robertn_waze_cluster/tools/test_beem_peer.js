// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Optional integration test. Pass a local path to Beem-Net's src folder.
// Runs its stock producer with synthetic frames, never on vehicle sockets.
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { FakeRender, FakePatch } = require('./fakes');
const { WazeClusterControl } = require('../src/waze_cluster_control');
const Video = require(path.resolve(process.argv[2], 'cluster_video.js'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function check(mode) {
    const dir = fs.mkdtempSync('/tmp/woc-beem-');
    const render = new FakeRender(dir + '/control'), patch = new FakePatch(dir + '/patch');
    const log = { info() {}, warn() {}, error() {} };
    const maps = new WazeClusterControl({ renderPath: render.path, patchPath: patch.path, log });
    const upper = mode === 'upper', hosted = mode === 'hosted';
    const window = upper ? { x: 540, y: 200, w: 860, h: 380 } : { x: 164, y: 84, w: 760, h: 364 };
    render.mapHeld = false;
    render.hosted = hosted;
    render.style = { target: mode === 'map' ? 'map' : 'panel', map_window: window, upper_panel: 0, layout_max: 4505 };
    if (upper) Object.assign(render.style, { fine_layout: 2651, fine_upper: 1 });
    render.announce('showing', null);
    let allowed = true, frames = 0, layer = null, released = false, failure = '';
    render.on('command', m => {
        if (m.cmd !== 'hold-map') return;
        assert.strictEqual(render._clients.size, 1, 'exactly one control owner');
        if (!m.on) assert(released, 'the layer must go before navigation resumes');
        render.mapHeld = !!m.on;
        render.announce('showing', null);
    });
    const screen = net.createServer(peer => {
        const send = obj => {
            const msg = Buffer.from(JSON.stringify(obj)), header = Buffer.alloc(5);
            header.writeUInt32LE(msg.length + 1, 0);
            header[4] = 0x4a;
            peer.write(Buffer.concat([header, msg]));
        };
        let pending = Buffer.alloc(0);
        peer.on('data', bytes => {
            pending = Buffer.concat([pending, bytes]);
            while (pending.length >= 5) {
                const size = pending.readUInt32LE(0) + 4;
                if (pending.length < size) break;
                const packet = pending.slice(0, size);
                pending = pending.slice(size);
                if (packet[4] === 0x46) {
                    assert(layer && render.mapHeld && !released);
                    assert.strictEqual(packet.length, 19 + 320 * 180 * 3 / 2);
                    frames++;
                    continue;
                }
                const cmd = JSON.parse(packet.slice(5));
                if (cmd.op === 'hello') {
                    send({ ev: 'hello', backend: 'id7', targets: 'panel:1920x720,map:1088x480' });
                    if (hosted) send({ ev: 'host', target: 'map', into: 'panel', shown: 1, x: 144, y: 70, w: 940, h: 420 });
                } else if (cmd.op === 'layer') {
                    assert(render.mapHeld);
                    layer = cmd;
                    assert.strictEqual(cmd.hosted, hosted ? 'map' : '');
                    assert.strictEqual(cmd.target, render.style.target);
                    assert(cmd.x >= window.x && cmd.y >= window.y &&
                        cmd.x + cmd.w <= window.x + window.w && cmd.y + cmd.h <= window.y + window.h);
                } else if (cmd.op === 'drop') released = true;
                else if (cmd.op === 'status') send({ ev: 'status' });
            }
        });
    });
    const player = new Video({
        allowed: () => allowed, followMaps: () => true,
        controlPath: render.path, socketPath: dir + '/screen',
        capture: () => Buffer.alloc(86400, 96), failed: why => { failure = why || 'failed'; }
    });
    async function wait(until, what) {
        for (let i = 0; i < 250 && !failure; i++) {
            if (until()) return;
            await sleep(10);
        }
        throw new Error(mode + ' ' + (failure || what));
    }
    try {
        await render.listen();
        await patch.listen();
        await new Promise(resolve => screen.listen(dir + '/screen', resolve));
        maps.open();
        await wait(() => maps.canReleaseForMedia(), 'waiting for placement');
        const box = maps.mediaWindow(320, 180);
        assert(maps.releaseForMedia());
        await wait(() => render._clients.size === 0, 'Maps still owns control');
        assert(!render.mapHeld);
        player.update();
        await wait(() => frames >= 5, 'no frames');
        assert.deepStrictEqual([layer.x, layer.y, layer.w, layer.h], [box.x, box.y, box.w, box.h]);
        allowed = false;
        player.update();
        await wait(() => released && !render.mapHeld && !render._clients.size, 'release');
        maps.resumeMaps();
        await wait(() => maps.canReleaseForMedia(), 'navigation did not return');
        console.log(mode, 'handoff, placement, frames and return passed');
    } finally {
        player.stop();
        maps.close();
        screen.close();
        await render.close();
        await patch.close();
        fs.rmdirSync(dir);
    }
}
check('map').then(() => check('hosted')).then(() => check('upper')).catch(err => {
    console.error(err);
    process.exitCode = 1;
});
