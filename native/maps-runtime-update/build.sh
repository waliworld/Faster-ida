#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
set -eu
here=$(pwd)
native=$(cd .. && pwd)
base="$native/cluster-render"
image=$(make -s -C "$base" image | tail -1)
mkdir -p build
docker run --rm --network none --platform linux/amd64 --user "$(id -u):$(id -g)" \
    -v "$native:/w" -w /w/waze-on-cluster "$image" \
    make -s -j"${JOBS:-4}" BUILD=../maps-runtime-update/build VERSION=1.16.13+metrics.1 \
    ../maps-runtime-update/build/target/waze-on-cluster
cp "$native/waze-on-cluster/patch/shutdown_mark.sh" "$here/build/shutdown_mark.sh"
