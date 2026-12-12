#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Preserve newer or different base builds when the two Store components
# update independently. Both paths use the original service and arguments.
base=${FASTER_MAPS_BASE:-/var/opt/waze-on-cluster/current}/waze-on-cluster
here=${0%/*}
. "$here/file-digest.sh"
expected=4fc5ac2191ba493e34ad50fd13260788d9ea063e495a3864dc164d2e82d2cb10
actual=$(file_digest "$base")
if [ "$actual" = "$expected" ] && [ -x "$here/receiver" ]; then
    exec "$here/receiver" "$@"
fi
exec "$base" "$@"
