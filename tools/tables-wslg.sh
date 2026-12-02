#!/usr/bin/env bash
set -euo pipefail

mode=${1:-}
artifacts=${2:-}
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/chrovelleaf/linux-smoke}"
binary="$CARGO_TARGET_DIR/debug/chrovelleaf-tables-consumer"

case "$mode" in
    --build)
        for protocol in wayland x11; do
            cargo build --locked --jobs "${CARGO_BUILD_JOBS:-2}" --manifest-path examples/tables/Cargo.toml --no-default-features --features "$protocol"
            cp "$binary" "$binary-$protocol"
        done
        ;;
    --verify)
        : "${artifacts:?Provide a fixture output directory}"
        mkdir -p "$artifacts"
        export TMPDIR="$artifacts" SLINT_SCALE_FACTOR=1 SLINT_BACKEND=winit-software
        result=0
        python3 -B tools/linux/smoke.py wayland -- "$binary-wayland" || result=1
        env -u DISPLAY -u WAYLAND_SOCKET "$binary-wayland" --verify "$artifacts/wayland" || result=1
        python3 -B tools/linux/smoke.py x11 -- "$binary-x11" || result=1
        env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET "$binary-x11" --verify "$artifacts/xwayland" || result=1
        exit "$result"
        ;;
    *)
        echo 'Usage: bash tools/tables-wslg.sh --build | --verify <output-directory>' >&2
        exit 2
        ;;
esac
