#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Capture NumberField blank-pointer input from XWayland or nested Weston."""

import argparse
from contextlib import ExitStack
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import tempfile

from Xlib import X, display
from Xlib.ext import xtest

from smoke import executable_identity, session, stop_client, wayland_toplevel_frame, xwayland_extension


HERE = Path(__file__).resolve().parent
probe = runpy.run_path(str(HERE / "check-numberfield-wslg-input.py"))
wait_for = probe["wait_for"]
motion = re.compile(r"CursorMoved .*position: PhysicalPosition \{ x: ([\d.]+), y: ([\d.]+) \}")


def check_window_id(connection, xid, client, env, output):
    owner = subprocess.check_output(["xprop", "-id", hex(xid), "_NET_WM_PID"], env=env, text=True)
    (output / "xwayland-window.txt").write_text(owner, encoding="utf-8")
    if int(owner.split("=")[-1]) != client.pid:
        raise RuntimeError("The XWayland window does not belong to the traced process")
    window = connection.create_resource_object("window", xid)
    if window.get_attributes().map_state != X.IsViewable:
        raise RuntimeError("The XWayland window is not drawable")
    return window


class XWaylandInput:
    def __init__(self, stack, output, env, client, rail, occupied, xid):
        self.connection = display.Display(env["DISPLAY"])
        stack.callback(self.connection.close)
        self.root = self.connection.screen().root
        self.xid = xid
        self.window = check_window_id(self.connection, xid, client, env, output)
        self.rail = rail
        self.actions = stack.enter_context((output / "x11-input.jsonl").open("w", encoding="utf-8"))

        def projected_window():
            matches = [handle for handle, title in rail.windows().items()
                       if handle not in occupied and title.removeprefix("[WARN:COPY MODE] ").startswith(probe["TITLE"])]
            return matches[0] if len(matches) == 1 else None

        self.projected = wait_for(projected_window, "owned projected keyboard target")
        rail.send("focus", hwnd=self.projected)
        self.window.set_input_focus(X.RevertToNone, X.CurrentTime)
        self.connection.sync()

    def focused(self):
        focus = self.connection.get_input_focus().focus
        return focus.id if hasattr(focus, "id") else focus

    def pointer_owner(self):
        child = self.root.query_pointer().child
        while hasattr(child, "id") and child.id != self.xid:
            below = child.query_pointer().child
            if below == X.NONE:
                break
            child = below
        return child.id if hasattr(child, "id") else child

    def send(self, op, **args):
        if self.focused() != self.xid:
            raise RuntimeError("The verified XWayland window lost X11 focus")
        if op in ("inspect", "move"):
            self.window.warp_pointer(args["x"], args["y"])
        elif op == "button":
            if args["down"] and self.pointer_owner() != self.xid:
                raise RuntimeError("XTEST press would miss the verified window")
            xtest.fake_input(self.connection, X.ButtonPress if args["down"] else X.ButtonRelease, 1)
        elif op == "tab":
            self.rail.send("tab", source=self.projected, down=args["down"])
        elif op == "escape":
            self.rail.send("escape", source=self.projected, peer=self.projected)
        else:
            raise ValueError(f"Unexpected XWayland operation: {op}")
        self.connection.sync()
        hit = {"foreground": self.focused(), "hit": self.pointer_owner()}
        self.actions.write(json.dumps({"operation": op, "request": args, **hit}) + "\n")
        return json.dumps(hit)


class WestonInput:
    def __init__(self, stack, output, server, client, lines, expect):
        self.server = server
        self.client = client
        self.lines = lines
        self.actions = stack.enter_context((output / "nested-actions.jsonl").open("w", encoding="utf-8"))
        self.origin = self.calibrate()
        (output / "calibration.json").write_text(json.dumps({"origin": self.origin}), encoding="utf-8")
        # Activate the observed private client before measuring either route.
        self.move(575, 210)
        start = len(self.lines())
        self.command("click", 1)
        expect(r"MouseInput .*state: Released, button: Left.*", start)
        expect(r"Focused\(true\).*")

    def command(self, *args):
        subprocess.run(["xdotool", *map(str, args)], env=self.server.env, check=True, timeout=3)
        self.actions.write(json.dumps({"input": args}) + "\n")

    def motion_since(self, start):
        return next((m for line in reversed(self.lines()[start:]) if (m := motion.search(line))), None)

    def calibrate(self):
        for y in (480, 300, 700, 180, 825):
            for x in (790, 600, 970, 400, 1160, 180, 1460):
                start = len(self.lines())
                self.command("mousemove", x, y)
                try:
                    point = wait_for(lambda: self.motion_since(start), "calibration motion", .2)
                except RuntimeError:
                    continue
                return round(x - float(point[1])), round(y - float(point[2]))
        raise RuntimeError("The nested Wayland client did not report pointer coordinates")

    def move(self, x, y):
        start = len(self.lines())
        self.command("mousemove", self.origin[0] + x, self.origin[1] + y)
        point = wait_for(lambda: self.motion_since(start), "delivered Weston motion", 3)
        if abs(float(point[1]) - x) > 2 or abs(float(point[2]) - y) > 2:
            raise RuntimeError("Wayland pointer motion disagrees with the calibrated client")

    def send(self, op, **args):
        if op in ("inspect", "move"):
            self.move(args["x"], args["y"])
        elif op == "button":
            self.command("mousedown" if args["down"] else "mouseup", 1)
        elif op == "tab":
            self.command("keydown" if args["down"] else "keyup", "Tab")
        elif op == "escape":
            self.command("key", "Escape")
        else:
            raise ValueError(f"Unexpected nested Weston operation: {op}")
        # The common probe uses a fixture identifier here. In the private display
        # the client's own calibrated pointer and focus events establish its identity.
        return json.dumps({"foreground": self.client.pid, "hit": self.client.pid})


def capture_theme(args, output, theme, env, endpoint, server=None):
    output.mkdir()
    with ExitStack() as stack:
        wire = output / "native-wire.log"
        diagnostics = stack.enter_context(wire.open("wb"))
        rail = probe["Rail"](stack, output) if server is None else None
        occupied = set(rail.windows()) if rail else None
        command = [args.executable, "--desktop-system-focus", output, "--tab-blur", "--window-input", "--frameless"]
        if theme == "dark":
            command.append("--dark")
        client = subprocess.Popen(command, env=env, stdout=diagnostics, stderr=diagnostics, start_new_session=True)
        stack.callback(stop_client, client)
        native_endpoint = output / "protocol.txt"
        protocol = wait_for(lambda: native_endpoint.read_text() if native_endpoint.exists() else None, "native window")

        def lines():
            trace = output / "winit.log"
            return trace.read_text(encoding="utf-8").splitlines() if trace.exists() else []

        def expect(pattern, since=0):
            regex = re.compile(pattern)
            return wait_for(lambda: next((line for line in lines()[since:] if regex.fullmatch(line)), None), pattern)

        receipt = {"protocol": "wayland" if server else "x11", "transport": args.endpoint,
                   "socket": str(endpoint), "theme": theme, "client_pid": client.pid,
                   "archive": probe["archive_identity"](args.archive), "executable": executable_identity(client.pid),
                   "settle_ms": probe["TAB_BLUR_SETTLE_MS"], "completed": False}
        if server:
            if protocol != "wayland":
                raise RuntimeError("Expected the fixture on the private Wayland socket")
            driver = WestonInput(stack, output, server, client, lines, expect)
            owner, source = client.pid, "Weston XTEST"
        else:
            match = re.fullmatch(r"x11 (0x[0-9a-f]+)", protocol)
            if match is None:
                raise RuntimeError(f"Expected an XWayland window, got {protocol}")
            owner, source = int(match[1], 16), "XTEST pointer and RAIL keys"
            driver = XWaylandInput(stack, output, env, client, rail, occupied, owner)
            receipt.update(xid=match[1], projected_hwnd=driver.projected)

        receipt["winit_start"] = len(lines())
        path = output / "protocol-input.json"
        path.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        frames = probe["blank_after_blur"](output, client, owner, driver, lines, expect, source)
        if server:
            probe["verify_wayland_edges"](wire, [("wl_pointer", "button", 272),
                                                 ("wl_keyboard", "key", 15), ("wl_keyboard", "key", 1)])
            frame = wayland_toplevel_frame(wire.read_text(encoding="utf-8"), require_callback=True)
            if not frame:
                raise RuntimeError("The private Wayland client did not present a software frame")
            receipt["wayland_frame"] = frame
        receipt.update(completed=True, exit_code=client.returncode, frames=frames)
        path.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        print(f"{args.endpoint}/{theme}: recorded {frames} frames in {output}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("endpoint", choices=("xwayland-xtest", "nested-weston"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--parent-mount", help=argparse.SUPPRESS)
    args = parser.parse_args()
    args.executable = args.executable.resolve(strict=True)
    args.archive = args.archive.resolve(strict=True)
    args.output = args.output.resolve()
    if args.endpoint == "nested-weston":
        scope = os.readlink("/proc/self/ns/mnt")
        if args.parent_mount is None:
            if any(path.is_relative_to("/tmp") for path in (args.executable, args.archive, args.output)):
                parser.error("keep the executable, archive and captures outside the private /tmp mount")
            os.execvp("bwrap", ["bwrap", "--unshare-user", "--unshare-net", "--unshare-pid", "--die-with-parent",
                                "--bind", "/", "/", "--proc", "/proc", "--dev", "/dev", "--perms", "1777", "--tmpfs", "/tmp",
                                "--perms", "1777", "--dir", "/tmp/.X11-unix", "--", sys.executable, "-B", __file__,
                                "--parent-mount", scope, *sys.argv[1:]])
        if scope == args.parent_mount or not Path("/tmp").is_mount():
            raise RuntimeError("Nested Weston requires a private /tmp and X11 display")

    args.output.mkdir(parents=True)
    with ExitStack() as stack:
        if args.endpoint == "nested-weston":
            runtime = Path(stack.enter_context(tempfile.TemporaryDirectory(dir="/tmp", prefix="chrovelleaf-numbers-")))
            nested_input = runpy.run_path(str(HERE / "check-wayland-text-drop.py"))["NestedInput"]
            server = nested_input(stack, runtime, args.output)
            endpoint = Path(server.server["socket"])
            if not endpoint.is_relative_to(runtime) or not endpoint.is_socket():
                raise RuntimeError("Expected the private Weston socket")
            env = dict(server.clients, WAYLAND_DEBUG="client")
        else:
            server = None
            env, _, endpoint = session("x11")
            extensions = subprocess.check_output(["xdpyinfo", "-queryExtensions"], env=env, text=True)
            if not xwayland_extension(extensions):
                raise RuntimeError("Expected the WSLg XWayland extension")
            (args.output / "xwayland-server.txt").write_text(extensions, encoding="utf-8")
        env["SLINT_SCALE_FACTOR"] = "1"
        for theme in ("light", "dark"):
            capture_theme(args, args.output / theme, theme, env, endpoint, server)


if __name__ == "__main__":
    main()
