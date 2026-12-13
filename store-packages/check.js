'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
function json(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// A branch package is packed by the Store. It resolves each "from" inside
// the component folder, falling back to its destination path or name.
const listing = json(path.join(root, 'mgu-repo.json'));
assert.strictEqual(listing.schema, 1);
// Validate the dependency graph in branch exports as well as the catalog.
// Do not infer that the three packages are installed just because they exist.
const integration = require('./cluster-render/files/styles_integration');
// Protocol minimums can stay fixed across app and service releases.
// Check compatibility and require exact dependencies on the shipped tools.
const versions = {};
const components = new Map(listing.components.map(c => [c.id, c]));
assert.strictEqual(components.size, listing.components.length, 'duplicate Store component');
for (const id of Object.keys(integration.requires)) {
    const entry = components.get(id);
    assert(entry, 'missing Store component ' + id);
    const manifest = entry.kind === 'app' ? 'mgu-app.json' : 'component.json';
    versions[id] = json(path.join(root, entry.path, manifest)).version;
    const authorManifest = path.join(root, entry.kind === 'app' ? 'apps' : 'native', id, manifest);
    if (fs.existsSync(authorManifest)) assert.strictEqual(versions[id], json(authorManifest).version, id);
    const author = path.join(root, entry.kind === 'app' ? 'apps' : 'native', id,
        entry.kind === 'app' ? 'release.json' : 'component.json');
    if (fs.existsSync(author)) assert.deepStrictEqual(json(author).requires, entry.requires, id);
}
const inventory = Object.keys(versions).map(id => ({id, version: versions[id]}));
const compatible = integration.check(inventory, null, null).installed;
for (const id of Object.keys(versions)) assert.strictEqual(compatible[id], 'ok', id + ' below protocol minimum');
assert.deepStrictEqual(components.get('robertn_waze_cluster').requires, {
    'cluster-render': versions['cluster-render'], 'waze-on-cluster': versions['waze-on-cluster']
});
assert.strictEqual(components.get('waze-on-cluster').requires['cluster-render'], versions['cluster-render']);
for (const id of Object.keys(versions))
    for (const dep of Object.keys(components.get(id).requires))
        assert(dep === 'mgu-deploy' || versions[dep], 'unexpected dependency ' + dep);

for (const entry of listing.components) {
    const folder = path.join(root, entry.path);
    if (entry.kind === 'app') {
        const source = json(path.join(folder, 'mgu-app.json'));
        const staged = json(path.join(folder, source.tree, 'package.json'));
        assert.strictEqual(entry.build, 'unit');
        assert.strictEqual(source.id, entry.id);
        assert.strictEqual(staged.name, entry.id);
        assert.strictEqual(staged.version, source.version);
        for (const name of source.modules) {
            assert(fs.statSync(path.join(folder, name)).isFile(), name);
        }
        continue;
    }

    const tool = json(path.join(folder, 'component.json'));
    assert.strictEqual(tool.id, entry.id);
    assert.strictEqual(tool.kind, 'tool');
    assert(!tool.build, entry.id + ' has a build step');
    for (const [label, items] of [
        ['file', tool.files], ['unit', tool.units], ['drop-in', tool.dropins || []]
    ]) {
        for (const item of items) {
            const from = item.from || item.path || item.name;
            const file = path.join(folder, from);
            assert(fs.existsSync(file) && fs.statSync(file).isFile(),
                entry.id + ': ' + label + ' ' + from + ' is missing');
            if (item.sha256) {
                const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
                assert.strictEqual(hash, item.sha256, file);
            }
        }
    }
}
// Check the actual deployable files, including the socket-activated unit.
// A partial sync must not silently route writes back to the original app.
const settingsApp = path.join(root, components.get('robertn_waze_cluster').path, 'src');
const phone = path.join(root, components.get('waze-on-cluster').path);
const phoneManifest = json(path.join(phone, 'component.json'));
function phoneFile(name) {
    const entry = phoneManifest.files.concat(phoneManifest.units).find(f => (f.path || f.name) === name);
    return path.join(phone, entry.from);
}
function checkEndpoint(file, endpoint) {
    assert(fs.readFileSync(file, 'utf8').includes('/dev/shm/waze-on-cluster/' + endpoint), file + ' requires ' + endpoint);
}
const controller = path.join(settingsApp, 'waze_cluster_control.js');
checkEndpoint(controller, 'ctl.sock');
for (const file of [controller, phoneFile('patchd.js'), phoneFile('recovery.js')]) checkEndpoint(file, 'mgu-patch.sock');
for (const file of [path.join(settingsApp, 'logs_control.js'), phoneFile('logs.js'), phoneFile('waze-on-cluster-logs.socket')]) {
    checkEndpoint(file, 'mgu-logs.sock');
}
for (const file of [controller, phoneFile('waze-on-cluster')]) {
    assert(fs.readFileSync(file).includes('maps_exclusive'), file + ' lacks MGU Maps ownership support');
}
// Run this in branch-only exports as well as complete checkouts.
const pair = require('./cluster-render/files/cluster_render_client').RELEASE;
assert.strictEqual(pair.phone, versions['waze-on-cluster']);
assert.strictEqual(pair.renderer, versions['cluster-render']);
assert(/^[a-f0-9]{40}$/.test(pair.build));
for (const file of [controller, phoneFile('patchd.js'), phoneFile('waze-on-cluster')]) {
    const data = fs.readFileSync(file);
    assert(data.includes(pair.build) && data.includes(pair.phone), 'wrong phone identity in ' + file);
}
for (const name of ['cluster-render-idrive7','cluster-render-idrive8']) {
    const data = fs.readFileSync(path.join(root, components.get('cluster-render').path, 'files', name));
    for (const field of [pair.build, pair.renderer, pair.phone, 'waiting_shaders', 'hidden_free'])
        assert(data.includes(field), 'missing ' + field + ' in ' + name);
}
console.log('Store branch package inputs verified');

// Branch updates can be staged before the commit-pinned HTTPS catalog exists.
// At publication, check the two install paths together.
if (process.argv.includes('--catalog')) {
    const catalog = json(path.join(root, 'catalog.json'));
    const ids = list => list.components.map(c => c.id).sort();
    assert.deepStrictEqual(ids(catalog), ids(listing));
    assert.strictEqual(new Set(ids(catalog)).size, listing.components.length);
    assert(/^[0-9a-f]{40}$/.test(catalog.commit));
    for (const entry of listing.components) {
        const name = entry.kind === 'app' ? 'mgu-app.json' : 'component.json';
        const source = json(path.join(root, entry.path, name));
        const row = catalog.components.find(c => c.id === entry.id);
        for (const field of ['kind', 'title', 'description', 'requires', 'mguHmi', 'build', 'uninstallable'])
            assert.deepStrictEqual(row[field], entry[field], entry.id + ' ' + field);
        assert.strictEqual(row.version, source.version);
        const file = entry.id + '@' + source.version + '.tgz';
        const archive = fs.readFileSync(path.join(root, 'store-assets', file));
        assert.strictEqual(row.artifact.name, file);
        assert.strictEqual(row.artifact.size, archive.length);
        assert.strictEqual(row.artifact.sha256, crypto.createHash('sha256').update(archive).digest('hex'));
        assert.strictEqual(row.artifact.url,
            'https://raw.githubusercontent.com/waliworld/Faster-ida/' + catalog.commit + '/store-assets/' + file);
    }
    const maps = components.get('robertn_waze_cluster');
    const iconPath = 'store-assets/robertn_waze_cluster.png';
    const icon = fs.readFileSync(path.join(root, iconPath));
    const app = catalog.components.find(c => c.id === maps.id);
    assert.strictEqual(app.iconSha256, crypto.createHash('sha256').update(icon).digest('hex'));
    assert.strictEqual(app.icon, 'https://raw.githubusercontent.com/waliworld/Faster-ida/' + catalog.commit + '/' + iconPath);
    const tree = json(path.join(root, maps.path, 'mgu-app.json')).tree;
    const common = path.join(root, maps.path, tree, 'rhmiData/variantGroups/Common');
    assert(icon.equals(fs.readFileSync(path.join(common, 'images/robertn_waze_cluster_icon.png'))));
    assert.strictEqual(json(path.join(common, 'texts/en_GB.json')).SID_WOC_TITLE, maps.title);
    const buildHeader = path.join(root, 'native/cluster-render/kit/faster_build.h');
    if (fs.existsSync(buildHeader)) {
        const match = fs.readFileSync(buildHeader, 'utf8').match(/#define FASTER_BUILD_ID "([a-f0-9]{40})"/);
        assert(match, 'Set the release source revision before packaging');
        assert.strictEqual(match[1], pair.build);
        for (const binary of ['cluster-render-idrive7', 'cluster-render-idrive8', 'waze-on-cluster']) {
            const id = binary.startsWith('cluster-render-') ? 'cluster-render' : 'waze-on-cluster';
            const data = fs.readFileSync(path.join(root, components.get(id).path, 'files', binary));
            assert(data.includes(match[1]), 'wrong source revision in ' + binary);
        }
    }
    require('./transfer')(catalog, true);
    console.log('Store branch, HTTPS catalog and transfer feeds agree');
}
