// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// Importing this file does not connect to any service, open a display or
// subscribe to the car. Styles owns the subscriptions and their lifetimes.
const requires = Object.freeze({
    'cluster-render': '1.9.27', 'waze-on-cluster': '1.16.25', robertn_waze_cluster: '1.7.29'
});

function current(version, minimum) {
    if (typeof version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version)) return false;
    const a = version.split('.').map(Number), b = minimum.split('.').map(Number);
    for (let i = 0; i < 3; ++i) if (a[i] !== b[i]) return a[i] > b[i];
    return true;
}

// inventory is a snapshot of installed components, never a catalog of
// available downloads. Only a current, connected service can confirm runtime.
function check(inventory, cr, status) {
    const installed = {};
    for (const id of Object.keys(requires)) {
        const rows = Array.isArray(inventory) && inventory.filter(row => row && row.id === id);
        installed[id] = !rows ? 'unknown' : !rows.length ? 'missing' : rows.length > 1 ? 'conflict' :
            rows[0].repository && String(rows[0].repository).toLowerCase() !== 'waliworld/faster-ida' ? 'provider' :
            current(rows[0].version, requires[id]) ? 'ok' : 'update';
    }
    const renderer = !!(cr && cr.ready && cr.verified === true && cr.provider === 'faster-ida' &&
        typeof cr.buildId === 'string' && /^[0-9a-f]{40}$/.test(cr.buildId) && cr.implementation === 'faster-ida' && cr.mapReady &&
        current(cr.rendererVersion, requires['cluster-render']));
    // A connected direct publisher can confirm its version even before the
    // phone produces a picture. Do not override an explicit provider conflict.
    const event = cr && cr.ready && cr.mapSource;
    // A withdrawal supersedes the last file read. Do not revive a stale
    // provider during a restart or a media handoff.
    const peer = event || status;
    const phone = !!(peer && !peer.conflict && (peer.ev === 'status' ||
        (peer.ev === 'map_source' && peer.available === 1)) &&
        peer.service_provider === 'faster-ida' && peer.service_implementation === 'faster-ida' &&
        current(peer.service_version, requires['waze-on-cluster']) && !!cr && peer.service_version === cr.phoneVersion);
    // Independent of the inventory. Never hold verified gauges for a phone.
    const matchedBuild = !!(renderer && phone && peer.service_build === cr.buildId);
    const exactNative = matchedBuild && Array.isArray(inventory) &&
        inventory.some(r => r && r.id === 'cluster-render' && r.version === cr.rendererVersion) &&
        inventory.some(r => r && r.id === 'waze-on-cluster' && r.version === peer.service_version);
    return { installed, renderer, phone, matchedBuild,
        verified: exactNative && Object.keys(installed).every(id => installed[id] === 'ok') };
}

// Pass the running Styles version from its own package. The full result is
// for installation diagnostics. Gauges depend only on a verified renderer.
function checkFamily(stylesVersion, inventory, cr, status) {
    const report = check(inventory, cr, status);
    const styles = current(stylesVersion, '3.30.15');
    return Object.assign({}, report, { styles, verified: styles && report.verified });
}

// Field and direction names from BMW Guidance and ProjectedModeGuiding.
// See docs/navigation-probe.md for reference projects and signal caveats.
const interfaces = Object.freeze({
    guidance: 'de.bmw.infotainment.navigation.guiding.Guidance',
    phone: 'de.bmw.infotainment.navigation.projectedmodeguiding.ProjectedModeGuiding'
});
const directions = ['NONE', 'STRAIGHT_ON', 'LEFT', 'SLIGHT_LEFT', 'HARD_LEFT',
    'RIGHT', 'SLIGHT_RIGHT', 'HARD_RIGHT', 'UTURN_RIGHT', 'UTURN_LEFT'];
function arrows(list) {
    const out = [];
    for (const item of list.slice(0, 10)) {
        const dir = Number.isInteger(item) ? directions[item] : item;
        if (directions.indexOf(dir) > 0 && !out.includes(dir)) out.push(dir);
    }
    return out;
}
function lanes(value) {
    const row = value && Array.isArray(value.rows) && value.rows[0];
    if (!row || !Array.isArray(row.lanes) || !row.lanes.length || row.lanes.length > 16) return null;
    const result = [];
    for (const lane of row.lanes) {
        if (!lane || typeof lane !== 'object' || Array.isArray(lane)) return null;
        const list = Array.isArray(lane.directionsToFollow) ? lane.directionsToFollow.slice(0, 9) : [];
        const follow = arrows([lane.directionToFollow].concat(list));
        const other = arrows(Array.isArray(lane.otherDirections) ? lane.otherDirections : [])
            .filter(d => !follow.includes(d));
        const info = lane.additionalLaneInfo;
        const restricted = !(info == null || info === 0 || info === 'NONE');
        const recommended = !restricted && follow.length > 0 && row.recommendedCarPositionLaneIndex === result.length;
        result.push({ follow, other, recommended, restricted,
            highlighted: !restricted && follow.length > 0 && (recommended || lane.isHighlighted === true) });
    }
    return result.some(l => l.follow.length || l.other.length) ? result : null;
}

// Call once per maneuver with the active provider. Invalidate queued callbacks
// before unsubscribe so a late reply cannot revive a previous route.
async function watchLanes(signals, provider, receive, log) {
    if (!Object.prototype.hasOwnProperty.call(interfaces, provider) || typeof receive !== 'function')
        throw Error('active guidance provider required');
    let live = true, previous = '';
    function update(value) {
        if (!live) return;
        const next = lanes(value);
        const key = JSON.stringify(next);
        if (key === previous) return;
        previous = key;
        receive(next);
    }
    let sub;
    try {
        sub = await signals.watch(interfaces[provider], 'Main_Instance', { currentLaneGuiding: update }, log);
        if (!sub || typeof sub.shutdown !== 'function') throw Error('lane subscription unavailable');
    } catch (e) {
        live = false;
        receive(null);
        throw e;
    }
    return { shutdown() {
        if (!live) return;
        live = false;
        receive(null);
        return sub.shutdown();
    } };
}

// Accept only a normalized, verified active limit from the BMW road adapter.
// Never infer this from a camera sighting, vehicle speed or a turn event.
// Re-evaluate with the current road and monotonic time, including on withdrawal.
function activeLimit(sample, road, now) {
    if (!sample || sample.source !== 'bmw-active-road' || sample.valid !== true ||
        sample.applies !== true || sample.conditional !== false || sample.road !== road ||
        typeof road !== 'string' || !road.length || !Number.isFinite(now) ||
        !Number.isFinite(sample.at) || sample.at < 0 || now < sample.at || now - sample.at >= 3000 ||
        !Number.isInteger(sample.value) || sample.value < 1 ||
        !(sample.unit === 'MPH' ? sample.value <= 100 : sample.unit === 'KM_H' && sample.value <= 160)) return null;
    return { value: sample.value, unit: sample.unit };
}

// Keep a single gate for the lifetime of the renderer client. The theme owns
// visibility, fallback policy and map source sizing. Never retry or rebuild here.
function mapGate(cr, changed) {
    let id = 0, active = 0, timer = null, state = 'idle', closed = false, live = false;
    function publish(next, box) {
        if (timer) clearTimeout(timer);
        timer = null;
        if (next === 'idle') { active = 0; live = false; }
        if (state === next && !box) return;
        state = next;
        changed(next, box || null);
    }
    function ready(target, event) {
        if (!closed && active && target === 'map' && cr.ready && cr.mapReady &&
            event.placement_id === active && state !== 'ready' &&
            [event.x,event.y,event.w,event.h].every(Number.isInteger) &&
            event.x >= 0 && event.y >= 0 && event.w > 0 && event.h > 0 &&
            event.x + event.w <= 1920 && event.y + event.h <= 720)
            publish('ready', {x:event.x, y:event.y, w:event.w, h:event.h});
    }
    function clear() { publish('idle'); }
    function ownership(target, event) {
        if (target !== 'map') return;
        // Initial arbitration may report waiting before the panel comes up.
        if (event.state === 'live') live = true;
        else if (live || state === 'ready') clear();
    }
    function refused(op) { if (op === 'host') clear(); }
    function source(event) { if (event.conflict || (event.available === 0 && (live || state === 'ready'))) clear(); }
    const handlers = { map_ready:ready, hosting:ownership, disconnected:clear, mismatch:clear, map_source:source, refused };
    Object.keys(handlers).forEach(name => cr.on(name, handlers[name]));
    return {
        // Call on a placement change, never in the frame loop. The client
        // validates the rectangle and keeps its existing compatibility path.
        place(view, options, waitMs) {
            if (closed || !cr.ready || !cr.verified || (cr.mapSource && cr.mapSource.conflict)) return false;
            const opts = Object.assign({}, options);
            const show = view === 'window' || view === 'wide';
            const gate = show && cr.ready && cr.mapReady;
            if (gate) {
                id = id === 0x7fffffff ? 1 : id + 1;
                opts.placement_id = id;
            }
            if (!cr.mapWindow(view, opts)) {
                clear();
                return false;
            }
            active = gate ? id : 0;
            if (!gate) publish(show ? 'fallback' : 'idle');
            else {
                const placement = active;
                publish('waiting');
                if (active !== placement || closed || state !== 'waiting') return true;
                timer = setTimeout(() => {
                    if (active === placement && !closed) publish('fallback');
                },
                    Number.isInteger(waitMs) && waitMs > 0 && waitMs <= 2000 ? waitMs : 350);
            }
            return true;
        },
        shutdown() {
            if (closed) return;
            closed = true;
            Object.keys(handlers).forEach(name => cr.removeListener(name, handlers[name]));
            clear();
        }
    };
}


// Populate one existing mesh part on a change. Coordinates are in the
// style's own viewport, with y down. No new layers or per-frame submissions.
function laneGeometry(row, width, height) {
    if (!Array.isArray(row) || !row.length || row.length > 16 ||
        !Number.isInteger(width) || !Number.isInteger(height) ||
        width < row.length * 24 || width > 1920 || height < 32 || height > 646) return null;
    const g = { positions: [], colors: [], indices: [] };
    const cell = width / row.length;
    const dim = [0.47, 0.55, 0.64], light = [0.92, 0.96, 1], active = [0.16, 0.91, 0.79];
    function polygon(points, rgb) {
        const i = g.positions.length / 3;
        for (const pt of points) {
            g.positions.push(2 * pt[0] / width - 1, 1 - 2 * pt[1] / height, 0);
            g.colors.push(rgb[0], rgb[1], rgb[2], 1);
        }
        g.indices.push(i, i+2, i+1);
        if (points.length === 4) g.indices.push(i, i+3, i+2);
    }
    function line(a, b, thickness, color, head) {
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.sqrt(dx*dx + dy*dy);
        const ux = dx / len, uy = dy / len;
        const point = (p, f, side) => [p[0] + thickness * (f*ux - side*uy), p[1] + thickness * (f*uy + side*ux)];
        const end = head ? -1.7 : 0.2;
        polygon([point(a,-0.2,-0.5),point(b,end,-0.5),point(b,end,0.5),point(a,-0.2,0.5)], color);
        if (head) polygon([point(b,-2.1,-1.5), b, point(b,-2.1,1.5)], color);
    }
    const paths = {
        STRAIGHT_ON: [[0,4],[0,-4]],
        SLIGHT_LEFT: [[0,4],[0,0],[-3.4,-3.4]],
        LEFT: [[0,4],[0,-1],[-4,-1]],
        HARD_LEFT: [[0,4],[0,-2],[-3.6,1.6]],
        UTURN_LEFT: [[2,4],[2,-2],[1,-3],[-1,-3],[-2,-2],[-2,2]]
    };
    for (let i = 0; i < row.length; ++i) {
        const lane = row[i], cx = (i + 0.5) * cell;
        const dirs = lane.follow.concat(lane.other);
        if (dirs.length > 3 || dirs.length * 14 > cell) return null; // let Styles choose a wider window
        const size = Math.min(height * 0.84, cell / Math.max(dirs.length, 1)) / 10;
        const color = lane.restricted ? dim : lane.highlighted ? active : light;
        if (lane.highlighted) line([cx-cell*0.36,height*0.91], [cx+cell*0.36,height*0.91],
            Math.min(height*0.06, cell*0.09), color, false);
        dirs.forEach((dir, j) => {
            const ox = cx + (j - (dirs.length - 1)/2) * 10 * size;
            const sign = dir.includes('RIGHT') ? -1 : 1;
            const path = paths[dir.replace('RIGHT', 'LEFT')].map(p =>
                [ox + sign*p[0]*size, height*0.44 + p[1]*size]);
            for (let k = 1; k < path.length; ++k)
                line(path[k-1], path[k], size, j < lane.follow.length ? color : dim, k === path.length-1);
        });
    }
    return g.indices.length ? g : null;
}
module.exports = { requires, check, checkFamily, mapGate, lanes, watchLanes, laneGeometry, activeLimit };
