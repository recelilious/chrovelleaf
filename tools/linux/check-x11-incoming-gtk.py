#!/usr/bin/env python3
"""Drive GTK 3-to-Slint XDND on a private Xvfb with its own XTEST pointer."""

import argparse
from contextlib import ExitStack
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

from Xlib import X, Xatom, display, error, protocol
from Xlib.ext import xtest

from smoke import query, stop_client, xwayland_extension

SOURCE_TITLE = "Chrovelleaf external GTK X11 source"
FILES = {"Sample 文.txt": b"First private GTK fixture.\n", "Second.txt": b"Second private GTK fixture.\n"}
UNICODE = "GTK 文 🧪 e\u0301\r\nsecond\n".encode()
CASES = (
    ("unicode", "text/plain;charset=utf-8", 0, 35),
    ("empty", "text/plain", 0, 35),
    ("mixed", "text/uri-list", 1, 180),
)


def wait_for(label, condition):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        value = condition()
        if value:
            return value
        time.sleep(.025)
    raise RuntimeError(f"Timed out waiting for {label}")


def owned_window(connection, title, pid):
    pending = [connection.screen().root]
    atom = connection.intern_atom("_NET_WM_PID")
    while pending:
        window = pending.pop()
        try:
            pending.extend(window.query_tree().children)
            identity = window.get_full_property(atom, Xatom.CARDINAL)
            if identity and list(identity.value) == [pid] and window.get_wm_name() == title:
                if window.get_attributes().map_state == X.IsViewable:
                    return window
        except error.BadWindow:
            continue
    return None


def move(connection, x, y):
    xtest.fake_input(connection, X.MotionNotify, x=int(x), y=int(y))
    connection.sync()
    time.sleep(.03)


def point(root, window, x, y):
    point = root.translate_coords(window, x, y)
    return point.x, point.y


def close_windows(connection, windows):
    for window in windows:
        window.send_event(protocol.event.ClientMessage(
            window=window, client_type=connection.intern_atom("WM_PROTOCOLS"),
            data=(32, [connection.intern_atom("WM_DELETE_WINDOW"), X.CurrentTime, 0, 0, 0]),
        ))
    connection.flush()


def active_selection(connection):
    owner = connection.get_selection_owner(connection.intern_atom("XdndSelection"))
    return owner if isinstance(owner, int) else owner.id


def assert_gesture(connection, gtk, slint, index, case, source_log, target_log, fixture, stock):
    kind, mime, zone, destination_x = case
    root = connection.screen().root
    source_start, target_start = len(source_log()), len(target_log())

    def source_events():
        return source_log()[source_start:]

    def target_events():
        return target_log()[target_start:]

    x1, y1 = point(root, gtk, 40, 22 + index * 44)
    x2, y2 = point(root, slint, destination_x, 42)
    move(connection, x1, y1)
    xtest.fake_input(connection, X.ButtonPress, 1)
    connection.sync()
    time.sleep(.1)
    try:
        move(connection, x1 + 18, y1)
        wait_for(f"GTK drag start {kind}", lambda: f"begin {kind}" in source_events())
        for step in range(1, 12):
            move(connection, x1 + 18 + (x2 - x1 - 18) * step / 11, y1 + (y2 - y1) * step / 11)
        if stock and kind == "mixed":
            wait_for("stock file hover", lambda: target_events().count("winit-hover-path") == len(FILES))
        elif stock:
            time.sleep(.25)
        else:
            wait_for(f"Slint hover {kind}", lambda: any(
                line.startswith(f"x11-typed-enter:{zone}:") for line in target_events()
            ))
    finally:
        xtest.fake_input(connection, X.ButtonRelease, 1)
        connection.sync()

    wait_for(f"GTK drag end {kind}", lambda: any(line.startswith(f"end {kind} ") for line in source_events()))
    wait_for(f"selection cleanup {kind}", lambda: active_selection(connection) == X.NONE)
    assert not (root.query_pointer().mask & X.Button1Mask), kind
    requests = [line for line in source_events() if line.startswith(f"data {kind} ")]
    ended = [line for line in source_events() if line.startswith(f"end {kind} ")]
    if stock:
        if kind == "mixed":
            wait_for("stock file delivery", lambda: any(line.startswith("drop:") for line in target_events()))
        drops = [line for line in target_events() if line.startswith("drop:")]
        assert drops == (["drop:0:Copy:Path=Sample 文.txt,Path=Second.txt"] if kind == "mixed" else []), drops
        if kind != "mixed":
            assert not requests and "winit-drop-path" not in target_events(), source_events()
    else:
        wait_for(f"typed drop {kind}", lambda: any(line.startswith("x11-typed-drop:") for line in target_events()))
        drops = [line for line in target_events() if line.startswith("x11-typed-drop:")]
        if kind == "mixed":
            value = "Files:" + "|".join(os.fsencode(fixture / name).hex() for name in FILES)
        else:
            value = "Text:" + (UNICODE.hex() if kind == "unicode" else "")
        assert drops == [f"x11-typed-drop:{zone}:Copy:{value}"], drops
        assert len(requests) == 1 and requests[0].split()[2] == mime, requests
        assert ended == [f"end {kind} 2"] and not any(line.startswith("failed ") for line in source_events())
        assert not any(line.startswith("x11-stock:") for line in target_events()), target_events()
    return {"kind": kind, "sourceRootPoint": [x1, y1], "destinationRootPoint": [x2, y2],
            "drops": drops, "selectionRequests": requests, "sourceEnd": ended}


def exercise(connection, binary, output, env, stock):
    output.mkdir()
    with tempfile.TemporaryDirectory(prefix="cl-xdnd-gtk-assets-") as private:
        fixture = Path(private)
        for name, data in FILES.items():
            (fixture / name).write_bytes(data)
        assert active_selection(connection) == X.NONE
        with ExitStack() as stack:
            def start(name, argv):
                log = output / f"{name}.log"
                stream = stack.enter_context(log.open("w", encoding="utf-8"))
                process = subprocess.Popen(argv, stdout=stream, stderr=subprocess.STDOUT,
                                           start_new_session=True, env=env)
                stack.callback(stop_client, process)
                return process, lambda: log.read_text(encoding="utf-8").splitlines()

            title = "Chrovelleaf Transfer Destination" if stock else "Chrovelleaf X11 Drop Target"
            target_args = [binary] if stock else [binary, "--x11-drop-target"]
            target, target_log = start("target", target_args)
            source_program = Path(__file__).with_name("x11-incoming-gtk-source.py")
            source, source_log = start("source", [sys.executable, "-B", source_program, fixture])
            gtk = wait_for("mapped GTK window", lambda: owned_window(connection, SOURCE_TITLE, source.pid))
            slint = wait_for("mapped Slint window", lambda: owned_window(connection, title, target.pid))
            assert source.pid != target.pid and gtk.id != slint.id
            if stock:
                secondary = wait_for("mapped stock Slint source", lambda: owned_window(
                    connection, "Chrovelleaf Transfer Source", target.pid
                ))
                secondary.configure(x=750, y=400)
            else:
                wait_for("Slint proxy registration", lambda: f"x11-typed-ready:{target.pid}:{slint.id}" in target_log())
            gtk.configure(x=20, y=20, stack_mode=X.Above)
            slint.configure(x=380, y=20, stack_mode=X.Above)
            connection.sync()
            time.sleep(.3)
            results = [assert_gesture(connection, gtk, slint, index, case, source_log, target_log, fixture, stock)
                       for index, case in enumerate(CASES)]
            close_windows(connection, [gtk, secondary, slint] if stock else [gtk, slint])
            assert source.wait(timeout=8) == target.wait(timeout=8) == 0
        assert all((fixture / name).read_bytes() == data for name, data in FILES.items())
    assert not fixture.exists()
    with binary.open("rb") as executable:
        checksum = hashlib.file_digest(executable, "sha256").hexdigest()
    return {"binarySha256": checksum, "sourcePid": source.pid, "targetPid": target.pid, "sourceXid": gtk.id,
            "targetXid": slint.id, "cases": results, "clientsExited": True, "temporaryFilesRemoved": True}


def check(args):
    env = {**os.environ, "LC_ALL": "C.UTF-8", "GDK_BACKEND": "x11", "GDK_SCALE": "1",
           "SLINT_BACKEND": "winit-software", "SLINT_SCALE_FACTOR": "1",
           "TRANSFER_FIXTURE_DIR": str(args.output)}
    for variable in ("WAYLAND_DISPLAY", "WAYLAND_SOCKET", "DBUS_SESSION_BUS_ADDRESS", "AT_SPI_BUS_ADDRESS"):
        env.pop(variable, None)
    info = query(env, "xdpyinfo", "-queryExtensions")
    version = re.search(r"^X\.Org version:\s*(\S+)", info, re.MULTILINE)
    if not version or xwayland_extension(info) or "XTEST" not in info:
        raise RuntimeError("the GTK comparison requires its isolated X.Org Xvfb with XTEST")
    args.output.mkdir(parents=True, exist_ok=False)
    (args.output / "xdpyinfo.log").write_text(info, encoding="utf-8")
    connection = display.Display(env["DISPLAY"])
    try:
        report = {
            "server": f"X.Org Xvfb {version[1]}", "input": "XTEST", "display": env["DISPLAY"],
            "stock": exercise(connection, args.stock, args.output / "stock", env, True),
            "typed": exercise(connection, args.typed, args.output / "typed", env, False),
        }
    finally:
        connection.close()
    (args.output / "comparison.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n",
                                                encoding="utf-8")
    print(f"{report['server']}: stock and typed GTK 3 gestures verified", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--private-child", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("stock", type=Path, help="stock external consumer binary")
    parser.add_argument("typed", type=Path, help="consumer built with x11-drop-target")
    parser.add_argument("output", type=Path, help="new directory for private logs")
    args = parser.parse_args()
    args.stock = args.stock.resolve(strict=True)
    args.typed = args.typed.resolve(strict=True)
    args.output = args.output.resolve()
    if args.private_child:
        if os.environ.get("CHROVELLEAF_GTK_XVFB") != str(Path(__file__).resolve()):
            parser.error("start the check without --private-child")
        check(args)
        return
    env = {**os.environ, "CHROVELLEAF_GTK_XVFB": str(Path(__file__).resolve())}
    env.pop("DISPLAY", None)
    env.pop("XAUTHORITY", None)
    subprocess.run(["xvfb-run", "-a", "-s", "-screen 0 1100x700x24 -nolisten tcp",
                    sys.executable, "-B", Path(__file__).resolve(), "--private-child",
                    args.stock, args.typed, args.output],
                   env=env, check=True)


if __name__ == "__main__":
    main()
