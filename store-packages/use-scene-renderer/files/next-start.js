// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Inform the Store about the next start without disturbing any current client.
const name = process.argv[2] === 'restore' ? 'Faster-ida' : 'Scene renderer preview';
console.log(JSON.stringify({reboot: name + ' is selected for the next cluster renderer start.'}));
