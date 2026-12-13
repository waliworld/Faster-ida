// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/**
 * Models of the full-screen page (src/mgu_page.js) for its test and its
 * pictures: what the app's _pageModel() gives the page in each state.
 */
const fs = require('fs');
const path = require('path');
const MguPage = require('../src/mgu_page.js');

const HERE = path.join(__dirname, '..');

/* The phone's map in a cluster style's window, everything adjustable. */
function base() {
    return {
        state: 'Showing', light: 'ok', canChoose: true, source: 'map', hosted: false, full: 'ok', video: false,
        hud: { on: false, can: true, note: null },
        map: {
            zoom: { v: 120, can: true }, size: { v: 80, can: true }, note: null,
            feather: { i: 2, v: 52, can: true }, shape: { i: 2, can: true },
            position: { i: 0, can: true }, positionNote: null, reset: true
        },
        card: { mode: 'bottom', can: true, adjust: true, size: { i: 1, v: 100 }, align: 1, example: true, note: null },
        guide: { on: true, can: true },
        general: { carplay: { state: 'Patched', light: 'ok', patch: false, remove: true },
            phoneSize: { large: false, can: true, received: 1088 },
            aa: { state: 'Not patched', light: 'idle', patch: true, remove: false },
            own: { on: true, can: true, note: null }, restart: null },
        sketch: { mode: 'map', zoom: 120, size: 80, dx: 0, dy: 0, window: null, shape: 2, feather: 52, card: 'bottom',
            cardScale: 100, align: 1, windowWidth: 0, hosted: false }
    };
}

const merge = (a, b) => {
    Object.keys(b).forEach((k) => {
        if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]);
        else a[k] = b[k];
    });
    return a;
};

const STATES = {
    map: () => base(),
    second: () => merge(base(), { alternate: true }),
    originalService: () => merge(base(), { state: 'Update needed', light: 'warn' }),
    fine: () => merge(base(), { canHandoff: true, canFit: true, hosted: true, full: 'style',
        map: {fine: {x: 10, y: 10}}, sketch: {hosted: true} }),
    handoff: () => merge(base(), {handoff: true, light: 'idle'}),
    /* inside MGU Styles (or another style): its window, the whole panel not on offer */
    hosted: () => merge(base(), { hosted: true, full: 'style', map: { size: { v: 100, can: false }, note: 'Set by cluster style',
        position: { can: false }, positionNote: 'Set by cluster style' }, sketch: { hosted: true, size: 100 } }),
    full: () => merge(base(), { source: 'full', map: { size: { v: 100 }, position: { can: false }, positionNote: 'Reduce size to move',
        shape: { i: 0 }, feather: { i: 0, v: 0 } },
        sketch: { mode: 'full', window: { x: 0, y: 0, w: 1920, h: 646 }, size: 100, shape: 0, feather: 0, zoom: 100, card: 'top' },
        card: { mode: 'top' } }),
    video: () => merge(base(), { source: 'video', video: true, state: 'Paused for media', light: 'idle', sketch: { mode: 'video' } }),
    off: () => merge(base(), { source: 'off', state: 'Off', light: 'idle',
        map: { zoom: { can: false }, size: { can: false }, feather: { can: false }, shape: { can: false }, position: { can: false }, reset: false },
        card: { can: false, adjust: false, example: false }, guide: { can: false }, sketch: { mode: 'off' } }),
    /* before the service has said anything: nothing can be chosen yet */
    connecting: () => merge(base(), { source: null, canChoose: false, state: 'Connecting…', light: 'idle', hud: null, full: null,
        map: { zoom: { v: null, can: false }, size: { v: null, can: false }, feather: { i: null, v: null, can: false },
            shape: { i: null, can: false }, position: { i: null, can: false }, reset: false },
        card: { mode: null, can: false, adjust: false, size: { i: null, v: null }, align: null, example: false }, guide: null,
        sketch: { mode: 'off' } }),
    hudError: () => merge(base(), { hud: { on: false, can: false, note: 'Disabled after errors' } }),
    cardBlocked: () => merge(base(), { card: { note: 'Instrument cluster › Central display area: Map view or Route preview' } })
};

function atlas(code) {
    const read = (name) => MguPage.readAtlas(fs.readFileSync(path.join(HERE, 'package', 'config', 'page', name + '.bin')));
    return MguPage.joinAtlases(read('shapes'), read(code || 'en'));
}

module.exports = { STATES, atlas, base, merge };
