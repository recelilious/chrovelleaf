#!/usr/bin/env bash
# Run through tools/with-desktop.ps1 from the Windows host when testing WSLg.
set -euo pipefail
executable=$1
output=$2
script_dir=$(cd -- "$(dirname -- "$0")" && pwd)
export SLINT_BACKEND=winit-software

for protocol in wayland x11; do
  python3 -B "$script_dir/smoke.py" "$protocol" -- "$executable"
  if [[ $protocol == wayland ]]; then
    desktop=(env -u DISPLAY)
  else
    desktop=(env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET)
  fi
  capture="$output/$protocol"
  mkdir -p -- "$capture"
  "${desktop[@]}" "$executable" --capture "$capture"
  "${desktop[@]}" "$executable" --exercise
done
