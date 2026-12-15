#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Inspect an archived ListView consumer on a private WSLg accessibility bus."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi
from smoke import mapped_x11_window, session


def exercise(process, nodes, directory, extended, x11_environment):
    Atspi, GLib = atspi.Atspi, atspi.GLib
    app = nodes[0]
    app.set_cache_mask(Atspi.Cache.NONE)
    item_role = "table-row" if extended else "list-item"
    grid_role = "table" if extended else "list-box"
    context = GLib.MainContext.default()

    def wait(label, predicate):
        deadline = time.monotonic() + 6
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError(f"Client exited during {label}")
            while context.pending():
                context.iteration(False)
            result = predicate()
            if result:
                return result
            time.sleep(0.04)
        raise RuntimeError(f"{label}: {[atspi.describe(node) for node in atspi.descendants(app)]!r}")

    def find(name, role):
        return next((node for node in atspi.descendants(app)
                     if (node.get_name(), node.get_role().value_nick) == (name, role)), None)

    def require(condition, label):
        if not condition:
            raise RuntimeError(label)

    def state(node, expected):
        return node is not None and node.get_state_set().contains(expected)

    def row(name):
        return find(name, item_role)

    def focused(name, role):
        return state(find(name, role), Atspi.StateType.FOCUSED)

    if x11_environment and not any(state(node, Atspi.StateType.ACTIVE) for node in nodes
                                  if node.get_role() == Atspi.Role.FRAME):
        window = wait("mapped XWayland fixture window", lambda: mapped_x11_window(x11_environment, process.pid))
        subprocess.run(["xdotool", "windowactivate", "--sync", window.split()[0]],
                       env=x11_environment, timeout=3, check=True)

    def selected():
        return {name for name in ("First", "Second", "Third")
                if state(row(name), Atspi.StateType.SELECTED)}

    command = directory / "command"
    receipt = directory / "receipt"
    serial = 0

    def send(operation, keys=None, changes=None, focus=None, actions=None):
        nonlocal serial
        serial += 1
        command.write_text(f"{serial}\t{operation}\n", encoding="utf-8")

        def result():
            reply = receipt.read_text(encoding="utf-8").rstrip("\n").split("\t")
            return reply[1:] if len(reply) == 6 and reply[0] == str(serial) else None

        reply = wait(operation, result)
        for value, expected in zip(reply, (keys, changes, focus, actions)):
            if expected is not None:
                require(value == expected, f"{operation}: {reply!r}")
        return reply

    names = ("First", "Second", "Third")
    grid = find("Items", grid_role)
    require(find("Plain item", "list-item").get_parent().get_name() == "Ordinary list",
            "ordinary list and standalone item retain stock roles")
    require(all(row(name).get_parent().get_name() == "Items" for name in names),
            "rows belong to the ListView")

    def checkbox(name):
        return find("Select " + name, "check-box")

    def cell(name):
        return find("Select " + name + " " + name, "table-cell")

    for index, name in enumerate(names, 1):
        check = checkbox(name)
        require(check is not None, f"named checkbox missing from {name}")
        if extended:
            require(check.get_parent() == cell(name) and cell(name).get_parent() == row(name),
                    f"row, cell and checkbox hierarchy for {name}")
            require(cell(name).get_attributes().get("rowindex") == str(index)
                    and cell(name).get_attributes().get("colindex") == "1",
                    f"cell coordinates for {name}")
        else:
            require(check.get_parent() == row(name), f"stock checkbox parent for {name}")

    if extended:
        require(state(grid, Atspi.StateType.MULTISELECTABLE), "grid is multiselectable")
        require(grid.get_attributes().get("rowcount") == "3"
                and grid.get_attributes().get("colcount") == "1", "grid dimensions")

    def identity(name):
        return tuple(node.path for node in (row(name), cell(name), checkbox(name)))

    initial_ids = {name: identity(name) for name in names} if extended else {}
    events = []

    def changed(event):
        if event.source.get_role().value_nick == item_role:
            events.append((event.source.get_name(), bool(event.detail1)))

    listener = Atspi.EventListener.new(changed)
    require(listener.register("object:state-changed:selected"), "register selection event listener")
    try:
        send("copy", "", "0")
        wait("Copy focused", lambda: focused("Copy", "push-button") or focused("Copy", "button"))
        for eligibility, keys, expected in (("one", "a", {"First"}),
                                             ("two", "a,c", {"First", "Third"}),
                                             ("clear", "", set())):
            send(eligibility, keys, "0")
            wait(f"host selection {expected} with Copy focused", lambda: selected() == expected
                 and any(focused("Copy", role) for role in ("push-button", "button")))
            wait(f"checkboxes follow host selection {expected}", lambda: all(
                state(checkbox(name), Atspi.StateType.CHECKED) == (name in expected) for name in names))
        required_events = {("First", True), ("Third", True), ("First", False), ("Third", False)}
        wait("selected-state events for both rows", lambda: required_events <= set(events))
        print(json.dumps({"hostSelectionEvents": events, "focus": "Copy"}), flush=True)

        send("focus", focus="a")
        inside = lambda name: focused(name, item_role) if extended else (
            focused(name, item_role) or focused("Items", grid_role))
        wait("first row focused", lambda: inside("First"))
        send("one", "a", "0", "a")
        wait("host selection while focused", lambda: selected() == {"First"} and inside("First"))
        send("down", "a", "0", "b")
        wait("keyboard moved to Second", lambda: inside("Second"))
        send("space", "a,b", "1", "b")
        wait("Space adds Second", lambda: selected() == {"First", "Second"} and inside("Second"))
        send("escape", "", "2", "b")
        wait("Escape clears selection", lambda: not selected() and inside("Second"))
        send("home", focus="a")
        send("enter", "", "2", "a", "a")
        require(checkbox("First").do_action(0), "native checkbox action")
        wait("native checkbox selects First", lambda: selected() == {"First"})
        send("sample", "a", "3", "a", "a")

        send("reorder", "a", "3", "a")
        wait("reorder retains selection and focus", lambda: selected() == {"First"} and inside("First"))
        send("insert", "a", "3", "a")
        fourth = wait("disabled row exposed", lambda: row("Fourth"))
        require(not state(fourth, Atspi.StateType.ENABLED) and checkbox("Fourth") is None,
                "disabled row is not enabled and has no selection checkbox")
        if extended:
            wait("row, cell and checkbox identities survive reorder and insertion", lambda: all(
                identity(name) == initial_ids[name] for name in names))
            wait("inserted and moved rows have current coordinates", lambda:
                 grid.get_attributes().get("rowcount") == "4"
                 and cell("First").get_attributes().get("rowindex") == "3")
        send("remove-disabled", "a", "3", "a")
        wait("removed row becomes unavailable", lambda: row("Fourth") is None)
        if extended:
            require(all(identity(name) == initial_ids[name] for name in names), "surviving node IDs")
            retired_checkbox = checkbox("First")
        print(json.dumps({"keyboard": "focus, Down, Space, Escape, Home, Enter", "nativeCheckbox": True,
                          "modelMutations": "reorder, insert, remove", "stableIds": initial_ids}), flush=True)

        send("million", "")
        wait("large list exposes the first viewport", lambda: row("Alpha"))
        send("end", focus="row-999999")
        wait("large list exposes End and retires the first viewport", lambda:
             row("Row 999999") and row("Alpha") is None)
        if extended:
            require(inside("Row 999999"), "End exposes the focused row through AT-SPI")
            require(grid.get_attributes().get("rowcount") == "1000000", "logical million-row extent")
            try:
                retired_checkbox.do_action(0)
            except GLib.Error as error:
                if (error.message != "The application no longer exists"
                        and not error.message.startswith("Unknown object ")):
                    raise
        realized, reads = map(int, send("sample", "", "3", "row-999999", "a")[-1].split(","))
        require(0 < realized <= 7 and reads < 100, f"bounded projection: {realized} delegates, {reads} reads")
        print(json.dumps({"million": {"realized": realized, "modelReads": reads},
                          "containerInterfaces": grid.get_interfaces()}), flush=True)
        menu_role = "menu" if extended else "list-box"
        menu_item_role = "menu-item" if extended else "list-item"
        menu_item = find("Show details", menu_item_role)
        require(menu_item is not None and menu_item.get_parent() == find("Commands", menu_role),
                "ordinary menu and menu item retain their provider roles")
        print(json.dumps({"ordinaryList": "list-box", "menu": menu_role, "menuItem": menu_item_role,
                          "copy": "button"}), flush=True)
    finally:
        listener.deregister("object:state-changed:selected")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("mode", choices=("stock", "extended"))
    parser.add_argument("client", type=Path)
    args = parser.parse_args()
    environment, _, projected = session(args.protocol)
    if args.protocol == "wayland":
        os.environ["WAYLAND_DISPLAY"] = str(projected)
    print(f"{args.protocol} WSLg endpoint {projected}", flush=True)
    with tempfile.TemporaryDirectory(prefix="grid-atspi-") as temp:
        runtime = Path(temp)
        expected = runtime / "expected.json"
        extended = args.mode == "extended"
        expected.write_text(json.dumps([{"name": "Items", "count": 1,
                                        "role": "table" if extended else "list-box"}]), encoding="utf-8")
        test = SimpleNamespace(expected=expected, activate=None, protocol=args.protocol,
                               client=[str(args.client.resolve()), "--grid-semantics", str(runtime)])
        x11_environment = environment if args.protocol == "x11" else None
        atspi.verify(test, runtime, lambda proc, nodes, _: exercise(proc, nodes, runtime, extended, x11_environment))
