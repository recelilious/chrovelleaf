#!/usr/bin/env bash
set -euo pipefail

mode=${1:-}
artifacts=${2:-}
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/chrovelleaf/linux-smoke}"
binary="$CARGO_TARGET_DIR/debug/chrovelleaf-tables-consumer"

case "$mode" in
    --build)
        cargo build --locked --jobs "${CARGO_BUILD_JOBS:-2}" --manifest-path examples/tables/Cargo.toml --no-default-features --features wayland,x11
        ;;
    --verify)
        : "${artifacts:?Provide a fixture output directory}"
        mkdir -p "$artifacts"
        export TMPDIR="$artifacts" SLINT_SCALE_FACTOR=1 SLINT_BACKEND=winit-software
        python3 -B tools/linux/smoke.py both -- "$binary"
        env -u DISPLAY -u WAYLAND_SOCKET "$binary" --verify "$artifacts/wayland"
        env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET "$binary" --verify "$artifacts/xwayland"
        ;;
    *)
        echo 'Usage: bash tools/tables-wslg.sh --build | --verify <output-directory>' >&2
        exit 2
        ;;
esac
