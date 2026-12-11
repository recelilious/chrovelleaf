#!/usr/bin/env python3
"""Compare indicator snapshots from a real WSLg winit window with pinned Chromium."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time

from smoke import mapped_x11_window, query, session, wayland_toplevel_frame


def run(*command, **kwargs):
    subprocess.run(command, check=True, **kwargs)


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def x11_size(info):
    dimensions = re.search(r"Width:\s+(\d+)\s+Height:\s+(\d+)", info)
    return tuple(map(int, dimensions.groups())) if dimensions else None


def x11_in_viewport(info, viewport, expected_size):
    origin = re.search(r"Absolute upper-left X:\s+(-?\d+)\s+Absolute upper-left Y:\s+(-?\d+)", info)
    if not origin or x11_size(info) != expected_size or "Map State: IsViewable" not in info:
        return False
    x, y = map(int, origin.groups())
    width, height = expected_size
    return 0 <= x <= viewport[0] - width and 0 <= y <= viewport[1] - height


def capture(executable, protocol, native, profile, fonts, env, full_size, x11_viewport):
    for attempt in range(1, 4):
        suffix = "" if attempt == 1 else f".retry-{attempt}"
        trace = native / f"{profile}{suffix}.connect"
        log = native / f"{profile}{suffix}.log"
        mode = "--compare-winit-full" if full_size else "--compare-winit"
        command = ["strace", "-D", "-qq", "-s", "256", "-e", "trace=connect", "-o", trace,
                   executable, mode, native, profile, *fonts]
        drawable = None
        x11_bounds = None
        with log.open("wb") as stream:
            with subprocess.Popen(command, env=env, stdout=stream, stderr=stream) as process:
                deadline = time.monotonic() + 4
                while x11_viewport and process.poll() is None and time.monotonic() < deadline:
                    started = re.search(r"Requesting (\d+)×(\d+) .* for PID (\d+)", log.read_text(errors="replace"))
                    if started and (mapped := mapped_x11_window(env, int(started[3]))):
                        x11_bounds = query(env, "xwininfo", "-id", mapped.split()[0])
                        expected_size = tuple(map(int, started.groups()[:2]))
                        if x11_in_viewport(x11_bounds, x11_viewport, expected_size):
                            drawable = mapped
                            break
                    time.sleep(0.1)
                try:
                    returncode = process.wait(timeout=25)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
                    returncode = 124
        contents = log.read_text(errors="replace")
        if protocol == "wayland":
            drawable = wayland_toplevel_frame(contents)
        geometry = [line for line in contents.splitlines() if any(marker in line for marker in (
            "Requesting ", "Winit content ", "Ambient line height ", "xdg_toplevel#", "xdg_surface#", "wl_shm_pool#", ".preferred_scale(",
            ".set_buffer_scale(", ".enter(", ".scale(", "wp_viewport#"))
            or re.search(r"wl_output#\d+\.(name|geometry|mode)\(", line)]
        (native / f"{profile}{suffix}.run.json").write_text(json.dumps({
            "command": list(map(str, command)), "exitCode": returncode, "drawable": drawable,
            "geometry": geometry, "x11Bounds": x11_bounds, "trace": trace.name, "log": log.name,
        }, ensure_ascii=False, indent=2) + "\n")
        missing_frame = (protocol == "wayland" or full_size) and not drawable
        if returncode == 0 and not missing_frame:
            return trace, contents
        connection_lost = "Broken pipe (os error 32)" in contents or "Connection reset by peer (os error 104)" in contents
        transient = (protocol == "wayland" and connection_lost) or (missing_frame and returncode == 0)
        if not transient or "panicked at" in contents or attempt == 3:
            raise RuntimeError(f"{protocol}/{profile} lacked transport evidence or exited {returncode}. See {log}.")
        print(f"Retrying {protocol}/{profile} after display startup failed. See {log}.", flush=True)
        time.sleep(0.3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("output", type=Path, help="local directory for captures and logs")
    parser.add_argument("--archive", type=Path, help="build a new external consumer from this crate and run AT-SPI")
    parser.add_argument("--full-size", action="store_true", help="request one continuous winit surface for every case")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--forced", action="store_true", help="compare the Chromium forced palette and replay native palette changes")
    mode.add_argument("--values", action="store_true", help="compare constrained value text and bidirectional reflow")
    args = parser.parse_args()
    if (args.forced or args.values) and not args.full_size:
        parser.error("--forced and --values require --full-size")
    protocol = args.protocol
    root = Path(__file__).resolve().parents[2]
    output = args.output.resolve()
    native = output / protocol
    browser = output / "chromium"
    native.mkdir(parents=True, exist_ok=True)

    # Use Linux npm binaries even when the worktree is shared with Windows.
    cache = Path.home() / ".cache/chrovelleaf" / ("indicator-value-overflow" if args.values else "indicators-reference")
    ref = cache / "reference"
    ref.mkdir(parents=True, exist_ok=True)
    (cache / "research").mkdir(exist_ok=True)
    shutil.copy2(root / "research/upstreams.json", cache / "research")
    for name in ("package.json", "package-lock.json", "indicators.jsx", "indicators.mjs", "compare-indicators.mjs", "progress-lifecycle.mjs"):
        shutil.copy2(root / "reference" / name, ref)
    run("npm", "ci", "--no-audit", "--no-fund", cwd=ref)
    run("npx", "playwright", "install", "chromium", "--only-shell", cwd=ref)
    font = "Liberation Sans"
    comparison = ["--forced"] if args.forced else ["--values"] if args.values else []
    run("node", ref / "indicators.mjs", browser, font, *comparison)
    profiles = json.loads((browser / "reference-indicators.json").read_text())["profiles"]
    ambient = next(iter(profiles.values()))["ambient"]
    require(len(ambient["platformFonts"]) == 1, "Expected a single platform font for the Chromium ambient probe")
    fonts = font, ambient["platformFonts"][0]["familyName"], str(ambient["fontSize"])

    env, endpoint, projected = session(protocol)
    x11_viewport = None
    if protocol == "x11":
        require("XWAYLAND" in query(env, "xdpyinfo", "-queryExtensions"), "Expected the WSLg XWayland server")
        if args.full_size:
            root_info = query(env, "xwininfo", "-root")
            (native / "outputs.log").write_text(root_info)
            x11_viewport = x11_size(root_info)
            require(x11_viewport, "Missing XWayland root window bounds")
    elif args.full_size and shutil.which("wayland-info"):
        (native / "outputs.log").write_text(query(env, "wayland-info", timeout=8))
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

    for profile, report in profiles.items():
        arguments = (*fonts, report["paletteArgument"]) if args.forced else fonts
        trace, contents = capture(executable, protocol, native, profile, arguments, env, args.full_size, x11_viewport)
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
        if args.forced:
            replay = next(line for line in contents.splitlines() if line.startswith("Palette replay:"))
            print(replay)
    run("node", ref / "compare-indicators.mjs", native, browser)
    if args.archive:
        if not args.values:
            with (native / "progress-atspi.jsonl").open("w") as log:
                run("python3", "-B", root / "tools/linux/progress-lifecycle-atspi.py", protocol, executable, stdout=log)
        with (native / "indicator-label-atspi.jsonl").open("w") as log:
            mode = "--forced-palette" if args.forced else "--value-overflow" if args.values else "--wrapped-labels"
            run("python3", "-B", root / "tools/linux/progress-lifecycle-atspi.py", protocol, executable, mode, stdout=log)


if __name__ == "__main__":
    main()
