#!/usr/bin/env bash
set -euo pipefail

protocol=${1:?pass wayland or x11}
output=${2:?pass an output directory outside the checkout}
case "$protocol" in
  wayland) unset DISPLAY ;;
  x11) unset WAYLAND_DISPLAY WAYLAND_SOCKET ;;
  *) printf 'Unknown WSLg protocol %s\n' "$protocol" >&2; exit 2 ;;
esac

target=${CARGO_TARGET_DIR:-"$HOME/.cache/chrovelleaf/linux-smoke"}
CARGO_TARGET_DIR="$target" CARGO_PROFILE_DEV_DEBUG=0 cargo +1.96.0 build --locked --no-default-features \
  --manifest-path examples/dates-consumer/Cargo.toml --features "fixture,$protocol"
SLINT_BACKEND=winit-software SLINT_SCALE_FACTOR=1 timeout 45s "$target/debug/chrovelleaf-dates-consumer" --fixture "$output"
