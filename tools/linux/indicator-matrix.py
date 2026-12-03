#!/usr/bin/env python3
"""Compare indicator snapshots from a real WSLg winit window with pinned Chromium."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import time

from smoke import query, session, wayland_toplevel_frame


def run(*command, **kwargs):
    subprocess.run(command, check=True, **kwargs)


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def capture(executable, protocol, native, profile, font, env):
    for attempt in range(1, 4):
        suffix = "" if attempt == 1 else f".retry-{attempt}"
        trace = native / f"{profile}{suffix}.connect"
        log = native / f"{profile}{suffix}.log"
        command = ["strace", "-D", "-qq", "-s", "256", "-e", "trace=connect", "-o", trace,
                   executable, "--compare-winit", native, profile, font]
        with log.open("wb") as stream:
            result = subprocess.run(command, env=env, stdout=stream, stderr=stream, timeout=30)
        contents = log.read_text(errors="replace")
        missing_frame = protocol == "wayland" and not wayland_toplevel_frame(contents)
        if result.returncode == 0 and not missing_frame:
            return trace, contents
        connection_lost = "Broken pipe (os error 32)" in contents or "Connection reset by peer (os error 104)" in contents
        transient = connection_lost or (missing_frame and result.returncode == 0)
        if protocol != "wayland" or not transient or "panicked at" in contents or attempt == 3:
            raise RuntimeError(f"{protocol}/{profile} lacked transport evidence or exited {result.returncode}. See {log}.")
        print(f"Retrying {protocol}/{profile} after display startup failed. See {log}.", flush=True)
        time.sleep(0.3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("output", type=Path, help="local directory for captures and logs")
    parser.add_argument("--archive", type=Path, help="build a new external consumer from this crate and run AT-SPI")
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
    for name in ("package.json", "package-lock.json", "indicators.jsx", "indicators.mjs", "compare-indicators.mjs", "progress-lifecycle.mjs"):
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
    manifest = root / "examples/indicators/Cargo.toml"
    if args.archive:
        external = native / "external"
        run("node", root / "tools/stage-indicator-example.mjs", args.archive.resolve(), external)
        manifest = external / "consumer/Cargo.toml"
    run("cargo", "+1.96.0", "build", "--locked", "--manifest-path", manifest,
        "--no-default-features", "--features", f"{protocol},comparison", cwd=root, env=env)
    executable = target / "debug/chrovelleaf-indicators-example"

    for profile in ("light", "dark", "coarse", "reduced"):
        trace, contents = capture(executable, protocol, native, profile, font, env)
        socket = next((line for line in trace.read_text().splitlines()
                       if line.endswith("= 0") and (str(endpoint) in line or str(projected) in line)), None)
        require(socket, f"Missing successful WSLg socket connection for {profile}")
        marker = f"Verified native {profile} profile"
        require(marker in contents, f"Missing native comparison result for {profile}")
        if protocol == "wayland":
            frame = wayland_toplevel_frame(contents)
            require(frame, f"Missing Wayland shared-memory toplevel frame for {profile}")
            print(frame)
        print(next(line for line in contents.splitlines() if marker in line))
        if profile == "light":
            lifecycle = next(line for line in contents.splitlines() if line.startswith("Lifecycle:"))
            print(lifecycle)
    run("node", ref / "compare-indicators.mjs", native, browser)
    if args.archive:
        with (native / "progress-atspi.jsonl").open("w") as log:
            run("python3", "-B", root / "tools/linux/progress-lifecycle-atspi.py", protocol, executable, stdout=log)


if __name__ == "__main__":
    main()
