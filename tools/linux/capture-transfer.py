#!/usr/bin/env python3
"""Capture two live WSLg transfer windows and the per-theme software snapshots."""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import time

from smoke import mapped_x11_window, query, session


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=["wayland", "x11"])
    parser.add_argument("output", type=Path)
    parser.add_argument("executable")
    args = parser.parse_args()
    env, _, socket = session(args.protocol)
    args.output.mkdir(parents=True, exist_ok=True)
    env["TRANSFER_FIXTURE_DIR"] = str(args.output.resolve())

    with (args.output / "managed.log").open("w", encoding="utf-8") as stdout, \
         (args.output / "protocol.log").open("w", encoding="utf-8") as stderr:
        app = subprocess.Popen([args.executable, "--verify"], stdout=stdout, stderr=stderr, env=env)
        try:
            drawable = None
            if args.protocol == "x11":
                assert "XWAYLAND" in query(env, "xdpyinfo", "-queryExtensions")
                for _ in range(18):
                    drawable = mapped_x11_window(env, app.pid)
                    if drawable:
                        break
                    time.sleep(.1)
                assert drawable, "Expected a mapped XWayland window owned by the fixture"
            if app.wait(timeout=15):
                raise RuntimeError("Transfer verification failed; see managed.log and protocol.log")
        finally:
            if app.poll() is None:
                app.terminate()
                app.wait(timeout=5)

    protocol = (args.output / "protocol.log").read_text()
    trace = (args.output / "managed.log").read_text()
    assert "Backend: software" in trace + protocol
    assert "managed-assertions accepted=true retained=true skipped=true wrapped=true canceled=true events=true" in trace
    assert "chooser-assertions scoped-keyboard-and-completion=true" in trace
    if args.protocol == "wayland":
        top_levels = set(re.findall(r"get_toplevel\(new id xdg_toplevel#(\d+)\)", protocol))
        assert len(top_levels) >= 2, "Expected two Wayland top-level surfaces"
        assert re.search(r"wl_shm#\d+\.create_pool\(", protocol)
        assert re.search(r"wl_surface#\d+\.attach\(wl_buffer#\d+", protocol)
        drawable = f"{len(top_levels)} xdg_toplevel objects; wl_shm frame attached"
    with (args.output / "pointer.log").open("w", encoding="utf-8") as log:
        subprocess.run([args.executable, "--pointer-verify"], stdout=log, stderr=log,
                       env={**env, "WAYLAND_DEBUG": "0"}, check=True, timeout=20)
    assert "pointer-assertions rejected=true accepted=true bitmap=true sequence=true" in (
        args.output / "pointer.log").read_text()
    for theme in ["light", "dark"]:
        subprocess.run([args.executable, "--visuals", theme, "DejaVu Sans",
                        str(args.output / f"{theme}-native.rgba")],
                       env={**env, "WAYLAND_DEBUG": "0"}, check=True, timeout=20)
    summary = {"socket": str(socket), "drawable": drawable, "renderer": "software",
               "managed": "two-window scoped Slint key events"}
    (args.output / "protocol.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
