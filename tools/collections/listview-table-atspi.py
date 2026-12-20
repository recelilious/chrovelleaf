#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Measure ListView table and cell queries through a private WSLg AT-SPI bus."""

import argparse
from contextlib import ExitStack
from importlib import import_module
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True
tools = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(tools / "linux"))
import atspi
from smoke import session

Atspi, GLib = atspi.Atspi, atspi.GLib
TABLE = ("get_n_rows", "get_n_columns", "get_caption", "get_summary")
TABLE_SELECTION = ("get_n_selected_rows", "get_n_selected_columns", "get_selected_rows", "get_selected_columns")
CELL = ("get_position", "get_column_index", "get_row_column_span", "get_row_span", "get_column_span",
        "get_column_header_cells", "get_row_header_cells", "get_table")


def summary(node):
    if node is None:
        return None
    return {"name": node.get_name(), "role": node.get_role().value_nick, "path": node.path}


def normalize(value):
    if isinstance(value, Atspi.Accessible):
        return summary(value)
    if isinstance(value, (tuple, list)):
        return [normalize(item) for item in value]
    return value


def query(interface, node, method, *args):
    try:
        callback = getattr(interface, method)
        return normalize(callback(node, *args))
    except (GLib.Error, AttributeError, TypeError) as error:
        return {"error": str(error)}


def describe(node):
    return {**summary(node), "interfaces": node.get_interfaces(), "attributes": node.get_attributes(),
            "states": sorted(state.value_nick for state in node.get_state_set().get_states())}


def snapshot(grid):
    nodes = list(atspi.descendants(grid))
    rows = [node for node in nodes if node.get_role() == Atspi.Role.TABLE_ROW]
    cells = [node for node in nodes if node.get_role() == Atspi.Role.TABLE_CELL]
    reported = set(grid.get_interfaces())
    output = {"grid": describe(grid), "rows": [describe(row) for row in rows],
              "table": {}, "coordinates": {}, "indices": {}, "cells": []}
    if "Table" in reported:
        for method in (*TABLE, *TABLE_SELECTION):
            output["table"][method] = query(Atspi.Table, grid, method)
        indices = dict.fromkeys([-1, 0, 1, 2, 10, 59, 60, len(cells) - 1, len(cells)])
        for row, column in [*((index, 0) for index in indices), (0, -1), (0, 1)]:
            output["coordinates"][f"{row},{column}"] = {
                method: query(Atspi.Table, grid, method, row, column)
                for method in ("get_accessible_at", "get_index_at", "get_row_extent_at",
                               "get_column_extent_at", "is_selected")}
        for index in indices:
            output["indices"][index] = {method: query(Atspi.Table, grid, method, index)
                                        for method in ("get_row_at_index", "get_column_at_index",
                                                       "is_row_selected", "is_column_selected",
                                                       "get_row_column_extents_at_index")}
    if "Selection" in reported:
        output["selection"] = {"count": query(Atspi.Selection, grid, "get_n_selected_children"),
                               "first": query(Atspi.Selection, grid, "get_selected_child", 0),
                               "second": query(Atspi.Selection, grid, "get_selected_child", 1)}
    for node in cells:
        cell = describe(node)
        if "TableCell" in cell["interfaces"]:
            cell["queries"] = {method: query(Atspi.TableCell, node, method) for method in CELL}
        output["cells"].append(cell)
    return output


def selection_requests(grid, document, mode, send, pump, wait, events, boundaries_only, requested_cases):
    browser = mode == "browser"
    row_role = Atspi.Role.LIST_ITEM if mode == "stock" else Atspi.Role.TABLE_ROW
    selected = "select" if browser else "two"

    def sample():
        grid.clear_cache()
        rows = []
        checked = []
        for node in atspi.descendants(grid):
            node.clear_cache()
            states = node.get_state_set()
            if node.get_role() == row_role and states.contains(Atspi.StateType.SELECTED):
                rows.append(node.get_name())
            if node.get_role() == Atspi.Role.CHECK_BOX and states.contains(Atspi.StateType.CHECKED):
                checked.append(node.get_name())
        return {
            "rows": rows, "checked": checked,
            "members": query(Atspi.Selection, grid, "get_n_selected_children"),
            "focus": [node.get_name() for node in atspi.descendants(document)
                      if node.get_state_set().contains(Atspi.StateType.FOCUSED)],
        }

    def observe(action):
        pump()
        start = len(events)
        reply = action()
        until = time.monotonic() + 0.25
        while time.monotonic() < until:
            pump()
            time.sleep(0.01)
        return reply, sample(), events[start:]

    def run_case(interface, method, index, seed):
        print(f"{method}({index}) from {seed}", flush=True)
        send(seed)
        before = sample()
        args = () if index is None else (index,)
        reply, after, changes = observe(lambda: query(interface, grid, method, *args))
        return {"method": method, "index": index, "selectedSeed": seed == selected,
                "reply": reply, "before": before, "after": after, "events": changes}

    size = grid.get_child_count()
    if requested_cases:
        requests = [run_case(Atspi.Selection, method, index, selected if seed else "clear")
                    for method, index, seed in requested_cases]
        return {"grid": summary(grid), "childCount": size, "requests": requests}

    if boundaries_only:
        requests = [
            run_case(Atspi.Selection, method, index, selected)
            for method in ("select_child", "deselect_child", "is_child_selected", "get_selected_child")
            for index in (2, 3, 6, 7)
        ]
        return {"grid": summary(grid), "childCount": size, "requests": requests}

    indices = (-1, 0, 1, 2, size) if mode == "stock" else (-1, 0, 1, 2, size - 1, size, 59, 60, 2_147_483_647)
    indices = tuple(dict.fromkeys(indices))
    requests = [
        run_case(Atspi.Selection, method, index, seed)
        for method, seed in (("select_child", "clear"), ("select_child", selected),
                             ("deselect_child", selected), ("deselect_selected_child", selected),
                             ("is_child_selected", selected), ("get_selected_child", selected))
        for index in indices
        # An invalid negative member index terminated the Chromium reference.
        if not (browser and method == "get_selected_child" and index < 0)
    ]
    for method in ("select_all", "clear_selection"):
        for seed in ("clear", selected):
            requests.append(run_case(Atspi.Selection, method, None, seed))
    if "Table" in grid.get_interfaces():
        for axis, bounds in (("row", (0, size, -1)), ("column", (0, 1, -1))):
            for method, seed in (("add", "clear"), ("remove", selected)):
                requests.extend(run_case(Atspi.Table, f"{method}_{axis}_selection", index, seed)
                                for index in bounds)

    send("clear")
    transitions = {}
    for label, operation in (("selectTwo", selected), ("repeatTwo", selected), ("clear", "clear")):
        _, after, changes = observe(lambda: send(operation))
        transitions[label] = {"after": after, "events": changes}
    result = {"grid": summary(grid), "childCount": size, "requests": requests, "transitions": transitions}
    if not browser:
        controls = {node.get_name(): node for node in atspi.descendants(document)
                    if node.get_name() in ("Ordinary list", "Inventory", "Commands")}
        ordinary = controls["Ordinary list"]
        result["controls"] = {name: describe(node) for name, node in controls.items()}
        result["ordinaryRequests"] = {
            method: query(Atspi.Selection, ordinary, method, *args)
            for method, args in (("select_child", (0,)), ("clear_selection", ()),
                                 ("select_all", ()), ("get_n_selected_children", ()))
        }
        send("table-home")
        send("copy")
        checkbox = wait("Select First checkbox", lambda: next(
            (node for node in atspi.descendants(grid) if node.get_role() == Atspi.Role.CHECK_BOX
             and node.get_name() == "Select First"), None))
        reply, after, changes = observe(lambda: query(Atspi.Action, checkbox, "do_action", 0))
        result["checkboxAction"] = {"reply": reply, "after": after, "events": changes}
    return result


def focus_requests(grid, document, mode, scenario, target_name, send, pump, wait, events, rail, window, reader):
    def state(node, name):
        node.clear_cache()
        return node.get_state_set().contains(name)

    def find_row(name):
        rows = [node for node in atspi.descendants(grid)
                if node.get_role() == Atspi.Role.TABLE_ROW and node.get_name() == name]
        if len(rows) > 1:
            raise RuntimeError(f"Ambiguous row {name}")
        return rows[0] if rows else None

    def foreground():
        ownership = json.loads(rail.send("inspect", hwnd=window, x=1, y=1, width=480, height=320))
        if ownership["foreground"] != window:
            raise RuntimeError("Inconclusive: projected fixture lost foreground ownership")
        return ownership["foreground"]

    def sample():
        foreground()
        model = send("sample")
        if mode == "browser" and not model["documentFocused"]:
            raise RuntimeError("Inconclusive: Chromium document is inactive")
        nodes = list(atspi.descendants(grid))
        focus = [summary(node) for node in atspi.descendants(document)
                 if state(node, Atspi.StateType.FOCUSED)]
        selected = [summary(node) for node in nodes if node.get_role() == Atspi.Role.TABLE_ROW
                    and state(node, Atspi.StateType.SELECTED)]
        checked = [summary(node) for node in nodes if node.get_role() == Atspi.Role.CHECK_BOX
                   and state(node, Atspi.StateType.CHECKED)]
        return {"focus": focus, "selected": selected, "checked": checked, "model": model,
                "foreground": foreground()}

    def observe(action):
        foreground()
        pump()
        start = len(events)
        reply = action()
        until = time.monotonic() + (1.0 if reader else 0.25)
        while time.monotonic() < until:
            pump()
            time.sleep(0.01)
        after = sample()
        return {"reply": reply, "after": after, "events": events[start:]}

    if mode != "browser":
        send("focus-" + ("none" if scenario == "stale" else scenario))
    send("copy")
    wait("Copy owns focus while active", lambda: any(
        node.get_name() == "Copy" and state(node, Atspi.StateType.FOCUSED)
        for node in atspi.descendants(document)))
    if target_name is None:
        # Use real window-system keys, never GrabFocus or the command channel for traversal.
        rows = [summary(wait(name, lambda name=name: find_row(name))) for name in ("Alpha", "Bravo", "Charlie")]
        checkboxes = [summary(node) for node in atspi.descendants(grid) if node.get_role() == Atspi.Role.CHECK_BOX]
        before = sample()
        if [node["name"] for node in before["focus"]] != ["Copy"]:
            raise RuntimeError(f"Inconclusive: initial focus was {before['focus']!r}")

        def press(key):
            backwards = key == "shift-tab"
            if backwards:
                rail.send("shift", source=window, down=True)
                key = "tab"
            try:
                rail.send(key, source=window, down=True)
                rail.send(key, source=window, down=False)
            finally:
                if backwards:
                    rail.send("shift", source=window, down=False)

        arrow = "arrow-down" if scenario == "single" else "arrow-up"
        steps = []
        for index, key in enumerate(("shift-tab", arrow, "tab", "shift-tab")):
            if reader:
                reader.mark(str(index))
            result = observe(lambda: press(key))
            steps.append({"key": key, "after": result["after"], "events": result["events"]})
        return {"scenario": scenario, "window": window, "before": before, "rows": rows,
                "checkboxes": checkboxes, "steps": steps}

    target = wait(target_name + " row", lambda: find_row(target_name))
    identity = describe(target)
    if scenario == "stale":
        send("remove-focus")
        wait("held Charlie retired", lambda: find_row("Charlie") is None)
    before = sample()
    if [node["name"] for node in before["focus"]] != ["Copy"]:
        raise RuntimeError(f"Inconclusive: initial focus was {before['focus']!r}")
    request = observe(lambda: query(Atspi.Component, target, "grab_focus"))
    keyboard = None
    if scenario in ("none", "single", "multiple", "legacy-highlight"):
        key = "arrow-up" if target_name == "Charlie" else "arrow-down"

        def press():
            rail.send(key, source=window, down=True)
            rail.send(key, source=window, down=False)

        keyboard = {"key": key, **observe(press)}
    return {"scenario": scenario, "target": identity, "before": before,
            "request": request, "keyboard": keyboard, "window": window}


def capture(process, runtime, mode, selection_only, boundaries_only, requested_cases,
            row_focus=None, rail=None, occupied=None, reader=None):
    context = GLib.MainContext.default()
    Atspi.set_timeout(2000, 3000)

    def pump():
        while context.pending():
            context.iteration(False)

    def wait(label, predicate, timeout=15):
        deadline = time.monotonic() + timeout
        last_error = None
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError(f"Client exited waiting for {label}: {process.returncode}")
            pump()
            try:
                result = predicate()
                if result:
                    return result
            except (FileNotFoundError, json.JSONDecodeError, GLib.Error) as error:
                last_error = error
            time.sleep(0.05)
        raise RuntimeError(f"Timed out waiting for {label}: {last_error}")

    browser = mode == "browser"
    receipt = runtime / ("receipt.json" if browser else "receipt")

    def receive():
        raw = receipt.read_text(encoding="utf-8")
        if browser:
            return json.loads(raw)
        fields = raw.rstrip("\n").split("\t")
        if len(fields) != 6:
            return None
        delegates, model_reads = map(int, fields[5].split(","))
        return {"serial": fields[0], "selected": fields[1], "userChanges": int(fields[2]),
                "focusedKey": fields[3], "actions": fields[4], "delegates": delegates, "modelReads": model_reads}

    ready = wait("client readiness", receive, timeout=60 if row_focus and browser else 15)
    pid = ready["pid"] if browser else process.pid
    print(f"{mode} ready, PID {pid}", flush=True)
    desktop = Atspi.get_desktop(0)
    def application():
        for index in range(desktop.get_child_count()):
            app = desktop.get_child_at_index(index)
            if app and app.get_process_id() == pid:
                return app
        return None
    app = wait("client registered on the private bus", application)
    if not browser:
        app.set_cache_mask(Atspi.Cache.NONE)
    print("Client registered on the private bus", flush=True)

    def scope():
        if not browser:
            return app
        return next((node for node in atspi.descendants(app)
                     if node.get_role() == Atspi.Role.DOCUMENT_WEB), None)

    document = wait("the client document", scope)

    step = 0
    def send(operation):
        nonlocal step
        step += 1
        staged = runtime / "command.new"
        staged.write_text(f"{step}\t{operation}\n", encoding="utf-8")
        staged.replace(runtime / "command")

        def reply():
            data = receive()
            return data if data and data["serial"] == str(step) else None
        result = wait(operation, reply)
        time.sleep(0.12)
        pump()
        return result

    if not browser and not row_focus:
        send("table-model")
        if selection_only:
            send("table-home")
    grid_role = Atspi.Role.LIST_BOX if mode == "stock" else Atspi.Role.TABLE
    def grid_node():
        return next((node for node in atspi.descendants(document)
                     if node.get_name() == "Items" and node.get_role() == grid_role), None)

    grid = wait("AT-SPI Items", grid_node)
    if not browser and not row_focus:
        last_initial = "Item 4" if mode == "stock" else "Item 5"
        required = {"First", "Second", "Third"} if selection_only else {last_initial}
        role = Atspi.Role.LIST_ITEM if mode == "stock" else Atspi.Role.TABLE_ROW

        def viewport_ready():
            grid.clear_cache()
            return required <= {node.get_name() for node in atspi.descendants(grid) if node.get_role() == role}

        wait("the populated viewport", viewport_ready)
    first = None
    if mode != "stock" and not row_focus:
        first = wait("First cell", lambda: next((node for node in atspi.descendants(grid)
                     if node.get_role() == Atspi.Role.TABLE_CELL and node.get_name() == "Select First First"), None))
    print("Found the Items provider", flush=True)
    output = {"mode": mode, "stages": {}}
    if browser:
        output.update(browser=ready["browser"], spectrum=ready["spectrum"])
    native_commands = {"select": "two", "reorder": "table-reorder", "end": "table-end",
                       "home": "table-home", "remove": "table-remove", "clear": "clear",
                       "empty": "table-empty"}
    event_names = ("object:selection-changed", "object:state-changed:selected", "object:state-changed:checked")
    window = None
    if row_focus:
        title = "ListView Row Focus" if browser else "Collection Grid Semantics"
        def projected_window():
            windows = [handle for handle, label in rail.windows().items()
                       if handle not in occupied and title in label]
            if len(windows) > 1:
                raise RuntimeError("Inconclusive: projected fixture title is ambiguous")
            return windows[0] if windows else None

        window = wait("new projected fixture window", projected_window)
        if int(rail.send("focus", hwnd=window)) != window:
            raise RuntimeError("Could not activate the projected fixture")
        if reader:
            reader.start(grid, pid)
            # Reader startup may change the projected foreground. Activate only
            # the same fixture before recording. Never recover mid-sequence.
            if projected_window() != window or int(rail.send("focus", hwnd=window)) != window:
                raise RuntimeError("Inconclusive: could not restore the projected fixture after reader startup")
            pump()
        event_names += ("object:state-changed:focused", "window:deactivate")
    events = []

    def event_received(event):
        try:
            if event.source.get_process_id() == pid:
                events.append({"type": event.type, "source": summary(event.source), "value": event.detail1})
        except GLib.Error:
            pass

    listener = Atspi.EventListener.new(event_received)
    for event_name in event_names:
        if not listener.register(event_name):
            raise RuntimeError(f"Could not subscribe to {event_name}")
    try:
        if row_focus:
            key = "tabEntry" if row_focus[1] is None else "rowFocus"
            output[key] = focus_requests(grid, document, mode, *row_focus, send, pump, wait,
                                         events, rail, window, reader)
            if reader:
                output["reader"] = reader.report()
            if any(event["type"] == "window:deactivate" for event in events):
                raise RuntimeError("Inconclusive: fixture deactivated during observation")
            output["pid"] = pid
        returned_first = None
        if selection_only:
            if not browser:
                send("copy")
            wait("Copy owns provider focus", lambda: any(
                node.get_name() == "Copy" and node.get_state_set().contains(Atspi.StateType.FOCUSED)
                for node in atspi.descendants(document)))
            output["selectionMethods"] = selection_requests(
                grid, document, mode, send, pump, wait, events, boundaries_only, requested_cases)
        for name in (() if selection_only or row_focus else ("initial", "select", "reorder", "end", "home", "remove", "clear", "empty")):
            start = len(events)
            model = {} if name == "initial" else send(name if browser else native_commands[name])
            if browser:
                document.clear_cache()
            tree = snapshot(grid)
            if first is not None:
                tree["heldFirst"] = {"name": query(Atspi.Accessible, first, "get_name"),
                                     "position": query(Atspi.TableCell, first, "get_position")}
                if name == "home":
                    returned_first = next((node for node in atspi.descendants(grid)
                        if node.get_role() == Atspi.Role.TABLE_CELL and node.get_name() == "Select First First"), None)
                elif name == "remove" and returned_first is not None:
                    tree["removedHeld"] = {"name": query(Atspi.Accessible, returned_first, "get_name"),
                        "position": query(Atspi.TableCell, returned_first, "get_position")}
            tree["focused"] = [summary(node) for node in atspi.descendants(document)
                               if node.get_state_set().contains(Atspi.StateType.FOCUSED)]
            tree["model"] = model
            pump()
            tree["events"] = events[start:]
            output["stages"][name] = tree
            print(f"{name}: {tree['grid']['interfaces']} {len(tree['rows'])} exposed rows", flush=True)
    finally:
        for event_name in event_names:
            listener.deregister(event_name)
    if not browser and not selection_only and not row_focus:
        other_names = {"Commands", "Show details", "Ordinary list", "Plain item", "Inventory"}
        output["controls"] = [describe(node) for node in atspi.descendants(app) if node.get_name() in other_names]
        send("million")
        send("focus")
        send("end")
        before = send("sample")
        output["million"] = {"before": before, "table": snapshot(grid), "model": send("sample"),
                             "focused": [summary(node) for node in atspi.descendants(grid)
                                         if node.get_state_set().contains(Atspi.StateType.FOCUSED)]}
    (runtime / "command").write_text("final\tquit\n", encoding="utf-8")
    process.wait(timeout=12)
    if process.returncode:
        raise RuntimeError(f"Client exited with {process.returncode}")
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("output", type=Path)
    parser.add_argument("--client", type=Path)
    parser.add_argument("--mode", choices=("browser", "stock", "extended"), default="browser")
    comparison = parser.add_mutually_exclusive_group()
    comparison.add_argument("--selection-methods", action="store_true")
    comparison.add_argument("--selection-boundaries", action="store_true")
    comparison.add_argument("--selection-case", action="append", nargs=3, metavar=("METHOD", "INDEX", "SEED"))
    comparison.add_argument("--row-focus", nargs=2, metavar=("SCENARIO", "ROW"))
    comparison.add_argument("--tab-entry", choices=("none", "single", "multiple"))
    parser.add_argument("--orca", action="store_true", help="Record reader locus and muted speech for --tab-entry")
    parser.add_argument("--trace-client", action="store_true",
                        help="Trace only client connections in the sibling .connect file")
    args = parser.parse_args()
    if (args.mode == "browser") == bool(args.client):
        parser.error("Pass --client for stock and extended modes")
    if args.row_focus:
        scenario, row = args.row_focus
        basic = scenario in ("none", "single", "multiple") and row in ("Alpha", "Bravo", "Charlie")
        native_only = args.mode == "extended" and (scenario, row) in (
            ("reject-highlight", "Charlie"), ("unpublished-highlight", "Charlie"),
            ("legacy-highlight", "Charlie"), ("stale", "Charlie"))
        if not (basic or native_only) or args.mode == "stock":
            parser.error("Invalid row-focus scenario, target or client mode")
    if args.tab_entry and args.mode == "stock":
        parser.error("Tab entry requires the prepared grid provider or Chromium")
    if args.orca and not args.tab_entry:
        parser.error("--orca requires --tab-entry")
    focus_case = (args.tab_entry, None) if args.tab_entry else args.row_focus
    requested_cases = []
    for method, index, seed in args.selection_case or []:
        bulk = method in ("select_all", "clear_selection")
        indexed = method in ("select_child", "deselect_child", "deselect_selected_child",
                             "is_child_selected", "get_selected_child")
        if seed not in ("empty", "selected") or not (bulk or indexed) or (index == "none") != bulk:
            parser.error("Use a Selection method, an index or none for bulk methods, and empty or selected")
        try:
            coordinate = None if bulk else int(index)
        except ValueError:
            parser.error("Selection index must be an integer")
        if args.mode == "browser" and method == "get_selected_child" and coordinate < 0:
            parser.error("Negative selected-member lookup is supported by the native probe only")
        requested_cases.append((method, coordinate, seed == "selected"))
    env, _, projected = session(args.protocol)
    env.pop("WAYLAND_DEBUG", None)
    if args.protocol == "wayland":
        env["WAYLAND_DISPLAY"] = str(projected)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with ExitStack() as stack:
        temp = stack.enter_context(tempfile.TemporaryDirectory(prefix="listview-table-atspi-"))
        runtime = Path(temp)
        rail = occupied = None
        if focus_case:
            Rail = import_module("check-numberfield-wslg-input").Rail
            rail_output = args.output.with_suffix(".rail")
            rail_output.mkdir(exist_ok=True)
            rail = Rail(stack, rail_output)
            occupied = set(rail.windows())
        with atspi.accessibility_session(runtime, env) as client_env, ExitStack() as services:
            reader = None
            if args.orca:
                from listview_tab_reader import TabReader
                reader = TabReader(services, runtime, client_env, args.output.with_suffix(".orca"))
            reference = tools.parent / "reference/listview-atspi-table.mjs"
            command = (["node", reference, args.protocol, runtime] if args.mode == "browser"
                       else [args.client.resolve(), "--grid-semantics", runtime])
            if focus_case and args.mode == "browser":
                command.append(focus_case[0])
                if args.tab_entry:
                    command.append("--tab-entry")
            if args.trace_client:
                # Keep the caller's child PID while excluding Speech Dispatcher and the input helper.
                command = ["strace", "-D", "-f", "-qq", "-s", "180", "-e", "trace=connect",
                           "-o", args.output.with_suffix(".connect"), "--", *command]
            process = subprocess.Popen(command, env=client_env)
            try:
                selection_only = args.selection_methods or args.selection_boundaries or bool(requested_cases)
                result = capture(process, runtime, args.mode, selection_only, args.selection_boundaries,
                                 requested_cases, focus_case, rail, occupied, reader)
            finally:
                atspi.stop(process)
    result.update(protocol=args.protocol, endpoint=str(projected))
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
