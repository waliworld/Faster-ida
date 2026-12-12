// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { FakeRender, FakePatch } = require('./fakes.js');
const { WazeClusterControl, SIZE } = require('../src/waze_cluster_control.js');
const { createDashboard } = require('../src/dashboard_server.js');

async function main() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'map-display-'));
    const renderPath = path.join(dir, 'render.sock');
    const patchPath = path.join(dir, 'patch.sock');
    const render = new FakeRender(renderPath);
    const patch = new FakePatch(patchPath);
    await render.listen();
    await patch.listen();
    render.hosted = true;
    render.hostedLayout = 0;
    render.mapZoom = 100;
    render.style = { map_shape: 0, map_feather: 0, upper_panel: 0 };
    render.layoutMax = 95;
    render.announce('showing', '');
    patch.res = SIZE;
    patch.announce('patched', 'high', null);
    const control = new WazeClusterControl({ renderPath, patchPath, pendingPath: path.join(dir, 'pending') });
    control.open();
    const server = createDashboard(control, true);
    server.listen(Number(process.env.MAPS_PREVIEW_PORT || 3000), process.env.MAPS_PREVIEW_HOST || '127.0.0.1', () => {
        console.log('Maps on cluster simulator is listening on port ' + server.address().port);
    });
    process.on('SIGTERM', async () => {
        control.close();
        await render.close();
        await patch.close();
        server.close(() => {
            fs.rmdirSync(dir);
            process.exit(0);
        });
    });
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
