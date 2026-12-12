// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const net = require('net');
const sample = require('./sample');

// Each control connection owns only its own sample renderer client. Closing
// the controller, stopping the unit, or the independent deadline releases it.
function serve(endpoint, createClient, duration) {
    let active = null, idle;
    const peers = new Set();
    const server = net.createServer(socket => {
        clearTimeout(idle);
        peers.add(socket);
        let client, input = '', requested = false, closed = false;
        let deadline = setTimeout(stop, 2000);
        function stop() {
            if (closed) return;
            closed = true;
            clearTimeout(deadline);
            if (client) client.close();
            if (active === stop) active = null;
            socket.destroy();
        }
        function failed(reason) {
            if (closed) return;
            console.warn('scene comparison ended:', String(reason).slice(0, 160));
            stop();
        }
        socket.on('error', stop);
        socket.on('end', stop);
        socket.on('close', () => {
            stop();
            peers.delete(socket);
            if (!peers.size) idle = setTimeout(() => server.close(), 2500);
        });
        socket.setEncoding('ascii');
        socket.on('data', chunk => {
            if (closed) return;
            if (requested || input.length + chunk.length > 32) return stop();
            input += chunk;
            if (!input.includes('\n')) return;
            const m = /^(direct|batch) (\d{1,4}) (\d{1,3})\n$/.exec(input);
            if (!m || Number(m[2]) + sample.width > 1088 || Number(m[3]) + sample.height > 480) return stop();
            requested = true;
            if (active) active();
            active = stop;
            clearTimeout(deadline);
            deadline = setTimeout(stop, duration);
            const mode = m[1];
            let refs, began, submitted, reported = false;
            const shown = new Set();
            try {
                client = createClient();
                client.on('disconnected', stop);
                client.on('quarantine', reason => { if (reason) failed(reason); });
                client.on('refused', (op, ref, why) => failed(why));
                client.on('host', (target, ev) => { if (target === 'map' && ev.into) stop(); });
                client.on('layer', (ref, state, why) => {
                    if (!refs || refs.indexOf(ref) < 0 || closed) return;
                    // A new mesh can report stalled before its geometry arrives.
                    if (state === 'error' || (reported && state !== 'shown')) return failed(why || state);
                    if (state === 'shown') shown.add(ref);
                    else shown.delete(ref);
                    if (!reported && shown.size === refs.length) {
                        reported = true;
                        const ack = elapsed(began);
                        socket.write([mode, refs.length, submitted, ack].join(' ') + '\n');
                        console.log('scene comparison', mode, 'layers', refs.length, 'submit ms', submitted, 'shown ack ms', ack);
                    }
                });
                client.once('ready', () => {
                    if (closed) return;
                    try {
                        began = process.hrtime();
                        refs = sample.draw(client, mode, Number(m[2]), Number(m[3]));
                        submitted = elapsed(began);
                    } catch (e) { failed(e.message); }
                });
                client.connect();
            } catch (e) { failed(e.message); }
        });
    });
    server.maxConnections = 4;
    server.listen(endpoint);
    return server;
}

function elapsed(start) {
    const delta = process.hrtime(start);
    return (delta[0] * 1000 + delta[1] / 1e6).toFixed(2);
}

if (require.main === module) {
    const { ClusterRender } = require('/var/opt/cluster-render/current/cluster_render_client.js');
    serve({ fd: 3 }, () => new ClusterRender('cluster-scene-lab'), 20000);
}
module.exports = { serve };
