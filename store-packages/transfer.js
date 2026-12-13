// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// Store 0.8.83 openLead matches the installed English title after the old
// public source is removed. Keep the published package and its hash intact.
// The tools-only path must never offer to replace the original Maps UI.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.join(__dirname, '..');

function transfers(catalog, check) {
    const legacy = {
        'cluster-render': 'Cluster renderer',
        'waze-on-cluster': 'Maps on cluster',
        robertn_waze_cluster: 'Maps on cluster'
    };
    const rows = catalog.components.map(c => {
        assert(legacy[c.id] && !c.path && c.artifact, c.id);
        // Avoid translations for another component in the transfer feeds.
        const {texts, ...row} = c;
        return {...row, title: legacy[c.id],
            description: 'Faster-ida upgrade to ' + c.title + ' ' + c.version + '. ' + c.description};
    });
    assert.strictEqual(rows.length, 3);
    const tools = rows.filter(c => c.kind === 'tool');
    assert.strictEqual(tools.length, 2);
    for (const [name, components] of [['move-services.json', tools], ['move-to-faster.json', rows]]) {
        const file = path.join(root, name);
        const contents = JSON.stringify({schema: catalog.schema, commit: catalog.commit, components}, null, 2) + '\n';
        if (check) assert.strictEqual(fs.readFileSync(file, 'utf8'), contents, 'Stale ' + name);
        else fs.writeFileSync(file, contents);
    }
}
module.exports = transfers;
if (require.main === module) transfers(require('../catalog.json'), process.argv.includes('--check'));
