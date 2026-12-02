#!/usr/bin/env python3
"""Compare indicator snapshots from a real WSLg winit window with pinned Chromium."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess

from smoke import query, session, wayland_toplevel_frame


def run(*command, **kwargs):
    subprocess.run(command, check=True, **kwargs)


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("output", type=Path, help="local directory for captures and logs")
    args = parser.parse_args()
    protocol = args.protocol
    root = Path(__file__).resolve().parents[2]
    output = args.output.resolve()
    native = output / protocol
    browser = output / "chromium"
    native.mkdir(parents=True, exist_ok=True)

    # Use Linux npm binaries even when the worktree is shared with Windows.
    cache = Path.home() / ".cache/chrovelleaf/indicators-reference"
    ref = cache / "reference"
    ref.mkdir(parents=True, exist_ok=True)
    (cache / "research").mkdir(exist_ok=True)
    shutil.copy2(root / "research/upstreams.json", cache / "research")
    for name in ("package.json", "package-lock.json", "indicators.jsx", "indicators.mjs", "compare-indicators.mjs"):
        shutil.copy2(root / "reference" / name, ref)
    run("npm", "ci", "--no-audit", "--no-fund", cwd=ref)
    run("npx", "playwright", "install", "chromium", "--only-shell", cwd=ref)
    font = "Liberation Sans"
    run("node", ref / "indicators.mjs", browser, font)

    env, endpoint, projected = session(protocol)
    if protocol == "x11":
        require("XWAYLAND" in query(env, "xdpyinfo", "-queryExtensions"), "Expected the WSLg XWayland server")
    target = Path(env.get("CARGO_TARGET_DIR", str(Path.home() / ".cache/chrovelleaf/linux-smoke"))).resolve()
    env["CARGO_TARGET_DIR"] = str(target)
    env.pop("SLINT_DEBUG_PERFORMANCE", None)
    run("cargo", "+1.96.0", "build", "--locked", "--manifest-path", "examples/indicators/Cargo.toml",
        "--no-default-features", "--features", f"{protocol},comparison", cwd=root, env=env)
    executable = target / "debug/chrovelleaf-indicators-example"

    for profile in ("light", "dark", "coarse", "reduced"):
        trace = native / f"{profile}.connect"
        log = native / f"{profile}.log"
        with log.open("wb") as stream:
            run("strace", "-D", "-qq", "-s", "256", "-e", "trace=connect", "-o", trace,
                executable, "--compare-winit", native, profile, font,
                env=env, stdout=stream, stderr=stream, timeout=30)
        socket = next((line for line in trace.read_text().splitlines()
                       if line.endswith("= 0") and (str(endpoint) in line or str(projected) in line)), None)
        require(socket, f"Missing successful WSLg socket connection for {profile}")
        contents = log.read_text(errors="replace")
        marker = f"Verified native {profile} profile"
        require(marker in contents, f"Missing native comparison result for {profile}")
        if protocol == "wayland":
            frame = wayland_toplevel_frame(contents)
            require(frame, f"Missing Wayland shared-memory toplevel frame for {profile}")
            print(frame)
        print(next(line for line in contents.splitlines() if marker in line))
    run("node", ref / "compare-indicators.mjs", native, browser)


if __name__ == "__main__":
    main()
