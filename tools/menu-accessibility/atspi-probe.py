#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Exercise the packaged menu controls in the real AT-SPI tree."""

import argparse
import json
from pathlib import Path
import sys
import tempfile
import time

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def tree(process):
    desktop = atspi.Atspi.get_desktop(0)
    apps = [
        desktop.get_child_at_index(index)
        for index in range(desktop.get_child_count())
    ]
    matches = [app for app in apps if app and app.get_process_id() == process.pid]
    check(len(matches) == 1, f"Expected one accessibility application, got {len(matches)}")
    return list(atspi.descendants(matches[0]))


def wait(process, label, test):
    limit = time.monotonic() + 8
    last_error = None
    while time.monotonic() < limit:
        check(process.poll() is None, f"Client exited during {label}: {process.returncode}")
        try:
            if test(tree(process)):
                print(label, flush=True)
                return
        except atspi.GLib.Error as error:
            last_error = error
        time.sleep(0.08)
    raise RuntimeError(f"{label}: {[atspi.describe(node) for node in tree(process)]}") from last_error


def find(nodes, name, role=None):
    return [
        node for node in nodes
        if node.get_name() == name and (role is None or node.get_role().value_nick == role)
    ]


def state(nodes, name, present=(), absent=(), role=None):
    matching = find(nodes, name, role)
    if len(matching) != 1:
        return False
    current = set(atspi.describe(matching[0])["states"])
    return set(present) <= current and not set(absent) & current


def exercise(process, path, extended):
    command_role = "menu-item" if extended else "list-item"
    menu_role = "menu" if extended else "list-box"
    editor_role = "combo-box" if extended else "entry"

    def send(command):
        temporary = path.with_suffix(".new")
        temporary.write_text(command, encoding="utf-8")
        temporary.replace(path)
        limit = time.monotonic() + 5
        while path.exists():
            check(process.poll() is None and time.monotonic() < limit,
                  f"Fixture did not dispatch {command}")
            time.sleep(0.02)

    def click(name, role=None, enabled=True):
        node, = find(tree(process), name, role)
        if not enabled and node.get_n_actions() == 0:
            return
        check(node.get_n_actions() == 1, f"{name} must offer one native action")
        try:
            delivered = node.do_action(0)
        except atspi.GLib.Error:
            delivered = False
        check(delivered or not enabled, f"{name} action failed")

    def expanded(nodes, name, value, role):
        if not extended:
            return state(nodes, name, role=role)
        return state(nodes, name, ("expandable", "expanded") if value else ("expandable",),
                     () if value else ("expanded",), role)

    def contains_options(nodes, owner, first):
        return bool(find(nodes, owner, "list-box") and find(nodes, first, "list-item"))

    def read_text(nodes, name, text):
        editor = find(nodes, name, editor_role)
        return len(editor) == 1 and atspi.Atspi.Text.get_text(editor[0], 0, -1) == text

    wait(process, "named triggers and one editor", lambda nodes:
         state(nodes, "Document actions", ("enabled",), role="button")
         and state(nodes, "Disabled actions", absent=("enabled",), role="button")
         and expanded(nodes, "Document actions", False, "button")
         and len(find(nodes, "Search materials")) == 1
         and state(nodes, "Search materials", ("editable",), role=editor_role))
    click("Disabled actions", "button", enabled=False)
    wait(process, "disabled trigger stays inactive", lambda nodes:
         not find(nodes, "Disabled-only row") and bool(find(nodes, "Command 0: None")))

    click("Document actions", "button")
    wait(process, "menu opens and focuses its first enabled row", lambda nodes:
         expanded(nodes, "Document actions", True, "button")
         and len(find(nodes, "Document actions", menu_role)) == 1
         and state(nodes, "Edit document", ("focused",), role=command_role)
         and state(nodes, "Archive document", absent=("enabled",), role=command_role))
    click("Archive document", command_role, enabled=False)
    wait(process, "disabled menu row emits no action", lambda nodes:
         bool(find(nodes, "Command 0: None")) and bool(find(nodes, "Edit document", command_role)))
    click("Move document", command_role)
    wait(process, "native submenu action focuses its child", lambda nodes:
         expanded(nodes, "Move document", True, command_role)
         and state(nodes, "Move to folder", ("focused",), role=command_role))
    send("escape")
    wait(process, "Escape restores the branch", lambda nodes:
         expanded(nodes, "Move document", False, command_role)
         and state(nodes, "Move document", ("focused",), role=command_role)
         and not find(nodes, "Move to folder", command_role))
    click("Edit document", command_role)
    wait(process, "native command commits and restores trigger", lambda nodes:
         bool(find(nodes, "Command 1: edit"))
         and expanded(nodes, "Document actions", False, "button")
         and state(nodes, "Document actions", ("focused",), role="button")
         and not find(nodes, "Edit document", command_role))
    click("Document actions", "button")
    wait(process, "native menu trigger reopens", lambda nodes:
         state(nodes, "Edit document", ("focused",), role=command_role))
    click("Document actions", "button")
    wait(process, "native menu trigger closes without committing", lambda nodes:
         expanded(nodes, "Document actions", False, "button")
         and state(nodes, "Document actions", ("focused",), role="button")
         and not find(nodes, "Edit document", command_role)
         and bool(find(nodes, "Command 1: edit")))

    click("Material", "button")
    wait(process, "native Picker open exposes committed selection", lambda nodes:
         expanded(nodes, "Material", True, "button")
         and contains_options(nodes, "Material", "Granite")
         and state(nodes, "Granite", ("selected", "focused"), role="list-item")
         and state(nodes, "Marble", absent=("enabled",), role="list-item"))
    click("Marble", "list-item", enabled=False)
    send("down")
    wait(process, "keyboard Picker focus skips disabled option without selecting", lambda nodes:
         state(nodes, "Maple", ("focused",), ("selected",), "list-item")
         and state(nodes, "Granite", ("selected",), ("focused",), "list-item"))
    click("Maple", "list-item")
    wait(process, "native Picker selection closes and restores trigger", lambda nodes:
         expanded(nodes, "Material", False, "button")
         and state(nodes, "Material", ("focused",), role="button")
         and not find(nodes, "Maple", "list-item"))
    send("picker-down")
    wait(process, "pointer opens Picker with native selection still current", lambda nodes:
         state(nodes, "Maple", ("selected", "focused"), role="list-item"))
    send("picker-oak")
    wait(process, "pointer selection closes Picker", lambda nodes: not find(nodes, "Oak", "list-item"))
    click("Material", "button")
    wait(process, "native tree reflects mouse selection", lambda nodes:
         state(nodes, "Oak", ("selected", "focused"), role="list-item"))
    click("Material", "button")
    wait(process, "native AT-SPI action closes Picker", lambda nodes: not find(nodes, "Oak", "list-item"))

    click("Show suggestions", "button")
    wait(process, "ComboBox opens via its native disclosure", lambda nodes:
         expanded(nodes, "Search materials", True, editor_role)
         and contains_options(nodes, "Search materials", "Granite")
         and (state(nodes, "Granite", ("focused",), ("selected",), "list-item") if extended
              else state(nodes, "Search materials", ("focused",), role=editor_role)))
    click("Show suggestions", "button")
    wait(process, "native ComboBox disclosure closes and restores editor", lambda nodes:
         expanded(nodes, "Search materials", False, editor_role)
         and state(nodes, "Search materials", ("focused",), role=editor_role)
         and not find(nodes, "Granite", "list-item"))
    click("Show suggestions", "button")
    wait(process, "native ComboBox disclosure reopens", lambda nodes:
         contains_options(nodes, "Search materials", "Granite"))
    send("type-m")
    wait(process, "ComboBox editor still receives keyboard text", lambda nodes:
         read_text(nodes, "Search materials", "m")
         and not find(nodes, "Granite", "list-item")
         and state(nodes, "Marble", absent=("enabled",), role="list-item")
         and state(nodes, "Search materials", ("focused",), role=editor_role))
    click("Marble", "list-item", enabled=False)
    send("down")
    wait(process, "ComboBox moves to an unselected enabled option", lambda nodes:
         state(nodes, "Maple", ("enabled", "focused") if extended else ("enabled",),
               ("selected",), "list-item")
         and (extended or state(nodes, "Search materials", ("focused",), role=editor_role)))
    click("Maple", "list-item")
    wait(process, "ComboBox native commit updates editor and restores focus", lambda nodes:
         expanded(nodes, "Search materials", False, editor_role)
         and not find(nodes, "Maple", "list-item")
         and state(nodes, "Search materials", ("focused",), role=editor_role)
         and read_text(nodes, "Search materials", "Maple"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("stock", "extended"))
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-menu-atspi-") as directory:
        runtime = Path(directory)
        input_path = runtime / "input"
        args.client = [args.client, "--accessibility", str(input_path)]
        args.activate = None
        args.expected = runtime / "anchor.json"
        args.expected.write_text(json.dumps([{"name": "Accessibility anchor", "role": "button", "count": 1}]))
        atspi.verify(args, runtime, lambda process, _nodes, _expected:
                     exercise(process, input_path, args.mode == "extended"))
