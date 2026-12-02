#!/usr/bin/env python3
"""Drive two native Wayland clients through a private nested Weston and Xvfb."""

import argparse
from contextlib import ExitStack
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile
import time
import zlib

from Xlib import X, display

from isolated import server_command, wait_for_server
from smoke import stop_client


PALETTE = {"target": (0x27, 0x81, 0x6F), "copy": (0xFA, 0x34, 0x63),
           "text": (0xFF, 0xB5, 0x19), "move": (0x65, 0x4B, 0xE0),
           "clipboard": (0x39, 0xBF, 0xEE), "paste": (0x8A, 0xC6, 0x5C)}


def wait(check, label, seconds=8):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if result := check():
            return result
        time.sleep(.1)
    raise RuntimeError(f"Timed out waiting for {label}")


def occurrences(log, text):
    return log.read_text(errors="replace").count(text)


def running(process, log, marker=None):
    if (status := process.poll()) is not None:
        raise RuntimeError(f"Process exited with status {status}. See {log}")
    return marker is None or occurrences(log, marker)


def markers(x11, names):
    screen = x11.screen()
    width, height = screen.width_in_pixels, screen.height_in_pixels
    data = screen.root.get_image(0, 0, width, height, X.ZPixmap, 0xffffffff).data
    colors = {bytes((b, g, r)): name for name, (r, g, b) in PALETTE.items() if name in names}
    found = {name: set() for name in names}
    for y in range(0, height, 4):
        for x in range(0, width, 4):
            offset = 4 * (y * width + x)
            if name := colors.get(data[offset:offset + 3]):
                found[name].add((x, y))
    points = {}
    for name, pixels in found.items():
        if not pixels:
            return None
        left, top = min(x for x, _ in pixels), min(y for _, y in pixels)
        if name == "target":
            # The window is green. Its active zone starts at least 20,28 into the client.
            candidates = [p for p in pixels if p[0] >= left + 32 and top + 36 <= p[1] <= top + 120
                          and (p[0] + 24, p[1] + 8) in pixels and (p[0], p[1] + 8) in pixels]
            if candidates:
                points[name] = min(candidates)
            margin = [p for p in pixels if p[0] >= left + 32 and top + 8 <= p[1] <= top + 16]
            if not margin:
                return None
            points["margin"] = min(margin)
        else:
            candidates = [p for p in pixels if p[0] >= left + 8 and p[1] >= top + 8
                          and (p[0] + 24, p[1]) in pixels and (p[0], p[1] + 8) in pixels]
            if candidates:
                points[name] = min(candidates)
    return points if set(names).issubset(points) else None


def screenshot(x11, path):
    screen = x11.screen()
    width, height = screen.width_in_pixels, screen.height_in_pixels
    raw = screen.root.get_image(0, 0, width, height, X.ZPixmap, 0xffffffff).data
    rgba = bytearray(len(raw))
    rgba[0::4], rgba[1::4], rgba[2::4] = raw[2::4], raw[1::4], raw[0::4]
    rgba[3::4] = bytes([255]) * (width * height)
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = b"".join(b"\0" + rgba[y:y+width*4] for y in range(0, len(rgba), width*4))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
                     + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def run(args, runtime):
    env = dict(os.environ, XDG_RUNTIME_DIR=str(runtime), LC_ALL="C.UTF-8")
    for key in ("DISPLAY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET", "XAUTHORITY", "AT_SPI_BUS_ADDRESS",
                "DBUS_SESSION_BUS_ADDRESS", "WAYLAND_DEBUG"):
        env.pop(key, None)
    endpoint, command = server_command("x11", env, runtime)
    target_log = args.logs / "recipient.log"
    source_log = args.logs / "source.log"
    with ExitStack() as resources:
        def launch(argv, log_path, environment):
            log = resources.enter_context(log_path.open("wb"))
            process = subprocess.Popen(argv, env=environment, stdout=log, stderr=log,
                                       start_new_session=True)
            resources.callback(stop_client, process)
            return process

        server_log = args.logs / "xvfb.log"
        xvfb = launch(command, server_log, env)
        wait_for_server("x11", xvfb, endpoint, server_log, env)
        weston = launch(["weston", "--no-config", "--backend=x11", "--renderer=pixman",
                         "--socket=transfer-drop", "--width=1580", "--height=980", "--idle-time=0"],
                        args.logs / "weston.log", env)
        wait(lambda: running(weston, args.logs / "weston.log") and (runtime / "transfer-drop").is_socket(), "private Weston")
        native = dict(env, WAYLAND_DISPLAY="transfer-drop", GDK_BACKEND="wayland", SLINT_BACKEND="winit-software",
                      GTK_A11Y="none", NO_AT_BRIDGE="1", WAYLAND_DEBUG="client",
                      TRANSFER_FIXTURE_DIR=str(runtime))
        native.pop("DISPLAY", None)
        (runtime / "Sample 文.txt").write_text("project fixture\n")
        (runtime / "Second.txt").write_text("project fixture\n")
        target = launch([args.executable, "--wayland-file-drop"], target_log, native)
        wait(lambda: running(target, target_log, "wayland-recipient-ready"), "recipient")
        source = launch([sys.executable, "-B", str(Path(__file__).with_name("transfer-wayland-source.py")), str(runtime)],
                        source_log, native)
        wait(lambda: running(source, source_log, "gtk-source-ready"), "GTK source")
        # Xlib reads the private display authorization cookie from this process's environment.
        os.environ.update(DISPLAY=env["DISPLAY"], XAUTHORITY=env["XAUTHORITY"])
        x11 = display.Display()
        resources.callback(x11.close)
        try:
            points = wait(lambda: markers(x11, PALETTE.keys() - {"paste"}), "both private window markers")
        except RuntimeError:
            screenshot(x11, args.logs / "private-desktop.png")
            raise
        print(f"Private Weston input points {points}", flush=True)

        def mouse(*actions):
            subprocess.run(["xdotool", *map(str, actions)], env=env, check=True, timeout=2)

        def press(x, y):
            mouse("mousemove", x, y)
            time.sleep(.18)
            mouse("mousedown", 1)

        def click(x, y):
            press(x, y)
            mouse("mouseup", 1)

        def drag(mode, action):
            x, y = points[mode]
            tx, ty = points["target"]
            before = occurrences(source_log, f"gtk-begin:{mode}")
            ended = occurrences(source_log, f"gtk-end:{mode}")
            press(x, y)
            try:
                time.sleep(.12)
                mouse("mousemove", x + 24, y)
                wait(lambda: occurrences(source_log, f"gtk-begin:{mode}") > before, f"{mode} drag start")
                mouse("mousemove", tx, ty)
                action(tx, ty)
            finally:
                mouse("mouseup", 1)
            wait(lambda: occurrences(source_log, f"gtk-end:{mode}") > ended, f"{mode} drag end")

        def rejected(*_):
            time.sleep(.35)

        drag("text", rejected)
        drag("move", rejected)
        if occurrences(target_log, "wayland-enter:"):
            raise RuntimeError("The receiver activated for an unsupported MIME type or operation")

        def move_in_zone(tx, ty, enter):
            motion = occurrences(target_log, "wayland-motion:")
            wait(lambda: occurrences(target_log, "wayland-enter:") == enter, "Copy hover")
            mouse("mousemove", tx + 24, ty + 8)
            wait(lambda: occurrences(target_log, "wayland-motion:") > motion, "distinct motion")

        def cancel(tx, ty):
            move_in_zone(tx, ty, 2)
            mouse("mousemove", *points["copy"])
            wait(lambda: occurrences(target_log, "wayland-exit") == 2, "surface exit")

        def leave_zone(tx, ty):
            move_in_zone(tx, ty, 1)
            mouse("mousemove", *points["margin"])
            wait(lambda: occurrences(target_log, "wayland-exit") == 1, "zone exit within the surface")

        drag("copy", leave_zone)

        drag("copy", cancel)
        if occurrences(target_log, "wayland-drop:"):
            raise RuntimeError("The cancelled drag delivered data")
        drag("copy", lambda x, y: move_in_zone(x, y, 3))
        wait(lambda: occurrences(target_log, "wayland-drop:Copy:Sample 文.txt|Second.txt") == 1, "one two-file Copy batch")
        wait(lambda: occurrences(target_log, "wayland-exit") == 3, "three exits")
        trace = target_log.read_text(errors="replace")
        coords = re.findall(r"wayland-(?:enter|motion):([\d.]+),([\d.]+)", trace)
        assert len(coords) >= 6 and all(20 <= float(x) < 310 and 28 <= float(y) < 150 for x, y in coords), coords
        assert re.findall(r"wayland-commit-position:([\d.]+),([\d.]+)", trace) == [coords[-1]]
        assert occurrences(source_log, "gtk-data:copy") == 1 and occurrences(target_log, "wayland-drop:") == 1
        print(f"Native Wayland rejects text and Move, cancels twice, and copies two unique paths at {coords}")

        click(*points["clipboard"])
        wait(lambda: occurrences(source_log, "gtk-clipboard-ready"), "GTK clipboard ownership")
        click(*points["target"])
        paste = wait(lambda: markers(x11, {"paste"}), "recipient clipboard probe")
        px, py = paste["paste"]
        click(px + 8, py)
        mouse("key", "ctrl+v")
        wait(lambda: occurrences(target_log, "wayland-clipboard-pasted") == 1, "stock Slint clipboard paste")
        print("The stock Slint clipboard received the GTK selection with the drop adapter enabled")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable")
    parser.add_argument("logs", type=Path)
    parser.add_argument("--parent-mount", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.parent_mount is None:
        args.logs = args.logs.resolve()
        if args.logs.is_relative_to("/tmp"):
            parser.error("put logs outside the private /tmp mount")
        args.logs.mkdir(parents=True, mode=0o700, exist_ok=False)
        scope = os.readlink("/proc/self/ns/mnt")
        os.execvp("bwrap", ["bwrap", "--unshare-user", "--unshare-net", "--unshare-pid", "--die-with-parent",
                           "--bind", "/", "/", "--proc", "/proc", "--dev", "/dev",
                           "--perms", "1777", "--tmpfs", "/tmp", "--perms", "1777", "--dir", "/tmp/.X11-unix",
                           "--", sys.executable, "-B", str(Path(__file__).resolve()), "--parent-mount", scope,
                           args.executable, str(args.logs)])
    if os.readlink("/proc/self/ns/mnt") == args.parent_mount or not Path("/tmp").is_mount():
        raise RuntimeError("the input fixture requires a private /tmp mount")
    with tempfile.TemporaryDirectory(prefix="wayland-drop-", dir="/tmp") as runtime:
        run(args, Path(runtime))


if __name__ == "__main__":
    main()
