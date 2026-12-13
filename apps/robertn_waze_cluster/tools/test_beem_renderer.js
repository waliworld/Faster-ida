// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// node tools/test_beem_renderer.js ABSOLUTE_BEEM_SRC HOST_SERVICE
// Real player and renderer protocol. Only display, map owner and capture are fake.
const assert = require('assert');
const fs = require('fs');
const { spawn } = require('child_process');
const { once } = require('events');
const { FakeRender } = require('./fakes');
const { ClusterRender } = require('../../../native/cluster-render/js/cluster_render_client');
const Video = require(process.argv[2] + '/cluster_video.js');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
    const dir = fs.mkdtempSync('/tmp/woc-beem-render-');
    const render = new FakeRender(dir + '/control');
    const sock = dir + '/screen';
    const service = spawn(process.argv[3], [sock], { env: Object.assign({}, process.env, { CR_TEST_ID7: '1' }) });
    const exited = once(service, 'exit');
    const observer = new ClusterRender('test-observer', sock);
    let error, allowed = true, n = 0;
    const player = new Video({
        allowed: () => allowed, followMaps: () => true,
        controlPath: render.path, socketPath: sock,
        capture: () => Buffer.alloc(86400, (++n % 10) * 18),
        failed: (why, detail) => { error = [why, detail].join(' '); }
    });
    render.mapHeld = false;
    render.style = { target: 'map', map_window: { x: 0, y: 0, w: 1088, h: 480 }, upper_panel: 0 };
    render.announce('showing', null);
    render.on('command', m => {
        if (m.cmd !== 'hold-map') return;
        render.mapHeld = !!m.on;
        render.announce('showing', null);
    });
    try {
        await Promise.race([once(service.stdout, 'data'), exited.then(() => { throw Error('host quit'); })]);
        await render.listen();
        const ready = once(observer, 'ready');
        observer.connect();
        await ready;
        player.update();
        let shown = false;
        for (let i = 0; i < 40 && !error; ++i) {
            await sleep(80);
            const result = once(observer, 'status');
            observer.status();
            const [text] = await result;
            if (/^layer .*video of mgu_browser_video on map, .*: shown/m.test(text) && n >= 5) {
                shown = true;
                break;
            }
        }
        assert(!error && shown && render.mapHeld, error || 'missing visible video on map');
        allowed = false;
        player.update();
        for (let i = 0; i < 100 && render.mapHeld; ++i) await sleep(10);
        assert(!render.mapHeld);
        console.log('Real player and renderer accepted video, displayed frames and released navigation');
    } finally {
        player.stop();
        observer.close();
        service.stdin.end();
        await exited;
        await render.close();
        fs.rmdirSync(dir);
    }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
