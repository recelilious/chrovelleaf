#!/usr/bin/env bash
set -euo pipefail

action=${1:?Pass build-wayland, build-x11, wayland or xwayland}
output=${2:?Pass the local artifact directory}
target=${CARGO_TARGET_DIR:-"$HOME/.cache/chrovelleaf/linux-smoke"}
client="$target/debug/chrovelleaf-menus-consumer"

case "$action" in
    build-wayland)
        cargo build -j2 --offline --locked --no-default-features --features wayland,ime-probe --target-dir "$target" \
            --manifest-path examples/menus-consumer/Cargo.toml
        cp -- "$client" "$output/menus-ime-wayland"
        ;;
    build-x11)
        cargo build -j2 --offline --locked --no-default-features --features x11,ime-winit-trace \
            --target-dir "$target" --manifest-path examples/menus-consumer/Cargo.toml
        cp -- "$client" "$output/menus-ime-linux"
        ;;
    wayland)
        status=0
        timeout 5s dbus-run-session -- env -u DISPLAY -u WAYLAND_SOCKET WAYLAND_DEBUG=client \
            SLINT_SCALE_FACTOR=1 "$output/menus-ime-wayland" --ime-observe "$output/wayland.state" \
            --frameless >"$output/wayland.log" 2>&1 || status=$?
        if [[ $status -ne 124 ]]; then
            echo "Wayland client exited before the observation interval (status $status)" >&2
            exit 1
        fi
        grep -m1 -E 'xdg_surface#[0-9]+\.ack_configure\(' "$output/wayland.log"
        grep -m1 -E 'wl_surface#[0-9]+\.attach\(wl_buffer#[0-9]+' "$output/wayland.log"
        grep -E 'wl_registry#[0-9]+\.global\(.*, "(wl_seat|[^" ]*text_input[^" ]*|[^" ]*input_method[^" ]*)",' \
            "$output/wayland.log" | sed -E 's/^.*"([^"]+)".*$/\1/' | sort -u
        printf '\nText-input bindings and traffic\n'
        grep -E '(\.bind\(.*text_input|text_input(_manager)?_v[0-9]+#[0-9]+\.)' "$output/wayland.log" || :
        ;;
    xwayland)
        exec timeout 30s dbus-run-session -- bash tools/linux/check-xwayland-ime.sh "$output"
        ;;
    *) echo "Unsupported action: $action" >&2; exit 2 ;;
esac
