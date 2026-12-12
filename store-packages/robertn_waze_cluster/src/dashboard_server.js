// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { HUD_SIZE_STEPS, SHOWN_ON, CLUSTER_SIZE_STEPS, CLUSTER_POSITION_COUNT } = require('./waze_cluster_control.js');

const files = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/dashboard.css': ['dashboard.css', 'text/css; charset=utf-8'],
    '/dashboard.js': ['dashboard.js', 'application/javascript; charset=utf-8']
};

function status(control, preview) {
    const render = control.renderStatus || {};
    const placement = control.clusterPlacement();
    return {
        preview,
        ready: control.connectedRender() && control.connectedPatch(),
        display: control.shownOn(),
        hosted: !!render.hosted,
        standalone: Number.isInteger(render.upper_panel) ? render.upper_panel : null,
        panelWindow: !render.hosted && render.target === 'panel' ? control.mapWindow() : null,
        layout: render.cluster_layout_limited ? 0 : control.clusterLayout(),
        clusterStep: placement.step,
        clusterPosition: placement.position,
        customLayout: control.customClusterLayout(),
        layoutLimited: !!render.cluster_layout_limited,
        canDisplay: control.canChooseShownOn(),
        canLayout: control.canSetClusterLayout(),
        canZoom: control.canSetMapZoom(),
        zoom: control.mapZoom(),
        shape: Number.isInteger(render.map_shape) ? render.map_shape : null,
        feather: Number.isInteger(render.map_feather) ? render.map_feather : null,
        canStyle: control.connectedRender() && control.clusterOn() === true,
        hud: control.hudOn() === true,
        hudStep: control.hudSizeStep(),
        hudSize: control.hudSizeText().replace(/^Size: /, ''),
        hudPosition: control.hudPositionText().replace(/^Position: /, ''),
        canHud: control.canChangeHudSize(),
        canCentreHud: control.canCentreHud()
    };
}

function apply(control, api, request) {
    if (!request || typeof request !== 'object') {
        return false;
    }
    const { action, value } = request;
    switch (action) {
    case 'display':
        if (!api.canDisplay || SHOWN_ON.indexOf(value) < 0) return false;
        control.showOn(value);
        return true;
    case 'layout':
        if (!api.canLayout || !Number.isInteger(value) || value < 0 || value > 5) return false;
        control.setClusterLayout(value);
        return true;
    case 'cluster-size':
        if (!api.canLayout || !api.customLayout || !Number.isInteger(value) || value < 0 || value > CLUSTER_SIZE_STEPS) return false;
        control.setClusterSizeStep(value);
        return true;
    case 'map-zoom':
        if (!api.canZoom || !Number.isInteger(value) || value < 100 || value > 160) return false;
        control.setMapZoom(value);
        return true;
    case 'standalone':
        if (!api.canStyle || !api.canDisplay || api.hosted || api.standalone == null || (value !== 0 && value !== 1)) return false;
        control.setMapStyle('upper_panel', value);
        return true;
    case 'map-shape':
    case 'map-feather': {
        const shape = action === 'map-shape';
        if (!api.canStyle || (shape ? api.shape : api.feather) == null ||
            !(shape ? [0, 1, 2, 3] : [0, 36, 52, 84, 160]).includes(value)) return false;
        control.setMapStyle(shape ? 'shape' : 'feather', value);
        return true;
    }
    case 'cluster-position':
        if (!api.canLayout || !api.customLayout || api.clusterStep === CLUSTER_SIZE_STEPS ||
            !Number.isInteger(value) || value < 0 || value >= CLUSTER_POSITION_COUNT) return false;
        control.setClusterPosition(value);
        return true;
    case 'hud-size':
        if (!api.canHud || !Number.isInteger(value) || value < 0 || value > HUD_SIZE_STEPS) return false;
        control.setHudSizeStep(value);
        return true;
    case 'hud-move':
        if (!api.canHud || ['left', 'right', 'up', 'down'].indexOf(value) < 0) return false;
        control.moveHud(value);
        return true;
    case 'hud-centre':
        if (!api.canCentreHud) return false;
        control.centreHud();
        return true;
    default:
        return false;
    }
}

/* The caller supplies a WazeClusterControl with its own lifecycle and driver
 * profile guard. Bind the live adapter on the head unit's loopback only. */
function createDashboard(control, preview = false) {
    const installed = path.join(__dirname, '..', 'dashboard');
    const directory = fs.existsSync(installed) ? installed : path.join(__dirname, '..', 'package', 'dashboard');
    const assets = {};
    Object.keys(files).forEach((url) => {
        const [file, type] = files[url];
        assets[url] = { body: fs.readFileSync(path.join(directory, file)), type };
    });
    return http.createServer((req, res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'");
        res.setHeader('Cache-Control', 'no-store');

        const reply = (code, body, type) => {
            res.writeHead(code, { 'Content-Type': type });
            res.end(body);
        };
        const json = (code, body) => reply(code, JSON.stringify(body), 'application/json; charset=utf-8');

        const host = req.headers.host || '';
        if (!preview && !/^(127\.0\.0\.1|\[::1\])(:[0-9]+)?$/.test(host)) {
            return json(403, { error: 'loopback dashboard required' });
        }
        if (req.method === 'GET' && Object.prototype.hasOwnProperty.call(assets, req.url)) {
            const { body, type } = assets[req.url];
            return reply(200, body, type);
        }
        if (req.method === 'GET' && req.url === '/api/status') {
            return json(200, status(control, preview));
        }
        if (req.method !== 'POST' || req.url !== '/api/settings') {
            return json(404, { error: 'not found' });
        }
        const origin = req.headers.origin;
        if (req.headers['x-maps-action'] !== '1' || req.headers['content-type'] !== 'application/json' ||
            (!preview && origin && origin !== 'http://' + host)) {
            return json(403, { error: 'same-origin dashboard request required' });
        }
        let raw = '';
        let tooLarge = false;
        req.setEncoding('utf8');
        req.on('data', (chunk) => {
            if (tooLarge) return;
            raw += chunk;
            if (raw.length > 1024) {
                tooLarge = true;
                res.setHeader('Connection', 'close');
                json(413, { error: 'request too large' });
            }
        });
        req.on('end', () => {
            if (tooLarge) return;
            let fields;
            try {
                fields = JSON.parse(raw);
            } catch (e) {
                return json(400, { error: 'invalid JSON' });
            }
            const ok = apply(control, status(control, preview), fields);
            return json(ok ? 200 : 409, status(control, preview));
        });
    });
}

module.exports = { createDashboard };
