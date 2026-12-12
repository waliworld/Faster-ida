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
rust_dir="$native/waze-on-cluster/daemon/docker"
rust_image="woc-daemon-build:$(cksum < "$rust_dir/Dockerfile" | cut -d' ' -f1)"
docker image inspect "$rust_image" >/dev/null 2>&1 || docker build --platform linux/amd64 -t "$rust_image" "$rust_dir"
docker run --rm --network none --platform linux/amd64 --user "$(id -u):$(id -g)" \
    -v "$native:/w" -w /w/maps-runtime-update "$rust_image" \
    rustc --edition=2021 --target x86_64-unknown-linux-musl -C opt-level=3 \
    -C panic=abort -C strip=symbols select_receiver.rs -o build/select-receiver
