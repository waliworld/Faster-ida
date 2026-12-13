// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// The phone request is independent of the logical map slot and GPU zoom.
// Standard plans omit --res. Keep that choice when a map is re-enabled.
function displayArgs(panel, mode, large, record) {
    var args = ['--panel', panel];
    if (panel !== 'high' || mode !== 'avb') return args;
    if (large === undefined) {
        var saved = record && record.args;
        var i = Array.isArray(saved) ? saved.indexOf('--res') : -1;
        large = !record || (i >= 0 && saved[i + 1] === '1632x720');
    }
    if (large === true) args.push('--res', '1632x720');
    return args;
}

function installArgs(record, legacy) {
    // Replay the complete enabled plan, including custom panels and sinks.
    if (record && record.enabled === true && Array.isArray(record.args) && record.args.length)
        return record.args;
    // Migrations from the older on-disk setup keep the original geometry.
    return displayArgs('high', 'avb', legacy ? false : undefined, record);
}

module.exports = { displayArgs: displayArgs, installArgs: installArgs };
