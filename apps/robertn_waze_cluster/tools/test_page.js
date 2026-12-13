// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Robert Nisipeanu
'use strict';
/**
 * Runs the app's source modules (mgu-app.json, the entry first) against
 * a fake SDK and HMI built from the shipped uiDescription.json, with its two
 * sockets pointed at tools/fakes.js.
 *
 *   node tools/build.js && node tools/test_page.js
 *   node tools/test_page.js --input    # page, display and services connected
 *
 * Covers: XML and metadata order, first-screen layout states, HUD controls,
 * profile and phone controls, CarPlay and Android Auto states, and the
 * conditional Wi-Fi and restart rows.
 * CarPlay Wi-Fi: 5 GHz, and 2.4 GHz with the line to turn the iPhone's Wi-Fi
 * off and on, neither while patchd does not know the band; CarPlay's
 * Patch button
 * enabled only while unpatched and CarPlay's Remove patch button only while patched;
 * pressing every button sends the render nothing; Android Auto's Status,
 * Zoom and the Hide phone's turn card checkbox; info rows as Name: Value;
 * the Cluster map row in General; Hide BMW's turn box ticked as the render
 * reports, each press one guide command to the render, greyed and unticked,
 * its label kept, while the cluster renderer holds the box shown; Show on,
 * a drop-down of Cluster, HUD, both and Off in General, Cluster by default,
 * each pick through the render and patchd, the display turned on first;
 * Off from the cluster and from both, Cluster map and HUD map Off, the HUD's
 * rows and the turn box greyed, Off also for a render on neither; the HUD
 * off by default, its size slider and position
 * buttons greyed (a greyed slider turned goes back), the slider a 5 % step
 * a turn, Disabled after errors with the slider and position buttons
 * greyed; Keep HUD map over BMW's pop-ups, a checkbox under HUD map,
 * unticked by default, each press one command to the render and one save,
 * ticked as the render reports, greyed with the size slider and for a render
 * without the setting; Own settings for this driver, a checkbox under Show on, greyed
 * while no driver profile is detected, ticked for a profile with its own
 * map settings, a switch of profile moving the render to that profile's
 * (or the shared) settings, unticked the shared ones back; no label greyed (the HMI's labels have no setEnabled, its
 * drop-downs and sliders only the property);
 * hiding the page closes both sockets; a page opened again reads the
 * render's current state; a pending patch, from the daemon and, before the
 * daemon runs, from its marker; a failed restart on the restart's own line,
 * CarPlay's line unchanged; the restart press restarts once, a greyed
 * button pressed sends nothing. The Logs
 * page: Start capture and the Capture row on it; Logs opens it (a child of the
 * main page), moving there keeps the app shown and its sockets open, it
 * holds the logs socket while shown; Save logs saves once and lists the
 * archive; the address shows as text and as a QR code, a new code replacing
 * the old one when the address changes and a blank one without an address;
 * back from an overlay on the Logs page, the logs socket opens again; a tile
 * launch after leaving on the Logs page opens none. The display language,
 * from HMIContext: a change writes the rows of both pages again in its
 * words, English for a word it lacks, and English again after.
 */
const assert = require('assert');
const EventEmitter = require('events');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { FakeRender, FakePatch, FakeLogs, RENDER_FPS } = require('./fakes.js');
const { RENDER_PATH, PATCH_PATH, PENDING_PATH, SIZE, HUD_SIZE_STEPS } = require('../src/waze_cluster_control.js');
const { LOGS_PATH } = require('../src/logs_control.js');

const MANIFEST = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'mgu-app.json'), 'utf8'));
const PKG = path.join(__dirname, '..', MANIFEST.tree);
const UI_DIR = path.join(PKG, 'rhmiData', 'uiDescriptions', 'ID7');
const UI = JSON.parse(fs.readFileSync(path.join(UI_DIR, 'uiDescription.json'), 'utf8'));
const XML = fs.readFileSync(path.join(UI_DIR, 'application.xml'), 'utf8');
const APP_JSON = JSON.parse(fs.readFileSync(path.join(PKG, 'rhmiData', 'application.json'), 'utf8'));

/* short: macOS limits a socket path to 104 bytes */
const RSOCK = `/tmp/woc-pr-${process.pid}.sock`;
const PSOCK = `/tmp/woc-pp-${process.pid}.sock`;
const PENDING = `/tmp/woc-ppend-${process.pid}.json`;
const LSOCK = `/tmp/woc-pl-${process.pid}.sock`;
const SOCKETS = { [RENDER_PATH]: RSOCK, [PATCH_PATH]: PSOCK, [LOGS_PATH]: LSOCK };
const realConnect = net.connect;
const exit = process.exit.bind(process);
net.connect = (p, ...rest) => realConnect.call(net, SOCKETS[p] || p, ...rest);
const realRead = fs.readFileSync;
fs.readFileSync = (p, ...rest) => realRead.call(fs, p === PENDING_PATH ? PENDING : p, ...rest);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function until(what, check) {
    const deadline = Date.now() + 2000;
    return new Promise((resolve, reject) => {
        const poll = () => {
            if (check()) resolve();
            else if (Date.now() > deadline) reject(new Error(`timed out waiting for ${what}`));
            else setTimeout(poll, 10);
        };
        poll();
    });
}

/* ---- fake HMI, from the shipped uiDescription ----------------------------- */

class FakeComponent extends EventEmitter {
    constructor(id, desc) {
        super();
        this.id = Number(id);
        this.desc = desc;
        this.text = null;
        this.cells = {};
        this.enabled = null;
        this.visible = (desc && desc.properties && desc.properties.Visible) ? desc.properties.Visible.value === 1 : null;
        this.enabledSeen = new Set();
        this.ticks = [];
        const type = desc && desc.type;
        if (type === 'label') {
            this.setEnabled = undefined;   /* the HMI greys no label */
        }
        /* the oap-sdk's DropDown and Slider: no setEnabled or setVisible, only
         * setProperty; the HMI moves their value itself, the SDK writing it */
        if (type === 'dropDownMenu' || type === 'slider') {
            this.setEnabled = this.setVisible = undefined;
        }
        if (type === 'dropDownMenu') {
            this.on('action', ({ row }) => { this.cells.SelectedItem = row; });
        }
        if (type === 'slider') {
            this._step = 0;
            this.on('action', ({ subType }) => this.setStepValue(this.cells['0:Value'] + (subType === 4 ? 1 : -1)));
        }
    }
    getId() { return this.id; }
    setValue(...args) {
        const [row, cell, value] = args.length === 3 ? [null, ...args] : args;
        this.cells[row == null ? cell : `${row}:${cell}`] = value;
        if (cell === 'eParam_RowSelected') {
            this.selected = value;
            this.ticks.push(value);
        } else if (this.desc.type !== 'dropDownMenu' && (this.desc.type !== 'slider' || cell === 'TextDescription')) {
            this.text = value;
        }
        return Promise.resolve();
    }
    /* the SDK's Slider: held between its ends, 'changed' when it moves */
    setStepValue(v) {
        const row = this.desc.rows[0];
        const value = Math.max(row.MinValue.value, Math.min(row.MaxValue.value, v));
        if (value !== this._step) {
            this._step = value;
            this.emit('changed', value);
        }
        return this.setValue(0, 'Value', value, 'SInt');
    }
    setProperty(name, value) {
        if (name === 'Visible') {
            this.visible = value === 1;
            shownOrHidden.add(this.desc.name);
            return Promise.resolve();
        }
        assert.strictEqual(name, 'Enabled');
        this.enabled = value === 1;
        this.enabledSeen.add(this.enabled);
        return Promise.resolve();
    }
    /* A drop-down as it shows: its header and its chosen item. */
    shown() {
        return `${this.cells.HeaderText}: ${this.cells[`${this.cells.SelectedItem}:ItemText`]}`;
    }
    /* A press, as the HMI makes it: a checkbox ticks or unticks itself first. */
    press() {
        if (this.desc.type === 'checkBox') {
            this.selected = !this.selected;
            this.ticks.push(this.selected);
        }
        this.emit('action');
    }
    /* An item of the drop-down picked; the slider turned a step (Increase 4, Decrease 5). */
    pick(row) { this.emit('action', { row }); }
    turn(dir) { this.emit('action', { row: 0, subType: dir > 0 ? 4 : 5 }); }
    setEnabled(enabled) { this.enabled = enabled; this.enabledSeen.add(enabled); return Promise.resolve(); }
    setVisible(visible) { this.visible = visible; shownOrHidden.add(this.desc.name); return Promise.resolve(); }
    updateResources() { return Promise.resolve(); }
}

const shownOrHidden = new Set();
const byName = {};
Object.entries(UI.containers).forEach(([cid, cont]) => {
    byName[cont.name] = new FakeComponent(cid, cont);
    Object.entries(cont.components).forEach(([id, desc]) => {
        byName[desc.name] = new FakeComponent(id, desc);
    });
});
const rhmi = new EventEmitter();
rhmi.getByName = (name) => byName[name] || null;
rhmi.mapped = [];
rhmi.mapEntryState = (uuid, state) => { rhmi.mapped.push(state); return Promise.resolve(); };
rhmi.entries = [];
rhmi.openEntryState = (uuid) => { rhmi.entries.push(uuid); return Promise.resolve(); };
rhmi.opened = [];
rhmi.openState = (name) => { rhmi.opened.push(name); return Promise.resolve(); };
rhmi.flush = () => Promise.resolve();
rhmi.handles = new Set();
rhmi.getResourceBundle = () => ({
    createResourceHandles: (files) => { files.forEach((f) => rhmi.handles.add(f)); return Promise.resolve(); },
    destroyResourceHandles: (files) => { files.forEach((f) => rhmi.handles.delete(f)); return Promise.resolve(); }
});

/* ---- fake SDK ----------------------------------------------------------------- */

const logs = [];
let inactiveReports = 0;
const tileCalls = [];                   // the app's calls on its tile
const logger = {};
['error', 'warn', 'info', 'verbose', 'debug'].forEach((level) => {
    logger[level] = (msg) => logs.push(`${level}: ${msg}`);
});

class OnlineApp extends EventEmitter {
    constructor() {
        super();
        this._packageJson = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8'));
        this.appDescription = APP_JSON;
        this.rhmiApplication = rhmi;
        this.startReason = 'ENTRY_POINT';
        OnlineApp.instance = this;
        this._initialized = false;
        this._appStatusService = null;
        const description = APP_JSON.application.entryPoints[0];
        const call = (name) => (v) => { tileCalls.push(v === undefined ? name : `${name} ${v}`); return Promise.resolve(); };
        this._entryPoints = [{
            entryPoint: { setText: call('text'), setIcon: call('icon') },
            getDescription: () => description,
            init: call('init'),
            setAvailability: call('availability')
        }];
    }
    start() { setImmediate(() => this.emit('initialized')); return Promise.resolve(); }
    getAppId() { return 'robertn_waze_cluster'; }
    getEntryPoints() { return this._entryPoints; }
    getLastExecutedEntryPointUuid() { return null; }
    initialized() { this._initialized = true; this._appStatusService = {}; return Promise.resolve(); }
    registerActive() { return Promise.resolve(); }
    registerInactive() { inactiveReports++; return Promise.resolve(); }
    registerHmiVisible() { return Promise.resolve(); }
    unregisterHmiVisible() { return Promise.resolve(); }
    destroyBundles() { return Promise.resolve(); }
}

/* HMIContext: its display language, English at first; displayLanguage(v) is a change.
 * SessionManager: the driver profile in effect, sessionUser ('' while none). */
const hmiContexts = [];
let displayLanguage = null;
let sessionUser = '';
const GUEST = 'de.bmw.infotainment.personalization.UserAccountManager.guest';
const someipBuilders = {
    buildTypedProxy: (iface, instance) => Promise.resolve(iface === 'de.bmw.infotainment.personalization.SessionManager' ? {
        init: () => Promise.resolve(),
        waitUntilAvailable: () => Promise.resolve(),
        currentUserAccountReference: { getValue: () => Promise.resolve(sessionUser) }
    } : {
        init: () => Promise.resolve(),
        waitUntilAvailable: () => Promise.resolve(),
        currentDisplayLanguage: {
            subscribe: (cb) => { displayLanguage = cb; hmiContexts.push(`${iface} ${instance}`); return Promise.resolve(); },
            getValue: () => Promise.resolve('ENGLISCH__UK')
        }
    })
};

const FAKE_MODULES = {
    'oap-sdk/src/core/OnlineApp.js': OnlineApp,
    'oap-sdk/src/someip/someipBuilders': someipBuilders,
    'oap-sdk/src/logging/logging': { getSDKLogger: () => logger }
};

/* Loads the app's entry module (mgu-app.json's first) with the SDK's names
 * answered by the fakes, as the unit's link of the source package would. */
function runSource() {
    const Module = require('module');
    const load = Module._load;
    Module._load = function (request, parent, isMain) {
        return FAKE_MODULES[request] || load.call(this, request, parent, isMain);
    };
    require(path.join(__dirname, '..', MANIFEST.modules[0]));
}

/* Run the actual entry point, controller, page and command sockets together.
 * The two socket peers stand in for the head unit and the phone service. */
async function inputTest() {
    const render = new FakeRender(RSOCK), patch = new FakePatch(PSOCK);
    const display = '/tmp/woc-display-' + process.pid + '.sock';
    const caps = 5;
    let peer, frames = 0;
    const send = (type, values) => {
        const b = Buffer.alloc(8 + 4 * values.length);
        b.writeUInt32LE(type, 0); b.writeUInt32LE(4 * values.length, 4);
        values.forEach((v, i) => b.writeUInt32LE(v, i * 4 + 8));
        peer.write(b);
    };
    const server = net.createServer((s) => {
        peer = s;
        s.on('error', () => {});
        let input = Buffer.alloc(0);
        s.on('data', (chunk) => {
            input = Buffer.concat([input, chunk]);
            while (input.length >= 8 && input.readUInt32LE(4) + 8 <= input.length) {
                const type = input.readUInt32LE(0), n = input.readUInt32LE(4);
                input = input.slice(8 + n);
                if (type === 1) {
                    send(0x4d520101, [1, 1, caps, 0, 0, 0, 0, 108, 82, 1790, 638, 4096, 60000]);
                    send(101, [4, 1920, 720, 1]);
                    send(0x4d520102, [1, 0, 0]);
                } else if (type === 3) send(0x4d520102, [1, 1, 1]);
                else if (type === 7) { frames++; send(102, [frames, 10]); }
            }
        });
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(display, resolve));
    await render.listen();
    await patch.listen();
    patch.res = SIZE;
    patch.safe = null;
    patch.announce('patched', 'high', null);
    render.style = { upper_panel: 0, map_shape: 0, map_feather: 36, card_scale: 100, card_align: 1 };
    render.mapZoom = 100;
    render.layoutMax = 4505;
    render.mapHeld = false;
    render.hostedLayout = 0;
    render.style.map_window = {x: 0, y: 0, w: 1088, h: 480};
    render.stream(true);
    runSource();
    const app = OnlineApp.instance, page = app._page;
    page.paths = [display];
    const overview = byName.ST_OnlineApps_WazeClusterOverview;
    const touch = (id) => {
        const hit = typeof id === 'object' ? id : page.targets.find((r) => r.id === id);
        assert(hit, 'missing target ' + id);
        const pair = [1, 3].map((phase) => {
            const m = Buffer.alloc(20);
            m.writeUInt32LE(105, 0); m.writeUInt32LE(12, 4); m.writeUInt32LE(phase, 8);
            m.writeFloatLE(hit.x + hit.w / 2, 12); m.writeFloatLE(hit.y + hit.h / 2, 16);
            return m;
        });
        peer.write(Buffer.concat(pair));
    };
    try {
        await until('entry ready', () => app._initialized && app._entryPage);
        app.emit('entryPointExecute', APP_JSON.application.entryPoints[0].uuid);
        await until('tile', () => rhmi.entries.length);
        overview.emit('visible', { visible: true });
        await until('interactive display', () => frames && page.front && page.model.canChoose && page.model.state === 'Showing');
        touch('tab:general');
        await until('full General page', () => page.ui.tab === 'general' && page.targets.some((r) => r.id === 'list'));
        assert(page.model.general.carplay.state === 'Patched' && page.model.general.aa.state);
        assert(page.last.length > 1024);
        const options = page.targets.find((r) => r.id === 'list');
        const opened = rhmi.opened.length;
        touch(options);
        await until('in-page presets', () => page.ui.tab === 'options');
        touch(options);
        await sleep(40);
        assert.strictEqual(rhmi.opened.length, opened, 'no double tap through to the old list');
        touch('preset:85');
        await until('85% confirmed', () => render.clusterLayout === 1 && patch.map.cluster_layout === 1);
        touch('go:map');
        await until('map tab', () => page.ui.tab === 'map');
        touch('move:right');
        await until('fine placement right', () => render.clusterLayout === 96 + 441 * 7 + 21 * 10 + 11);
        touch('move:up');
        await until('fine placement up', () => render.clusterLayout === 96 + 441 * 7 + 21 * 9 + 11 &&
            patch.map.cluster_layout === render.clusterLayout);
        const independent = render.clusterLayout;
        render.hosted = true;
        render.hostedLayout = 1;
        render.announce('showing', null);
        await until('hosted position', () => page.model.hosted && page.model.map.fine);
        touch('move:down');
        await until('independent hosted control', () => render.hostedLayout === 96 + 441 * 7 + 21 * 11 + 10);
        touch('tab:cluster');
        await until('style only', () => page.targets.some(t => t.id === 'source:fit'));
        touch('source:fit');
        await until('fit style window', () => render.hostedLayout === 0 && patch.map.hosted_layout === 0);
        assert.strictEqual(render.clusterLayout, independent);
        assert.strictEqual(render.style.upper_panel, 0);
        render.hosted = false;
        render.announce('showing', null);
        await until('standalone', () => page.targets.some(t => t.id === 'source:full'));
        const relay = render._broadcast.bind(render);
        render._broadcast = () => {};
        touch('source:full');
        await until('full requested', () => render.style.upper_panel === 1);
        assert.notStrictEqual(page.model.source, 'full', 'preference is not a confirmed target');
        touch('source:map');
        await until('reversal before ack', () => render.style.upper_panel === 0);
        render._broadcast = relay;
        render.style.upper_panel = 1;
        render.style.upper_unavailable = 1;
        render.announce('showing', null);
        await until('refusal visible', () => page.model.full === 'failed' && page.model.source === 'map');
        const previous = render.count('map-style');
        touch('source:full');
        await until('retry from fallback', () => render.count('map-style') === previous + 1);
        delete render.style.upper_unavailable;
        render.announce('showing', null);
        await until('standalone target', () => page.model.source === 'full');
        touch('source:map');
        await until('ordinary map back', () => page.model.source === 'map' && page.model.canHandoff);
        touch('tab:general');
        await until('Beem-Net button', () => page.targets.some(t => t.id === 'beem'));
        touch('beem');
        await until('Maps yields the control socket', () => page.model.handoff && !render._clients.size);
        assert.strictEqual(render.count('hold-map'), 0);
        assert(page.targets.some(t => t.id === 'resume'));
        await sleep(470);
        touch('resume');
        await until('controls restored', () => page.model.canHandoff && render._clients.size === 1);
        console.log('ok   presets, fine movement, independent host, refusal retry, Beem-Net handoff and return');
        touch('tab:map');
        await until('map control', () => page.ui.tab === 'map');
        touch('zoom:up');
        await until('zoom confirmed', () => render.mapZoom === 110 && patch.received.some((m) => m.cmd === 'map-zoom'));
        console.log('ok   real touch -> General, map zoom -> both service sockets');
        const publish = render._broadcast.bind(render);
        render._broadcast = () => {};
        touch('shape:2');
        await until('first shape', () => render.style.map_shape === 2);
        touch('shape:0');
        await sleep(60);
        touch('tab:card');
        await until('card controls', () => page.ui.tab === 'card');
        touch('card:bottom');
        await until('bottom', () => render.turnCard === 'bottom');
        touch('card:top');
        await until('return to top without waiting', () => render.turnCard === 'top');
        const beforeGuide = render.hide;
        touch('guide');
        await until('first guide change', () => render.hide !== beforeGuide);
        await sleep(140);
        touch('guide');
        await until('reverse guide before service status', () => render.hide === beforeGuide);
        render._broadcast = publish;
        assert.strictEqual(render.style.map_shape, 0, 'return to Standard before the first service acknowledgement');
        render.announce('showing', null);
        console.log('ok   reselect the old shape and turn placement before acknowledgement');
        const list = UI.containers['1'].name;
        const opens = () => rhmi.opened.filter((name) => name === list).length;
        const was = opens();
        byName.wocZoomUp.emit('action');
        app.emit('entryPointExecute', APP_JSON.application.entryPoints[0].uuid);
        await sleep(40);
        rhmi.emit('userEvent', { eventType: 'ACTION', sourceId: byName.wocZoomUp.id });
        await sleep(20);
        assert.strictEqual(opens(), was, 'underlying events and repeat tile actions never open the native list');
        assert(page.visible && page.ui.tab === 'card');
        assert.strictEqual(render.mapZoom, 110, 'an unseen control cannot alter zoom');
        for (let i = 0; i < 6; i++) send(106, []);
        await until('close received', () => !page.visible);
        byName.wocZoomUp.emit('action');
        await until('automatic return to same display', () => page.visible && page.ui.tab === 'card');
        assert.strictEqual(opens(), was);
        const count = opens();
        send(103, [0]);
        await until('refused frame opens the settings list', () => !page.visible && opens() > count);
        assert.strictEqual(page.status, 'refused');
        console.log('ok   knob recovery, no hidden command, renderer refusal falls back to native settings');
    } finally {
        page.close();
        app._setVisible(false);
        if (peer) peer.destroy();
        server.close();
        await render.close();
        await patch.close();
    }
}

/* ---- scenario ----------------------------------------------------------------- */

async function main() {
    const components = UI.containers['1'].components;
    const xmlIds = (cid) => [...XML.split('<container id="').find((c) => c.startsWith(`${cid}"`))
        .matchAll(/<component id="(\d+)" type="(\w+)"(?: widget="(\w+)")?/g)].map((m) => [m[1], m[2], m[3]]);
    /* application.xml orders the rows; uiDescription holds them by id */
    const shipped = (d) => (d.type === 'dropDownMenu' ? `${d.cells.HeaderText.value}: ${d.rows[d.cells.SelectedItem.value].ItemText.value}`
        : d.type === 'slider' ? d.rows[0].TextDescription.value : d.rows[0].Text.value);
    const main = xmlIds('1').map(([id]) => [id, components[id].type, components[id].name, shipped(components[id])]);
    assert.deepStrictEqual(main.map(([id, type, name, text]) => (type === 'title' ? name : `${name} ${text}`)), [
        'wocTitle',
        'wocHeadDisplay Map display', 'wocShowOn Show on: Cluster', 'wocOverview Layout preview', 'wocStandalone Standalone map: Standard', 'wocMapOptions Map controls: All options', 'wocClusterLayout Cluster map layout: Standard',
        'wocClusterSize Size: 100 %', 'wocMapSizeList Window size: 100 %', 'wocClusterPosition Position: Centre', 'wocClusterZoom Map zoom: 100 %',
        'wocMapOut Zoom out', 'wocMapIn Zoom in', 'wocShape Map shape: Standard', 'wocFeather Soft edges: Standard',
        'wocClusterLayoutStatus Cluster map layout: Connecting…', 'wocMap Cluster map: Off', 'wocResetView Reset map view',
        'wocHeadHud HUD', 'wocHud HUD map: \u2014', "wocHudKeep Keep HUD map over BMW's pop-ups", 'wocHudSize Size: \u2014', 'wocHudPos Position: \u2014', 'wocHudLeft Move left',
        'wocHudRight Move right', 'wocHudUp Move up', 'wocHudDown Move down', 'wocHudCentre Centre',
        'wocHeadGeneral General', 'wocProfile Own settings for this driver', 'wocProfileStatus ',
        "wocGuide Hide BMW's turn box", 'wocTurnCard Turn card: \u2014', 'wocCardSize Turn card size: 80 %', 'wocCardAlign Turn card position: Move left',
        'wocTurnCardShow Show an example', 'wocTurnCardHint ', 'wocLogs Logs',
        'wocHeadCarPlay CarPlay', 'wocStatus Status: Connecting…', 'wocEnable Patch', 'wocDisable Remove patch', 'wocWifi ', 'wocWifiHint ',
        'wocHeadAa Android Auto', 'wocAaStatus Status: Connecting…', 'wocAaEnable Patch', 'wocAaDisable Remove patch',
        'wocAaZoom Zoom: —', 'wocAaZoomOut Zoom out', 'wocAaZoomIn Zoom in', "wocAaCard Hide phone's turn card",
        'wocRestart Restart head unit', 'wocRestartStatus '],
        'the main page: display controls first, then driver and phone controls');
    assert.deepStrictEqual(xmlIds('1').map(([id, type]) => `${id} ${type}`).sort(),
        Object.entries(components).map(([id, d]) => `${id} ${d.type}`).sort(), 'application.xml and uiDescription agree on the main page');
    const widgets = {};
    xmlIds('1').forEach(([id, , widget]) => { widgets[components[id].name] = widget; });
    assert.deepStrictEqual(['wocHeadDisplay', 'wocHeadHud', 'wocHeadGeneral', 'wocHeadCarPlay', 'wocHeadAa'].map((n) => widgets[n]), Array(5).fill('LT_Label_Header_1Row'),
        'the section headers are header rows');
    /* application.xml's property 3: 0 a row the controller passes over, 3 one it stops on */
    const focus = Object.fromEntries([...XML.split('<container id="2"')[0]
        .matchAll(/<component id="(\d+)"[^>]*>\s*<property id="2" value="\d"\/>\s*<property id="3" value="(\d)"\/>/g)]
        .map((m) => [components[m[1]].name, m[2]]));
    assert.deepStrictEqual(['wocHeadDisplay', 'wocHeadHud', 'wocHeadGeneral', 'wocHeadCarPlay', 'wocHeadAa'].map((n) => [focus[n], components[Object.keys(components)
        .find((id) => components[id].name === n)].properties.Focusable.value]), Array(5).fill(['0', 0]), 'the section headers take no focus');
    assert.strictEqual(main.find(([, , name]) => focus[name] === '3')[2], 'wocShowOn', 'the first row the controller stops on: Show on');
    assert(!main.some(([, , name]) => /^wocRow|^wocSetup|^wocCapture/.test(name)), 'no log rows, setup line or capture on the main page');
    assert.deepStrictEqual(['wocAaCard', 'wocGuide', 'wocProfile', 'wocHudKeep'].map((n) => widgets[n]), Array(4).fill('LT_CheckBox_1Row'),
        'the on/off settings are checkboxes');
    assert.deepStrictEqual([widgets.wocShowOn, widgets.wocHudSize], ['LT_DropDownMenu_1Row_2Col3070', 'LT_Slider_LeftJustified_Fill_Steps'],
        'where the map shows: a drop-down of four; the HUD\'s size: a slider');
    assert.deepStrictEqual(components['62'].rows.map((r) => r.ItemText.value), ['Cluster', 'HUD (experimental)', 'Cluster and HUD (experimental)', 'Off']);
    assert.deepStrictEqual(['MinValue', 'MaxValue', 'NumberOfSteps'].map((k) => components['52'].rows[0][k].value), [0, HUD_SIZE_STEPS, HUD_SIZE_STEPS],
        'the slider: one step for each 5 %');
    /* every info row reads "Name: Value" */
    assert(main.filter(([, type, name]) => type === 'label' && !/^wocHead|^(wocProfileStatus|wocRestartStatus|wocWifi|wocWifiHint|wocTurnCardHint)$/.test(name))
        .every(([, , , text]) => /^[A-Z][A-Za-z ]+: [A-Z\u2014]/.test(text)), 'info rows as Name: Value');
    const hidden = Object.values(components).filter((d) => d.properties.Visible.value !== 1).map((d) => d.name);
    assert.deepStrictEqual(hidden.sort(), ['wocStandalone', 'wocWifi', 'wocWifiHint', 'wocRestart', 'wocRestartStatus', 'wocProfileStatus', 'wocTurnCardHint',
        'wocClusterLayout', 'wocClusterSize', 'wocClusterPosition', 'wocClusterZoom', 'wocMapOut', 'wocMapIn', 'wocMapOptions', 'wocMapSizeList', 'wocShape', 'wocFeather', 'wocCardSize', 'wocCardAlign', 'wocResetView', 'wocHeadHud', 'wocHud', 'wocHudKeep', 'wocHudSize', 'wocHudPos', 'wocHudLeft', 'wocHudRight',
        'wocHudUp', 'wocHudDown', 'wocHudCentre'].sort(), 'conditional controls start hidden');
    assert(/<component id="34" type="button" widget="LT_Button_1Row">\s*<property id="2" value="0"\/>/.test(XML), 'application.xml: the restart, hidden');
    ['29', '30', '64', '94'].forEach((id) => assert(new RegExp(`<component id="${id}" type="label" widget="LT_Label_1Row">\\s*<property id="2" value="0"\\/>\\s*` +
        '<property id="3" value="0"\\/>').test(XML), `application.xml: ${components[id].name}, hidden and unfocusable`));
    assert.strictEqual(focus.wocClusterLayoutStatus, '0', 'layout status is not focusable');
    assert.strictEqual(components['96'].properties.Visible.value, 1, 'layout status is visible while starting');
    console.log('ok   the main page: Map display and layout first, HUD before General, CarPlay and Android Auto');
    const logsPage = UI.containers['2'];
    assert.strictEqual(logsPage.name, 'ST_OnlineApps_WazeClusterLogs');
    assert.deepStrictEqual(logsPage.properties.ParentState, { value: 1, type: 'UInt' }, 'the Logs page is a child of the main page');
    assert(/<container id="2" type="state" widget="LT_State_Wide">\s*<property id="9" value="1"\/>/.test(XML));
    assert.deepStrictEqual(xmlIds('2').map(([id, type]) => `${id} ${type}`).sort(),
        Object.entries(logsPage.components).map(([id, d]) => `${id} ${d.type}`).sort(), 'application.xml and uiDescription agree on the Logs page');
    assert.deepStrictEqual(xmlIds('2').map(([id]) => logsPage.components[id].name), ['wocLogsTitle', 'wocCapture', 'wocCaptureStatus',
        'wocLogsSave', 'wocLogsStatus', 'wocLogsQr', 'wocLogsUrl', 'wocCompare', 'wocComparisonResult', 'wocLogsRow1', 'wocLogsRow2', 'wocLogsRow3', 'wocLogsRow4', 'wocLogsRow5']);
    assert(/<component id="83" type="label" widget="LT_Label_1Graphic_Scalable">/.test(XML), 'the QR code is a graphic');
    assert.strictEqual(APP_JSON.application.entryPoints.length, 1);
    assert.deepStrictEqual(xmlIds('2').slice(1).map(([id]) => logsPage.components[id].rows[0].Text && logsPage.components[id].rows[0].Text.value)
        .slice(0, 4), ['Start capture', 'Capture: Unavailable', 'Save logs', 'Saved logs: Connecting…']);
    console.log('ok   the Logs page: Start capture and its row, Save logs and its row, QR code, address, five archives; a child of the main page');

    const render = new FakeRender(RSOCK);
    let patch = new FakePatch(PSOCK);
    await render.listen();
    await patch.listen();
    patch.res = SIZE;
    patch.safe = null;
    patch.announce('patched', 'high', null);
    render.stream(true);
    await until('fake showing', () => render.state === 'showing');

    try {
        process.exit = (code) => { throw new Error(`process.exit(${code})`); };
        runSource();
        OnlineApp.instance._profiles._pollMs = 20;
        const status = byName.wocStatus;
        await until('page shows the map', () => byName.wocMap.text === `Cluster map: Showing — ${RENDER_FPS}` && status.text === 'Status: Patched');
        assert(!logs.some((l) => /^error/.test(l)), logs.filter((l) => /^error/.test(l)).join('\n'));
        const bound = logs.filter((l) => l.startsWith('info: BIND OK: ')).map((l) => l.split(' ')[3]).sort();
        assert.deepStrictEqual(bound, ['wocAaCard', 'wocAaDisable', 'wocAaEnable', 'wocAaZoomIn', 'wocAaZoomOut', 'wocCapture', 'wocDisable', 'wocEnable',
            'wocGuide', 'wocHudCentre', 'wocHudDown', 'wocHudKeep', 'wocHudLeft', 'wocHudRight', 'wocHudUp', 'wocLogs', 'wocLogsSave', 'wocMapIn', 'wocMapOut', 'wocOverview', 'wocOverviewLogs', 'wocProfile',
            'wocResetView', 'wocRestart', 'wocSettings', 'wocTurnCard', 'wocTurnCardShow', 'wocZoomDown', 'wocZoomUp'],
            'bound buttons and checkbox');
        assert.strictEqual(byName.wocRestart.visible, false, 'restart button hidden while the map shows');
        assert.strictEqual(rhmi.handles.size, 0, 'no QR PNG generated before the Logs page opens');
        assert(!Object.keys(require.cache).some((k) => /\/src\/qr\.js$/.test(k)), 'qr.js not loaded before the Logs page opens');
        console.log('ok   a page opened while the map is up shows it');
        assert.deepStrictEqual(tileCalls, ['init', 'availability ENABLED'],
            'the tile: enabled, its name and icon left to the app manager');
        console.log('ok   the tile keeps the name and icon the app manager gave it');

        await until('patched: CarPlay\'s Remove patch button enabled, CarPlay\'s Patch button greyed', () => byName.wocDisable.enabled === true &&
            byName.wocEnable.enabled === false);
        byName.wocDisable.emit('action');
        await until('reverted', () => patch.count('revert') === 1 && !patch.busy && patch.state === 'original');
        await until('original: CarPlay\'s Patch button enabled, CarPlay\'s Remove patch button greyed', () => byName.wocEnable.enabled === true &&
            byName.wocDisable.enabled === false);
        ['wocEnable', 'wocCapture'].forEach((name) => byName[name].emit('action'));
        await until('apply and capture sent', () => patch.count('apply') === 1 && patch.count('capture-start') === 1 && !patch.busy);
        assert.deepStrictEqual(render.received, [], 'no command to the render');
        console.log('ok   CarPlay\'s Remove patch button enabled while patched, CarPlay\'s Patch button while not; presses go to the patch daemon, none to the render');

        /* Android Auto next to CarPlay: its line, Patch, then Remove patch, the zoom and the card. */
        const aaRow = () => ['wocAaEnable', 'wocAaDisable', 'wocAaZoomOut', 'wocAaZoomIn', 'wocAaCard'].map((n) => byName[n].enabled);
        await until('Android Auto off, Patch enabled', () => byName.wocAaStatus.text === 'Status: Not patched' &&
            JSON.stringify(aaRow()) === JSON.stringify([true, false, false, false, false]) && byName.wocAaZoom.text === 'Zoom: —' &&
            byName.wocAaCard.text === "Hide phone's turn card" && byName.wocAaCard.selected === false);
        byName.wocAaEnable.emit('action');
        await until('Android Auto armed, waiting for the restart; Zoom and the card offered meanwhile', () =>
            byName.wocAaStatus.text === 'Status: Patched after restart' && JSON.stringify(aaRow()) === JSON.stringify([false, true, true, true, true]) &&
            byName.wocRestart.visible === true);
        patch.aaStart();
        await until('Android Auto on', () => byName.wocAaStatus.text === 'Status: Patched' &&
            JSON.stringify(aaRow()) === JSON.stringify([false, true, true, true, true]));
        byName.wocAaZoomOut.emit('action');
        await until('zoomed out, waiting for the restart', () => patch.received.some((m) => m.cmd === 'aa-density' && m.value === 170) &&
            byName.wocAaZoom.text === 'Zoom: 170 dpi (after restart)' && byName.wocAaStatus.text === 'Status: Patched after restart');
        assert(status.text !== '' && !/Android Auto/.test(status.text), 'CarPlay\'s line is its own');
        await until('the card shown, offered while the Zoom waits', () => byName.wocAaCard.enabled === true && byName.wocAaCard.selected === false);
        const card = byName.wocAaCard;
        card.ticks.length = 0;
        card.press();
        await until('card hidden, waiting for the restart', () => patch.received.some((m) => m.cmd === 'aa-card' && m.value === 'hidden') &&
            patch.aa.pending === 'apply' && patch.aa.diskCard === 'hidden' && patch.aa.runCard === 'shown' && card.selected === true &&
            card.text === "Hide phone's turn card (after restart)");
        await sleep(100);
        assert(card.ticks.every((t) => t === true), `ticked from the press on, never unticked meanwhile: ${JSON.stringify(card.ticks)}`);
        patch.aa = Object.assign({}, patch.aa, { state: 'unknown', pending: 'apply', aapd: 'deferred', dpi: 160, density: 160, runDpi: 180, runCard: 'shown' });
        patch.announce('patched', 'high', null);
        await until('waiting for a restart', () => byName.wocAaZoom.text === 'Zoom: 160 dpi (after restart)' &&
            byName.wocAaCard.text === "Hide phone's turn card (after restart)" && byName.wocAaCard.selected === true &&
            byName.wocAaStatus.text === 'Status: Patched after restart' && byName.wocRestart.visible === true);
        patch.aa = { state: 'original', density: 160, densities: [150, 400, 10], conflict: 'not supported on this cluster (KI_KOMBI_VARIANT 4; the map is made for KI_KOMBI_VARIANT 7)' };
        patch.announce('patched', 'high', null);
        await until('not supported', () => byName.wocAaStatus.text === 'Status: Not supported — this cluster' &&
            JSON.stringify(aaRow()) === JSON.stringify([false, false, false, false, false]) && byName.wocRestart.visible === false);
        patch.aa = { state: 'patched', dpi: 160, density: 160, densities: [150, 400, 10] };
        patch.announce('patched', 'high', null);
        console.log('ok   Android Auto: its own line, Patch, Remove patch, the zoom and the Hide phone\'s turn card checkbox with their values, marked while waiting; ' +
            'not supported on this cluster: every button greyed');

        {
            /* the turn card: at the top as shipped, then off, below the arrow, at the top, in turn; the example only while it is on */
            const card = byName.wocTurnCard, show = byName.wocTurnCardShow;
            await until('the turn card at the top, its example enabled', () => card.text === 'Turn card: At the top' && card.enabled === true && show.enabled === true);
            card.press();
            await until('off', () => render.turnCard === 'off' && card.text === 'Turn card: Off' && show.enabled === false);
            await sleep(450);   /* past the press debounce */
            card.press();
            await until('below the arrow', () => render.turnCard === 'bottom' && card.text === 'Turn card: Below the arrow' && show.enabled === true);
            show.press();
            await until('the example sent', () => (render.maneuvers || []).length === 1);
            assert.deepStrictEqual(render.maneuvers[0], { cmd: 'maneuver', kind: 'left', distance: '200 m', road: 'Example street' }, 'the example manoeuvre');
            await sleep(450);
            card.press();
            await until('at the top again', () => render.turnCard === 'top' && card.text === 'Turn card: At the top' && show.enabled === true);
            render.received = render.received.filter((m) => m.cmd !== 'turn_card' && m.cmd !== 'maneuver');
            console.log('ok   the turn card: At the top as shipped, then Off, Below the arrow, At the top in turn as the render says; Show an example sends one, greyed while off');

            /* the line under the turn card: what to change in the car while a cluster setting keeps the card empty */
            const hint = byName.wocTurnCardHint, TO_DO = 'Instrument cluster \u203a Central display area: Map view or Route preview';
            assert.strictEqual(hint.visible, false, 'no line while the render reports no cause');
            for (const cause of ['off', 'assisted_driving_view']) {
                render.turnCardBlocked = cause;
                render.announce(render.state, render.reason);
                await until(`the line for ${cause}`, () => hint.visible === true && hint.text === TO_DO);
                render.turnCardBlocked = null;
                render.announce(render.state, render.reason);
                await until(`the line gone after ${cause}`, () => hint.visible === false);
            }
            render.turnCardBlocked = 'something_newer';
            render.announce(render.state, render.reason);
            await sleep(100);
            assert.strictEqual(hint.visible, false, 'no line for a cause the app does not know');
            render.turnCardBlocked = null;
            render.announce(render.state, render.reason);
            console.log('ok   the turn card\'s line: what to set in the car while the render reports Off or Assisted Driving View as the cause; none otherwise');
        }
        const guide = byName.wocGuide;
        await until('the switch enabled, ticked', () => guide.enabled === true && guide.selected === true);
        guide.press();
        await until('unticked by the render', () => render.hide === 0 && guide.selected === false);
        assert.deepStrictEqual(render.received, [{ cmd: 'guide', hide: 0 }], 'one guide command');
        await sleep(450);
        guide.press();
        await until('ticked again', () => render.hide === 1 && guide.selected === true);
        assert.deepStrictEqual(render.received[1], { cmd: 'guide', hide: 1 });
        render.received.length = 0;
        console.log('ok   Hide BMW\'s turn box: ticked as the render says, each press flips it through the render');

        render.guideDisabled = 1;
        render.announce(render.state, render.reason);
        await until('unavailable', () => guide.enabled === false && guide.selected === false &&
            guide.text === "Hide BMW's turn box");
        await sleep(450);
        guide.press();
        await sleep(100);
        assert.deepStrictEqual(render.received, [], 'no command while unavailable');
        render.guideDisabled = 0;
        render.announce(render.state, render.reason);
        await until('available again', () => guide.enabled === true && guide.selected === true &&
            guide.text === "Hide BMW's turn box");
        console.log('ok   held off by the cluster renderer: greyed and unticked, its label kept, presses send nothing');

        const layout = byName.wocClusterLayout;
        const layoutStatus = byName.wocClusterLayoutStatus;
        const clusterLayoutRow = () => layout.cells.SelectedItem;
        await until('the standalone layout is enabled', () => layout.visible === true && layout.enabled === true);
        assert.strictEqual(layoutStatus.visible, false, 'the picker takes the place of the status');
        assert.strictEqual(byName.wocHeadHud.visible, false, 'HUD rows are hidden until selected');
        layout.emit('action', { row: 2 });
        await until('the layout changes live and is saved', () => render.clusterLayout === 2 &&
            patch.map.cluster_layout === 2 && clusterLayoutRow() === 2);
        assert.strictEqual(byName.wocRestart.visible, false, 'layout change needs no restart');
        render.hosted = true;
        render.announce(render.state, render.reason);
        await until('the installed style owns hosted placement', () => !layout.visible && !layout.enabled &&
            layoutStatus.visible && layoutStatus.text === 'Cluster map layout: Set by cluster style');
        render.hostedLayout = 0;
        render.announce(render.state, render.reason);
        await until('new tool exposes a separate hosted preset', () => layout.visible && layout.enabled &&
            clusterLayoutRow() === 0 && !layoutStatus.visible);
        await sleep(450);
        layout.emit('action', { row: 4 });
        await until('hosted preset changes live and saves separately', () => render.hostedLayout === 4 &&
            patch.map.hosted_layout === 4 && render.clusterLayout === 2 && patch.map.cluster_layout === 2);
        assert.strictEqual(byName.wocRestart.visible, false, 'hosted layout needs no restart');
        const clusterSize = byName.wocClusterSize;
        const clusterPosition = byName.wocClusterPosition;
        render.layoutMax = 95;
        render.announce(render.state, render.reason);
        await until('size and position replace the old picker', () => clusterSize.visible && clusterPosition.visible &&
            !layout.visible && clusterSize.cells['0:Value'] === 7 && clusterPosition.cells.SelectedItem === 3);
        clusterSize.setStepValue(2);
        await until('hosted size changes to 60% and keeps the old position', () => render.hostedLayout === 27 &&
            patch.map.hosted_layout === 27 && clusterPosition.cells.SelectedItem === 3);
        clusterPosition.emit('action', { row: 8 });
        await until('bottom right preserves the chosen 60% and saves live', () => render.hostedLayout === 32 &&
            patch.map.hosted_layout === 32 && clusterSize.cells['0:Value'] === 2 && render.clusterLayout === 2);
        clusterSize.setStepValue(10);
        await until('100% restores the original host window', () => render.hostedLayout === 0 && !clusterPosition.enabled);
        assert.strictEqual(byName.wocHeadDisplay.text, 'Map display · Style window');
        assert.strictEqual(clusterPosition.cells['0:ItemText'], 'Reduce size to move');
        render.mapZoom = 100;
        render.announce(render.state, render.reason);
        const zoom = byName.wocClusterZoom, reset = byName.wocResetView;
        await until('zoom available at full size', () => zoom.enabled && !reset.enabled);
        assert(!byName.wocFeather.visible && !byName.wocCardSize.visible);
        assert(byName.wocMapOut.visible && !byName.wocMapOut.enabled && byName.wocMapIn.enabled);
        render.style = { card_scale: 100, card_align: 1, map_shape: 0, map_feather: 0, host_allows_card: 1, upper_panel: 0 };
        render.hosted = false;
        render.announce(render.state, render.reason);
        await until('standalone selector offered on compatible cluster', () => byName.wocStandalone.visible && byName.wocStandalone.enabled);
        byName.wocStandalone.emit('action', { row: 1 });
        await until('upper panel opens at full size', () => render.style.upper_panel === 1 &&
            render.clusterLayout === 0 && patch.map.cluster_layout === 0);
        layout.emit('action', { row: 2 });
        await until('upper layout remains adjustable', () => render.clusterLayout === 2 && patch.map.cluster_layout === 2);
        render.hosted = true;
        render.announce(render.state, render.reason);
        await until('style keeps control of placement', () => !byName.wocStandalone.enabled);
        render.announce(render.state, render.reason);
        await until('appearance controls loaded', () => byName.wocFeather.visible && byName.wocCardAlign.visible);
        byName.wocMapOptions.emit('action', { row: 1 });
        await until('appearance menu exposes shape and edge controls together', () =>
            byName.wocShape.visible && byName.wocFeather.visible && !clusterPosition.visible && !zoom.visible);
        byName.wocShape.emit('action', { row: 3 });
        await until('capsule preference reaches the map service', () => render.style.map_shape === 3);
        byName.wocMapOptions.emit('action', { row: 2 });
        await until('placement menu exposes size and position', () =>
            byName.wocMapSizeList.visible && !clusterSize.visible && clusterPosition.visible && !byName.wocFeather.visible);
        byName.wocMapSizeList.emit('action', { row: 7 });
        await until('85 percent fits the style and allows movement', () =>
            render.hostedLayout === 1 && byName.wocMapSizeList.cells.SelectedItem === 7 && clusterPosition.enabled);
        clusterPosition.emit('action', { row: 8 });
        await until('lower right placement at 85 percent', () => render.hostedLayout === 77);
        byName.wocMapSizeList.emit('action', { row: 10 });
        await until('full size via dropdown', () => render.hostedLayout === 0 && !clusterPosition.enabled);
        byName.wocMapOptions.emit('action', { row: 0 });
        await until('all controls restored', () => byName.wocFeather.visible && zoom.visible);
        byName.wocFeather.emit('action', { row: 2 });
        byName.wocCardSize.emit('action', { row: 3 });
        byName.wocCardAlign.emit('action', { row: 2 });
        await until('card and edge choices reach the service', () => render.style.map_feather === 52 &&
            render.style.card_scale === 125 && render.style.card_align === 2);
        render.style.host_allows_card = 0;
        render.announce(render.state, render.reason);
        await until('host owns turn display', () => !byName.wocCardSize.enabled && !byName.wocTurnCardShow.enabled);
        render.style = null;
        byName.wocMapIn.press();
        await until('zoom in by one', () => render.mapZoom === 110 && byName.wocMapOut.enabled);
        byName.wocMapOut.press();
        await until('zoom out to original frame', () => render.mapZoom === 100 && !byName.wocMapOut.enabled);
        render.announce('idle', 'hidden by the app it is shown in');
        await until('host hides the map intentionally', () => byName.wocMap.text === 'Cluster map: Hidden by style');
        render.announce('showing', RENDER_FPS);
        zoom.emit('action', { row: 2 });
        zoom.emit('action', { row: 5 });
        zoom.emit('action', { row: 5 });
        await until('rapid distinct choices accepted and saved', () => render.mapZoom === 150 && patch.map.map_zoom === 150);
        clusterSize.setStepValue(2);
        await until('reset enabled for current view', () => reset.enabled && patch.map.hosted_layout === 24);
        reset.press();
        await until('reset restores only the active layout and shared zoom', () => render.mapZoom === 100 &&
            patch.map.map_zoom === 100 && render.hostedLayout === 0 && patch.map.hosted_layout === 0 &&
            !reset.enabled && render.clusterLayout === 2 && patch.map.cluster_layout === 2);
        assert(!byName.wocRestart.visible);
        render.mapZoom = null;
        delete patch.map.map_zoom;
        render.layoutMax = undefined;
        render.hosted = false;
        render.announce(render.state, render.reason);
        await until('standalone layout returns', () => layout.visible && layout.enabled && !layoutStatus.visible && clusterLayoutRow() === 2);
        render.hostedLayout = null;
        delete patch.map.hosted_layout;
        render.clusterLayoutLimited = true;
        render.announce(render.state, render.reason);
        await until('standard layout after a limit', () => layout.visible && layout.enabled && clusterLayoutRow() === 0 &&
            layoutStatus.visible && layoutStatus.text === 'Compact layout unavailable');
        render.clusterLayoutLimited = false;
        render.clusterLayout = null;
        render.announce(render.state, render.reason);
        await until('older map tool without a layout field', () => !layout.visible && !layout.enabled && layoutStatus.visible &&
            layoutStatus.text === 'Cluster map layout: Unavailable');
        render.clusterLayout = 2;
        render.announce(render.state, render.reason);
        await until('layout available again', () => layout.visible && layout.enabled && !layoutStatus.visible);
        await sleep(450);
        layout.emit('action', { row: 0 });
        await until('standard view restored', () => render.clusterLayout === 0 && patch.map.cluster_layout === 0);
        delete patch.map.cluster_layout;   // The rest of the scenario uses older saved profiles.
        console.log('ok   layout changes live and saves, with explicit status when hosted, limited or unsupported');
        render.received.length = 0;

        /* ---- where the map shows, and the HUD ---- */
        const showOn = byName.wocShowOn;
        const size = byName.wocHudSize;
        const hudRows = () => ['wocHudKeep', 'wocHudSize', 'wocHudLeft', 'wocHudRight', 'wocHudUp', 'wocHudDown'].map((n) => byName[n].enabled);
        const own = byName.wocProfile;
        const sync = OnlineApp.instance._profiles;
        const mapWrites = () => patch.received.filter((m) => ['cluster', 'hud', 'hud-size', 'hud-pos', 'hud-keep-shown'].includes(m.cmd));

        const profileLine = byName.wocProfileStatus;
        const installed = OnlineApp.instance;
        const originalName = installed._packageJson.name;
        assert(!installed._pageModel().alternate);
        installed._packageJson.name = 'robertn_waze_cluster2';
        assert(installed._pageModel().alternate);
        installed._render();
        await until('close original reminder', () => profileLine.visible === true);
        installed._packageJson.name = originalName;
        installed._render();
        await until('standard entry', () => profileLine.visible === false);
        /* no driver with own settings: the shared settings are the only
         * ones; with no driver profile read (an empty value), Show on acts,
         * its writes name no profile, and no line says the profile is unreadable */
        await until('reads with nothing to go by', () => sync.unreadable());
        assert(showOn.enabled === true && own.enabled === false && profileLine.visible === false,
            'no own settings: Show on acts without a driver profile, no line about it');
        await sleep(450);
        showOn.pick(3);
        await until('Off, saved without a profile', () => render.cluster === 0 && patch.map.cluster === 0 &&
            JSON.stringify(mapWrites().slice(-1)) === JSON.stringify([{ cmd: 'cluster', on: 0 }]));
        await sleep(450);
        showOn.pick(0);
        await until('the cluster again', () => render.cluster === 1 && patch.map.cluster === 1 && showOn.shown() === 'Show on: Cluster');
        console.log('ok   no driver with own settings: Show on acts with no driver profile read, its writes name none');

        /* another driver with own settings (patchd says so): until a driver
         * profile is read, Show on, the HUD's rows and Own greyed, the line
         * says the profile cannot be read; a pick or press saves nothing */
        patch.own['a1b2c3d4-0000-4000-8000-000000000009'] = Object.assign({}, patch.map);
        patch._broadcast(patch._status());
        await until('greyed, the line shown', () => showOn.enabled === false && profileLine.visible === true &&
            profileLine.text === "Driver profile can't be read");
        assert(hudRows().every((e) => e === false) && own.enabled === false && own.selected === false &&
            own.text === 'Own settings for this driver', 'greyed until a driver profile is settled');
        assert.strictEqual(patch.count('profile'), 0, 'an empty value tells patchd nothing');
        const writesBefore = mapWrites().length;
        render.received.length = 0;
        await sleep(450);
        showOn.pick(1);
        await until('a greyed drop-down picked: back where it was', () => showOn.shown() === 'Show on: Cluster');
        own.press();
        await until('a greyed checkbox pressed: unticked again', () => own.selected === false);
        await sleep(100);
        assert.deepStrictEqual(render.received, [], 'a pick before the profile is settled: nothing to the render');
        assert.strictEqual(mapWrites().length, writesBefore, 'a pick before the profile is settled: nothing saved');
        assert.strictEqual(patch.count('profile-own'), 0, 'a greyed checkbox pressed asks nothing');
        /* the guest profile, on the shared settings */
        sessionUser = GUEST;
        await until('the guest profile settled', () => sync.profile === GUEST && showOn.enabled === true && profileLine.visible === false);
        await sleep(450);
        console.log('ok   another driver with own settings: until a driver profile is settled, Show on, the HUD\'s rows and Own greyed, ' +
            'the line says the profile cannot be read; a pick sends and saves nothing');

        await until('the cluster, the HUD off', () => showOn.shown() === 'Show on: Cluster' && showOn.enabled === true &&
            byName.wocHud.visible === false && size.visible === false && byName.wocHudPos.visible === false);
        assert(hudRows().every((e) => e === false) && byName.wocHudCentre.enabled === false, 'off-screen HUD controls do not take input');
        render.received.length = 0;
        showOn.pick(1);
        await until('the HUD alone', () => render.hud === 1 && render.cluster === 0 && showOn.shown() === 'Show on: HUD (experimental)' &&
            byName.wocHud.text === 'HUD map: Showing' && byName.wocMap.text === 'Cluster map: Off' && byName.wocGuide.enabled === false);
        assert.deepStrictEqual(mapWrites().slice(-2), [{ cmd: 'hud', on: 1, profile: GUEST, own: 0 }, { cmd: 'cluster', on: 0, profile: GUEST, own: 0 }],
            'each write names the driver profile and the settings the page showed');
        await until('the size and position enabled', () => hudRows().every((e) => e === true));
        assert(layoutStatus.visible && layoutStatus.text === 'Cluster map layout: Off' && !layout.visible,
            'HUD-only mode leaves the cluster layout status on the first screen');
        assert.deepStrictEqual(render.received, [{ cmd: 'hud', on: '1' }, { cmd: 'cluster', on: '0' }], 'the HUD on, then the cluster off');
        await until('saved', () => patch.map.hud === 1 && patch.map.cluster === 0);
        size.turn(1);
        await until('larger', () => size.text === 'Size: 60 %' && render.hudWidth === 60 && size.cells['0:Value'] === 6);
        await until('saved', () => patch.received.some((m) => m.cmd === 'hud-size' && m.hud_width_pct === 60));
        size.turn(-1);
        size.turn(-1);
        await until('smaller', () => size.text === 'Size: 50 %' && render.hudWidth === 50);
        byName.wocHudLeft.emit('action');
        await until('moved', () => byName.wocHudPos.text === 'Position: 10 px left' && byName.wocHudCentre.enabled === true);
        /* the HUD map over BMW's pop-ups: gives way by default; a press keeps it shown, the render's answer ticks it, patchd saves it */
        const keep = byName.wocHudKeep;
        await until('the move at the render', () => render.hudX === -10);
        assert(keep.enabled === true && keep.selected === false && keep.text === "Keep HUD map over BMW's pop-ups", 'gives way by default');
        render.received.length = 0;
        keep.press();
        await until('kept shown', () => render.hudKeep === 1 && keep.selected === true);
        assert.deepStrictEqual(render.received, [{ cmd: 'hud', hud_keep_shown: '1' }], 'one command to the render');
        await until('saved', () => patch.received.some((m) => m.cmd === 'hud-keep-shown' && m.on === 1) && patch.map.hud_keep_shown === 1);
        await sleep(450);
        keep.press();
        await until('gives way again', () => render.hudKeep === 0 && keep.selected === false && patch.map.hud_keep_shown === 0);
        render.hudKeep = null;   /* a render without the setting */
        render.announce(render.state, render.reason);
        await until('a render without it: greyed, unticked', () => keep.enabled === false && keep.selected === false);
        render.received.length = 0;
        await sleep(450);
        keep.press();
        await until('a greyed checkbox pressed: unticked again', () => keep.selected === false);
        await sleep(100);
        assert.deepStrictEqual(render.received, [], 'nothing sent');
        render.hudKeep = 0;
        render.announce(render.state, render.reason);
        await until('enabled again', () => keep.enabled === true);
        await sleep(450);
        showOn.pick(2);
        await until('both', () => render.cluster === 1 && showOn.shown() === 'Show on: Cluster and HUD (experimental)' &&
            byName.wocGuide.enabled === true);
        render.hudState = 'disabled';
        render.announce(render.state, render.reason);
        await until('disabled after errors', () => byName.wocHud.text === 'HUD map: Disabled after errors' &&
            showOn.shown() === 'Show on: Cluster and HUD (experimental)' && hudRows().every((e) => e === false) && byName.wocHudCentre.enabled === false);
        render.hudState = null;
        await sleep(450);
        render.received.length = 0;
        showOn.pick(2);
        await sleep(100);
        assert.deepStrictEqual(render.received, [], 'the choice it has: nothing sent');
        await sleep(450);
        showOn.pick(0);
        await until('the cluster again', () => render.hud === 0 && showOn.shown() === 'Show on: Cluster' && byName.wocHud.visible === false);
        render.received.length = 0;
        /* Off: the map on neither, both rows Off, the HUD's rows and the turn box greyed, saved; both again, Off from
         * both, Cluster again */
        const offShown = () => showOn.shown() === 'Show on: Off' && byName.wocMap.text === 'Cluster map: Off' &&
            byName.wocHud.visible === false && byName.wocGuide.enabled === false && hudRows().every((e) => e === false) &&
            byName.wocHudCentre.enabled === false && showOn.enabled === true;
        const saves = () => patch.received.filter((m) => /^(cluster|hud)$/.test(m.cmd)).length;
        let saved = saves();
        await sleep(450);
        showOn.pick(3);
        await until('off from the cluster', () => render.cluster === 0 && render.hud === 0 && offShown());
        assert.deepStrictEqual(render.received, [{ cmd: 'cluster', on: '0' }], 'only the cluster off');
        await until('off saved', () => saves() === saved + 1);
        assert.deepStrictEqual(patch.received.slice(-1), [{ cmd: 'cluster', on: 0, profile: GUEST, own: 0 }]);
        render.received.length = 0;
        size.turn(1);
        byName.wocHudLeft.emit('action');
        await sleep(100);
        assert.deepStrictEqual(render.received, [], 'greyed while off: nothing sent');
        await sleep(450);
        showOn.pick(2);
        await until('both from off', () => render.cluster === 1 && render.hud === 1 &&
            showOn.shown() === 'Show on: Cluster and HUD (experimental)' && hudRows().every((e) => e === true) && byName.wocGuide.enabled === true);
        render.received.length = 0;
        saved = saves();
        await sleep(450);
        showOn.pick(3);
        await until('off from both', () => render.cluster === 0 && render.hud === 0 && offShown());
        assert.deepStrictEqual(render.received, [{ cmd: 'cluster', on: '0' }, { cmd: 'hud', on: '0' }], 'both off');
        await until('off from both saved', () => saves() === saved + 2);
        await sleep(450);
        showOn.pick(0);
        await until('the cluster from off', () => render.cluster === 1 && render.hud === 0 && showOn.shown() === 'Show on: Cluster' &&
            byName.wocGuide.enabled === true && /^Cluster map: Showing/.test(byName.wocMap.text));
        render.received.length = 0;
        /* the render on neither (its own configuration): Off shown, a choice to make */
        render.cluster = 0;
        render.announce(render.state, render.reason);
        await until('neither', () => showOn.shown() === 'Show on: Off' && showOn.enabled === true &&
            showOn.cells['1:ItemText'] === 'HUD (experimental)');
        await sleep(450);
        showOn.pick(0);
        await until('the cluster', () => render.cluster === 1 && showOn.shown() === 'Show on: Cluster');
        render.received.length = 0;
        console.log('ok   where the map shows: a drop-down, Cluster by default, each choice through the render and patchd, the HUD on first, ' +
            'Off for neither, the HUD\'s rows and the turn box greyed then; the HUD: off by default with its size and position greyed; ' +
            'the size slider, Position and Keep HUD map over BMW\'s pop-ups change it, the checkbox greyed for a render without it; ' +
            'Disabled after errors greys them');

        /* ---- own settings per driver profile ---- */
        sessionUser = 'a1b2c3d4-0000-4000-8000-000000000001';
        await until('driver A: enabled, unticked', () => sync.profile === sessionUser && own.enabled === true && own.selected === false);
        await sleep(450);
        own.ticks.length = 0;
        own.press();
        await until('ticked', () => patch.received.some((m) => m.cmd === 'profile-own' && m.id === sessionUser && m.on === 1) &&
            own.selected === true && own.enabled === true);
        await sleep(100);
        assert(own.ticks.every((v) => v === true), `ticked from the press on, never unticked meanwhile: ${JSON.stringify(own.ticks)}`);
        await sleep(450);
        showOn.pick(1);
        await until('A: the HUD alone, saved', () => render.hud === 1 && render.cluster === 0 && showOn.shown() === 'Show on: HUD (experimental)' &&
            patch.map.hud === 1 && patch.map.cluster === 0);
        sessionUser = 'a1b2c3d4-0000-4000-8000-000000000002';
        await until('B, without its own: the shared settings, the cluster', () => render.cluster === 1 && render.hud === 0 &&
            showOn.shown() === 'Show on: Cluster' && own.selected === false && own.enabled === true);
        sessionUser = 'a1b2c3d4-0000-4000-8000-000000000001';
        await until('A again: its HUD, ticked', () => render.hud === 1 && render.cluster === 0 && showOn.shown() === 'Show on: HUD (experimental)' &&
            own.selected === true);
        /* patchd put B's settings in effect before A's page write reached it
         * (the profile sync racing the page): refused, nothing saved, the
         * render back to the stored settings, the profile told again */
        const aOwn = JSON.stringify(patch.own[sessionUser]), shared = JSON.stringify(patch.shared);
        patch.current = 'a1b2c3d4-0000-4000-8000-000000000002';
        patch.active = null;
        patch.map = patch.shared;
        const toldBefore = patch.count('profile');
        await sleep(450);
        showOn.pick(3);
        await until('refused: the render back to the stored settings, A told again and its own on the render', () =>
            patch.count('profile') > toldBefore && patch.current === sessionUser && render.hud === 1 && render.cluster === 0 &&
            showOn.shown() === 'Show on: HUD (experimental)');
        assert(mapWrites().slice(-1)[0].profile === sessionUser && mapWrites().slice(-1)[0].own === 1, 'the write named A\'s own settings');
        assert(render.received.some((m) => m.cmd === 'hud' && m.on === '0'), 'the render had taken the pick');
        assert.strictEqual(JSON.stringify(patch.own[sessionUser]), aOwn, 'A\'s own settings unchanged');
        assert.strictEqual(JSON.stringify(patch.shared), shared, 'the shared settings unchanged');
        console.log('ok   a page write patchd refuses (another driver profile in effect): nothing saved, the render back to the ' +
            'stored settings, the profile told again');
        await sleep(450);
        own.press();
        await until('unticked: the shared settings back', () => own.selected === false && own.enabled === true && render.cluster === 1 &&
            render.hud === 0 && showOn.shown() === 'Show on: Cluster');
        const told = patch.count('profile');
        sessionUser = '';
        await until('empty reads: greyed, the line shown', () => own.enabled === false && showOn.enabled === false &&
            byName.wocProfileStatus.visible === true);
        assert(patch.count('profile') === told && showOn.shown() === 'Show on: Cluster', 'empty reads tell patchd nothing and keep what is shown');
        sessionUser = 'a1b2c3d4-0000-4000-8000-000000000001';
        await until('read again: enabled, the line hidden', () => own.enabled === true && showOn.enabled === true &&
            byName.wocProfileStatus.visible === false);
        render.received.length = 0;
        console.log('ok   Own settings for this driver: greyed until a profile is read; ticked, the profile keeps its own map settings; ' +
            'a switch moves the render to the other profile\'s or the shared settings; unticked, the shared ones back; empty reads grey the page under the line until the profile reads again');

        byName.ST_OnlineApps_WazeCluster.emit('visible', { visible: false });
        await until('sockets closed', () => render._clients.size === 0 && patch._clients.size === 0);
        console.log('ok   hiding the page closes both sockets');

        render.stream(false);
        patch.announce('patched', 'high', null);
        /* the render shows other settings than the ones stored for the driver
         * in effect (the shared ones, on the cluster): the page opened, it is
         * moved to them */
        render.cluster = 0;
        render.hud = 1;
        render.received.length = 0;
        byName.ST_OnlineApps_WazeCluster.emit('visible', { visible: true });
        await until('page reads the current state', () => status.text === 'Status: Patched' && byName.wocMap.text === 'Cluster map: Waiting for the phone');
        await until('the stored settings on the render and the page', () => render.cluster === 1 && render.hud === 0 &&
            showOn.shown() === 'Show on: Cluster');
        console.log('ok   the page opened: the render moved to the settings stored for the driver profile in effect');

        /* a driver switch while the app is in the background, its poll not
         * yet come: back in focus, the page loads the new driver's stored
         * settings at once */
        const B = 'a1b2c3d4-0000-4000-8000-000000000002';
        patch.own[B] = { cluster: 0, hud: 1, hud_width_pct: 0, hud_offset_x: 0, hud_offset_y: 0, hud_keep_shown: 0 };
        byName.ST_OnlineApps_WazeCluster.emit('visible', { visible: false });
        await until('hidden', () => render._clients.size === 0 && patch._clients.size === 0);
        sync._pollMs = 600000;
        await until('no read on its way', () => !sync._polling);
        clearTimeout(sync._timer);
        sessionUser = B;
        const t0 = Date.now();
        byName.ST_OnlineApps_WazeCluster.emit('visible', { visible: true });
        await until('B\'s own settings: the HUD alone', () => sync.profile === B && render.hud === 1 && render.cluster === 0 &&
            showOn.shown() === 'Show on: HUD (experimental)' && showOn.enabled === true);
        assert(Date.now() - t0 < 1500, `at once, not at a poll: ${Date.now() - t0} ms`);
        console.log('ok   back in focus after a driver switch in the background: the new driver\'s stored settings at once');
        sessionUser = 'a1b2c3d4-0000-4000-8000-000000000001';
        sync._pollMs = 20;
        sync.load();
        await until('A again', () => sync.profile === sessionUser && render.cluster === 1);
        console.log('ok   a page opened again reads the render\'s current state');

        /* The patch the install wrote, from the daemon: its line, Patch
         * greyed, Remove patch and the restart offered. */
        patch.pending = 'apply';
        patch.announce('unknown', 'high', 'patch written; takes effect at the next head-unit start', 'deferred');
        await until('pending on screen', () => status.text === 'Status: Patched after restart' && byName.wocMap.text === 'Cluster map: Waiting for the phone' &&
            byName.wocEnable.enabled === false && byName.wocDisable.enabled === true &&
            byName.wocRestart.visible === true && byName.wocRestart.enabled === true);
        console.log('ok   a pending patch from the daemon: its line, Patch greyed, Remove patch and the restart offered');

        /* Before the head-unit start that starts the daemon: from the marker. */
        byName.ST_OnlineApps_WazeCluster.emit('visible', { visible: false });
        await until('closed', () => patch._clients.size === 0);
        await patch.close();
        fs.writeFileSync(PENDING, JSON.stringify({ action: 'apply' }) + '\n');
        byName.ST_OnlineApps_WazeCluster.emit('visible', { visible: true });
        await until('pending from the marker', () => status.text === 'Status: Patched after restart' &&
            byName.wocEnable.enabled === false && byName.wocDisable.enabled === false && byName.wocRestart.visible === false &&
            byName.wocAaStatus.text === 'Status: Unavailable');
        console.log('ok   installed, the daemon not yet running: the marker\'s pending patch, every button greyed');

        /* The daemon up with the pending patch: the restart press reboots once. */
        patch = new FakePatch(PSOCK);
        await patch.listen();
        patch.pending = 'apply';
        patch.announce('unknown', 'high', 'patch written; takes effect at the next head-unit start', 'deferred');
        await until('restart offered', () => byName.wocRestart.visible === true && byName.wocRestart.enabled === true &&
            byName.wocRestartStatus.visible === false);
        /* NSM does not take it: the reason on the restart's line, CarPlay's line as it was */
        patch.rebootFails = 'refused';
        byName.wocRestart.emit('action');
        await until('failed on screen', () => byName.wocRestartStatus.text === 'Restart: Failed, not accepted' &&
            byName.wocRestartStatus.visible === true && status.text === 'Status: Patched after restart' && byName.wocRestart.enabled === true);
        console.log('ok   a failed restart: its reason on the restart\'s own line, CarPlay\'s line unchanged, the button back');
        patch.rebootFails = null;
        await sleep(450);
        byName.wocRestart.emit('action');
        await until('rebooted once more', () => patch.reboots === 2);
        await until('restarting on screen', () => byName.wocRestartStatus.text === 'Restart: In progress' && byName.wocRestart.enabled === false &&
            status.text === 'Status: Patched after restart');
        await sleep(450);
        byName.wocRestart.emit('action');
        await sleep(100);
        assert.strictEqual(patch.count('reboot'), 2, 'a greyed button pressed sends nothing');
        console.log('ok   pressing the restart button restarts the unit once; pressed again while greyed, nothing');

        /* CarPlay's Wi-Fi band: its row while patchd knows it, the line under
         * it on 2.4 GHz only, neither without patchd. */
        const wifi = byName.wocWifi, hint = byName.wocWifiHint;
        assert.deepStrictEqual([wifi.visible, hint.visible], [false, false], 'no band: neither row');
        patch.setWifi({ band: '5', iface: 'p2p-wlan0-0', freq: 5785 });
        await until('5 GHz', () => wifi.visible === true && wifi.text === 'CarPlay Wi-Fi: 5 GHz' && hint.visible === false);
        assert(/^[A-Z][A-Za-z -]+: [0-9]/.test(wifi.text), 'CarPlay Wi-Fi as Name: Value');
        patch.setWifi({ band: '2.4', iface: 'p2p-wlan0-1', freq: 2462 });
        await until('2.4 GHz', () => wifi.text === 'CarPlay Wi-Fi: 2.4 GHz' && wifi.visible === true && hint.visible === true &&
            hint.text === 'Audio may cut out. On your iPhone, turn Wi-Fi off and on.');
        patch.setWifi({ band: '6', iface: 'p2p-wlan0-1', freq: 5955 });
        await until('a band the app does not know', () => wifi.visible === false && hint.visible === false);
        patch.setWifi({ band: '2.4', iface: 'p2p-wlan0-1', freq: 2462 });
        await until('2.4 GHz again', () => wifi.visible === true && hint.visible === true);
        patch.setWifi(null);
        await until('unknown', () => wifi.visible === false && hint.visible === false);
        console.log('ok   CarPlay Wi-Fi: 5 GHz alone, 2.4 GHz with the line under it; neither while the band is unknown');

        /* wocOverview: the row to the full-screen page, gone only where the page cannot run */
        const conditional = [...hidden, 'wocClusterLayoutStatus', 'wocOverview'].sort();
        assert.strictEqual(byName.wocOverview.visible, true, 'the row to the page is offered until a renderer says it cannot run');
        assert.deepStrictEqual([...shownOrHidden].sort(), conditional, 'only conditional rows change visibility');
        Object.values(components).filter((d) => !conditional.includes(d.name) && d.type !== 'title')
            .forEach((d) => assert.strictEqual(byName[d.name].visible, true, `${d.name} stays on the page`));
        ['wocEnable', 'wocDisable', 'wocAaEnable', 'wocAaDisable', 'wocAaZoomOut', 'wocAaZoomIn', 'wocAaCard', 'wocGuide', 'wocShowOn', 'wocProfile', 'wocHudSize',
            'wocHudLeft', 'wocHudCentre', 'wocHudKeep']
            .forEach((n) => assert.deepStrictEqual([...byName[n].enabledSeen].sort(), [false, true], `${n} greyed and enabled in place`));
        const valueRow = /^[A-Z][A-Za-z ]+: [A-Z0-9\u2014]/;
        ['wocStatus', 'wocAaStatus', 'wocAaZoom', 'wocMap', 'wocHud', 'wocHudSize', 'wocHudPos', 'wocRestartStatus']
            .forEach((n) => assert(valueRow.test(byName[n].text), `${n}: "${byName[n].text}" as Name: Value`));
        console.log('ok   only conditional rows change visibility and the controls enable in place');

        /* ---- the Logs page ---- */
        const lserver = new FakeLogs(LSOCK);
        await lserver.listen();
        const main = byName.ST_OnlineApps_WazeCluster;
        const logsState = byName.ST_OnlineApps_WazeClusterLogs;
        await until('the Logs button', () => byName.wocLogs.visible === true);
        byName.wocLogs.emit('action');
        await until('Logs opened', () => rhmi.opened.indexOf('ST_OnlineApps_WazeClusterLogs') >= 0);
        await until('capture on the Logs page', () => byName.wocCapture.text === 'Start capture' &&
            byName.wocCaptureStatus.text === 'Capture: Unavailable');
        const inactiveBefore = inactiveReports;
        main.emit('visible', { visible: false });
        await sleep(100);
        logsState.emit('visible', { visible: true });
        await until('logs socket open', () => lserver._clients.size === 1);
        await sleep(900);
        assert.strictEqual(inactiveReports, inactiveBefore, 'moving to the Logs page keeps the app shown');
        assert.strictEqual(patch._clients.size, 1, 'and its sockets open');
        await until('logs state shown', () => byName.wocLogsStatus.text === 'Saved logs: None' &&
            byName.wocLogsUrl.text === `Address: ${lserver.url}` && byName.wocLogsSave.enabled === true);
        const qr1 = byName.wocLogsQr.text;
        assert(qr1 && rhmi.handles.has(qr1), 'the QR code shown through a resource handle');
        assert.deepStrictEqual(fs.readFileSync(qr1).slice(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        assert.strictEqual(fs.statSync(qr1).mode & 0o777, 0o644, 'the HMI reads it');
        console.log('ok   Logs opens the Logs page; the app stays shown; the page shows the address and its QR code');

        const app = OnlineApp.instance;
        assert.strictEqual(byName.wocCompare.visible, false);
        assert.strictEqual(byName.wocComparisonResult.visible, false);
        const testEndpoint = `/tmp/woc-sample-${process.pid}.sock`;
        let testPeer;
        const lab = net.createServer(socket => {
            testPeer = socket;
            socket.once('data', data => {
                const mode = String(data).split(' ')[0];
                socket.write(mode + (mode === 'direct' ? ' 8' : ' 1') + ' 1.20 4.50\n');
            });
        });
        await new Promise(resolve => lab.listen(testEndpoint, resolve));
        const priorStatus = app._control.renderStatus;
        try {
            app._comparison.path = testEndpoint;
            logsState.emit('visible', { visible: true });
            app._control._onRender(Object.assign({}, priorStatus, { ev: 'status', state: 'showing', target: 'map',
                cluster: 1, hosted: 0, map_held: 0, map_window: {x: 0, y: 0, w: 1088, h: 480} }));
            await until('installed comparison is available', () => byName.wocCompare.visible && byName.wocCompare.enabled && byName.wocComparisonResult.visible);
            byName.wocCompare.emit('action', { row: 1 });
            await until('direct result', () => byName.wocComparisonResult.text.includes('Faster-ida 4.5 ms'));
            byName.wocCompare.emit('action', { row: 2 });
            await until('batched result', () => byName.wocComparisonResult.text.includes('Scene Lab 4.5 ms'));
            app._control._onRender(Object.assign({}, app._control.renderStatus, {hosted: 1}));
            await until('host takeover ends the sample', () => !byName.wocCompare.enabled && testPeer.destroyed);
        } finally {
            if (testPeer) testPeer.destroy();
            await new Promise(resolve => lab.close(resolve));
            if (priorStatus) app._control._onRender(priorStatus);
            logsState.emit('visible', { visible: true });
        }
        await until('removing the optional component hides the selector', () => !byName.wocCompare.visible && !byName.wocComparisonResult.visible);
        const getBundle = rhmi.getResourceBundle;
        let failedQr;
        rhmi.getResourceBundle = () => ({
            ...getBundle(),
            createResourceHandles([file]) {
                failedQr = file;
                return getBundle().createResourceHandles([file]).then(() => {
                    throw new Error('rejected QR handle');
                });
            }
        });
        await app._showQr(lserver.url + '?retry');
        rhmi.getResourceBundle = getBundle;
        assert(failedQr && !fs.existsSync(failedQr) && !rhmi.handles.has(failedQr), 'pending QR retired on failure');
        assert(fs.existsSync(qr1) && rhmi.handles.has(qr1), 'last successful QR remains available');
        await app._showQr(lserver.url + '?retry');
        assert(byName.wocLogsQr.text !== qr1 && !fs.existsSync(qr1), 'the same URL can retry');
        await app._showQr(lserver.url);
        const qrBeforeSave = byName.wocLogsQr.text;
        console.log('ok   rejected QR resource is retired and the same address can retry');

        app._page.status = 'timeout';
        app._page.probeMs = 1500;
        app._page.retries = 0;
        app._renderLogs();
        assert(byName.wocLogsStatus.text.includes('Display timed out'), 'the Logs page shows the reason');
        byName.wocLogsSave.emit('action');
        app._page.status = null;
        ['wocCaptureStatus', 'wocLogsStatus', 'wocLogsUrl'].forEach((n) => assert(/^[A-Z][a-z ]+: [A-Z0-9h]/.test(byName[n].text), byName[n].text));
        await until('saved', () => byName.wocLogsStatus.text === 'Saved logs: 1' &&
            /^woc-logs-\d{8}T\d{6}Z\.tar\.gz · 412 KB$/.test(byName.wocLogsRow1.text));
        assert.strictEqual(lserver.count('save'), 1);
        assert.deepStrictEqual(lserver.received.find((m) => m.cmd === 'save').page,
            { status: 'timeout', ms: 1500, retries: 0 }, 'the app passes the reason with Save logs');
        assert.strictEqual(byName.wocLogsRow2.text, '');
        console.log('ok   Save logs saves once and lists the archive');

        lserver.url = 'http://172.16.222.97:8475/fedcba9876543210fedcba9876543210/';
        lserver.announce();
        await until('a new QR code', () => byName.wocLogsUrl.text === `Address: ${lserver.url}` && byName.wocLogsQr.text !== qrBeforeSave);
        await until('the old one gone', () => !fs.existsSync(qrBeforeSave) && !rhmi.handles.has(qrBeforeSave));
        lserver.url = null;
        lserver.announce();
        await until('no address', () => byName.wocLogsUrl.text === 'Address: Wi-Fi hotspot off');
        const blank = byName.wocLogsQr.text;
        await until('blank code', () => rhmi.handles.has(blank) && fs.existsSync(blank));
        console.log('ok   a new address gets a new QR code, the old one removed; no address: a blank one');

        /* an overlay takes the screen (ROOT_APP gone) and gives it back; the
         * Logs page says nothing of its own */
        lserver.url = 'http://172.16.222.97:8475/0123456789abcdef0123456789abcdef/';
        lserver.announce();
        rhmi.emit('applicationStackChanged', { OVERLAY: 1 });
        await until('hidden: logs socket closed', () => lserver._clients.size === 0);
        rhmi.emit('applicationStackChanged', { ROOT_APP: 1 });
        await until('back: logs socket open', () => lserver._clients.size === 1 && byName.wocLogsUrl.text === `Address: ${lserver.url}` &&
            byName.wocLogsStatus.text !== 'Saved logs: Connecting…');
        console.log('ok   back from an overlay on the Logs page, the logs socket opens again');

        logsState.emit('visible', { visible: false });
        main.emit('visible', { visible: true });
        await until('logs socket closed', () => lserver._clients.size === 0);
        rhmi.emit('applicationStackChanged', { OVERLAY: 1 });
        await sleep(50);
        rhmi.emit('applicationStackChanged', { ROOT_APP: 1 });
        await sleep(200);
        assert.strictEqual(lserver._clients.size, 0, 'back on the main page: no logs socket');

        /* left from the Logs page, launched again from the tile: the main
         * page, no logs socket (which would start the page server) */
        byName.wocLogs.emit('action');
        main.emit('visible', { visible: false });
        logsState.emit('visible', { visible: true });
        await until('on the Logs page', () => lserver._clients.size === 1);
        rhmi.emit('applicationStackChanged', { OTHER_APP: 1 });
        await until('left: logs socket closed', () => lserver._clients.size === 0);
        rhmi.emit('applicationStackChanged', { ROOT_APP: 1 });
        const uuid = APP_JSON.application.entryPoints[0].uuid;
        let probes = 0;
        const previewName = 'ST_OnlineApps_WazeClusterOverview';
        /* no renderer that can run the full-screen page: the tile opens the list, and the list's row
         * to the page goes (there is no other preview to fall back to, and no option that does nothing) */
        const pageProbe = app._page.probe;
        app._page.probe = () => { probes++; return Promise.resolve(false); };
        app.emit('entryPointExecute', uuid);
        await sleep(400);
        assert.deepStrictEqual(rhmi.entries, [uuid], 'tile opens its mapped native list');
        assert.strictEqual(probes, 1, 'the page\'s renderer is asked once a visit');
        assert(!rhmi.opened.includes(previewName));
        assert.strictEqual(byName.wocOverview.text, 'Layout preview');
        assert.strictEqual(byName.wocOverview.visible, false, 'the row to the page is hidden where the page cannot run');
        await app._openPreview();
        assert.strictEqual(probes, 1, 'known not to run this visit: not asked again');
        assert(!rhmi.opened.includes(previewName));
        /* the next visit asks again, and the row is offered until the renderer has answered */
        let finishProbe;
        app._page.probe = () => { probes++; return new Promise((resolve) => { finishProbe = resolve; }); };
        const visit = app._onEntryPointExecute(uuid);
        await until('asked again on the next visit', () => probes === 2 && !!finishProbe);
        assert.strictEqual(byName.wocOverview.visible, true, 'a new visit: offered again while the renderer is asked');
        finishProbe(false);
        await visit;
        assert.strictEqual(byName.wocOverview.visible, false);
        assert(!rhmi.opened.includes(previewName), 'nothing opened over the list');
        app._page.probe = pageProbe;
        assert.strictEqual(lserver._clients.size, 0, 'a tile launch opens no logs socket');
        assert.strictEqual(patch._clients.size, 1, 'the main page\'s sockets are open');
        console.log('ok   launched from the tile after leaving on the Logs page: the main page, no logs socket');
        assert.strictEqual(patch._clients.size, 1, 'the main page keeps its sockets');
        console.log('ok   leaving the Logs page closes the logs socket');

        /* the app's own page over the whole screen (src/mgu_page.js): where the
         * renderer can run it the tile opens it after the entry state; what
         * is chosen on it is sent as the list's rows send it */
        {
            const page = app._page, overviewState = byName[previewName];
            const kept = { probe: page.probe, show: page.show, update: page.update, hide: page.hide, close: page.close,
                style: render.style, cluster: render.cluster, hud: render.hud, turnCard: render.turnCard, mapZoom: render.mapZoom };
            const shown = [];
            let asked = 0, hidden = 0;
            page.probe = () => { asked++; page.ready = true; return Promise.resolve(true); };
            page.show = (model) => shown.push(model);
            page.update = (model) => shown.push(model);
            page.hide = () => { hidden++; };
            page.close = () => { page.ready = false; };
            render.style = { upper_panel: 0, map_shape: 0, map_feather: 36, card_scale: 100, card_align: 1 };
            render.cluster = 1; render.hud = 0; render.turnCard = 'bottom'; render.mapZoom = 100;
            render.announce('showing', null);
            const before = rhmi.opened.filter((name) => name === previewName).length;
            rhmi.entries.length = 0;
            app.emit('entryPointExecute', uuid);
            await until('the page opened from the tile', () => rhmi.opened.filter((name) => name === previewName).length === before + 1);
            assert.deepStrictEqual(rhmi.entries, [uuid], 'the entry state first, as the HMI needs');
            assert.strictEqual(asked, 1, 'the renderer is asked once');
            main.emit('visible', { visible: false });
            overviewState.emit('visible', { visible: true });
            await until('the page shown', () => shown.length > 0);
            const last = () => shown[shown.length - 1];
            await until('the state on the page', () => last().source === 'map' && last().state === 'Showing');
            assert.strictEqual(last().canChoose, true);
            assert.strictEqual(last().video, false, 'no media source: no Video row');
            assert.deepStrictEqual(last().hud, { on: false, can: true, note: null });
            console.log('ok   the tile opens the full-screen page where the renderer runs it');
            page.visible = true;
            const oldCount = rhmi.opened.length;
            render.received.length = 0;
            for (const name of ['wocZoomDown', 'wocZoomUp', 'wocSettings', 'wocOverviewLogs'])
                byName[name].emit('action');
            await sleep(30);
            assert.strictEqual(rhmi.opened.length, oldCount, 'covered HMI buttons cannot navigate');
            assert.strictEqual(render.received.length, 0, 'covered HMI buttons cannot change zoom');
            page.visible = false;

            const sent = async (what, act, want) => {
                render.received.length = 0;
                act();
                await until(what, () => render.received.length >= want.length);
                await sleep(30);
                const plain = (m) => Object.assign({}, m, m.value === undefined ? {} : { value: Number(m.value) },
                    m.zoom === undefined ? {} : { zoom: Number(m.zoom) });
                assert.deepStrictEqual(render.received.map(plain), want, what);
            };
            await sent('Full screen: the upper panel', () => page.emit('action', 'source', 'full'), [{ cmd: 'map-style', key: 'upper_panel', value: 1 }]);
            await until('Full screen on the page', () => last().source === 'full' && last().sketch.mode === 'full');
            await sent('Phone map: the centre again', () => page.emit('action', 'source', 'map'), [{ cmd: 'map-style', key: 'upper_panel', value: 0 }]);
            await until('Phone map on the page', () => last().source === 'map');
            await sent('Off: the cluster off', () => page.emit('action', 'source', 'off'), [{ cmd: 'cluster', on: '0' }]);
            await until('Off on the page', () => last().source === 'off' && last().state === 'Off');
            assert.strictEqual(last().map.zoom.can, false, 'off: no zoom');
            await sent('Full screen from off: the cluster on, then the panel', () => page.emit('action', 'source', 'full'),
                [{ cmd: 'cluster', on: '1' }, { cmd: 'map-style', key: 'upper_panel', value: 1 }]);
            await until('Full screen from off on the page', () => last().source === 'full');
            await sent('back to the centre', () => page.emit('action', 'source', 'map'), [{ cmd: 'map-style', key: 'upper_panel', value: 0 }]);
            await sent('the HUD on beside the cluster', () => page.emit('action', 'hud'), [{ cmd: 'hud', on: '1' }]);
            await until('the HUD on the page', () => last().hud.on === true);
            await sent('the HUD off', () => page.emit('action', 'hud'), [{ cmd: 'hud', on: '0' }]);
            await sent('zoom in', () => page.emit('action', 'zoom', 1), [{ cmd: 'map-zoom', zoom: 110 }]);
            await until('the zoom on the page', () => last().map.zoom.v === 110);
            await sent('a shape', () => page.emit('action', 'shape', 2), [{ cmd: 'map-style', key: 'shape', value: 2 }]);
            assert.strictEqual(last().map.shape.i, 2, 'the choice shows at once');
            await sent('softer edges', () => page.emit('action', 'feather', 1), [{ cmd: 'map-style', key: 'feather', value: 52 }]);
            await sent('the turn card at the top', () => page.emit('action', 'card', 'top'), [{ cmd: 'turn_card', mode: 'top' }]);
            await until('the card on the page', () => last().card.mode === 'top');
            await sent('a larger card', () => page.emit('action', 'cardSize', 1), [{ cmd: 'map-style', key: 'scale', value: 110 }]);
            await sent('the card to the left', () => page.emit('action', 'cardAlign', 0), [{ cmd: 'map-style', key: 'align', value: 0 }]);
            render.received.length = 0;
            page.emit('action', 'card', 'top');
            page.emit('action', 'shape', 2);
            page.emit('action', 'feather', 9);
            page.emit('action', 'nonsense', 1);
            await sleep(80);
            assert.deepStrictEqual(render.received, [], 'what is already so, out of range or unknown sends nothing');
            console.log('ok   choices on the full-screen page send what the list\'s rows send');

            /* a media source holds the map: the Video row, and the state says so */
            render.mapHeld = true;
            render.announce('showing', null);
            await until('the media hold on the page', () => last().video === true && last().source === 'video');
            assert.strictEqual(last().state, 'Paused for media');
            assert.strictEqual(last().sketch.mode, 'video');
            render.mapHeld = false;
            render.announce('showing', null);
            await until('the hold over', () => last().video === false && last().source === 'map');
            delete render.mapHeld;

            /* the way back to the list, and the page hidden with its state */
            const opened = rhmi.opened.length;
            page.emit('back');
            await until('the list asked for', () => rhmi.opened.length === opened + 1);
            assert.strictEqual(rhmi.opened[opened], 'ST_OnlineApps_WazeCluster');
            overviewState.emit('visible', { visible: false });
            main.emit('visible', { visible: true });
            await until('the page hidden', () => hidden > 0);
            console.log('ok   back from the full-screen page: the list, the page hidden');

            /* a renderer that cannot run it: the list stays the first page */
            page.close();
            page.probe = () => { asked++; return Promise.resolve(false); };
            const count = rhmi.opened.filter((name) => name === previewName).length;
            asked = 0;
            app.emit('entryPointExecute', uuid);
            await sleep(300);
            assert.strictEqual(asked, 1);
            assert.strictEqual(rhmi.opened.filter((name) => name === previewName).length, count, 'no page: the list stays');
            console.log('ok   a renderer that cannot run the page: the list, as before');

            /* what the tile opens: the list at start here (no renderer's socket), the page's own state
             * once a visit found the renderer runs it, the list again once one found it cannot */
            assert.strictEqual(rhmi.mapped[0], main, 'no renderer at start: the tile opens the list');
            assert.strictEqual(rhmi.mapped.indexOf(overviewState) > 0, true, 'the renderer ran the page: the tile opens the page');
            assert.strictEqual(rhmi.mapped[rhmi.mapped.length - 1], main, 'it cannot run the page: the list again');
            const mapEntry = rhmi.mapEntryState;
            rhmi.mapEntryState = (id, state) => state === overviewState ? Promise.reject(new Error('mapping refused')) : mapEntry(id, state);
            await app._mapEntry(true);
            assert.strictEqual(app._entryPage, false, 'a rejected remap keeps the working list');
            app._entryPage = undefined;
            await app._mapEntry(true);
            assert.strictEqual(app._entryPage, false, 'an initial mapping refusal falls back to the list');
            rhmi.mapEntryState = mapEntry;
            page.probe = () => { asked++; page.ready = true; return Promise.resolve(true); };
            app.emit('entryPointExecute', uuid);
            await until('the tile mapped to the page', () => rhmi.mapped[rhmi.mapped.length - 1] === overviewState);
            main.emit('visible', { visible: true });
            await until('the page after the list, this once', () => rhmi.opened[rhmi.opened.length - 1] === previewName);
            main.emit('visible', { visible: false });
            overviewState.emit('visible', { visible: true });
            await sleep(30);
            /* from here the tile opens the page's state itself: no list on the way, nothing opened after it */
            page.close();
            shown.length = 0;
            const states = rhmi.opened.length;
            rhmi.entries.length = 0;
            app.emit('entryPointExecute', uuid);
            overviewState.emit('visible', { visible: true });
            await until('the page drawn over its own state', () => shown.length > 0);
            await sleep(50);
            assert.deepStrictEqual(rhmi.entries, [uuid]);
            assert.strictEqual(rhmi.opened.length, states, 'the tile opens the page alone: the list is never shown on the way');
            console.log('ok   the tile opens the page directly once the renderer is known to run it');

            /* "General" on the page: the patches as the list's rows say them, and what its buttons send */
            const general = last().general;
            assert.deepStrictEqual(Object.keys(general).sort(), ['aa', 'carplay', 'own', 'phoneSize', 'restart']);
            assert.strictEqual(general.phoneSize, null, 'older services keep the previous controls');
            ['carplay', 'aa'].forEach((key) => {
                assert.strictEqual(typeof general[key].patch, 'boolean');
                assert.strictEqual(typeof general[key].remove, 'boolean');
                assert.ok(general[key].state === null || typeof general[key].state === 'string');
            });
            assert.strictEqual(general.carplay.patch, app._control.canEnable(), 'Patch is offered as the list offers it');
            assert.strictEqual(general.aa.remove, app._control.canDisableAa(), 'Remove patch is offered as the list offers it');
            {
                const c = app._control, calls = [];
                const was = { setPhoneSize: c.setPhoneSize, canEnableAa: c.canEnableAa, enableAa: c.enableAa, canDisable: c.canDisable, disableMap: c.disableMap,
                    canRestart: c.canRestart, requestRestart: c.requestRestart };
                c.canEnableAa = () => true; c.enableAa = () => calls.push('aa on');
                c.canDisable = () => false; c.disableMap = () => calls.push('carplay off');
                c.canRestart = () => true; c.requestRestart = () => calls.push('restart');
                c.setPhoneSize = large => calls.push(large ? 'large' : 'standard');
                page.emit('action', 'phoneSize', true);
                page.emit('action', 'phoneSize', false);
                page.emit('action', 'patch', 'aa');
                page.emit('action', 'unpatch', 'carplay');
                page.emit('action', 'restart');
                assert.deepStrictEqual(calls, ['large', 'standard', 'aa on', 'restart'], 'a patch button sends only what its row allows');
                Object.assign(c, was);
            }
            const logsOpened = rhmi.opened.length;
            page.emit('logs');
            await until('the Logs page asked for', () => rhmi.opened.length === logsOpened + 1);
            assert.strictEqual(rhmi.opened[logsOpened], 'ST_OnlineApps_WazeClusterLogs');
            console.log('ok   General on the page: the patches, the restart and the logs');

            /* the tile opens the page's state but the renderer cannot run it (any more): the list, once -
             * back from the list rests on the state's own buttons, and the next press of the tile opens the list */
            overviewState.emit('visible', { visible: false });
            page.close();
            page.probe = () => { asked++; return Promise.resolve(false); };
            app.emit('entryPointExecute', uuid);
            const lists = () => rhmi.opened.filter((name) => name === 'ST_OnlineApps_WazeCluster').length;
            const had = lists();
            overviewState.emit('visible', { visible: true });
            await until('the list in the page\'s place', () => lists() === had + 1);
            overviewState.emit('visible', { visible: false });
            main.emit('visible', { visible: true });
            main.emit('visible', { visible: false });
            overviewState.emit('visible', { visible: true });
            await sleep(80);
            assert.strictEqual(lists(), had + 1, 'back from the list: no second bounce, so the app can be left');
            assert.strictEqual(rhmi.mapped[rhmi.mapped.length - 1], main, 'and the tile opens the list from now on');
            overviewState.emit('visible', { visible: false });
            main.emit('visible', { visible: true });
            console.log('ok   the page\'s state without a renderer: the list once, never a state that cannot be left');

            page.status = 'timeout';
            app._render();
            assert(byName.wocOverview.visible && /Retry page.*timed out/.test(byName.wocOverview.text),
                'the fallback explains the missing page');
            const beforeRetry = rhmi.opened.length;
            page.probe = () => { page.ready = true; page.status = 'ready'; return Promise.resolve(true); };
            await app._openPreview();
            assert.strictEqual(rhmi.opened[beforeRetry], previewName, 'manual retry works without another visit');
            assert.strictEqual(byName.wocOverview.text, 'Layout preview');
            page.status = null;
            Object.assign(page, { probe: kept.probe, show: kept.show, update: kept.update, hide: kept.hide, close: kept.close });
            page.ready = false;
            app._pageUnfit = true;      // (the rest of this run has no renderer)
            render.style = kept.style; render.cluster = kept.cluster; render.hud = kept.hud;
            render.turnCard = kept.turnCard; render.mapZoom = kept.mapZoom;
            render.announce(render.state, render.reason);
            await sleep(100);
            render.received.length = 0;
        }

        /* the display language: every row in its words, English for a word it lacks */
        assert.deepStrictEqual(hmiContexts, ['de.bmw.infotainment.hmi.hmicontext.HMIContext HMI_CID'], 'HMIContext HMI_CID followed');
        render.cluster = render.hud = 1;
        render.announce(render.state, render.reason);
        await until('both displays’ settings visible', () => byName.wocHeadHud.visible && byName.wocClusterLayout.visible);
        const de = require('../src/locales.js').find((l) => l.code === 'de');
        const deWords = de.words;
        de.words = { Patch: 'Patchen', 'Remove patch': 'Patch entfernen', General: 'Allgemein', 'Save logs': 'Logs speichern',
            'Status: {0}': 'Zustand: {0}', 'Saved logs: {0}': 'Gespeicherte Logs: {0}', "Hide BMW's turn box": 'BMW-Abbiegebox ausblenden',
            'HUD map: {0}': 'Karte im HUD: {0}', 'Show on': 'Anzeigen auf', 'HUD (experimental)': 'HUD (experimentell)',
            'Move left': 'Nach links', 'Cluster map layout': 'Kartenlayout im Kombiinstrument', 'Map display': 'Kartenanzeige' };
        const before = ['wocStatus', 'wocAaStatus', 'wocMap', 'wocLogsStatus', 'wocHud'].map((n) => byName[n].text);
        displayLanguage('DEUTSCH');
        await until('German', () => byName.wocEnable.text === 'Patchen' && byName.wocAaDisable.text === 'Patch entfernen' &&
            byName.wocHeadDisplay.text === 'Kartenanzeige' &&
            byName.wocHeadGeneral.text === 'Allgemein' && byName.wocLogsSave.text === 'Logs speichern' &&
            byName.wocGuide.text === 'BMW-Abbiegebox ausblenden' && byName.wocStatus.text === before[0].replace(/^Status:/, 'Zustand:') &&
            byName.wocAaStatus.text === before[1].replace(/^Status:/, 'Zustand:') && byName.wocLogsStatus.text.startsWith('Gespeicherte Logs: ') &&
            byName.wocHud.text === before[4].replace(/^HUD map:/, 'Karte im HUD:') && byName.wocShowOn.cells.HeaderText === 'Anzeigen auf' &&
            byName.wocShowOn.cells['1:ItemText'] === 'HUD (experimentell)' && byName.wocShowOn.cells['0:ItemText'] === 'Cluster' &&
            byName.wocHudLeft.text === 'Nach links' && byName.wocClusterLayout.cells.HeaderText === 'Kartenlayout im Kombiinstrument');
        assert.strictEqual(byName.wocMap.text, before[2], 'a word German lacks: its English');
        assert.strictEqual(byName.wocAaZoomIn.text, 'Zoom in', 'a word German lacks: its English');
        displayLanguage('ENGLISCH__US');
        await until('English again', () => byName.wocEnable.text === 'Patch' && byName.wocHeadGeneral.text === 'General' &&
            byName.wocLogsSave.text === 'Save logs' && byName.wocGuide.text === "Hide BMW's turn box" && byName.wocStatus.text === before[0] &&
            byName.wocHud.text === before[4] && byName.wocHudLeft.text === 'Move left');
        de.words = deWords;
        console.log('ok   a display language change writes every row again in its words, English for a word it lacks');
        await lserver.close();
    } finally {
        await render.close();
        await patch.close();
        [RSOCK, PSOCK, PENDING, LSOCK].forEach((p) => { try { fs.unlinkSync(p); } catch (e) { /* gone */ } });
    }
}

/* The app's sockets keep retrying, so the run ends here. */
(process.argv.includes('--input') ? inputTest() : main()).then(() => {
    console.log('all passed');
    exit(0);
}, (err) => {
    console.log(`FAIL ${err && err.stack}`);
    exit(1);
});
