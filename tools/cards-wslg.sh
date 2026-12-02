#!/usr/bin/env bash
set -euo pipefail

mode=${1:-}
output=${2:-}
if [[ -z "$output" || ( "$mode" != --build && "$mode" != --trace ) ]]; then
    echo 'Usage: bash tools/cards-wslg.sh <--build|--trace> <output-directory>' >&2
    exit 2
fi

export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/chrovelleaf/linux-smoke}"
wayland="$CARGO_TARGET_DIR/debug/chrovelleaf-cards-wayland"
x11="$CARGO_TARGET_DIR/debug/chrovelleaf-cards-x11"
if [[ "$mode" == --build ]]; then
    cargo build --locked --manifest-path examples/cards/Cargo.toml --no-default-features --features wayland
    cp "$CARGO_TARGET_DIR/debug/chrovelleaf-cards-example" "$wayland"
    cargo build --locked --manifest-path examples/cards/Cargo.toml --no-default-features --features x11
    cp "$CARGO_TARGET_DIR/debug/chrovelleaf-cards-example" "$x11"
    exit 0
fi

mkdir -p "$output"
export TMPDIR="$output"
export SLINT_SCALE_FACTOR=1 SLINT_BACKEND=winit-software
python3 tools/linux/smoke.py wayland "$wayland" --probe
python3 tools/linux/smoke.py x11 "$x11" --probe
env -u DISPLAY -u WAYLAND_SOCKET "$wayland" --trace "$output/wayland"
env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET "$x11" --trace "$output/xwayland"
