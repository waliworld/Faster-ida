// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const assert = require('assert');
const { inspect, observe } = require('./sign_observer');
const base = { type: 'SPEED_LIMIT', value: 50, firstSupplementalType: 'SIGNAL_UNFILLED',
    timestampSec: 900, location: { x: 20.25, y: 4 }, privateField: 'ignored' };
const sign = patch => Object.assign({}, base, patch);
const sample = (items, unit = 'KM_H') => ({ trafficSignRecognition: {speedLimitUnit: unit}, trafficSign: items });
const r = inspect(sample([base, sign({value: 80}), sign({type:'GIVE_WAY'})]));
assert.deepStrictEqual(r, { unit: 'KM_H', limits: [{value: 50, aheadM: 20.3}, {value: 80, aheadM: 20.3}],
    withdrawals: 0, restricted: 0, rejected: 0 });
assert.strictEqual(inspect(sample([base], 'MPH')).unit, 'MPH');
assert.strictEqual(inspect(sample([base], 'MPH')).limits[0].value, 50);
for (const unit of [null, '', 'SIGNAL_UNFILLED']) assert.strictEqual(inspect(sample([base], unit)).rejected, 1);
for (const x of [{value:255}, {value:'40'}, {location:{x:0}}, {timestampSec:NaN}])
    assert.strictEqual(inspect(sample([sign(x)])).rejected, 1);
for (const x of [{firstSupplementalType:'TRUCKS'}, {secondSupplementalType:'RAIN'}, {additionalInfo:'SCHOOL_HOURS'}])
    assert.strictEqual(inspect(sample([sign(x)])).restricted, 1);
for (const type of ['WITHDRAWAL_SPEED_LIMIT_3_DIGITS','GENERAL_WITHDRAWAL'])
    assert.strictEqual(inspect(sample([sign({type})])).withdrawals, 1);
assert.deepStrictEqual(inspect(sample([])).limits, []);
assert.strictEqual(inspect(sample(Array(21).fill(base))).rejected, 1);
assert.strictEqual(inspect(null).rejected, 1);
let seen = null, closed = false;
const watch = (name, instance, handlers) => {
    assert.strictEqual(name, 'de.bmw.environmentalmodel.SignRecognitionFrontCamera');
    assert.strictEqual(instance, '1');
    handlers.TrafficSignRecognitionFrontCamera(sample([base]));
    return { shutdown() { closed = true; } };
};
observe({watch}, r => { seen = r; }).shutdown();
assert(closed && seen.limits.length === 1 && !JSON.stringify(seen).includes('ignored'));
console.log('Camera sign observation tests passed');
