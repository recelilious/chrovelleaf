#!/usr/bin/env bash
# Run through tools/with-desktop.ps1 from the Windows host when testing WSLg.
set -euo pipefail
output=$3
script_dir=$(cd -- "$(dirname -- "$0")" && pwd)
export SLINT_BACKEND=winit-software

check() {
  local protocol=$1 executable=$2
  local -a desktop
  if [[ $protocol == wayland ]]; then
    desktop=(env -u DISPLAY -u WAYLAND_SOCKET)
  else
    desktop=(env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET)
  fi
  python3 -B "$script_dir/smoke.py" "$protocol" -- "$executable" || return
  local capture="$output/$protocol" status=0
  mkdir -p -- "$capture" || return
  "${desktop[@]}" "$executable" --capture "$capture" || status=1
  "${desktop[@]}" "$executable" --exercise || status=1
  return "$status"
}

status=0
check wayland "$1" || status=1
check x11 "$2" || status=1
exit "$status"
