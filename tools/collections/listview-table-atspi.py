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
        for row, column in ((-1, 0), (0, -1), (0, 0), (1, 0), (2, 0), (10, 0), (59, 0),
                            (60, 0), (0, 1)):
            output["coordinates"][f"{row},{column}"] = {
                method: query(Atspi.Table, grid, method, row, column)
                for method in ("get_accessible_at", "get_index_at", "get_row_extent_at",
                               "get_column_extent_at", "is_selected")}
        for index in (-1, 0, 1, 2, 10, 59, 60):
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


def capture(process, runtime):
    def wait(label, predicate):
        deadline = time.monotonic() + 15
        last_error = None
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError(f"Browser driver exited waiting for {label}: {process.returncode}")
            try:
                result = predicate()
                if result:
                    return result
            except (FileNotFoundError, json.JSONDecodeError, GLib.Error) as error:
                last_error = error
            time.sleep(0.05)
        raise RuntimeError(f"Timed out waiting for {label}: {last_error}")

    receipt = runtime / "receipt.json"
    ready = wait("Chromium page", lambda: json.loads(receipt.read_text(encoding="utf-8")))
    desktop = Atspi.get_desktop(0)
    def application():
        for index in range(desktop.get_child_count()):
            app = desktop.get_child_at_index(index)
            if app and app.get_process_id() == ready["pid"]:
                return app
        return None
    app = wait("browser registered on the private bus", application)
    app.set_cache_mask(Atspi.Cache.NONE)

    def grid_node():
        return next((node for node in atspi.descendants(app)
                     if node.get_name() == "Items" and node.get_role() == Atspi.Role.TABLE), None)

    grid = wait("AT-SPI Items table", grid_node)
    first = wait("First cell", lambda: next((node for node in atspi.descendants(grid)
                 if node.get_role() == Atspi.Role.TABLE_CELL and node.get_name() == "Select First First"), None))
    output = {"browser": ready["browser"], "spectrum": ready["spectrum"], "stages": {}}
    for serial, name in enumerate(("initial", "select", "reorder", "end", "home", "remove", "clear")):
        model = {}
        if name != "initial":
            staged = runtime / "command.new"
            staged.write_text(f"{serial}\t{name}\n", encoding="utf-8")
            staged.replace(runtime / "command")

            def reply():
                data = json.loads(receipt.read_text(encoding="utf-8"))
                return data if data["serial"] == str(serial) else None
            model = wait(name, reply)
            time.sleep(0.12)
        tree = snapshot(grid)
        tree["heldFirst"] = {"name": query(Atspi.Accessible, first, "get_name"),
                             "position": query(Atspi.TableCell, first, "get_position")}
        tree["model"] = model
        output["stages"][name] = tree
        print(f"{name}: {tree['grid']['interfaces']} {len(tree['rows'])} exposed rows", flush=True)
    (runtime / "command").write_text("final\tquit\n", encoding="utf-8")
    process.wait(timeout=12)
    if process.returncode:
        raise RuntimeError(f"Chromium driver exited with {process.returncode}")
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    env, _, projected = session(args.protocol)
    env.pop("WAYLAND_DEBUG", None)
    if args.protocol == "wayland":
        env["WAYLAND_DISPLAY"] = str(projected)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="listview-table-atspi-") as temp:
        runtime = Path(temp)
        with atspi.accessibility_session(runtime, env) as client_env:
            reference = tools.parent / "reference/listview-atspi-table.mjs"
            process = subprocess.Popen(["node", reference, args.protocol, runtime], env=client_env)
            try:
                result = capture(process, runtime)
            finally:
                atspi.stop(process)
    result.update(protocol=args.protocol, endpoint=str(projected))
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
