#!/usr/bin/env bash
set -euo pipefail

protocol=${1:?pass wayland or x11}
output=${2:?pass an output directory outside the checkout}
binary=${3:?pass the executable built for the selected protocol}
shift 3
if (( $# > 1 )) || [[ $# -eq 1 && ${1:-} != --frameless ]]; then
  printf 'Usage: %s protocol output binary [--frameless]\n' "$0" >&2
  exit 2
fi
case "$protocol" in
  wayland) unset DISPLAY ;;
  x11) unset WAYLAND_DISPLAY WAYLAND_SOCKET ;;
  *) printf 'Unknown WSLg protocol %s\n' "$protocol" >&2; exit 2 ;;
esac

python3 -B tools/linux/smoke.py --require-exit --timeout 30 "$protocol" -- "$binary" "$@" --verify
for scale in 1 2; do
  SLINT_SCALE_FACTOR="$scale" timeout 30s "$binary" "$@" --capture "$output"
done
