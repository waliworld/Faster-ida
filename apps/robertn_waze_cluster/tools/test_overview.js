// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const MguOverview = require('../src/mgu_overview.js');

function message(type, values) {
    const out = Buffer.alloc(8 + values.length * 4);
    out.writeUInt32LE(type, 0);
    out.writeUInt32LE(values.length * 4, 4);
    values.forEach((n, i) => out.writeUInt32LE(n, 8 + i * 4));
    return out;
}

// Inspect what goes to the GPU. A different percentage label alone used
// to satisfy the zoom check even though the schematic never changed.
function streetQuad(frame, boxes) {
    const [u, v, width, height] = boxes.streets;
    let offset = 0;
    while (offset < frame.length) {
        const op = frame.readUInt32LE(offset);
        if (op === 1) offset += 8;
        else if (op === 4) offset += 28;
        else {
            assert.strictEqual(op, 11);
            const count = frame.readUInt32LE(offset + 12);
            offset += 16;
            for (let n = 0; n < count; n++, offset += 32) {
                const q = Array.from({ length: 8 }, (_, i) => frame.readFloatLE(offset + i * 4));
                if (q[4] >= u && q[5] >= v && q[6] <= u + width && q[7] <= v + height) return q;
            }
        }
    }
    assert.fail('no streets in layout preview');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(ok) {
    const until = Date.now() + 2500;
    while (!ok()) {
        assert(Date.now() < until, 'renderer did not receive the expected messages');
        await sleep(10);
    }
}

async function main() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'woc-overview-test-'));
    const socketPath = path.join(dir, 'render.sock');
    const log = { warn: (msg) => console.error(msg) };
    const client = new MguOverview(log, [socketPath]);
    assert.strictEqual(await client.probe('maps-fixture'), false);
    let peer;
    let gated = false;
    const received = [];
    const server = net.createServer((s) => {
        peer = s;
        let input = Buffer.alloc(0);
        s.on('data', (chunk) => {
            input = Buffer.concat([input, chunk]);
            while (input.length >= 8 && input.readUInt32LE(4) + 8 <= input.length) {
                const type = input.readUInt32LE(0), len = input.readUInt32LE(4);
                const body = input.slice(8, 8 + len);
                input = input.slice(8 + len);
                received.push({ type, body });
                if (type === 1) {
                    assert(body.toString().startsWith('maps-fixture\0proto=mgu-render/1\0'));
                    const caps = message(0x4d520101, [1, 1, gated ? 4 : 0, 0, 0, 0, 0, 104, 82, 1796, 628]);
                    const ready = message(101, [4, 1920, 720, 0]);
                    s.write(caps.slice(0, 5));
                    s.write(Buffer.concat([caps.slice(5), ready]));
                }
            }
        });
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(socketPath, resolve));
    try {
        assert.strictEqual(await client.probe('maps-fixture'), false, 'a renderer without the foreground gate uses the settings menu');
        assert.deepStrictEqual(received.splice(0).map((p) => p.type), [1]);
        gated = true;
        assert.strictEqual(await client.probe('maps-fixture'), true);
        const view = { zoom: 100, state: 'Map active', hosted: true, size: 75, dx: -1, dy: 1 };
        client.update(view);
        client.update(view);
        await until(() => received.length >= 6);
        assert.deepStrictEqual(received.map((p) => p.type), [1, 0x4d520001, 2, 4, 7, 3]);
        const box = received[2].body;
        assert.deepStrictEqual([0, 4, 8, 12].map((at) => box.readUInt32LE(at)), [160, 82, 1600, 520]);
        assert(received[4].body.length < 4096, 'the overview has a small draw list');
        client.update(Object.assign({}, view, { zoom: 150 }));
        await until(() => received.filter((p) => p.type === 7).length === 2);
        const atlas = received[3].body;
        assert.strictEqual(atlas.length, 12 + atlas.readUInt32LE(4) * atlas.readUInt32LE(8));
        const [wide, close] = received.filter((p) => p.type === 7).map((p) => streetQuad(p.body, client.boxes));
        assert.deepStrictEqual(wide.slice(0, 4), [675 + 168 / 4, 149 + 73 * 3 / 4, 504, 219],
            'compact placement uses the service quarter offsets');
        assert.deepStrictEqual(close.slice(0, 4), wide.slice(0, 4), 'zoom keeps the window in place');
        for (const axis of [4, 5]) {
            assert(Math.abs(close[axis + 2] - close[axis] - (wide[axis + 2] - wide[axis]) / 1.5) < 0.001);
            assert(Math.abs(close[axis] + close[axis + 2] - wide[axis] - wide[axis + 2]) < 0.001);
        }
        assert.strictEqual(received.filter((p) => p.type === 4).length, 1, 'zoom reuses the preview atlas');
        await until(() => received.filter((p) => p.type === 3).length >= 2);
        assert.strictEqual(received.filter((p) => p.type === 7).length, 2, 'idle heartbeat does not send a new draw list');
        client.update(Object.assign({}, view, { state: 'Map off' }));
        client.update(Object.assign({}, view, { state: 'Paused for media' }));
        await until(() => received.filter((p) => p.type === 7).length === 4);
        const states = received.filter((p) => p.type === 7).slice(2);
        assert(!states[0].body.equals(states[1].body), 'video and off have distinct previews');
        for (const msg of states) assert.throws(() => streetQuad(msg.body, client.boxes), /no streets/);
        client.hide();
        await until(() => received.some((p) => p.type === 3 && p.body.readUInt32LE(0) === 0));
        assert.strictEqual(received.filter((p) => p.type === 7).length, 4, 'leaving the page hides the surface');
        const lost = new Promise((resolve) => client.once('ready', resolve));
        peer.destroy();
        assert.strictEqual(await lost, false, 'a renderer disconnect falls back to settings');
        console.log('GPU overview passed on the drawing socket');
    } finally {
        client.close();
        await new Promise((resolve) => server.close(resolve));
        fs.rmdirSync(dir);
    }
}

main().catch((error) => { console.error(error.stack); process.exitCode = 1; });
