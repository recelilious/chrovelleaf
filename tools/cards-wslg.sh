#!/usr/bin/env bash
set -euo pipefail

mode=${1:-}
output=${2:-}
protocol=${3:-both}
if [[ -z "$output" || ( "$mode" != --build && "$mode" != --trace && "$mode" != --reflow ) ||
      ( "$protocol" != both && "$protocol" != wayland && "$protocol" != xwayland ) ]]; then
    echo 'Usage: bash tools/cards-wslg.sh <--build|--trace|--reflow> <output-directory> [wayland|xwayland]' >&2
    exit 2
fi

export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/chrovelleaf/linux-smoke}"
wayland="$CARGO_TARGET_DIR/debug/chrovelleaf-cards-wayland"
x11="$CARGO_TARGET_DIR/debug/chrovelleaf-cards-x11"
if [[ "$mode" == --build ]]; then
    if [[ "$protocol" != xwayland ]]; then
        cargo build --locked --manifest-path examples/cards/Cargo.toml --no-default-features --features wayland
        cp "$CARGO_TARGET_DIR/debug/chrovelleaf-cards-example" "$wayland"
    fi
    if [[ "$protocol" != wayland ]]; then
        cargo build --locked --manifest-path examples/cards/Cargo.toml --no-default-features --features x11
        cp "$CARGO_TARGET_DIR/debug/chrovelleaf-cards-example" "$x11"
    fi
    exit 0
fi

mkdir -p "$output"
export TMPDIR="$output"
export SLINT_SCALE_FACTOR=1 SLINT_BACKEND=winit-software
trace=--trace
if [[ "$mode" == --reflow ]]; then trace=--reflow-trace; fi
status=0
if [[ "$protocol" != xwayland ]]; then
    (python3 -B tools/linux/smoke.py wayland "$wayland" --frameless --probe &&
        env -u DISPLAY -u WAYLAND_SOCKET timeout 30s "$wayland" --frameless "$trace" "$output/wayland") || status=1
fi
if [[ "$protocol" != wayland ]]; then
    (python3 -B tools/linux/smoke.py x11 "$x11" --probe &&
        env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET timeout 30s "$x11" "$trace" "$output/xwayland") || status=1
fi
exit "$status"
