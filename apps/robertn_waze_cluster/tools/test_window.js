// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const assert = require('assert');
const { WazeClusterControl } = require('../src/waze_cluster_control');
const c = new WazeClusterControl({ log: { info() {}, warn() {}, error() {} } });
const seen = [];
c.on('map-window', (v) => seen.push(v));
const s = { ev: 'status', cluster: 1, target: 'panel', map_window: { x: 144, y: 78, w: 1632, h: 540 } };
c._onRender(s);
c._onRender(JSON.parse(JSON.stringify(s)));
assert.strictEqual(seen.length, 1);
assert(Object.isFrozen(seen[0]));
assert.strictEqual(c.mapWindow().x, 144);
c._onRender(Object.assign({}, s, { map_held: 1 }));
assert.strictEqual(c.mapWindow(), null);
c._onRender(Object.assign({}, s, { map_window: { x: 100, y: 0, w: 1920, h: 1 } }));
assert.strictEqual(seen.length, 2);
c._onRender(s);
c.close();
assert.strictEqual(seen.length, 4);
assert.strictEqual(c.mapWindow(), null);
console.log('Window notifications and invalidation passed');

c._onRender(Object.assign({}, s, { upper_panel: 1, cluster_layout: 0,
    map_window: { x: 228, y: 0, w: 1464, h: 646 } }));
assert.deepStrictEqual(c.mediaWindow(1920, 646), { target: 'panel', x: 0, y: 0, w: 1920, h: 646 });
assert.deepStrictEqual(c.mediaWindow(1920, 1080), { target: 'panel', x: 386, y: 0, w: 1148, h: 646 });
for (let layout = 0; layout <= 95; ++layout) {
    c._onRender(Object.assign({}, s, { upper_panel: 1, cluster_layout: layout }));
    for (const [w, h] of [[1088,480], [1920,1080], [1920,646], [720,1280]]) {
        const b = c.mediaWindow(w, h);
        assert(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1920 && b.y + b.h <= 646);
        assert(Math.abs(b.w * h - b.h * w) <= Math.max(w, h) / 2);
    }
}
assert.strictEqual(c.mediaWindow(0, 1080), null);
c._onRender(Object.assign({}, s, { hosted: 1, map_window: { x: 500, y: 600, w: 300, h: 120 } }));
assert.deepStrictEqual(c.mediaWindow(200, 46), { target: 'panel', x: 550, y: 600, w: 200, h: 46 });
c._onRender(Object.assign({}, s, { map_held: 1 }));
assert.strictEqual(c.mediaWindow(1920, 646), null);
c.close();
