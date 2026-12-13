// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const assert = require('assert');
const api = require('../styles_integration');
const inventory = Object.keys(api.requires).map(id => ({ id, version: api.requires[id] }));
const cr = { ready: true, implementation: 'faster-ida', mapReady: true, verified: true, rendererVersion: '1.9.27', phoneVersion:'1.16.25' };
const status = { ev: 'status', service_implementation: 'faster-ida', service_version: '1.16.25' };
assert(!api.check(inventory, cr, status).verified);
const stamp = 'a'.repeat(40);
const stamped = Object.assign({},cr,{ provider:'faster-ida', buildId:stamp });
const active = Object.assign({},status,{ service_provider:'faster-ida', service_build:stamp });
assert(api.check(null, stamped, active).matchedBuild);
assert(!api.check(null, stamped, active).verified);
assert(!api.check(inventory, stamped, status).matchedBuild);
assert(!api.check(inventory, stamped, Object.assign({},active,{service_build:'b'.repeat(40)})).matchedBuild);
assert(!api.check(inventory, stamped, Object.assign({},active,{service_provider:'other'})).matchedBuild);
assert(api.check(inventory, stamped, active).verified);
assert(api.checkFamily('3.30.15', inventory, stamped, active).verified);
assert(!api.checkFamily('3.30.13', inventory, stamped, active).verified);
assert(!api.checkFamily(undefined, inventory, stamped, active).verified);
const withdrawn = Object.assign({}, stamped, {mapSource:{ev:'map_source',available:0}});
assert(!api.check(inventory, withdrawn, active).verified);
assert(!api.check(inventory.map(row => row.id === 'cluster-render' ?
    Object.assign({},row,{version:'1.9.28'}) : row), stamped, active).verified);
assert(!api.check(inventory, stamped, Object.assign({},active,{service_build:'b'.repeat(40)})).verified);
assert(!api.check(inventory, Object.assign({},stamped,{verified:false}), active).verified);
Object.assign(cr,stamped);
cr.mapSource = Object.assign({}, active, { ev:'map_source', available:1 });
assert(api.check(inventory, cr, null).verified);
cr.mapSource = { ev:'map_source', available:0, conflict:1 };
assert(!api.check(inventory, cr, status).verified);
cr.mapSource = null;
Object.assign(status,active);
const foreign = inventory.map(row => Object.assign({ repository:'other/source' },row));
assert(!api.check(foreign,cr,status).verified);
assert(!api.check(undefined, cr, status).verified);
assert(!api.check(inventory.slice(0,2), cr, status).verified);
assert(!api.check(inventory.concat(inventory), cr, status).verified);
assert(!api.check(inventory, Object.assign({}, cr, { ready: false }), status).verified);
assert(!api.check(inventory, Object.assign({}, cr, { implementation: 'other' }), status).verified);
assert(!api.check(inventory, cr, { ev: 'status', service_version: '9.9.9' }).verified);
for (const version of ['1.9.9','1.9.24-beta','',null,1]) {
    assert(!api.check(inventory, Object.assign({}, cr, { rendererVersion: version }), status).verified);
}

const sample = { source:'bmw-active-road', road:'A', at:100, valid:true, applies:true,
    conditional:false, value:55, unit:'MPH' };
const read = patch => api.activeLimit(Object.assign({},sample,patch), 'A', 110);
assert.deepStrictEqual(read({}), { value:55, unit:'MPH' });
assert.strictEqual(read({ unit:'KM_H' }).unit, 'KM_H');
for (const patch of [{ road:'B' }, { source:'camera' }, { at:111 }, { unit:null }, { valid:false },
    { conditional:true }, { applies:false }, { value:255 }, { value:-1 }, { value:0 }]) assert(!read(patch));
assert(!api.activeLimit(sample, 'A', 3100));
assert(!api.activeLimit(null, 'A', 110));

const event = { rows:[{ recommendedCarPositionLaneIndex:1, lanes:[
    { directionToFollow:'LEFT', additionalLaneInfo:'BUS', isHighlighted:true },
    { directionsToFollow:[1,5], directionToFollow:'RIGHT', otherDirections:[1,2] },
    { directionToFollow:6, isHighlighted:true }, { otherDirections:[5] }
] }] };
const row = api.lanes(event);
assert.deepStrictEqual(row.map(l => l.highlighted), [false,true,true,false]);
assert.deepStrictEqual(row[1].follow, ['RIGHT','STRAIGHT_ON']);
assert.deepStrictEqual(row[1].other, ['LEFT']);
assert(!api.lanes({ rows:[] }));
assert(!api.lanes({ rows:[{lanes:Array(17).fill({directionToFollow:1})}] }));
assert(!api.lanes({ rows:[{lanes:[null]}] }));
assert(!api.laneGeometry(row,64,48));
for (let i=1; i<=9; ++i) {
    const lanes = api.lanes({rows:[{lanes:Array(16).fill({directionToFollow:i, isHighlighted:true})}]});
    const g = api.laneGeometry(lanes,800,64);
    assert(g.positions.every(v => Number.isFinite(v) && Math.abs(v)<=1));
    assert(g.indices.every(v => v>=0 && v<g.positions.length/3));
    assert.strictEqual(g.colors.length*3, g.positions.length*4);
}
(async () => {
    const { ClusterRender } = require('../cluster_render_client');
    const client = new ClusterRender('test-map');
    client.ready = client.hostLayers = client.hostHide = client.mapReady = true;
    const sent = [], notices = [];
    client._send = m => sent.push(m);
    const gate = api.mapGate(client, (state,box) => notices.push([state,box]));
    assert(!gate.place('wide'));
    client.verified = true;
    const picture = placement_id => client._event({ev:'map_ready',target:'map',placement_id,x:100,y:60,w:900,h:360});
    gate.place('wide');
    gate.place('hidden');
    picture(1);
    gate.place('wide');
    picture(1);
    client.emit('hosting','map',{state:'waiting'});
    client.emit('hosting','map',{state:'live'});
    picture(2);
    picture(2);
    assert.deepStrictEqual(notices.map(n => n[0]), ['waiting','idle','waiting','ready']);
    assert.strictEqual(notices[3][1].w,900);
    gate.place('wide',{},5);
    await new Promise(resolve => setTimeout(resolve,20));
    assert.strictEqual(notices[5][0],'fallback');
    assert.strictEqual(sent.length,4);
    client.emit('hosting','map',{state:'waiting'});
    picture(3);
    assert.strictEqual(notices[6][0],'idle');
    client.mapReady = false;
    assert(gate.place('wide'));
    assert.strictEqual(notices[7][0],'fallback');
    gate.shutdown();
    assert(!gate.place('wide'));
    assert(!client.listenerCount('map_ready'));
    client.close();
    let callback, stops = 0;
    const results = [];
    const signals = { watch(iface, instance, handlers) {
        assert(iface.endsWith('.ProjectedModeGuiding') && instance === 'Main_Instance');
        callback = handlers.currentLaneGuiding;
        return { shutdown() { stops++; } };
    } };
    const sub = await api.watchLanes(signals,'phone', value => results.push(value));
    callback(event);
    callback(event);
    await sub.shutdown();
    callback(event);
    await sub.shutdown();
    assert.strictEqual(stops,1);
    assert.deepStrictEqual(results, [row,null]);
    console.log('Installation, service identity, lane geometry, withdrawal and road limit checks passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
