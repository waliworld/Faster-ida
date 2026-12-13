// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Exercise the installed client's mesh encoding against the C++ service.
const { spawn } = require('child_process');
const { once } = require('events');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { ClusterRender } = require('../cluster_render_client');
const scene = require('../scene');
const { lanes, laneGeometry } = require('../styles_integration');

async function test() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-lanes-'));
    const sock = path.join(dir, 'screen');
    const host = spawn(process.argv[2], [sock]);
    const done = once(host, 'exit');
    const cr = new ClusterRender('lane-test', sock);
    let timer;
    try {
        const timeout = new Promise((resolve,reject) => {
            timer = setTimeout(() => reject(Error('no lane layer')), 5000);
        });
        await Promise.race([once(host.stdout,'data'), timeout]);
        const ready = once(cr,'ready');
        cr.connect();
        await Promise.race([ready, timeout]);
        assert(cr.mapReady && cr.implementation === 'faster-ida');
        const row = lanes({rows:[{recommendedCarPositionLaneIndex:1,
            lanes:Array.from({length:16}, (_,i) => ({directionToFollow:1+i%9, otherDirections:[1]}))}]});
        const g = laneGeometry(row, 800, 64);
        const visible = new Promise((resolve,reject) => {
            cr.on('refused', (op,ref,why) => reject(Error(op + ' ' + why)));
            cr.on('layer', (ref,state) => { if (state === 'shown') resolve(ref); });
        });
        const ref = cr.mesh({target:'panel', x:560, y:32, w:800, h:64, z:12});
        assert(cr.part(ref, 1, {vs:scene.vs, fs:scene.fs, depth:false, blend:'alpha'}));
        assert(cr.geometry(ref,1,g));
        assert.strictEqual(await Promise.race([visible, timeout]), ref);
        assert.strictEqual(cr.layers.size,1);
        cr.drop(ref);
        console.log('16 lanes on one renderer layer passed');
    } finally {
        clearTimeout(timer);
        cr.close();
        host.stdin.end();
        await done;
        fs.rmdirSync(dir);
    }
}
test().catch(e => { console.error(e); process.exitCode = 1; });
