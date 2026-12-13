// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/**
 * Offline check of the app's full-screen page (src/mgu_page.js) and its
 * atlases (tools/page_atlas.py):
 *
 *   node tools/test_fullpage.js
 *
 * The atlases: one for the shapes and one for every language and English,
 * each 1024 wide and at most 512 rows, with every word of
 * tools/page_words.json. The drawing: in every state, tab and language the
 * page asks the atlas for nothing it lacks, uses only three operations
 * (clear, rounded rectangle, atlas quads), keeps every word and target on the page, and
 * lists no two targets over one another. The renderer: nothing is sent to
 * one that cannot run the page (no touch, no foreground gate, another
 * screen); to one that can, the layer mode, the whole screen as its place,
 * both atlases, then on show a frame, the claim of the whole page, SHOW and
 * the controller's grab; an unchanged state sends no frame; a tap, the knob,
 * its press and its pushes choose and move as the page says; hide lets the
 * controller go; a renderer that leaves is reported.
 */
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const MguPage = require('../src/mgu_page.js');
const i18n = require('../src/i18n.js');
const fixtures = require('./page_fixtures.js');

const HERE = path.join(__dirname, '..');
const PAGE_DIR = path.join(HERE, 'package', 'config', 'page');
const SPEC = JSON.parse(fs.readFileSync(path.join(__dirname, 'page_words.json'), 'utf8'));
const { width: WIDTH, height: HEIGHT } = MguPage.SIZE;
const TABS = ['cluster', 'map', 'card', 'general'];
let checks = 0;
const ok = (cond, msg) => { checks++; assert(cond, msg); };
const eq = (got, want, msg) => { checks++; assert.deepStrictEqual(got, want, msg); };

/* ---- the atlases ---- */
const codes = ['en'].concat(i18n.codes());
eq(fs.readdirSync(PAGE_DIR).sort(), codes.concat('shapes').map((c) => c + '.bin').sort(), 'one atlas a language, English and the shapes');
const wanted = [];
Object.keys(SPEC.words).forEach((style) => SPEC.words[style].forEach((w) => wanted.push(style + ':' + w)));
Object.keys(SPEC.glyphs).forEach((style) => SPEC.glyphs[style].split('').forEach((c) => wanted.push(style + ':' + c)));
const ids = new Set();
codes.concat('shapes').forEach((code) => {
    const a = MguPage.readAtlas(fs.readFileSync(path.join(PAGE_DIR, code + '.bin')));
    ok(a.width === 1024 && a.height <= 512 && a.pixels.length === a.width * a.height, `${code}: 1024 wide, at most 512 rows`);
    ok(a.id % 2 === 1 && a.id !== 1, `${code}: an id of its own (not 1, the removed Layout preview's, which a renderer may still hold)`);
    if (code === 'shapes') {
        const boxes = Object.values(a.boxes);
        boxes.forEach(([x, y, w, h], i) => {
            boxes.slice(i + 1).forEach(([l, t, sw, sh]) =>
                ok(l >= x + w + 2 || x >= l + sw + 2 || t >= y + h + 2 || y >= t + sh + 2,
                    'clear filtering margin between preview sprites'));
        });
    }
    ids.add(a.id);
    Object.keys(a.boxes).forEach((k) => {
        const [x, y, w, h] = a.boxes[k];
        ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= a.width && y + h <= a.height, `${code}: ${k} inside the atlas`);
    });
    if (code !== 'shapes') eq(wanted.filter((k) => !a.boxes[k]), [], `${code}: every word of page_words.json`);
});
// fr and fr-CA may say the same; every other file is its own atlas
ok(ids.size >= codes.length - 2, 'atlases are told apart by id');
MguPage.OWN_WORDS().forEach((w) => ok(wanted.indexOf('label:' + w) >= 0, `"${w}" is one of the page's words`));

/* ---- the drawing ---- */
function ops(frame) {
    const out = [];
    eq(frame.readUInt32LE(0), 7, 'a frame');
    eq(frame.readUInt32LE(4), frame.length - 8, 'its length');
    let at = 8;
    while (at < frame.length) {
        const op = frame.readUInt32LE(at);
        if (op === 1) {
            out.push({ op });
            at += 8;
        } else if (op === 4) {
            out.push({ op, x: frame.readFloatLE(at + 4), y: frame.readFloatLE(at + 8), w: frame.readFloatLE(at + 12), h: frame.readFloatLE(at + 16) });
            at += 28;
        } else if (op === 11) {
            const count = frame.readUInt32LE(at + 12), atlas = frame.readUInt32LE(at + 4);
            ok(count > 0, 'an atlas operation with quads');
            at += 16;
            for (let n = 0; n < count; n++, at += 32) {
                out.push({ op, atlas, x: frame.readFloatLE(at), y: frame.readFloatLE(at + 4), w: frame.readFloatLE(at + 8), h: frame.readFloatLE(at + 12) });
            }
        } else {
            assert.fail('an operation the page does not use: ' + op);
        }
    }
    return out;
}

codes.forEach((code) => {
    const atlas = fixtures.atlas(code);
    const asked = new Set();
    const seen = { boxes: new Proxy(atlas.boxes, { get: (boxes, k) => { if (typeof k === 'string' && !boxes[k]) asked.add(k); return boxes[k]; } }),
        ids: atlas.ids, scale: atlas.scale, parts: atlas.parts };
    Object.keys(fixtures.STATES).forEach((state) => TABS.concat('options').forEach((tab) => {
        const where = `${code} ${state} ${tab}`;
        const made = MguPage.compose(fixtures.STATES[state](), { tab, focus: 'tab:' + tab, showFocus: true, pressed: null }, seen);
        ok(made.frame.length < 8192, `${where}: a small draw list (${made.frame.length} bytes)`);
        ops(made.frame).forEach((o) => {
            if (o.op === 1) return;
            // (the focus ring reaches 5 px past its target)
            ok(o.x >= -6 && o.y >= -6 && o.x + o.w <= WIDTH + 6 && o.y + o.h <= HEIGHT + 6 && o.w > 0 && o.h > 0,
                `${where}: everything on the page (${JSON.stringify(o)})`);
            if (o.op === 11) ok(atlas.ids.indexOf(o.atlas) >= 0, `${where}: quads of the page's atlases`);
        });
        made.targets.forEach((r, i) => {
            ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= WIDTH && r.y + r.h <= HEIGHT && r.w >= 56 && r.h >= 32, `${where}: ${r.id} can be touched`);
            made.targets.slice(i + 1).forEach((q) => ok(q.id === r.id || r.x + r.w <= q.x || q.x + q.w <= r.x || r.y + r.h <= q.y || q.y + q.h <= r.y,
                `${where}: ${r.id} and ${q.id} do not overlap`));
        });
        ok(TABS.every((x) => made.targets.some((r) => r.id === 'tab:' + x)), `${where}: the tabs`);
        ok(made.targets.some((r) => r.id === 'list') === (tab === 'general' && state !== 'handoff'),
            `${where}: the settings list is one button on "General", and on no other tab`);
    }));
    eq(Array.from(asked), [], `${code}: nothing asked of the atlas that it lacks`);
});

/* what can be chosen follows the state */
{
    const atlas = fixtures.atlas('en');
    const targets = (state, tab) => MguPage.compose(fixtures.STATES[state](), { tab, focus: null, showFocus: false, pressed: null }, atlas)
        .targets.filter((r) => r.action).map((r) => r.id);
    const pageWide = ['tab:cluster', 'tab:map', 'tab:card', 'tab:general'];
    eq(targets('map', 'cluster'), pageWide.concat(['source:full', 'source:off', 'hud', 'options']), 'the map shows: the whole panel, off and the HUD can be chosen');
    eq(targets('hosted', 'cluster'), pageWide.concat(['source:off', 'hud', 'options']), 'in a style\'s window the whole panel is not on offer');
    eq(targets('video', 'cluster'), pageWide.concat(['source:map', 'source:full', 'source:off', 'hud', 'options']), 'a media source holds the map: its row shows, and is no button');
    eq(targets('connecting', 'cluster'), pageWide.concat(['options']), 'native controls are available before the service has spoken');
    eq(targets('off', 'map'), pageWide, 'off: nothing of the map to set');
    eq(targets('hudError', 'cluster'), pageWide.concat(['source:full', 'source:off', 'options']), 'the HUD disabled after errors is no switch');
    ok(targets('map', 'map').indexOf('position:4') >= 0 && targets('full', 'map').indexOf('position:4') < 0, 'at full size the map cannot be moved');
    eq(targets('map', 'general'), pageWide.concat(['unpatch:carplay', 'phoneSize:1', 'patch:aa', 'own', 'logs', 'list']),
        'General: only what a patch\'s state allows, a driver\'s own settings, the logs and the list');
    eq(targets('fine', 'map').filter(id => id.startsWith('move:')), ['move:left', 'move:up', 'move:down', 'move:right'], 'all four fine actions');
    eq(targets('fine', 'options').filter(id => id.startsWith('preset:')), ['preset:70', 'preset:85', 'preset:100'], 'three complete presets');
    ok(targets('fine', 'options').includes('beem') && targets('fine', 'cluster').includes('source:fit'), 'handoff and fit are usable');
    const large = fixtures.merge(fixtures.base(), { general: { phoneSize: { large: true, can: true, received: 1632 } } });
    const sizeActions = () => MguPage.compose(large, {tab: 'general'}, atlas).targets.filter(r => r.action === 'phoneSize').map(r => r.value);
    eq(sizeActions(), [false], 'Native Large can return to the standard size');
    large.general.phoneSize.can = false;
    eq(sizeActions(), [], 'a pending change prevents a second size request');
    large.general.phoneSize = null;
    eq(sizeActions(), [], 'a previous service offers no extra size');
    const waiting = fixtures.merge(fixtures.base(), { general: { restart: { can: true } } });
    ok(MguPage.compose(waiting, { tab: 'general', focus: null, showFocus: false, pressed: null }, atlas).targets
        .some((r) => r.id === 'restart' && r.action === 'restart'), 'a change that waits for a restart: its button, only then');
    const a = MguPage.compose(fixtures.STATES.map(), { tab: 'cluster', focus: null, showFocus: false, pressed: null }, atlas).frame;
    const b = MguPage.compose(fixtures.STATES.map(), { tab: 'cluster', focus: null, showFocus: false, pressed: null }, atlas).frame;
    ok(a.equals(b), 'the same state draws the same frame');
}

/* ---- the renderer ---- */
function message(type, values) {
    const out = Buffer.alloc(8 + values.length * 4);
    out.writeUInt32LE(type, 0);
    out.writeUInt32LE(values.length * 4, 4);
    values.forEach((n, i) => out.writeUInt32LE(n, 8 + i * 4));
    return out;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what, test) {
    const end = Date.now() + 2500;
    while (!test()) {
        assert(Date.now() < end, 'waited in vain for ' + what);
        await sleep(5);
    }
}

async function main() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'woc-page-test-'));
    const socketPath = path.join(dir, 'render.sock');
    const log = { warn: (msg) => console.error(msg), info: () => {} };
    const page = new MguPage(log, [socketPath]);
    eq(await page.probe('maps-fixture'), false, 'no renderer: no page');
    let peer = null, caps = 7, screen = [1920, 720], touch = 1;
    eq(page.report().status, 'no-socket', 'no renderer is distinguishable from a controller busy elsewhere');
    let received = [], reply = 'normal';
    const server = net.createServer((s) => {
        peer = s;
        let input = Buffer.alloc(0);
        s.on('error', () => {});
        s.on('data', (chunk) => {
            input = Buffer.concat([input, chunk]);
            while (input.length >= 8 && input.readUInt32LE(4) + 8 <= input.length) {
                const type = input.readUInt32LE(0), len = input.readUInt32LE(4);
                const body = input.slice(8, 8 + len);
                input = input.slice(8 + len);
                received.push({ type, body });
                if (type === 1) {
                    assert(body.toString().startsWith('maps-fixture\0proto=mgu-render/1\0'));
                    const capabilities = message(0x4d520101, [1, 1, caps, 0, 0, 0, 0, 104, 82, 1796, 628]);
                    const ready = message(101, [4, screen[0], screen[1], touch]);
                    if (reply === 'silent') continue;
                    if (reply === 'no-caps') { s.write(ready); continue; }
                    if (reply === 'late') {
                        s.write(ready);
                        setTimeout(() => { if (!s.destroyed) s.write(capabilities); }, 470);
                        continue;
                    }
                    const hello = Buffer.concat([capabilities, ready]);
                    s.write(hello.slice(0, 7));
                    s.write(hello.slice(7));
                }
            }
        });
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(socketPath, resolve));
    const types = () => received.map((m) => m.type);
    const touchAt = (phase, x, y) => {
        const m = Buffer.alloc(20);
        m.writeUInt32LE(105, 0); m.writeUInt32LE(12, 4); m.writeUInt32LE(phase, 8); m.writeFloatLE(x, 12); m.writeFloatLE(y, 16);
        peer.write(m);
    };
    let knob = 100;
    const controller = (turn, push, tilt) => {
        knob = (knob + turn) & 0xffff;
        const m = Buffer.alloc(16);
        m.writeUInt32LE(0x4d520103, 0); m.writeUInt32LE(8, 4);
        m[9] = knob >> 8; m[10] = knob & 255; m[11] = push; m[12] = tilt;
        peer.write(m);
    };
    try {
        /* a renderer that cannot run the page gets nothing but the hello */
        for (const [c, sc, t, why] of [[3, [1920, 720], 1, 'foreground'],
            [7, [1920, 720], 0, 'touch-routing'], [7, [2880, 960], 1, 'screen']]) {
            caps = c; screen = sc; touch = t; received = [];
            eq(await page.probe('maps-fixture'), false, why + ': no page');
            await sleep(20);
            eq(types(), [1], why + ': nothing sent after the hello');
            eq(page.report().status, why, 'report why the list opens');
            ok(page.why, 'the reason has a human-readable label');
            ok(!page.ready && !page.socket, why + ': the connection is let go');
        }
        caps = 7; screen = [1920, 720]; touch = 1; received = [];
        for (const test of ['silent', 'no-caps']) {
            received = [];
            reply = test;
            eq(await page.probe('maps-fixture'), false, 'missing replies time out');
            eq(page.report().status, test === 'silent' ? 'timeout' : test, 'which reply was missing');
            eq(types(), [1], 'nothing drawn on an incomplete handshake');
        }
        reply = 'late';
        const slow = page.probe('maps-fixture');
        eq(slow, page.probe('maps-fixture'), 'one handshake when the tile and visibility event race');
        eq(await slow, true, 'READY first and capabilities after the old 400 ms deadline');
        ok(page.report().ms >= 400, 'the report includes the wait');
        page.close();
        const stale = page.probe('maps-fixture');
        await sleep(25);
        page.close();
        reply = 'normal';
        caps = 5;
        received = [];
        eq(await page.probe('maps-fixture'), true, 'touch with foreground works without the knob');
        eq(await stale, false, 'closing during launch cancels that visit');
        eq(page.report().status, 'touch', 'a late reply cannot replace the current session');
        eq(page.why, null, 'touch-only is a working page');
        page.show(fixtures.STATES.map());
        await until('touch-only display', () => types().includes(3));
        ok(!types().includes(0x4d520002), 'never grab a missing controller');
        const hit = page.targets.find((r) => r.id === 'tab:map');
        touchAt(1, hit.x + 10, hit.y + 10);
        touchAt(3, hit.x + 10, hit.y + 10);
        await until('touch before the controller', () => page.ui.tab === 'map');
        controller(1, 1, 0);
        await sleep(40);
        ok(!page.ui.showFocus, 'no controller input without the grab');
        const primary = page.socket;
        await until('unsuccessful controller retry', () => page.retries === 1 && !page.pending && page.retryTimer);
        ok(page.visible && page.socket === primary, 'a failed retry keeps the touch page');
        const heartbeats = received.filter((m) => m.type === 0x4d520002);
        ok(heartbeats.length && heartbeats.every((m) => !m.body.readUInt32LE(0)),
            'touch-only sends the idle heartbeat without ever requesting the controller');
        eq(received.filter((m) => m.type === 3).length, 1, 'idle does not raise the app again');
        page.hide();
        ok(!page.retryTimer && !page.grabbing, 'a hidden page stops retries');
        page.close();
        await sleep(40);
        received = [];
        eq(await page.probe('maps-fixture'), true, 'second touch-only session');
        page.show(fixtures.STATES.map());
        await until('shown before retry', () => types().includes(3));
        caps = 7;
        const old = page.socket;
        await until('controller acquired', () => page.grabbing && types().includes(0x4d520002));
        ok(page.visible && page.socket !== old && old.destroyed, 'controller promoted and previous connection closed');
        eq(page.ui.tab, 'map', 'no navigation reset on acquiring the controller');
        eq(page.report().status, 'ready', 'successful upgrade reported');
        eq(page.report().retries, 1, 'only one retry was required');
        page.close();
        await sleep(40);
        received = [];
        page.ui.tab = 'cluster';
        page.ui.focus = null;
        const events = [];
        page.on('action', (name, value) => events.push([name, value]));
        page.on('back', () => events.push(['back']));
        page.on('logs', () => events.push(['logs']));
        page.on('ready', (ready) => events.push(['ready', ready]));
        eq(await page.probe('maps-fixture'), true, 'a renderer with touch, both gates and the iDrive 7 screen: the page');
        await until('the atlases', () => types().filter((x) => x === 4).length === 2);
        eq(types(), [1, 0x4d520001, 2, 4, 4], 'hello, layer mode, place, the two atlases');
        const place = received[2].body;
        eq([place.readInt32LE(0), place.readInt32LE(4), place.readInt32LE(8), place.readInt32LE(12)], [0, 0, 1920, 720], 'the whole screen');
        ok(Math.abs(place.readFloatLE(16) - 1.2) < 1e-6 && place.readFloatLE(20) === 0 && place.readFloatLE(24) === 0, '1.2 screen px a page px, from the corner');
        received.slice(3).forEach((m) => {
            const [, w, h] = [m.body.readUInt32LE(0), m.body.readUInt32LE(4), m.body.readUInt32LE(8)];
            ok(w === 1024 && h <= 512 && m.body.length === 12 + w * h, 'an atlas with its pixels');
        });
        eq(events, [['ready', true]], 'ready is told');

        /* shown */
        received = [];
        const model = fixtures.STATES.map();
        page.show(model);
        await until('the page shown', () => types().indexOf(0x4d520002) >= 0);
        eq(types(), [7, 9, 3, 0x4d520002], 'a frame, the claim, SHOW, the grab');
        const claim = received[1].body;
        eq([claim.readUInt32LE(0), claim.readFloatLE(4), claim.readFloatLE(8), claim.readFloatLE(12), claim.readFloatLE(16)], [1, 0, 0, 1600, 600], 'touch anywhere on the page is the page\'s');
        eq(received[2].body.readUInt32LE(0), 1, 'SHOW 1');
        eq(received[3].body.readUInt32LE(0), 1, 'the controller held');
        received = [];
        page.update(fixtures.STATES.map());
        await sleep(30);
        eq(types().filter((x) => x === 7), [], 'the same state: no frame');
        page.update(fixtures.merge(fixtures.STATES.map(), { map: { zoom: { v: 130 } }, sketch: { zoom: 130 } }));
        await until('a frame for the change', () => types().indexOf(7) >= 0);
        page.update(model);

        /* touch */
        const row = (id) => page.targets.find((r) => r.id === id);
        const tap = async (id) => {
            const r = row(id);
            assert(r, id + ' can be touched');
            touchAt(1, r.x + r.w / 2, r.y + r.h / 2);
            touchAt(3, r.x + r.w / 2, r.y + r.h / 2);
            await sleep(40);
        };
        events.length = 0;
        await tap('source:full');
        eq(events, [['source', 'full']], 'a tap on Full screen asks for it');
        events.length = 0;
        const full = row('source:full');
        touchAt(1, full.x + 10, full.y + 10);
        touchAt(2, 1500, 300);
        touchAt(3, 1500, 300);
        await sleep(40);
        eq(events, [], 'a finger that slid off chooses nothing');
        received = [];
        await tap('tab:map');
        eq(events, [], 'a tab is the page\'s own');
        eq(page.ui.tab, 'map', 'the Map display tab');
        ok(types().indexOf(7) >= 0, 'drawn');
        await sleep(150);
        events.length = 0;
        await tap('zoom:up');
        await sleep(150);
        await tap('zoom:down');
        await tap('shape:3');
        await tap('position:5');
        await tap('reset');
        eq(events, [['zoom', 1], ['zoom', -1], ['shape', 3], ['position', 5], ['reset', undefined]], 'the map\'s controls');
        await tap('tab:card');
        events.length = 0;
        await tap('card:top');
        await tap('cardSize:up');
        await tap('cardAlign:0');
        await tap('guide');
        await tap('example');
        eq(events, [['card', 'top'], ['cardSize', 1], ['cardAlign', 0], ['guide', undefined], ['example', undefined]], 'the turn card\'s controls');
        await tap('tab:cluster');
        events.length = 0;
        await tap('hud');
        await tap('tab:general');
        await tap('phoneSize:1');
        await tap('unpatch:carplay');
        await tap('patch:aa');
        await tap('own');
        await tap('logs');
        await tap('list');
        eq(page.ui.tab, 'options', 'All options stays in the app');
        const oldList = page.targets.find((r) => r.id === 'classic');
        ok(oldList, 'a separate native list link remains');
        await sleep(460);
        await tap('classic');
        eq(events, [['hud', undefined], ['phoneSize', true], ['unpatch', 'carplay'], ['patch', 'aa'], ['own', undefined], ['logs'], ['back']],
            'the HUD switch; General: the patches, a driver\'s own settings, the logs and the way to the list');
        await tap('tab:cluster');

        /* the controller */
        events.length = 0;
        controller(0, 0, 0);
        await sleep(20);
        ok(!page.ui.showFocus, 'the controller at rest shows nothing');
        controller(1, 0, 0);
        await until('the focus shown', () => page.ui.showFocus);
        const order = page.targets.map((r) => r.id);
        const start = order.indexOf(page.ui.focus);
        ok(start >= 0, 'the first turn shows where the controller is');
        controller(1, 0, 0);
        await until('a step on', () => page.ui.focus === order[start + 1]);
        controller(-1, 0, 0);
        await until('a step back', () => page.ui.focus === order[start]);
        controller(-40, 0, 0);
        await until('the first target', () => page.ui.focus === order[0]);
        eq(order[0], 'tab:cluster', 'turned far left: the first tab');
        controller(0, 0, 7);       // pushed down
        await until('pushed down', () => /^source:/.test(page.ui.focus));
        controller(0, 0, 0);
        const before = page.ui.focus;
        controller(0, 0, 4);
        await until('pushed right again', () => page.ui.focus === 'hud');
        ok(before !== 'hud', 'from the choices to the HUD switch');
        controller(0, 1, 0);       // pressed
        await until('pressed', () => events.length === 1);
        eq(events, [['hud', undefined]], 'a press chooses');
        controller(0, 1, 0);
        controller(0, 0, 0);
        await sleep(30);
        eq(events.length, 1, 'held down is one press');
        controller(0, 0, 10);      // pushed left, to the choices
        await until('pushed left', () => /^source:/.test(page.ui.focus));
        controller(0, 0, 0);
        const edge = page.ui.focus;
        controller(0, 0, 10);      // and left again, off the edge
        await sleep(30);
        ok(events.length === 1 && page.ui.focus === edge, 'pushed left at the edge: it stays (the first page has nothing behind it)');
        controller(0, 15, 15);
        await sleep(20);
        eq(events.length, 1, 'no controller behind the message: nothing');

        const index = page.targets.findIndex((r) => r.id === edge);
        controller(1, 15, 15);
        await until('valid knob step with no press or tilt reading', () => page.ui.focus === page.targets[index + 1].id);
        const focus = page.ui.focus;
        const counter = knob;
        knob = 0xffff;
        controller(0, 15, 15);
        knob = counter;
        controller(0, 0, 0);
        await sleep(30);
        eq(page.ui.focus, focus, 'invalid counter is ignored');
        /* a finger hides the controller's ring again */
        touchAt(1, 5, 590);
        await until('the ring gone', () => !page.ui.showFocus);
        touchAt(3, 5, 590);

        /* not in front for a while: the controller is the HMI's again; back in front, the page's */
        received = [];
        peer.write(message(0x4d520102, [0, 0, 0]));
        await until('the grab let go', () => received.some((m) => m.type === 0x4d520002 && m.body.readUInt32LE(0) === 0));
        received = [];
        peer.write(message(0x4d520102, [0, 1, 1]));
        await until('the grab taken again', () => received.some((m) => m.type === 0x4d520002 && m.body.readUInt32LE(0) === 1));

        /* hidden */
        received = [];
        page.hide();
        await until('hidden', () => types().indexOf(3) >= 0);
        eq(received.filter((m) => m.type === 0x4d520002 || m.type === 3).map((m) => [m.type, m.body.readUInt32LE(0)]),
            [[0x4d520002, 0], [3, 0]], 'the controller let go, then SHOW 0');
        received = [];
        await sleep(650);
        eq(types(), [], 'hidden: no heartbeat, no grab');
        page.show(model);
        await until('shown again', () => types().indexOf(3) >= 0);
        ok(types().indexOf(7) >= 0 && types().indexOf(4) < 0, 'shown again: a frame, no atlas a second time');

        /* the renderer leaves */
        events.length = 0;
        peer.destroy();
        await until('told', () => events.length === 1);
        eq(events, [['ready', false]], 'a renderer that leaves is reported');
        ok(!page.ready && !page.visible, 'and the page is down');
    } finally {
        page.close();
        server.close();
        if (peer) peer.destroy();
        fs.rmSync(dir, { recursive: true, force: true });
    }
    console.log(`full-screen page: ${codes.length} languages, ${checks} checks pass`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
