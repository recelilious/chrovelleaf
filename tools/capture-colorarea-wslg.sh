#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 ]]; then
    echo "Usage: bash tools/capture-colorarea-wslg.sh {wayland|x11} <executable> <output>" >&2
    exit 2
fi

protocol=$1
executable=$2
output=$3
frame=()
case "$protocol" in
    wayland) unset DISPLAY; frame=(--frameless) ;;
    x11) unset WAYLAND_DISPLAY ;;
    *) echo "Expected wayland or x11" >&2; exit 2 ;;
esac
unset WAYLAND_SOCKET
export SLINT_BACKEND=winit-software
python3 tools/linux/smoke.py --timeout 20 --logs "$output/transport" "$protocol" -- "$executable" "${frame[@]}"
"$executable" "${frame[@]}" --area-gradient-matrix "$output"
"$executable" "${frame[@]}" --area-gradient-edge-matrix "$output/axis-edges"
