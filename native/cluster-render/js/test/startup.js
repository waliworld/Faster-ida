// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Real sockets and production clients. No car or phone connection.
const { ClusterRender, RELEASE } = require('../cluster_render_client');
const { once } = require('events');
const { spawn } = require('child_process');
const assert = require('assert');
const net = require('net'), path = require('path'), os = require('os'), fs = require('fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'faster-start-'));
const file = path.join(dir, 'renderer');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const good = { ev:'hello', proto:1, provider:'faster-ida', implementation:'faster-ida',
    renderer_version:RELEASE.renderer, build_id:RELEASE.build, capacity:1, host_layers:1, cutout:1, map_source:1 };
function wire(value) {
    const body = Buffer.from(JSON.stringify(value)), header = Buffer.alloc(5);
    header.writeUInt32LE(1 + body.length, 0);
    header[4] = 74;
    return Buffer.concat([header, body]);
}
function add(client, i, visible) {
    return client.effect({ target:'panel', z:i, w:16, h:16, contend:true, visible,
        fs:'void main(){gl_FragColor=vec4(' + i + '.0/100.0);}' });
}
async function handshake() {
    const server = net.createServer();
    server.listen(file);
    await once(server, 'listening');
    const c = new ClusterRender('style', file);
    for (let i = 1; i <= 48; ++i) add(c, i, true);
    c.watchMapSource();
    c.host('panel',{ target:'map', x:640, y:60, w:640, h:300, placement_id:42 });
    c.cutout('panel',{ x:0, y:628, w:1920, h:16 });
    const events = [];
    c.on('verified', () => events.push('verified'));
    c.on('ready', () => events.push('ready'));
    for (const delta of [{provider:undefined}, {provider:'legacy'}, {implementation:'another'}, {proto:2},
        {renderer_version:'1.9.26'}, {build_id:undefined}, {build_id:'e'.repeat(40)}]) {
        const link = once(server,'connection');
        c.connect();
        const [peer] = await link, chunks = [];
        peer.on('data', d => chunks.push(d));
        await wait(5);
        c.status();
        c.set(1,{x:15});
        const ended = once(peer,'end');
        const mismatch = once(c,'mismatch');
        peer.write(Buffer.concat([wire(Object.assign({},good,delta)),wire(good)]));
        await mismatch;
        await ended;
        const data = Buffer.concat(chunks);
        assert.strictEqual(data.length, data.readUInt32LE(0) + 4);
        assert.strictEqual(JSON.parse(data.slice(5)).op,'hello');
        assert(!c.ready && !c.verified && c.requestCapacity() === 0);
        c.close();
        peer.destroy();
    }
    assert.deepStrictEqual(events,[]);
    const link = once(server,'connection');
    c.connect();
    const [peer] = await link, chunks = [];
    peer.on('data', d => chunks.push(d));
    const ready = once(c,'ready');
    peer.write(wire(good).slice(0,8));
    await wait(5);
    c.set(1,{x:25});
    peer.write(wire(good).slice(8));
    await ready;
    assert.deepStrictEqual(events,['verified','ready']);
    const source = once(c,'map_source');
    peer.write(wire({ev:'map_source',available:1,service_version:RELEASE.phone,
        service_implementation:'faster-ida', service_provider:'faster-ida',
        service_build:'1'.repeat(40), source_w:1632, source_h:720}));
    assert.deepStrictEqual((await source)[0],{ev:'map_source',available:0,conflict:1});
    const end = once(peer,'end');
    c.close();
    await end;
    const data = Buffer.concat(chunks), layers = [], ops = [];
    for (let off = 0; off < data.length;) {
        const next = off + 4 + data.readUInt32LE(off);
        const msg = JSON.parse(data.slice(off+5,next));
        ops.push(msg.op);
        if (msg.op === 'layer') layers.push(msg);
        off = next;
    }
    for (const op of ['hello','watch_map_source','host','cutout'])
        assert.strictEqual(ops.filter(name => name === op).length,1);
    assert(ops.indexOf('host') > ops.lastIndexOf('layer'));
    assert.strictEqual(layers.length,48);
    assert.strictEqual(layers[0].x,25);
    peer.destroy();
    await new Promise(resolve => server.close(resolve));
}
async function capacity() {
    const host = spawn(process.argv[2],[file],{stdio:['pipe','pipe','ignore']});
    const exited = once(host,'exit');
    const c = new ClusterRender('style', file);
    try {
        await once(host.stdout,'data');
        c.connect();
        await once(c,'ready');
        const query = async follow => {
            const result = once(c,'capacity'), ticket = c.requestCapacity(follow);
            assert(ticket);
            const [r] = await result;
            assert.strictEqual(r.ticket,ticket);
            return r;
        };
        const free = await query(false);
        assert.strictEqual(free.hidden_free,80);
        assert.strictEqual(free.regular_add,64);
        add(c,1,true);
        await wait(300);
        for (let i = 2; i <= 25; ++i) add(c,i,false);
        const r = await query(true);
        assert.strictEqual(r.mine,25);
        assert.strictEqual(r.regular,1);
        assert.strictEqual(r.regular_free,63);
        assert.strictEqual(r.hidden_free,55);
        assert.strictEqual(r.regular_add,55);
        assert(r.waiting_shaders > 0);
        const [done] = await once(c,'capacity');
        assert.strictEqual(done.ticket,r.ticket);
        assert.strictEqual(done.waiting_shaders,0);
        assert.strictEqual(done.unattached_effects,0);
        assert.strictEqual(done.failed_layers,0);
        assert(done.pixel_bytes_free > 0);
        console.log('Seven incompatible peers blocked, 48 layers replayed once, hidden shader wait',r.waiting_shaders,'to 0');
    } finally {
        c.close();
        host.stdin.end();
        await exited;
    }
}
const timeout = setTimeout(() => { console.error('startup tests timed out'); process.exit(1); },15000);
handshake().then(capacity).then(() => { clearTimeout(timeout); fs.rmdirSync(dir); })
    .catch(e => { console.error(e); process.exit(1); });
