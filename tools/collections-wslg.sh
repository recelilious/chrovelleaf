#!/usr/bin/env bash
set -euo pipefail
mode=$1
artifacts=$2
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/chrovelleaf/linux-smoke}"
wayland_client="$CARGO_TARGET_DIR/debug/chrovelleaf-collections-wayland"
x11_client="$CARGO_TARGET_DIR/debug/chrovelleaf-collections-x11"
if [[ "$mode" == --build ]]; then
    for protocol in wayland x11; do
        cargo build --locked --manifest-path examples/collections/Cargo.toml --no-default-features --features "$protocol"
        cp "$CARGO_TARGET_DIR/debug/chrovelleaf-collections-example" "$CARGO_TARGET_DIR/debug/chrovelleaf-collections-$protocol"
    done
    exit 0
fi
if [[ "$mode" != --trace && "$mode" != --row-heights && "$mode" != --loading && "$mode" != --presentation ]]; then
    echo 'Usage: bash tools/collections-wslg.sh <--build|--trace|--row-heights|--loading|--presentation> <artifacts-dir>' >&2
    exit 2
fi
mkdir -p "$artifacts"
export TMPDIR="$artifacts"
export SLINT_SCALE_FACTOR=1 SLINT_BACKEND=winit-software
if [[ "$mode" == --trace ]]; then
    python3 tools/linux/smoke.py wayland "$wayland_client" --probe
    python3 tools/linux/smoke.py x11 "$x11_client" --probe
fi
env -u DISPLAY -u WAYLAND_SOCKET "$wayland_client" "$mode" "$artifacts/wayland"
env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET "$x11_client" "$mode" "$artifacts/xwayland"
