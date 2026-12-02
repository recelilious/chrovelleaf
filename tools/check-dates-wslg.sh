#!/usr/bin/env bash
set -euo pipefail

mode=${1:?pass build or capture}
protocol=${2:?pass wayland or x11}
case "$protocol" in
  wayland) unset DISPLAY ;;
  x11) unset WAYLAND_DISPLAY WAYLAND_SOCKET ;;
  *) printf 'Unknown WSLg protocol %s\n' "$protocol" >&2; exit 2 ;;
esac

target=${CARGO_TARGET_DIR:-"$HOME/.cache/chrovelleaf/linux-smoke"}
case "$mode" in
  build)
    CARGO_TARGET_DIR="$target" CARGO_PROFILE_DEV_DEBUG=0 cargo +1.96.0 build -j2 --locked --no-default-features \
      --manifest-path examples/dates-consumer/Cargo.toml --features "fixture,$protocol"
    install -m 755 "$target/debug/chrovelleaf-dates-consumer" "$target/debug/chrovelleaf-dates-consumer-$protocol"
    ;;
  capture)
    output=${3:?pass an output directory outside the checkout}
    SLINT_BACKEND=winit-software SLINT_SCALE_FACTOR=1 timeout 45s \
      "$target/debug/chrovelleaf-dates-consumer-$protocol" --fixture "$output"
    ;;
  *) printf 'Unknown fixture mode %s\n' "$mode" >&2; exit 2 ;;
esac
