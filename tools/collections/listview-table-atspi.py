#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Measure ListView table and cell queries through a private WSLg AT-SPI bus."""

import argparse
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


def capture(process, runtime, mode):
    context = GLib.MainContext.default()
    Atspi.set_timeout(2000, 3000)

    def pump():
        while context.pending():
            context.iteration(False)

    def wait(label, predicate):
        deadline = time.monotonic() + 15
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
                "focusedKey": fields[3], "delegates": delegates, "modelReads": model_reads}

    ready = wait("client readiness", receive)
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

    if not browser:
        send("table-model")
    grid_role = Atspi.Role.LIST_BOX if mode == "stock" else Atspi.Role.TABLE
    def grid_node():
        return next((node for node in atspi.descendants(document)
                     if node.get_name() == "Items" and node.get_role() == grid_role), None)

    grid = wait("AT-SPI Items", grid_node)
    if not browser:
        last_initial = "Item 4" if mode == "stock" else "Item 5"
        role = Atspi.Role.LIST_ITEM if mode == "stock" else Atspi.Role.TABLE_ROW
        wait("the populated viewport", lambda: any(node.get_name() == last_initial
             and node.get_role() == role for node in atspi.descendants(grid)))
    first = None
    if mode != "stock":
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
        returned_first = None
        for name in ("initial", "select", "reorder", "end", "home", "remove", "clear", "empty"):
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
    if not browser:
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
    args = parser.parse_args()
    if (args.mode == "browser") == bool(args.client):
        parser.error("Pass --client for stock and extended modes")
    env, _, projected = session(args.protocol)
    env.pop("WAYLAND_DEBUG", None)
    if args.protocol == "wayland":
        env["WAYLAND_DISPLAY"] = str(projected)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="listview-table-atspi-") as temp:
        runtime = Path(temp)
        with atspi.accessibility_session(runtime, env) as client_env:
            reference = tools.parent / "reference/listview-atspi-table.mjs"
            command = (["node", reference, args.protocol, runtime] if args.mode == "browser"
                       else [args.client.resolve(), "--grid-semantics", runtime])
            process = subprocess.Popen(command, env=client_env)
            try:
                result = capture(process, runtime, args.mode)
            finally:
                atspi.stop(process)
    result.update(protocol=args.protocol, endpoint=str(projected))
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
