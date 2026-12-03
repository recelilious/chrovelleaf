#!/usr/bin/env python3
"""Verify a real outgoing Wayland drag with an independent GTK recipient."""

import argparse
from contextlib import ExitStack
import hashlib
import json
import os
from pathlib import Path
import re
import select
import signal
import subprocess
import sys
import tempfile
import time

from Xlib import X, display

from isolated import server_command, wait_for_server
from smoke import session, stop_client


TEXT = "text/plain;charset=utf-8"
URI_LIST = "text/uri-list"
EXPECTED_TEXT = "Chrovelleaf Wayland 文"
FILES = ("Sample 文.txt", "Second #100% 文.txt")
PALETTE = {"source": (0xe0, 0xba, 0x35), "copy": (0x42, 0xbc, 0x66),
           "move": (0x39, 0x79, 0xea), "reject": (0xb8, 0x37, 0x39)}


def wait_for(read, label, seconds=8):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if (value := read()) is not None:
            return value
        time.sleep(.05)
    raise RuntimeError(f"Timed out waiting for {label}")


def run_process(args, stack, environment, out, err=None):
    output = stack.enter_context(out.open("wb"))
    errors = stack.enter_context(err.open("wb")) if err else output
    process = subprocess.Popen(args, env=environment, stdout=output, stderr=errors, start_new_session=True)
    stack.callback(stop_client, process)
    return process


def find_points(connection):
    screen = connection.screen()
    width, height = screen.width_in_pixels, screen.height_in_pixels
    image = screen.root.get_image(0, 0, width, height, X.ZPixmap, 0xffffffff).data
    colors = {bytes((b, g, r)): role for role, (r, g, b) in PALETTE.items()}
    hits = {name: set() for name in PALETTE}
    for y in range(0, height, 4):
        for x in range(0, width, 4):
            index = 4 * (y * width + x)
            if role := colors.get(image[index:index+3]):
                hits[role].add((x, y))
    if any(not points for points in hits.values()):
        return None
    points = {}
    for role, matches in hits.items():
        left, top = min(x for x, _ in matches), min(y for _, y in matches)
        if role == "source":
            points[role] = (left + 40, top + 36)
        else:
            candidates = [point for point in matches if point[0] >= left + 24 and point[1] >= top + 24
                          and (point[0] + 16, point[1] + 12) in matches]
            if not candidates:
                return None
            points[role] = min(candidates)
    return points


class PrivateInput:
    def __init__(self, connection, environment):
        self.connection = connection
        self.environment = environment
        self.points = None
        self.description = "XTEST delivered through Weston's nested X11 backend"

    def register(self, _role):
        pass

    def prepare(self):
        self.points = wait_for(lambda: find_points(self.connection), "source and recipient markers")

    def mouse(self, *actions):
        subprocess.run(["xdotool", *map(str, actions)], env=self.environment, check=True, timeout=3)

    def move(self, role, dx=0):
        x, y = self.points[role]
        self.mouse("mousemove", x + dx, y)

    def button(self, pressed):
        self.mouse("mousedown" if pressed else "mouseup", 1)

    def escape(self):
        self.mouse("key", "Escape")


class ProjectedInput:
    description = "Win32 SendInput and Escape on title-matched projected RAIL windows"
    titles = {"source": "Chrovelleaf Wayland Drag Source", "peer": "Chrovelleaf Wayland Drag Target"}

    def __init__(self, stack, logs):
        script = str(Path(__file__).resolve().with_name("wayland-outgoing-rail-input.ps1"))
        path = subprocess.check_output(["wslpath", "-w", script], text=True).strip()
        powershell = "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
        errors = stack.enter_context((logs / "rail-input.log").open("w"))
        self.events = stack.enter_context((logs / "rail-actions.jsonl").open("w"))
        self.process = subprocess.Popen(
            [powershell, "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
             "-ExecutionPolicy", "Bypass", "-File", path],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=errors, text=True,
        )
        stack.callback(self.close)
        if self.reply() != "ready":
            raise RuntimeError("Projected input helper did not initialize")
        self.windows = {}
        self.baseline = set(self.list_windows())
        self._released = True

    def record(self, op, **data):
        print(json.dumps({"op": op, "at": time.time(), **data}), file=self.events, flush=True)

    def reply(self):
        ready, _, _ = select.select([self.process.stdout], [], [], 8)
        if not ready:
            raise RuntimeError("Timed out waiting for the projected input helper")
        response = self.process.stdout.readline().strip()
        if not response or response.startswith("error "):
            raise RuntimeError(response or "Projected input helper closed")
        return response

    def send(self, op, **fields):
        self.process.stdin.write(json.dumps({"op": op, **fields}) + "\n")
        self.process.stdin.flush()
        try:
            reply = self.reply()
        except RuntimeError as error:
            self.record(op, args=fields, error=str(error))
            raise
        if op != "list":
            self.record(op, args=fields, reply=reply)
        return reply

    def list_windows(self):
        return {window["handle"]: window["title"] for window in json.loads(self.send("list"))}

    def register(self, name):
        def unique():
            candidates = [(handle, title) for handle, title in self.list_windows().items()
                          if handle not in self.baseline and title.startswith(self.titles[name])]
            return candidates[0] if len(candidates) == 1 else None

        window, title = wait_for(unique, f"unique new RAIL window titled {self.titles[name]}", 12)
        self.windows[name] = window
        self.baseline.add(window)
        self.record("registered", role=name, hwnd=window, title=title)

    def prepare(self):
        source = json.loads(self.send("describe", hwnd=self.windows["source"]))
        peer = json.loads(self.send("describe", hwnd=self.windows["peer"]))
        sx1, sy1, sx2, sy2 = source["bounds"]
        px1, py1, px2, py2 = peer["bounds"]
        if max(sx1, px1) < min(sx2, px2) and max(sy1, py1) < min(sy2, py2):
            raise RuntimeError("The two compositor-positioned projected test windows overlap")

    def move(self, role, dx=0):
        source = role == "source"
        window = self.windows["source" if source else "peer"]
        if source and dx == 0 and self._released:
            self.send("focus", hwnd=window)
        x = {"source": 42, "copy": 55, "move": 165, "reject": 275}[role]
        width, height = (250, 114) if source else (330, 104)
        self.send("move", hwnd=window, x=x + dx, y=36 if source else 52, width=width, height=height)

    def button(self, pressed):
        self.send("button", down=pressed, source=self.windows["source"])
        self._released = not pressed

    def escape(self):
        self.send("escape", source=self.windows["source"], peer=self.windows["peer"])

    def close(self):
        self.process.stdin.close()
        try:
            self.process.wait(timeout=4)
        except subprocess.TimeoutExpired:
            self.process.terminate()
            self.process.wait(timeout=4)


def exercise(args, environment, stack, input_driver, endpoint, server):
    environment = dict(environment, GDK_BACKEND="wayland", SLINT_BACKEND="winit-software",
                       SLINT_SCALE_FACTOR="1", NO_AT_BRIDGE="1", GTK_A11Y="none",
                       WAYLAND_DEBUG="client", TRANSFER_FIXTURE_DIR=str(args.logs),
                       TRANSFER_WAYLAND_TEST_CONTROL="1")
    for key in ("DISPLAY", "WAYLAND_SOCKET", "XAUTHORITY"):
        environment.pop(key, None)
    source_out, source_wire = (args.logs / f"source{suffix}.log" for suffix in ("", "-wire"))
    peer_out, peer_wire = (args.logs / f"peer{suffix}.log" for suffix in ("", "-wire"))

    def source_lines():
        return source_out.read_text(errors="replace").splitlines()

    def peer_events():
        return [json.loads(line) for line in peer_out.read_text(errors="replace").splitlines(keepends=True)
                if line.endswith("\n")]

    def source_line(prefix):
        return next((line.removeprefix(prefix) for line in source_lines() if line.startswith(prefix)), None)

    def peer_event(offset, event, zone=None):
        return wait_for(lambda: next(
            (row for row in peer_events()[offset:] if row["event"] == event and
             (zone is None or row.get("zone") == zone)), None), f"peer {event} {zone or ''}")

    source = run_process([args.executable, "--wayland-drag-source"], stack, environment, source_out, source_wire)
    assert int(wait_for(lambda: source_line("wayland-drag-ready:"), "native source")) == source.pid
    source_maps = Path(f"/proc/{source.pid}/maps").read_text()
    wayland_libraries = sorted(set(re.findall(r"/[^\s]*libwayland[^\s]*\.so[^\s]*", source_maps)))
    assert any("libwayland-client.so." in name for name in wayland_libraries), wayland_libraries
    input_driver.register("source")
    fixtures = Path(wait_for(lambda: source_line("wayland-drag-fixtures:"), "private fixture files"))
    script = str(Path(__file__).with_name("transfer-wayland-target.py"))
    peer = run_process([sys.executable, "-B", script], stack, environment, peer_out, peer_wire)
    ready = peer_event(0, "ready")
    assert ready["pid"] == peer.pid != source.pid
    input_driver.register("peer")
    input_driver.prepare()

    serials = []
    outcomes = []
    deliveries = []
    pressed = False

    def result_lines():
        return [line.removeprefix("wayland-drag-result:") for line in source_lines()
                if line.startswith("wayland-drag-result:")]

    def note_wire(stage):
        if isinstance(input_driver, ProjectedInput):
            wire = source_wire.read_text(errors="replace")
            events = re.findall(r"wl_pointer[#@]\d+\.(enter|leave|motion|button)\(([^\n]*)\)", wire)
            input_driver.record("wayland-pointer", stage=stage, seen=len(events), tail=events[-6:])

    def start(zone):
        nonlocal pressed
        count = len(serials)
        note_wire("before-position")
        input_driver.move("source")
        time.sleep(.12)
        note_wire("positioned")
        input_driver.button(True)
        pressed = True
        time.sleep(.1)
        note_wire("after-press")
        input_driver.move("source", 22)

        def serial():
            values = [int(line.rpartition(":")[2]) for line in source_lines()
                      if line.startswith("wayland-drag-start:")]
            return values[-1] if len(values) == count + 1 else None

        try:
            serials.append(wait_for(serial, "native pointer drag start"))
        finally:
            note_wire("after-drag-threshold")
        offset = len(peer_events())
        input_driver.move(zone)
        try:
            hover = peer_event(offset, "hover", zone)
        except RuntimeError:
            if isinstance(input_driver, ProjectedInput):
                input_driver.record("peer-hover-unavailable", zone=zone, outcomes=result_lines())
            raise
        assert {TEXT, "text/plain", URI_LIST}.issubset(hover["media"])
        assert hover["action"] == {"copy": 2, "move": 4, "reject": 0}[zone], hover
        return offset

    def finish(expected, cancel=False):
        nonlocal pressed
        if cancel:
            wait_for(lambda: True if len(result_lines()) > len(outcomes) else None,
                     "cancellation before pointer release")
        input_driver.button(False)
        pressed = False
        observed = wait_for(lambda: next(iter(result_lines()[len(outcomes):]), None), str(expected))
        allowed = expected if isinstance(expected, tuple) else (expected,)
        assert observed in allowed, (allowed, observed)
        outcomes.append(observed)
        assert result_lines() == outcomes, result_lines()
        return observed

    def deliver(zone, expected):
        offset = start(zone)
        finish(expected)
        data = peer_event(offset, "delivery", zone)["payload"]
        assert data == {TEXT: EXPECTED_TEXT,
                        URI_LIST: "".join((fixtures / name).as_uri() + "\r\n" for name in FILES)}, data
        assert all((fixtures / name).is_file() for name in FILES)
        deliveries.append(zone)

    try:
        deliver("copy", "Dropped(Copy)")
        deliver("move", "Dropped(Move)")
        start("reject")
        finish("Cancelled")

        offset = start("copy")
        input_driver.move("source")
        peer_event(offset, "leave", "copy")
        finish("Cancelled")

        start("copy")
        input_driver.escape()
        deadline = time.monotonic() + .8
        while time.monotonic() < deadline and len(result_lines()) == len(outcomes):
            time.sleep(.05)
        if len(result_lines()) > len(outcomes):
            escape = "source-key" if "wayland-drag-escape" in source_lines() else "compositor"
        else:
            escape = "no-cancellation-before-release"
            (fixtures / "cancel-wayland-drag").touch(exist_ok=False)
            wait_for(lambda: True if "wayland-drag-host-cancel" in source_lines() else None,
                     "explicit host cancellation")
        finish("Cancelled", cancel=True)
        deliver("copy", "Dropped(Copy)")

        offset = start("move")
        peer.send_signal(signal.SIGUSR1)
        peer_event(offset, "destroyed")
        released = time.monotonic()
        target_loss = finish(("Cancelled", "TimedOut"))
        target_loss_ms = round((time.monotonic() - released) * 1000)
        assert [row["zone"] for row in peer_events() if row["event"] == "delivery"] == deliveries
    finally:
        if pressed:
            input_driver.button(False)

    def cleaned_trace():
        trace = source_wire.read_text(errors="replace")
        requests = trace.count(".start_drag(")
        sources = len(re.findall(r" -> wl_data_source[#@]\d+\.destroy\(", trace))
        devices = len(re.findall(r" -> wl_data_device[#@]\d+\.release\(", trace))
        return trace if requests == sources == devices == len(serials) else None

    trace = wait_for(cleaned_trace, "one source and device release per gesture")
    presses = {int(serial) for serial in re.findall(r"wl_pointer[#@]\d+\.button\((\d+), \d+, 272, 1\)", trace)}
    starts = [int(serial) for serial in re.findall(r"wl_data_device[#@]\d+\.start_drag\([^\n]*, (\d+)\)", trace)]
    assert starts == serials and set(starts) <= presses and len(set(starts)) == len(starts), (presses, starts, serials)
    assert trace.count(".dnd_finished(") == len(deliveries)
    if target_loss == "TimedOut":
        tail = trace.rsplit(".start_drag(", 1)[-1]
        assert ".dnd_drop_performed(" in tail and ".dnd_finished(" not in tail
        assert target_loss_ms >= 4900, target_loss_ms
    assert ".set_selection(" not in trace
    assert source.poll() is None and peer.poll() is None, "A client disconnected during the suite"
    with Path(args.executable).open("rb") as binary:
        receipt = {"server": server, "socket": str(endpoint), "input": input_driver.description,
                   "binary_sha256": hashlib.file_digest(binary, "sha256").hexdigest(),
                   "source_pid": source.pid, "peer_pid": peer.pid, "serials": serials,
                   "outcomes": outcomes, "deliveries": deliveries, "escape": escape,
                   "source_wayland_libraries": wayland_libraries,
                   "target_loss_ms": target_loss_ms}
    if isinstance(input_driver, ProjectedInput):
        receipt["projected_windows"] = input_driver.windows
    (args.logs / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(f"{server}: delivered text and paths with Copy and Move; target loss {target_loss}.", flush=True)


def private(args):
    with tempfile.TemporaryDirectory(prefix="cl-wldrag-", dir="/tmp") as directory, ExitStack() as stack:
        runtime = Path(directory)
        environment = dict(os.environ, LC_ALL="C.UTF-8", XDG_RUNTIME_DIR=directory)
        for name in ("DISPLAY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET", "WAYLAND_DEBUG",
                     "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "AT_SPI_BUS_ADDRESS"):
            environment.pop(name, None)
        endpoint, command = server_command("x11", environment, runtime)
        server_log = args.logs / "xvfb.log"
        xvfb = run_process(command, stack, environment, server_log)
        wait_for_server("x11", xvfb, endpoint, server_log, environment)
        name = "transfer-outgoing"
        weston_log = args.logs / "weston.log"
        weston = run_process(["weston", "--no-config", "--backend=x11", "--renderer=pixman",
                              f"--socket={name}", "--width=1580", "--height=980", "--idle-time=0"],
                             stack, environment, weston_log)
        socket = runtime / name
        wait_for(lambda: True if weston.poll() is None and socket.is_socket() else None, "private Weston")
        version = re.search(r"weston (\S+)", weston_log.read_text(errors="replace"))[1]
        os.environ.update(DISPLAY=environment["DISPLAY"], XAUTHORITY=environment["XAUTHORITY"])
        connection = display.Display()
        stack.callback(connection.close)
        exercise(args, dict(environment, WAYLAND_DISPLAY=name), stack, PrivateInput(connection, environment),
                 socket, f"Weston {version} private native Wayland")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parent-mount", help=argparse.SUPPRESS)
    parser.add_argument("--wslg", action="store_true")
    parser.add_argument("executable", type=Path)
    parser.add_argument("logs", type=Path)
    args = parser.parse_args()
    args.executable = args.executable.resolve()
    args.logs = args.logs.resolve()
    if args.wslg:
        args.logs.mkdir(parents=True, exist_ok=False)
        environment, _, socket = session("wayland")
        weston = Path("/mnt/wslg/weston.log")
        version = re.search(r"\bweston (\d+\.\d+\.\d+)", weston.read_text(errors="replace")) if weston.is_file() else None
        server = f"WSLg native Wayland (Weston {version[1]})" if version else "WSLg native Wayland"
        with ExitStack() as stack:
            exercise(args, environment, stack, ProjectedInput(stack, args.logs), socket, server)
        return
    scope = os.readlink("/proc/self/ns/mnt")
    if args.parent_mount is None:
        if args.logs.is_relative_to("/tmp") or args.executable.is_relative_to("/tmp"):
            parser.error("put logs and executable outside the private /tmp mount")
        os.execvp("bwrap", ["bwrap", "--unshare-user", "--unshare-net", "--unshare-pid",
                           "--die-with-parent", "--bind", "/", "/", "--proc", "/proc",
                           "--dev", "/dev", "--perms", "1777", "--tmpfs", "/tmp", "--perms",
                           "1777", "--dir", "/tmp/.X11-unix", "--", sys.executable, "-B",
                           str(Path(__file__).resolve()), "--parent-mount", scope, *sys.argv[1:]])
    if scope == args.parent_mount or not Path("/tmp").is_mount():
        raise RuntimeError("Private Wayland input requires a private Xvfb socket beneath /tmp")
    args.logs.mkdir(parents=True, exist_ok=False)
    private(args)


if __name__ == "__main__":
    main()
