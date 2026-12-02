#!/usr/bin/env bash
set -euo pipefail

protocol=${1:?pass wayland or x11}
output=${2:?pass an output directory outside the checkout}
binary=${3:?pass the executable built for the selected protocol}
case "$protocol" in
  wayland) unset DISPLAY ;;
  x11) unset WAYLAND_DISPLAY WAYLAND_SOCKET ;;
  *) printf 'Unknown WSLg protocol %s\n' "$protocol" >&2; exit 2 ;;
esac

timeout 30s "$binary" --verify
for scale in 1 2; do
  SLINT_SCALE_FACTOR="$scale" timeout 30s "$binary" --capture "$output"
done

python3 tools/linux/smoke.py --timeout 20 "$protocol" -- "$binary" --probe
