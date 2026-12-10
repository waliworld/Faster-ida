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
console.log('Store branch package inputs verified');
