// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

var assert = require('assert');
var size = require('../phone_size.js');
var area = require('../safe_area.js');
var standard = ['--panel', 'high'];
var large = standard.concat(['--res', '1632x720']);
var custom = ['--panel', 'mid', '--capture', '/custom'];
function record(args, enabled) { return { args: args, enabled: enabled }; }

assert.deepStrictEqual(size.installArgs(null, false), large);
assert.deepStrictEqual(size.displayArgs('high', 'avb', undefined, null), large);
assert.deepStrictEqual(size.installArgs(null, true), standard);
[standard, large, custom, standard.concat(['--res', '1200x528'])].forEach(function (args) {
    var rec = record(Object.freeze(args), true);
    assert.deepStrictEqual(size.installArgs(rec, false), args);
    assert.deepStrictEqual(size.installArgs(rec, true), args);
});
[standard, large].forEach(function (args) {
    var saved = record(args, false);
    assert.deepStrictEqual(size.displayArgs('high', 'avb', undefined, saved), args);
    assert.deepStrictEqual(size.displayArgs('high', 'avb', true, saved), large);
    assert.deepStrictEqual(size.displayArgs('high', 'avb', false, saved), standard);
});
['udp', 'fifo'].forEach(function (mode) {
    assert.deepStrictEqual(size.displayArgs('high', mode, undefined, null), standard);
});
assert.deepStrictEqual(size.displayArgs('mid', 'avb', undefined, null), ['--panel', 'mid']);
assert.strictEqual(area.defaultSafeKey('1632x720', true), '12x552+801+108');
assert.strictEqual(area.defaultSafeKey('1632x720', false), '756x552+429+108');
console.log('Native Large default, saved plans, Standard, alternate modes and safe areas passed');
