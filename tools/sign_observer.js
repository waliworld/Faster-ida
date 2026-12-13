// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// Optional diagnostic for the style developer. No dependency on the app,
// telemetry or network. A camera observation is not the legal road limit.
// Event names verified against Cluster-threeads, see docs/navigation-probe.md.
const SERVICE = 'de.bmw.environmentalmodel.SignRecognitionFrontCamera';
const EVENT = 'TrafficSignRecognitionFrontCamera';

function free(plate) {
    return plate === 'SIGNAL_UNFILLED' || plate === 'NONE';
}

function inspect(event) {
    const rec = event && event.trafficSignRecognition;
    const reported = rec && rec.speedLimitUnit;
    const unit = typeof reported === 'string' && /^[A-Z_]{1,24}$/.test(reported) ? reported : 'UNKNOWN';
    const list = event && event.trafficSign;
    const summary = { unit, limits: [], withdrawals: 0, restricted: 0, rejected: 0 };
    if (!Array.isArray(list) || list.length > 20) {
        summary.rejected++;
        return summary;
    }
    for (const sign of list) {
        if (!sign || !sign.type || sign.type === 'SIGNAL_UNFILLED') continue;
        const withdraw = sign.type === 'WITHDRAWAL_SPEED_LIMIT_3_DIGITS' || sign.type === 'GENERAL_WITHDRAWAL';
        if (!withdraw && sign.type !== 'SPEED_LIMIT') continue;
        if (!free(sign.firstSupplementalType) ||
            (sign.secondSupplementalType != null && !free(sign.secondSupplementalType)) ||
            (sign.additionalInfo != null && sign.additionalInfo !== 'NO_ADDITIONAL_RESTRICTION')) {
            summary.restricted++;
            continue;
        }
        if (withdraw) {
            summary.withdrawals++;
            continue;
        }
        const value = sign.value;
        const ahead = sign.location && sign.location.x;
        if (!Number.isInteger(value) || value <= 0 || value >= 255 || !Number.isFinite(ahead) || ahead <= 0 ||
            !Number.isFinite(sign.timestampSec) || sign.timestampSec < 0 || unit === 'UNKNOWN' || unit === 'SIGNAL_UNFILLED') {
            summary.rejected++;
            continue;
        }
        // Keep only the observation, not the raw event or a persistent last value.
        summary.limits.push({ value, aheadM: Math.round(ahead * 10) / 10 });
    }
    return summary;
}

// Call only for a short, opt-in diagnostic. The caller owns the subscription
// and must call its shutdown() when leaving diagnostics. No subscription at import.
function observe(signals, receive, log) {
    if (!signals || typeof signals.watch !== 'function' || typeof receive !== 'function')
        throw new TypeError('A signal adapter and diagnostic callback are required');
    return signals.watch(SERVICE, '1', { [EVENT]: event => receive(inspect(event)) }, log);
}

module.exports = { inspect, observe };
