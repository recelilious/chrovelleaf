#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
set -euo pipefail

mode=${1:?pass stock or extended}
archive=${2:?pass the project .crate archive}
destination=${3:?pass a new scratch directory}
target=${CARGO_TARGET_DIR:-"$HOME/.cache/chrovelleaf/linux-smoke"}
node tools/native-semantics/prepare.mjs "$mode" "$archive" "$destination" --menus
for protocol in wayland x11; do
    cargo build -j2 --offline --no-default-features --features "$protocol" \
        --target-dir "$target" --manifest-path "$destination/consumer/Cargo.toml"
    cp -- "$target/debug/chrovelleaf-menus-consumer" "$destination/client-$protocol"
done
