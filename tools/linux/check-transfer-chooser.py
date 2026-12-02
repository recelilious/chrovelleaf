#!/usr/bin/env python3
"""Operate the native FileTrigger chooser with its scoped AT-SPI actions."""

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


def window_nodes(title):
    desktop = Atspi.get_desktop(0)
    for index in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(index)
        if app is None:
            continue
        for index in range(app.get_child_count()):
            window = app.get_child_at_index(index)
            if window is None or window.get_name() != title:
                continue
            return list(descendants(window))
    return []


def try_action(nodes, label, action=None):
    for node in nodes:
        if node.get_name() != label:
            continue
        interface = node.get_action_iface()
        if interface is None:
            continue
        for index in range(interface.get_n_actions()):
            if action is None or interface.get_action_name(index) == action:
                if interface.do_action(index):
                    return True
    return False


def pick_file(nodes, filename):
    if try_action(nodes, filename, "activate"):
        return True
    for node in nodes:
        if node.get_name() != filename:
            continue
        parent = node.get_parent()
        while parent is not None:
            selection = parent.get_selection_iface()
            if selection is not None and selection.select_child(node.get_index_in_parent()):
                return try_action(nodes, "Open")
            node, parent = parent, parent.get_parent()
    return False


def wait_for_action(button_name, action, process):
    deadline = time.monotonic() + 18
    while time.monotonic() < deadline:
        try:
            if action():
                return
        except GLib.Error:
            pass
        if process.poll() is not None:
            raise RuntimeError(f"Chooser fixture exited with {process.returncode}")
        time.sleep(.15)
    raise RuntimeError(f"Native chooser action {button_name} was unavailable in the AT-SPI tree")


def verify_result(log_path, chosen, count=1):
    result = f"selected:{chosen}" if chosen else "cancel-chooser"
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        trace = log_path.read_text().splitlines()
        if trace.count(result) >= count:
            semantic = [line for line in trace if line == "restore-chooser" or line == "cancel-chooser"
                        or line.startswith("selected:")]
            assert semantic == ["restore-chooser", result] * count
            return
        time.sleep(.1)
    raise RuntimeError(f"No result followed the native chooser action ({result})")
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=["wayland", "x11"])
    parser.add_argument("output", type=Path)
    parser.add_argument("executable")
    parser.add_argument("--select", action="store_true")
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
            def chooser():
                return window_nodes("Chrovelleaf Choose Transfer Files")

            if args.select:
                filename = "Sample 文.txt"
                for count in [1, 2]:
                    wait_for_action(filename, lambda: pick_file(chooser(), filename), process)
                    verify_result(log_path, filename, count)
                    if count == 1:
                        wait_for_action("Choose files", lambda: try_action(
                            window_nodes("Chrovelleaf Transfer Source"), "Choose files…"), process)
                print(f"{args.protocol} chooser on {socket} returned the same Unicode path twice")
            else:
                wait_for_action("Cancel", lambda: try_action(chooser(), "Cancel"), process)
                verify_result(log_path, None)
                print(f"{args.protocol} chooser on {socket} dismissed through native AT-SPI Cancel")
        finally:
            stop(process)


if __name__ == "__main__":
    main()
