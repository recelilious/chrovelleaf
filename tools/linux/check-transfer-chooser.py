#!/usr/bin/env python3
"""Exercise native FileTrigger selection or cancellation through the scoped GTK AT-SPI tree."""

import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, Gio, GLib
from smoke import session
from atspi import descendants, stop


TITLE = "Chrovelleaf Choose Transfer Files"
TRIGGER = "Choose files…"
CHOICES = {"file": "Sample 文.txt", "directory": "Sample folder 文"}


def windows(title):
    desktop = Atspi.get_desktop(0)
    for index in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(index)
        if app is None:
            continue
        for index in range(app.get_child_count()):
            window = app.get_child_at_index(index)
            if window is not None and window.get_name() == title:
                yield window


def invoke(nodes, names):
    for node in nodes:
        if node.get_name() in names and node.get_role() == Atspi.Role.PUSH_BUTTON:
            action = node.get_action_iface()
            if action is not None and action.do_action(0):
                return True
    return False


def choose(nodes, mode):
    if mode == "cancel":
        return invoke(nodes, {"Cancel"})
    for node in nodes:
        if node.get_name() != CHOICES[mode] or node.get_role() != Atspi.Role.TABLE_CELL:
            continue
        if node.get_state_set().contains(Atspi.StateType.SELECTED):
            return invoke(nodes, {"Open", "Select", "Choose"})
        parent = node.get_parent()
        table = parent.get_table_iface() if parent else None
        if table:
            valid, row, _ = Atspi.TableCell.get_position(node)
            if valid and row >= 0:
                if table.is_row_selected(row):
                    return invoke(nodes, {"Open", "Select", "Choose"})
                table.add_row_selection(row)
                if table.is_row_selected(row):
                    return invoke(nodes, {"Open", "Select", "Choose"})
        selection = parent.get_selection_iface() if parent else None
        if selection and selection.select_child(node.get_index_in_parent()):
            selected = node.get_state_set().contains(Atspi.StateType.SELECTED) or (
                table and valid and row >= 0 and table.is_row_selected(row))
            if selected:
                return invoke(nodes, {"Open", "Select", "Choose"})
        component = node.get_component_iface()
        if component:
            component.grab_focus()
    return False


def wait_for_picker(process, mode):
    deadline = time.monotonic() + 18
    saw_dialog = saw_entry = False
    buttons = set()
    entry_interfaces = set()
    while time.monotonic() < deadline:
        try:
            for window in windows(TITLE):
                saw_dialog = True
                nodes = list(descendants(window))
                for node in nodes:
                    if node.get_name() == CHOICES.get(mode):
                        saw_entry = True
                        entry_interfaces.update(node.get_interfaces())
                buttons.update(node.get_name() for node in nodes if node.get_role() == Atspi.Role.PUSH_BUTTON
                               and node.get_name() in {"Cancel", "Open", "Select", "Choose"})
                if choose(nodes, mode):
                    return
        except GLib.Error:
            pass
        if process.poll() is not None:
            raise RuntimeError(f"Chooser fixture exited with {process.returncode}")
        time.sleep(.15)
    raise RuntimeError(f"Native GTK {mode} action unavailable (dialog={saw_dialog}, "
                       f"fixture entry={saw_entry}, interfaces={sorted(entry_interfaces)}, buttons={sorted(buttons)})")


def focused_trigger(pid):
    for window in windows("Chrovelleaf Transfer Source"):
        if window.get_process_id() != pid:
            continue
        for node in descendants(window):
            if node.get_name() == TRIGGER and node.get_role() == Atspi.Role.PUSH_BUTTON:
                return node.get_state_set().contains(Atspi.StateType.FOCUSED)
    return None


def verify_result(log_path, mode, pid):
    expected = "cancel-chooser" if mode == "cancel" else "selected:" + CHOICES[mode]
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        trace = log_path.read_text().splitlines()
        if expected in trace:
            break
        time.sleep(.1)
    else:
        raise RuntimeError(f"Missing {expected} after the native GTK action")
    # A logical restoration callback can arrive before the compositor reactivates the window.
    deadline = time.monotonic() + 3
    trigger_focused = None
    while True:
        trace = log_path.read_text().splitlines()
        focus = [line for line in trace[trace.index("choose:1") + 1:]
                 if line.startswith(("window-focus:", "trigger-focus:"))]
        window = [line for line in focus if line.startswith("window-focus:")]
        trigger = [line for line in focus if line.startswith("trigger-focus:")]
        returned = "window-focus:false" in window and window[-1] == "window-focus:true"
        if returned and "trigger-focus:false" in trigger and trigger[-1] == "trigger-focus:true":
            trigger_focused = focused_trigger(pid)
        if trigger_focused or time.monotonic() >= deadline:
            break
        time.sleep(.1)
    semantic = [line for line in trace if line.startswith(("choose:", "selected:"))
                or line in {"restore-chooser", "cancel-chooser"}]
    assert semantic == ["choose:1", "restore-chooser", expected], semantic
    print(f"native focus trace={focus}, parent reactivated={returned}, AT-SPI focused trigger={trigger_focused}")
    if not trigger_focused:
        raise RuntimeError("Chooser completed but the parent and its AT-SPI trigger did not regain focus")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=["wayland", "x11"])
    parser.add_argument("output", type=Path)
    parser.add_argument("executable")
    parser.add_argument("--mode", choices=["cancel", *CHOICES], default="cancel")
    args = parser.parse_args()
    env, _, socket = session(args.protocol)
    args.output.mkdir(parents=True, exist_ok=True)
    env.update(WAYLAND_DEBUG="0", GDK_BACKEND=args.protocol, GTK_A11Y="atspi", NO_AT_BRIDGE="0")
    if os.environ.get("TRANSFER_PRIVATE_BUS") != "1":
        subprocess.run(["dbus-run-session", "--", sys.executable, "-B", __file__, *sys.argv[1:]],
                       env={**env, "TRANSFER_PRIVATE_BUS": "1"}, check=True, timeout=35)
        return
    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    bus.call_sync("org.a11y.Bus", "/org/a11y/bus", "org.freedesktop.DBus.Properties", "Set",
                  GLib.Variant("(ssv)", ("org.a11y.Status", "IsEnabled", GLib.Variant("b", True))),
                  None, Gio.DBusCallFlags.NONE, 5000, None)
    address, = bus.call_sync("org.a11y.Bus", "/org/a11y/bus", "org.a11y.Bus", "GetAddress", None,
                             None, Gio.DBusCallFlags.NONE, 5000, None).unpack()
    env["AT_SPI_BUS_ADDRESS"] = address
    os.environ["AT_SPI_BUS_ADDRESS"] = address
    Atspi.init()
    log_path = args.output / f"chooser-{args.mode}.log"
    with (log_path.open("w", encoding="utf-8") as log,
          tempfile.TemporaryDirectory(prefix="fixture-", dir=args.output.resolve()) as fixture):
        env["TRANSFER_FIXTURE_DIR"] = fixture
        command = [args.executable, "--chooser-probe"]
        if args.mode == "directory":
            command.append("--chooser-directory")
        process = subprocess.Popen(command, env=env, stdout=log, stderr=log)
        try:
            wait_for_picker(process, args.mode)
            verify_result(log_path, args.mode, process.pid)
            print(f"{args.protocol} chooser on {socket} completed native GTK {args.mode}")
        finally:
            stop(process)


if __name__ == "__main__":
    main()
