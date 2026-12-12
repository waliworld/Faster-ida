// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { serve } = require('../server');
const { nodes, width, height, draw } = require('../sample');
const { compile } = require('../scene');
const { ClusterRender } = require('../../cluster-render/js/cluster_render_client');
const { placement, SceneComparison } = require('../../../apps/robertn_waze_cluster/src/scene_comparison');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) {
    for (let i = 0; i < 150; ++i) {
        if (fn()) return;
        await delay(20);
    }
    throw Error('timed out: ' + fn);
}

function fixture() {
    const g = compile(nodes, width, height, 1)[0].geometry;
    assert.strictEqual(g.indices.length, 48);
    for (let i = 0; i < 8; ++i) {
        const n = nodes[i], v = i * 12;
        assert.strictEqual(Math.round((1 + g.positions[v]) * width / 2), n.x);
        assert.strictEqual(Math.round((1 - g.positions[v + 7]) * height / 2), n.y);
        assert.strictEqual(Math.round((1 + g.positions[v + 3]) * width / 2), n.x + n.w);
        assert.strictEqual(Math.round((1 - g.positions[v + 1]) * height / 2), n.y + n.h);
        assert.deepStrictEqual(g.colors.slice(i * 16, i * 16 + 3).map(x => Math.round(x * 255)), n.rgb);
    }
    assert.throws(() => draw(null, 'batch', 993, 0), /invalid sample/);
    const status = {state:'showing', cluster:1};
    const window = {target:'map', x:120, y:30, w:800, h:400};
    const c = {renderStatus:status, mapWindow:() => window};
    assert.strictEqual(placement(c), '296 42');
    for (const change of [{hosted:1},{map_held:1},{cluster:0},{state:'waiting'}]) {
        c.renderStatus = Object.assign({}, status, change);
        assert.strictEqual(placement(c), '');
    }
    c.renderStatus = status;
    for (const change of [{target:'panel'},{target:'hud'},{w:80},{h:20},{x:400},{y:400}]) {
        c.mapWindow = () => Object.assign({}, window, change);
        assert.strictEqual(placement(c), '');
    }
}

async function main() {
    fixture();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-test-'));
    const renderer = path.join(tmp, 'renderer.sock'), control = path.join(tmp, 'control.sock');
    const binary = process.argv[2] || path.resolve(__dirname, '../../cluster-render/build/host/host_service');
    const host = spawn(binary, [renderer], {stdio:['pipe','pipe','inherit']});
    const closed = new Promise(resolve => host.once('close', resolve));
    const existing = new ClusterRender('existing-map-and-gauges', renderer);
    const messages = [];
    const test = new SceneComparison(() => {}, {info: line => messages.push(line)}, control);
    let server;
    try {
        await new Promise((res, rej) => { host.once('error', rej); host.once('exit', () => rej(Error('host exited'))); host.stdout.once('data', res); });
        // Continue draining the fake backend's slot events.
        host.stdout.resume();
        const state = new Map();
        existing.on('layer', (ref, v) => state.set(ref, v));
        const stable = ['map','panel'].map(target => existing.effect({target, x:10, y:10, w:5, h:5,
            fs:'#version 100\nprecision mediump float; void main(){gl_FragColor=vec4(1.0);}'}));
        existing.connect();
        await until(() => stable.every(ref => state.get(ref) === 'shown'));
        const interruptions = [];
        existing.on('layer', (ref, v) => { if (stable.includes(ref) && v !== 'shown') interruptions.push(v); });
        test.probe(); assert.strictEqual(test.available, false);
        let opened = 0, released = 0;
        server = serve(control, () => {
            ++opened;
            const client = new ClusterRender('cluster-scene-lab', renderer);
            const end = client.close.bind(client);
            client.close = () => { ++released; end(); };
            return client;
        }, 1100);
        await until(() => fs.existsSync(control));
        test.probe(); assert.strictEqual(test.available, true);
        const invalid = net.connect(control);
        await new Promise(resolve => {
            invalid.on('close', resolve);
            invalid.on('connect', () => invalid.write('batch 0 479\n'));
        });
        assert.strictEqual(opened, 0);
        test.select(1, '296 42');
        await until(() => test.results[1] && test.results[1].ms >= 0);
        test.select(2, '296 42');
        await until(() => test.results[2] && test.results[2].ms >= 0);
        await until(() => !test.mode && opened === released);
        assert.strictEqual(messages.length, 2);
        assert(/direct, 8 layers/.test(messages[0]));
        assert(/batch, 1 layers/.test(messages[1]));
        test.select(1, '296 42');
        await until(() => test.results[1] && test.results[1].ms >= 0);
        test.stop();
        await until(() => opened === released);
        assert.deepStrictEqual(interruptions, []);
        assert(stable.every(ref => state.get(ref) === 'shown'));
        console.log('Both submissions reported shown with map and gauges active. Switching, stop and expiry released all test clients.');
    } finally {
        test.stop(); existing.close();
        if (server && server.listening) server.close();
        host.stdin.end(); await closed;
        for (const name of fs.readdirSync(tmp)) fs.unlinkSync(path.join(tmp,name));
        fs.rmdirSync(tmp);
    }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
