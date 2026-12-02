#!/usr/bin/env bash
set -euo pipefail

protocol=${1:?pass wayland or x11}
output=${2:?pass an output directory outside the checkout}
case "$protocol" in
  wayland|x11) ;;
  *) printf 'Unknown WSLg protocol %s\n' "$protocol" >&2; exit 2 ;;
esac

target=${CARGO_TARGET_DIR:-"$HOME/.cache/chrovelleaf/linux-smoke"}
CARGO_TARGET_DIR="$target" cargo +1.96.0 build --locked --no-default-features --features "$protocol" \
  --manifest-path examples/consumer/Cargo.toml --example overlays
binary="$target/debug/examples/overlays"
python3 tools/linux/smoke.py --timeout 20 "$protocol" -- "$binary" --probe

if [[ "$protocol" == wayland ]]; then unset DISPLAY; else unset WAYLAND_DISPLAY WAYLAND_SOCKET; fi
timeout 30s "$binary" --verify
for scale in 1 2; do
  SLINT_SCALE_FACTOR="$scale" timeout 30s "$binary" --capture "$output"
done
