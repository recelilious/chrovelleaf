#!/usr/bin/env bash
set -euo pipefail

. /etc/os-release
if [[ $ID != fedora ]]; then
    printf 'This script requires Fedora.\n' >&2
    exit 1
fi

sudo dnf install -y gcc gcc-c++ pkgconf-pkg-config python3 \
    fontconfig-devel dejavu-sans-fonts libwayland-client libxkbcommon libxkbcommon-x11 \
    libX11 libXcursor libXi libXrandr strace xprop xwininfo xdpyinfo
fc-cache

if ! command -v rustup >/dev/null; then
    printf 'Install rustup from https://rustup.rs and add it to PATH, then rerun this script.\n' >&2
    exit 1
fi
rustup toolchain install 1.96.0 --profile minimal
rustc +1.96.0 --version
