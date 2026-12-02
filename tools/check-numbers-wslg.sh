#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 3 || ( $1 != wayland && $1 != x11 ) ]]; then
    echo 'Usage: bash tools/check-numbers-wslg.sh wayland|x11 EXECUTABLE OUTPUT' >&2
    exit 2
fi

protocol=$1
executable=$(realpath "$2")
output=$(realpath -m "$3")
mkdir -p "$output"
export TMPDIR="$output"
export SLINT_SCALE_FACTOR=1

if [[ $protocol == wayland ]]; then
    extra=(--frameless)
    display=(env -u DISPLAY -u WAYLAND_SOCKET)
else
    extra=()
    display=(env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET)
fi

python3 -B tools/linux/smoke.py "$protocol" -- "$executable" "${extra[@]}" | tee "$output/protocol.txt"
"${display[@]}" LC_ALL=C.UTF-8 "$executable" --capture "$output" "${extra[@]}" | tee "$output/fixture.txt"
