#!/usr/bin/env python3
"""Score the archived CardView client against the WSLg window server."""

import argparse
import ctypes as c
import json
import os
from pathlib import Path
import re
import subprocess
import time


class X11Markers:
    """Observe one pixel inside only the fixture's own X11 client window."""

    def __init__(self):
        self.lib = c.CDLL("libX11.so.6")
        self.lib.XOpenDisplay.argtypes = [c.c_char_p]
        self.lib.XOpenDisplay.restype = c.c_void_p
        self.lib.XCloseDisplay.argtypes = [c.c_void_p]
        self.lib.XGetImage.argtypes = [c.c_void_p, c.c_ulong, c.c_int, c.c_int,
                                       c.c_uint, c.c_uint, c.c_ulong, c.c_int]
        self.lib.XGetImage.restype = c.c_void_p
        self.lib.XGetPixel.argtypes = [c.c_void_p, c.c_int, c.c_int]
        self.lib.XGetPixel.restype = c.c_ulong
        self.lib.XDestroyImage.argtypes = [c.c_void_p]
        callback = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p)
        self.on_error = callback(lambda _display, _event: 0)
        self.lib.XSetErrorHandler.argtypes = [callback]
        self.lib.XSetErrorHandler(self.on_error)
        self.display = self.lib.XOpenDisplay(None)
        if not self.display:
            raise RuntimeError("XOpenDisplay failed")

    def close(self):
        self.lib.XCloseDisplay(self.display)

    def marker(self, window):
        sample = self.lib.XGetImage(self.display, window, 44, 44, 1, 1, 0xFFFFFF, 2)
        if not sample:
            return None
        try:
            rgb = [(self.lib.XGetPixel(sample, 0, 0) >> shift) & 0xFF for shift in (16, 8, 0)]
        finally:
            self.lib.XDestroyImage(sample)
        nibbles = [channel // 16 for channel in rgb]
        if any(abs(channel - (12 + nibble * 16)) > 2 for channel, nibble in zip(rgb, nibbles)):
            return None
        return sum(nibble << shift for nibble, shift in zip(nibbles, (0, 4, 8)))


def wayland_submits(wire):
    top = re.search(r"get_xdg_surface\([^\n]*(wl_surface[#@]\d+)", wire)
    if not top:
        raise RuntimeError("The probe's xdg_surface was absent from the protocol log")
    surface = re.escape(top[1])
    clock = r"\[(\d\d):(\d\d):(\d\d)\.(\d+)\]"
    events = re.compile(rf"card-redraw (\d+) (\d+) (\d+)|"
                        rf"{surface}\.attach\(wl_buffer|{clock}\s+->\s+{surface}\.commit")
    result = {}
    pending = None
    attached = False
    day = 86_400_000_000_000
    for event in events.finditer(wire):
        if event[1]:
            pending = tuple(int(event[i]) for i in (1, 2, 3))
            attached = False
        elif event[4] is None:
            attached = True
        elif attached and pending:
            id, monotonic, wall = pending
            utc = ((int(event[4]) * 3600 + int(event[5]) * 60 + int(event[6])) * 1_000_000_000
                   + int(event[7].ljust(9, "0")[:9]))
            delta = (utc - wall) % day
            if delta < 1_000_000_000:
                result[id] = monotonic + delta
            pending = None
            attached = False
    return result


def run(executable, protocol, root, layout, arm, cycles, rows):
    env = {**os.environ, "SLINT_SCALE_FACTOR": "1", "TZ": "UTC"}
    env.pop("WAYLAND_SOCKET", None)
    if protocol == "wayland":
        env.pop("DISPLAY", None)
        if cycles:
            env["WAYLAND_DEBUG"] = "client"
    else:
        env.pop("WAYLAND_DISPLAY", None)
        env.pop("WAYLAND_DEBUG", None)
    observed = {}
    with root.with_suffix(".json").open("x") as report, root.with_suffix(".stderr").open("x") as log:
        command = [executable, "card-view", layout, arm, str(rows), str(cycles)]
        with subprocess.Popen(command, env=env, stdout=report, stderr=log) as process:
            try:
                if protocol == "xwayland" and cycles:
                    reader = X11Markers()
                    try:
                        deadline = time.monotonic() + 35
                        window = None
                        while process.poll() is None and time.monotonic() < deadline:
                            if window is None:
                                wire = root.with_suffix(".stderr").read_text(errors="replace")
                                match = re.search(r"card-window X11 (\d+) 1(?:\.0)?", wire)
                                if match:
                                    window = int(match[1])
                            if window is not None:
                                marker = reader.marker(window)
                                seen = time.monotonic_ns()
                                if marker:
                                    observed.setdefault(marker, seen)
                            time.sleep(0.003)
                    finally:
                        reader.close()
                status = process.wait(timeout=35)
            except BaseException:
                process.kill()
                raise
    if status:
        raise RuntimeError(f"The probe exited {status}. See {root.with_suffix('.stderr')}")
    result = json.loads(root.with_suffix(".json").read_text())
    if result["protocol"] != ("Wayland" if protocol == "wayland" else "X11"):
        raise RuntimeError("Unexpected window protocol")
    if not result["exact_final_geometry"] or len(result["actions"]) != cycles * 15:
        raise RuntimeError("Unexpected CardView state")
    if protocol == "wayland" and cycles:
        observed = wayland_submits(root.with_suffix(".stderr").read_text(errors="replace"))
    rows = [{"id": a["id"], "ticks": observed[a["id"]]} for a in result["actions"]
            if a["id"] in observed and observed[a["id"]] >= a["published"]]
    if cycles and not rows:
        raise RuntimeError("No action was observed at the window-server endpoint")
    root.with_suffix(".frames.json").write_text(json.dumps({
        "endpoint": "wayland-buffer-commit" if protocol == "wayland" else "xwayland-window-pixel",
        "frames": rows,
        "unobserved": len(result["actions"]) - len(rows),
    }, indent=2) + "\n")
    print(f"{layout} {arm}, {cycles} cycles, {len(rows)} correlated frames", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("executable")
    parser.add_argument("protocol", choices=["wayland", "xwayland"])
    parser.add_argument("output", type=Path)
    parser.add_argument("--second", action="store_true", help="reverse arm order for a second process cohort")
    args = parser.parse_args()
    args.output.mkdir()
    arms = ["sparse", "stock"] if args.second else ["stock", "sparse"]
    for layout in ("grid", "waterfall"):
        for arm in arms:
            for cycles in (4, 0):
                root = args.output / f"{layout}-{arm}-{cycles}"
                root.with_suffix(".host.json").write_text(json.dumps({
                    "loadavg": os.getloadavg(), "processors": os.cpu_count(),
                }) + "\n")
                run(args.executable, args.protocol, root, layout, arm, cycles, 100_000)


if __name__ == "__main__":
    main()
