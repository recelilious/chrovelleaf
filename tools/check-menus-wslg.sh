#!/usr/bin/env bash
set -euo pipefail

action=${1:?Pass build or run}
protocol=${2:?Pass wayland or x11}
case "$protocol" in
  wayland) other=DISPLAY; frame=(--frameless) ;;
  x11) other=WAYLAND_DISPLAY; frame=() ;;
  *) printf 'Unsupported protocol %s\n' "$protocol" >&2; exit 2 ;;
esac

target=${CARGO_TARGET_DIR:-"$HOME/.cache/chrovelleaf/linux-smoke"}
client="$target/debug/chrovelleaf-menus-consumer-$protocol"
case "$action" in
  build)
    cargo build -j2 --offline --locked --no-default-features --features "$protocol" \
      --target-dir "$target" --manifest-path examples/menus-consumer/Cargo.toml
    cp -- "$target/debug/chrovelleaf-menus-consumer" "$client"
    ;;
  run)
    artifacts=${3:?Pass an output directory}
    shift 3
    exec env -u "$other" SLINT_SCALE_FACTOR=1 LC_ALL=C.UTF-8 "$client" "$artifacts" "${frame[@]}" "$@"
    ;;
  *) printf 'Unsupported action %s\n' "$action" >&2; exit 2 ;;
esac
