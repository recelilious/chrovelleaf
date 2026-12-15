#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Observe parent selection notifications in the archived collections consumer."""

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
from smoke import executable_identity, mapped_x11_window, session

Atspi, GLib = atspi.Atspi, atspi.GLib
PARENT = "object:selection-changed"
SELECTED = "object:state-changed:selected"
CHECKED = "object:state-changed:checked"
EVENT_TYPES = (PARENT, SELECTED, CHECKED)


def inspect(process, app, runtime, output, extended, x11_env):
    app.set_cache_mask(Atspi.Cache.NONE)
    context = GLib.MainContext.default()
    role = Atspi.Role.TABLE if extended else Atspi.Role.LIST_BOX
    row_role = Atspi.Role.TABLE_ROW if extended else Atspi.Role.LIST_ITEM
    fixture = list(atspi.descendants(app))
    frame, = (node for node in fixture if node.get_role() == Atspi.Role.FRAME)
    copy, = (node for node in fixture if node.get_name() == "Copy"
             and node.get_role().value_nick in ("button", "push-button"))

    def pump():
        while context.pending():
            context.iteration(False)

    def has(node, state):
        return node.get_state_set().contains(state)

    def wait(label, condition):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError(f"Fixture exited while waiting for {label}")
            pump()
            result = condition()
            if result:
                return result
            time.sleep(0.025)
        raise RuntimeError(f"Timed out waiting for {label}")

    window = None
    if x11_env is not None:
        window = wait("a mapped window owned by the fixture PID", lambda: mapped_x11_window(x11_env, process.pid))
        if not has(frame, Atspi.StateType.ACTIVE):
            subprocess.run(["xdotool", "windowactivate", "--sync", window.split()[0]],
                           env=x11_env, timeout=5, check=True)

    serial = 0
    def send(operation):
        nonlocal serial
        serial += 1
        staged = runtime / "command.new"
        staged.write_text(f"{serial}\t{operation}\n", encoding="utf-8")
        staged.replace(runtime / "command")

        def reply():
            try:
                values = (runtime / "receipt").read_text(encoding="utf-8").rstrip("\n").split("\t")
            except FileNotFoundError:
                return None
            return values[1:] if len(values) == 6 and values[0] == str(serial) else None

        keys, user_changes, focus, _, metric = wait(operation, reply)
        delegates, model_reads = map(int, metric.split(","))
        return {"keys": keys.split(",") if keys else [], "userChanges": int(user_changes),
                "focus": focus, "delegates": delegates, "modelReads": model_reads}

    def find(name, expected_role):
        return next((node for node in atspi.descendants(frame)
                     if node.get_role() == expected_role and node.get_name() == name), None)

    send("table-model")
    grid = wait("Items collection", lambda: find("Items", role))
    inventory = wait("separate Inventory table", lambda: find("Inventory", Atspi.Role.TABLE))
    send("copy")
    wait("Copy focused in the fixture", lambda: has(frame, Atspi.StateType.ACTIVE) and has(copy, Atspi.StateType.FOCUSED))

    started = time.monotonic_ns()
    with (output / "events.jsonl").open("x", encoding="utf-8") as raw:
        events = []
        parent_errors = []
        def event_received(event):
            try:
                source = event.source
                if source.get_process_id() != process.pid:
                    return
                item = {"ns": time.monotonic_ns() - started, "type": event.type,
                        "path": source.path, "name": source.get_name(),
                        "role": source.get_role().value_nick, "detail": event.detail1}
                events.append(item)
                raw.write(json.dumps(item, ensure_ascii=False) + "\n")
                raw.flush()
            except GLib.Error as error:
                # A retired object may no longer support provider queries.
                # The parent object is held throughout and must remain observable.
                if event.type == PARENT and event.source.path in (grid.path, inventory.path):
                    parent_errors.append({"path": event.source.path, "message": str(error)})

        listener = Atspi.EventListener.new(event_received)
        for kind in EVENT_TYPES:
            if not listener.register(kind):
                raise RuntimeError(f"Could not register for {kind}")
        try:
            stages = []
            cases = (("select", "two", "First"), ("unchanged", "two", "First"),
                     ("reorder", "table-reorder", "First"), ("end", "table-end", "Item 59"),
                     ("home", "table-home", "First"), ("remove", "table-remove", "Third"),
                     ("clear", "clear", "Third"), ("clear-unchanged", "clear", "Third"))
            for phase, operation, expected_row in cases:
                start = len(events)
                begin_ns = time.monotonic_ns() - started
                model = send(operation)
                wait(f"{expected_row} projected in {phase}", lambda: find(expected_row, row_role))
                # Drain a quiet local D-Bus interval before advancing to the next operation.
                deadline = time.monotonic() + 0.25
                while time.monotonic() < deadline:
                    pump()
                    time.sleep(0.025)
                rows = [node for node in atspi.descendants(grid) if node.get_role() == row_role]
                members = grid.get_n_selected_children()
                selected = [node.get_name() for node in rows if has(node, Atspi.StateType.SELECTED)]
                copy_focused, active = has(copy, Atspi.StateType.FOCUSED), has(frame, Atspi.StateType.ACTIVE)
                pump()
                stages.append({"phase": phase, "beginNs": begin_ns, "endNs": time.monotonic_ns() - started,
                               "model": model, "rows": [node.get_name() for node in rows],
                               "selectedRows": selected, "members": members, "copyFocused": copy_focused,
                               "active": active, "eventRange": [start, len(events)]})
            send("million")
            wait("million-row first viewport", lambda: find("Alpha", row_role))
            send("focus")
            send("end")
            wait("million-row final viewport", lambda: find("Row 999999", row_role) and not find("Alpha", row_role))
            million = send("sample")
        finally:
            for kind in EVENT_TYPES:
                listener.deregister(kind)
    return {"pid": process.pid, "frame": frame.path, "window": window, "image": executable_identity(process.pid),
            "items": grid.path, "inventory": inventory.path, "copy": copy.path, "stages": stages, "million": million,
            "parentErrors": parent_errors}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("mode", choices=("stock", "extended"))
    parser.add_argument("client", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(parents=True)
    env, endpoint, projected = session(args.protocol)
    env.pop("WAYLAND_DEBUG", None)
    if args.protocol == "wayland":
        os.environ["WAYLAND_DISPLAY"] = str(projected)
    trace = output / "client.connect"
    extended = args.mode == "extended"
    rule = [{"name": "Items", "count": 1, "role": "table" if extended else "list-box"}]
    with tempfile.TemporaryDirectory(prefix="listview-parents-") as temp:
        runtime = Path(temp)
        expected = runtime / "expected.json"
        expected.write_text(json.dumps(rule), encoding="utf-8")
        client = ["strace", "-D", "-f", "-qq", "-s", "256", "-e", "trace=connect", "-o", str(trace), "--",
                  str(args.client.resolve()), "--grid-semantics", str(runtime)]
        test = SimpleNamespace(expected=expected, activate=None, protocol=args.protocol, client=client)
        def collect(process, nodes, _):
            result = inspect(process, nodes[0], runtime, output, extended, env if args.protocol == "x11" else None)
            match = next((line for line in trace.read_text().splitlines()
                          if line.startswith(f"{process.pid} ") and "connect(" in line
                          and any(f'"{path}"' in line for path in (endpoint, projected)) and line.endswith(" = 0")), None)
            if match is None:
                raise RuntimeError(f"No successful WSLg socket connection from fixture PID {process.pid}")
            result.update(protocol=args.protocol, mode=args.mode, projectedSocket=str(projected), connect=match)
            (output / "probe.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        atspi.verify(test, runtime, collect)


if __name__ == "__main__":
    main()
