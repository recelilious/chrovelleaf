#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 4 ]]; then
    echo "Usage: bash tools/capture-swatch-picker-wslg.sh {wayland|x11} <executable> <plan> <output>" >&2
    exit 2
fi

protocol=$1
executable=$2
plan=$3
output=$4
frame=()
case "$protocol" in
    wayland) unset DISPLAY; frame=(--frameless) ;;
    x11) unset WAYLAND_DISPLAY ;;
    *) echo "Expected wayland or x11" >&2; exit 2 ;;
esac
unset WAYLAND_SOCKET
export SLINT_BACKEND=winit-software SLINT_SCALE_FACTOR=1
python3 tools/linux/smoke.py --timeout 20 --logs "$output/transport" "$protocol" -- "$executable" "${frame[@]}"
"$executable" "${frame[@]}" --swatch-picker "$plan" "$output"
