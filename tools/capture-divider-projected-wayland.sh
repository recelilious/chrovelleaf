#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 || ! $3 =~ ^(1|1\.25|1\.5|2|3)$ ]]; then
    echo "Usage: bash tools/capture-divider-projected-wayland.sh EXECUTABLE OUTPUT SCALE" >&2
    exit 2
fi
executable=$1
output=$2
scale=$3
unset DISPLAY WAYLAND_SOCKET SLINT_LINE_BY_LINE
export SLINT_SCALE_FACTOR=$scale
font=$(fc-match -f '%{family}' 'DejaVu Sans')
[[ $font == 'DejaVu Sans' ]]
mkdir -p "$output/native"
fc-match -f '%{file}\n' 'DejaVu Sans' | while IFS= read -r font_file; do
    sha256sum "$font_file"
done > "$output/font-$scale.sha256"
python3 -B tools/linux/smoke.py --timeout 25 --require-exit --require-live-frame \
    --logs "$output/transport/$scale" wayland -- \
    "$executable" --placement-frameless "$output/native" "$scale"
