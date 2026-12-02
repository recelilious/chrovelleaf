#!/usr/bin/env python3
"""Dismiss the native FileTrigger chooser with its scoped AT-SPI Cancel action."""

import argparse
import os
from pathlib import Path
import subprocess
import sys
import time

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, Gio, GLib
from smoke import session
from atspi import descendants, stop


def cancel_dialog():
    desktop = Atspi.get_desktop(0)
    for index in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(index)
        if app is None:
            continue
        for index in range(app.get_child_count()):
            window = app.get_child_at_index(index)
            if window is None or window.get_name() != "Chrovelleaf Choose Transfer Files":
                continue
            for node in descendants(window):
                if node.get_name() == "Cancel":
                    action = node.get_action_iface()
                    if action is not None:
                        return action.do_action(0)
    return False


def wait_for_cancel(process):
    deadline = time.monotonic() + 18
    while time.monotonic() < deadline:
        try:
            if cancel_dialog():
                return
        except GLib.Error:
            pass
        if process.poll() is not None:
            raise RuntimeError(f"Chooser fixture exited with {process.returncode}")
        time.sleep(.15)
    raise RuntimeError("Native chooser Cancel was unavailable in the AT-SPI tree")


def verify_result(log_path):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        trace = log_path.read_text().splitlines()
        if "cancel-chooser" in trace:
            semantic = [line for line in trace if line == "restore-chooser" or line == "cancel-chooser"
                        or line.startswith("selected:")]
            assert semantic == ["restore-chooser", "cancel-chooser"]
            return
        time.sleep(.1)
    raise RuntimeError("No chooser dismissal callback followed native Cancel")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=["wayland", "x11"])
    parser.add_argument("output", type=Path)
    parser.add_argument("executable")
    args = parser.parse_args()
    env, _, socket = session(args.protocol)
    args.output.mkdir(parents=True, exist_ok=True)
    env.update(WAYLAND_DEBUG="0", TRANSFER_FIXTURE_DIR=str(args.output.resolve()),
               GDK_BACKEND=args.protocol, GTK_A11Y="atspi", NO_AT_BRIDGE="0")
    if os.environ.get("TRANSFER_PRIVATE_BUS") != "1":
        subprocess.run(["dbus-run-session", "--", sys.executable, "-B", __file__, *sys.argv[1:]],
                       env={**env, "TRANSFER_PRIVATE_BUS": "1"}, check=True, timeout=35)
        return
    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    bus.call_sync("org.a11y.Bus", "/org/a11y/bus", "org.freedesktop.DBus.Properties", "Set",
                  GLib.Variant("(ssv)", ("org.a11y.Status", "IsEnabled", GLib.Variant("b", True))),
                  None, Gio.DBusCallFlags.NONE, 5000, None)
    Atspi.init()
    log_path = args.output / "chooser.log"
    with log_path.open("w", encoding="utf-8") as log:
        process = subprocess.Popen([args.executable, "--chooser-probe"], env=env, stdout=log, stderr=log)
        try:
            wait_for_cancel(process)
            verify_result(log_path)
            print(f"{args.protocol} chooser on {socket} dismissed through native AT-SPI Cancel")
        finally:
            stop(process)


if __name__ == "__main__":
    main()
