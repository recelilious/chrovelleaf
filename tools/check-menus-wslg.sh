#!/usr/bin/env bash
set -euo pipefail

protocol=${1:?Pass wayland or x11}
artifacts=${2:?Pass an output directory}
case "$protocol" in
  wayland) other=DISPLAY; frame=(--frameless) ;;
  x11) other=WAYLAND_DISPLAY; frame=() ;;
  *) printf 'Unsupported protocol %s\n' "$protocol" >&2; exit 2 ;;
esac

target=${CARGO_TARGET_DIR:-"$HOME/.cache/chrovelleaf/linux-smoke"}
cargo build --offline --locked --no-default-features --features "$protocol" \
  --target-dir "$target" --manifest-path examples/menus-consumer/Cargo.toml
env -u "$other" SLINT_SCALE_FACTOR=1 LC_ALL=C.UTF-8 \
  "$target/debug/chrovelleaf-menus-consumer" "$artifacts" "${frame[@]}"
