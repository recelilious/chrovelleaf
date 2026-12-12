#!/usr/bin/env python3
"""Exercise native clipboard ownership and actual paste keys on private Fedora servers."""

import argparse
from contextlib import ExitStack
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from Xlib import display

from isolated import server_command, wait_for_server
from smoke import stop_client

TOOLS = Path(__file__).resolve().parent
REFERENCE = importlib.util.spec_from_file_location("wayland_transfer_fixture", TOOLS / "check-wayland-file-drop.py")
fixture = importlib.util.module_from_spec(REFERENCE)
REFERENCE.loader.exec_module(fixture)


def check(args, runtime):
    env = dict(os.environ, XDG_RUNTIME_DIR=str(runtime), LC_ALL="C.UTF-8")
    for key in ("DISPLAY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET", "XAUTHORITY", "AT_SPI_BUS_ADDRESS",
                "DBUS_SESSION_BUS_ADDRESS", "WAYLAND_DEBUG"):
        env.pop(key, None)
    endpoint, command = server_command("x11", env, runtime)
    os.environ["XAUTHORITY"] = env["XAUTHORITY"]
    with ExitStack() as resources:
        def start(argv, name, environment):
            logfile = args.output / f"{name}.log"
            log = resources.enter_context(logfile.open("wb"))
            process = subprocess.Popen(argv, env=environment, stdout=log, stderr=log, start_new_session=True)
            resources.callback(stop_client, process)
            return process, logfile

        xserver, xserver_log = start(command, "xvfb", env)
        version = wait_for_server("x11", xserver, endpoint, xserver_log, env)
        server = version
        native = dict(env, SLINT_BACKEND="winit-software", GDK_BACKEND=args.backend,
                      GTK_A11Y="none", NO_AT_BRIDGE="1", SLINT_SCALE_FACTOR="1", GDK_SCALE="1")
        if args.backend == "wayland":
            socket = runtime / "clipboard-fixture"
            weston, weston_log = start(
                ["weston", "--no-config", "--backend=x11", "--renderer=pixman",
                 "--socket=clipboard-fixture", "--width=1580", "--height=980", "--idle-time=0"],
                "weston", env
            )
            fixture.wait(lambda: fixture.running(weston, weston_log) and socket.is_socket(), "private Weston")
            weston_version = re.search(r"\bweston (\d+\.\d+\.\d+)", weston_log.read_text())
            assert weston_version, "missing Weston version"
            server = f"Weston {weston_version[1]} on {version}"
            native.pop("DISPLAY")
            native.update(WAYLAND_DISPLAY=socket.name, WAYLAND_DEBUG="client")

        target, target_log = start([args.executable, "--clipboard-paste", "--verify-fixture"], "recipient", native)
        source, source_log = start(
            [sys.executable, "-B", TOOLS / "transfer-wayland-source.py", runtime], "source", native
        )
        assert source.pid != target.pid
        fixture.wait(lambda: fixture.running(source, source_log, "gtk-source-ready"), "GTK source")

        def input_to_private_x(*arguments):
            subprocess.run(["xdotool", *map(str, arguments)], env=env, check=True, timeout=3)

        target_xid = None
        if args.backend == "x11":
            for process, origin in ((source, (20, 20)), (target, (480, 20))):
                window = fixture.wait(
                    lambda: subprocess.run(
                        ["xdotool", "search", "--onlyvisible", "--pid", str(process.pid)],
                        env=env, stdout=subprocess.PIPE, text=True, timeout=3,
                    ).stdout.split(), f"X11 window for process {process.pid}"
                )
                assert len(window) == 1, window
                input_to_private_x("windowmove", window[0], *origin)
                if process is target:
                    target_xid = window[0]

        connection = display.Display(env["DISPLAY"])
        resources.callback(connection.close)
        points = fixture.wait(lambda: fixture.markers(connection, {"clipboard", "target", "paste"}),
                              "visible source, zone and sibling markers")
        def click(key):
            input_to_private_x("mousemove", *points[key], "click", 1)

        click("clipboard")
        fixture.wait(lambda: fixture.running(source, source_log, "gtk-clipboard-ready"), "GTK clipboard ownership")
        if target_xid:
            # Xvfb has no window manager to raise and focus a clicked toplevel.
            input_to_private_x("windowfocus", "--sync", target_xid)
        click("target")
        shortcuts = ("ctrl+v", "shift+Insert", "ctrl+shift+v")
        for count, shortcut in enumerate(shortcuts, 1):
            input_to_private_x("key", shortcut)
            fixture.wait(
                lambda: fixture.running(target, target_log) and
                fixture.occurrences(target_log, "clipboard-native-copy:verified") == count,
                f"native zone paste via {shortcut}",
            )
        for shortcut in ("ctrl+alt+v", "ctrl+Insert", "alt+Insert", "shift+v"):
            input_to_private_x("key", shortcut)
        click("paste")
        input_to_private_x("key", "ctrl+v")
        assert target.wait(timeout=8) == 0
        assert fixture.occurrences(target_log, "clipboard-native-copy:verified") == len(shortcuts)
        assert fixture.occurrences(target_log, "clipboard-native-sibling:verified") == 1
        assert source.poll() is None
        with args.executable.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        receipt = {"server": server, "backend": args.backend, "sourcePid": source.pid, "recipientPid": target.pid,
                   "recipientSha256": digest, "recipientExit": target.returncode,
                   "nativeCopies": len(shortcuts), "shortcuts": shortcuts,
                   "siblingCopies": 1, "knownTextMatched": True}
        (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
        print(f"{server}: private GTK clipboard copied to DropZone three times and sibling once", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parent-mount", help=argparse.SUPPRESS)
    parser.add_argument("backend", choices=("x11", "wayland"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.executable = args.executable.resolve(strict=True)
    args.output = args.output.resolve()
    if any(path.is_relative_to("/tmp") for path in (args.executable, args.output)):
        parser.error("use paths outside the private /tmp mount")
    scope = os.readlink("/proc/self/ns/mnt")
    if args.parent_mount is None:
        os.execvp("bwrap", [
            "bwrap", "--unshare-user", "--unshare-net", "--unshare-pid", "--die-with-parent",
            "--bind", "/", "/", "--proc", "/proc", "--dev", "/dev", "--perms", "1777", "--tmpfs", "/tmp",
            "--perms", "1777", "--dir", "/tmp/.X11-unix", "--", sys.executable, "-B",
            str(Path(__file__).resolve()), "--parent-mount", scope, *sys.argv[1:],
        ])
    if scope == args.parent_mount or not Path("/tmp").is_mount():
        raise RuntimeError("clipboard test requires an isolated display and /tmp")
    args.output.mkdir(mode=0o700, parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix="cl-clipboard-test-", dir="/tmp") as runtime:
        check(args, Path(runtime))


if __name__ == "__main__":
    main()
