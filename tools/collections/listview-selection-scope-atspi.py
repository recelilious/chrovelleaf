#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Check Selection on an archived ListView and an unrelated single-column Grid."""

import argparse
import json
import os
from pathlib import Path
import sys
import tempfile
import time
from types import SimpleNamespace

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi
from smoke import session


def exercise(app_node):
    Atspi, GLib = atspi.Atspi, atspi.GLib
    application = app_node.get_application()
    application.set_cache_mask(Atspi.Cache.NONE)
    grids = {node.get_name(): node for node in atspi.descendants(application)
             if node.get_role() == Atspi.Role.TABLE}
    library = grids["Library ListView"]
    independent = grids["Independent grid"]

    def sample(grid):
        count = grid.get_n_selected_children()
        members = [grid.get_selected_child(index) for index in range(count)]
        return {"count": count, "members": [node.get_name() if node else None for node in members]}

    def wait_members(grid, expected):
        until = time.monotonic() + 3
        while time.monotonic() < until:
            context = GLib.MainContext.default()
            while context.pending():
                context.iteration(False)
            state = sample(grid)
            if state["members"] == expected:
                return state
            time.sleep(0.03)
        return sample(grid)

    evidence = {"library": sample(library), "initial": sample(independent)}
    evidence["select"] = independent.select_child(1)
    evidence["afterSelect"] = wait_members(independent, ["First option", "Second option"])
    evidence["deselect"] = independent.deselect_child(0)
    evidence["afterDeselect"] = wait_members(independent, ["Second option"])
    return evidence


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    _, _, projected = session(args.protocol)
    if args.protocol == "wayland":
        os.environ["WAYLAND_DISPLAY"] = str(projected)
    with tempfile.TemporaryDirectory(prefix="selection-scope-") as temp:
        runtime = Path(temp)
        expected = runtime / "expected.json"
        expected.write_text(json.dumps([{"name": name, "count": 1, "role": "table"}
                                        for name in ("Library ListView", "Independent grid")]),
                            encoding="utf-8")
        test = SimpleNamespace(expected=expected, activate=None, protocol=args.protocol,
                               client=[str(args.client.resolve())])

        def collect(_process, nodes, _env):
            result = exercise(nodes[0])
            args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
            assert result["library"] == {"count": 0, "members": []}, result
            assert result["initial"] == {"count": 1, "members": ["First option"]}, result
            assert result["select"] is True, result
            assert result["afterSelect"] == {"count": 2, "members": ["First option", "Second option"]}, result
            assert result["deselect"] is True, result
            assert result["afterDeselect"] == {"count": 1, "members": ["Second option"]}, result

        atspi.verify(test, runtime, collect)


if __name__ == "__main__":
    main()
