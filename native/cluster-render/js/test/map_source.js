// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Real protocol, simulated display. No phone content or vehicle sockets.
const assert = require('assert');
const { spawn } = require('child_process');
const { once } = require('events');
const { performance } = require('perf_hooks');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ClusterRender, RELEASE } = require('../cluster_render_client');

async function test() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-source-'));
    const socket = path.join(dir, 'display');
    const service = spawn(process.argv[2], [socket]);
    const exited = once(service, 'exit');
    const clients = [];
    const snapshots = [];
    let timer;
    const timeout = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('source event timeout after ' + JSON.stringify(snapshots))), 10000);
    });
    const wait = (emitter, event) => Promise.race([once(emitter, event), timeout]);
    async function open(name, watch) {
        const client = new ClusterRender(name, socket);
        if (name === 'waze-on-cluster') {
            const greet = client._greeting.bind(client);
            client._greeting = () => Object.assign(greet(), {service_version:RELEASE.phone, service_build:RELEASE.build,
                service_provider:'faster-ida',service_implementation:'faster-ida'});
        }
        clients.push(client);
        if (watch) {
            client.on('map_source', e => snapshots.push(e));
            client.watchMapSource();
        }
        const ready = wait(client, 'ready');
        client.connect();
        await ready;
        return client;
    }
    async function sync(client) {
        const status = wait(client, 'status');
        client.status();
        await status;
    }
    const publish = (p,w,h) => p._send({op:'map_source', service_version:RELEASE.phone, service_build:RELEASE.build, service_provider:'faster-ida',
        source_w:w, source_h:h, native_large:w === 1632 ? 1 : 0});
    try {
        await wait(service.stdout, 'data');
        const phone = await open('waze-on-cluster');
        publish(phone,1632,720);
        await sync(phone);
        const style = await open('style',true);
        const other = await open('unsubscribed');
        await sync(style);
        assert(style.mapSourceEvents && Object.isFrozen(style.mapSource));
        assert.strictEqual(style.provider,'faster-ida');
        assert(style.buildId);
        assert.strictEqual(style.mapSource.service_build,RELEASE.build);
        assert.strictEqual(style.mapSource.native_large,1);
        assert.strictEqual(style.mapSource.source_w,1632);
        for (let i=0; i<256; ++i) {
            style.watchMapSource(true);
            publish(phone,1632,720);
        }
        await sync(phone);
        await sync(style);
        assert.strictEqual(snapshots.length,1);
        assert.strictEqual(other.mapSource,null);
        const refused = wait(other,'refused');
        publish(other,1088,480);
        assert.strictEqual((await refused)[0],'map_source');
        const bad = wait(phone,'refused');
        publish(phone,-1,480);
        assert.strictEqual((await bad)[0],'map_source');
        async function change(action) {
            const next = wait(style,'map_source');
            action();
            return (await next)[0];
        }
        const invalid = wait(phone, 'refused');
        const cleared = await change(() => phone._send({op:'map_source', service_version:RELEASE.phone,
            service_provider:'faster-ida', service_build:'abcd'.repeat(10), source_w:1632, source_h:720, native_large:1}));
        assert.strictEqual((await invalid)[0], 'map_source');
        assert.strictEqual(cleared.available, 0);
        const tagged = await change(() => publish(phone,1632,720));
        assert.strictEqual(tagged.service_build, RELEASE.build);
        assert.strictEqual(tagged.service_provider,'faster-ida');
        const lost = await change(() => publish(phone,0,0));
        assert.strictEqual(lost.service_build,RELEASE.build);
        assert(lost.available && !('source_w' in lost) && !('native_large' in lost));
        assert.strictEqual((await change(() => publish(phone,1088,480))).native_large,0);
        const second = await open('waze-on-cluster');
        assert.strictEqual((await change(() => publish(second,1632,720))).conflict,1);
        assert.strictEqual((await change(() => second.close())).source_w,1088);
        style.watchMapSource(false);
        await sync(style);
        publish(phone,1632,720);
        await sync(phone);
        await sync(style);
        assert.strictEqual(style.mapSource,null);
        assert.strictEqual((await change(() => style.watchMapSource())).source_h,720);
        assert.strictEqual((await change(() => phone.close())).available,0);
        style.close();
        assert.strictEqual(style.mapSource,null);
        const resumed = wait(style,'map_source');
        style.connect();
        assert.strictEqual((await resumed)[0].available,0);
        // Optional relay-only timing. Excludes phone decoding, display
        // presentation and the application's layout work. One change in flight.
        if (process.argv.includes('--time')) {
            const publisher = await open('waze-on-cluster');
            const samples = [];
            for (let i = 0; i < 1050; ++i) {
                const w = i % 2 ? 1632 : 1088, h = i % 2 ? 720 : 480;
                const next = wait(style,'map_source');
                const start = performance.now();
                publish(publisher,w,h);
                const [event] = await next;
                const elapsed = performance.now() - start;
                assert(event.source_w === w && event.source_h === h && event.native_large === i % 2);
                if (i >= 50) samples.push(elapsed);
            }
            samples.sort((a,b) => a-b);
            console.log({ samples:samples.length, medianMs:samples[499], p95Ms:samples[949],
                p99Ms:samples[989], maxMs:samples[999] });
        }
        console.log('Direct size, replay, deduplication, disconnect, stale state and conflicts passed');
    } finally {
        clearTimeout(timer);
        clients.forEach(client => client.close());
        service.stdin.end();
        await exited;
        fs.rmdirSync(dir);
    }
}
test().catch(e => { console.error(e); process.exitCode = 1; });
