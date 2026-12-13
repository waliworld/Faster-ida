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

// All legacy anchors round trip. Fine endpoints keep their exact offsets
// through size changes and use the applied rectangle for the media fit.
const fine = new WazeClusterControl({ log: { info() {}, warn() {}, error() {} } });
fine.canChooseShownOn = () => true;
const state = Object.assign({}, s, { target: 'panel', hosted: 0, hud: 0, layout_max: 4505,
    cluster_layout: 0, upper_panel: 0, fine_upper: 1, map_window: {x: 540, y: 200, w: 860, h: 380} });
for (let layout = 96; layout <= 4505; ++layout) {
    const msg = Object.assign({}, state, { fine_layout: layout });
    fine._onRender(msg);
    assert.strictEqual(fine.clusterLayout(), layout);
    assert.strictEqual(msg.upper_panel, 1);
    const n = layout - 96;
    assert.deepStrictEqual(fine.finePosition(), {x: n % 21, y: Math.floor(n / 21) % 21});
    assert.strictEqual(fine.clusterPlacement().step, Math.floor(n / 441));
}
const media = fine.mediaWindow(320, 180);
assert.deepStrictEqual(media, { target: 'panel', x: 632, y: 200, w: 676, h: 380 });
const changes = [];
fine.setClusterLayout = code => changes.push(code);
fine.moveMap('down');
fine.moveMap('right');
fine.moveMap('left');
fine.setClusterSizeStep(0);
fine.setClusterSizeStep(10);
assert.deepStrictEqual(changes, [4504, 536, 0]);
fine._onRender(Object.assign({}, s, { layout_max: 95, cluster_layout: 1 }));
fine.moveMap('down');
assert.strictEqual(changes.length, 3, 'no fine commands for old services');
fine.close();
console.log('All 4410 precise placements and fine media fit passed');

const info = [], changesMedia = [];
const player = new WazeClusterControl({ log: { info(m) { info.push(m); }, warn() {} } });
player.on('media-window', b => changesMedia.push(b));
const video = Object.assign({}, s, { hosted:1, service_implementation:'faster-ida', service_version:'1.16.20' });
player._onRender(video);
player._onRender(Object.assign({},video,{page:'other counters'}));
assert.deepStrictEqual(info,['phone map service faster-ida 1.16.20']);
assert.deepStrictEqual(changesMedia,[{target:'panel',x:480,y:78,w:960,h:540}]);
player._onRender(Object.assign({}, video, {reason:'hidden by the app it is shown in'}));
assert.strictEqual(changesMedia[1],null);
player._onRender(Object.assign({}, video, {map_window:{x:0,y:645,w:640,h:60}}));
assert.strictEqual(player.mediaWindow(320,180),null);
player._onRender(Object.assign({}, video, {target:'map', map_window:{x:0,y:0,w:1090,h:480}}));
assert.strictEqual(player.mapWindow(),null);
player.close();
console.log('Player aspect, status identity, invalidation and protected strip passed');
