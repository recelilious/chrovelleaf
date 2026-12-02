#!/usr/bin/env bash
set -eu

if [[ $# != 1 ]]; then
    echo "Usage: bash tools/check-colors-wslg.sh <output-directory>" >&2
    exit 2
fi

artifacts=$(realpath -m "$1")
cd "$(dirname "${BASH_SOURCE[0]}")/.."
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-"$HOME/.cache/chrovelleaf/linux-smoke"}
export SLINT_SCALE_FACTOR=1

status=0
for protocol in wayland x11; do
    executable="$CARGO_TARGET_DIR/debug/chrovelleaf-colors-consumer"
    if ! cargo +1.96.0 build --locked --manifest-path examples/colors-consumer/Cargo.toml \
        --no-default-features --features "$protocol"; then
        status=1
        continue
    fi
    if [[ $protocol == wayland ]]; then
        name=wayland
        frame=(--frameless)
        environment=(env -u DISPLAY)
    else
        name=xwayland
        frame=()
        environment=(env -u WAYLAND_DISPLAY)
    fi
    if ! python3 tools/linux/smoke.py --timeout 15 "$protocol" -- "$executable" "${frame[@]}"; then
        status=1
    fi
    for profile in light dark rtl disabled; do
        if ! "${environment[@]}" "$executable" "${frame[@]}" --capture "$artifacts/$name" "$profile"; then
            status=1
            break
        fi
    done
done
exit "$status"
