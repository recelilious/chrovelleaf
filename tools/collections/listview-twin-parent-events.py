#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Check parent event ownership for two archived ListViews with the same row keys."""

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
PARENT_EVENT = "object:selection-changed"
EVENT_TYPES = (PARENT_EVENT, "object:state-changed:selected", "object:state-changed:checked")


def check_twins(process, app, output, x11_env):
    app.set_cache_mask(Atspi.Cache.NONE)
    context = GLib.MainContext.default()

    def pump():
        while context.pending():
            context.iteration(False)

    def wait(label, predicate):
        deadline = time.monotonic() + 8
        while process.poll() is None and time.monotonic() < deadline:
            pump()
            if result := predicate():
                return result
            time.sleep(0.025)
        raise RuntimeError(f"Missing {label} in the twin ListViews")

    def find(owner, name, roles):
        return next((node for node in atspi.descendants(owner)
                     if node.get_name() == name and node.get_role().value_nick in roles), None)

    frame = wait("fixture frame", lambda: find(app, "Chrovelleaf independent keyed grids", ("frame",)))
    window = None
    if x11_env is not None:
        window = wait("mapped fixture window", lambda: mapped_x11_window(x11_env, process.pid))
        if not frame.get_state_set().contains(Atspi.StateType.ACTIVE):
            subprocess.run(["xdotool", "windowactivate", "--sync", window.split()[0]],
                           env=x11_env, timeout=5, check=True)
    copy = wait("Copy", lambda: find(frame, "Copy", ("button", "push-button")))
    owners = {side: wait(side, lambda: find(frame, f"{side.title()} collection", ("table",)))
              for side in ("left", "right")}
    assert owners["left"].path != owners["right"].path

    def alpha(side):
        return find(owners[side], "Alpha", ("table-row",))

    def publish(serial, selected):
        message = f"{serial} " + " ".join(str(value).lower() for value in selected)
        staged = output / "command.tmp"
        staged.write_text(message, encoding="utf-8")
        staged.replace(output / "command")
        receipt = output / "receipt"
        wait("matching host receipt", lambda: receipt.exists() and receipt.read_text() == message)

    paths = {side: alpha(side).path for side in owners}
    assert paths["left"] != paths["right"], "Equal row keys share a provider identity"
    publish(0, (False, False))
    records, observed = [], []
    started = time.monotonic_ns()
    with (output / "events.jsonl").open("x", encoding="utf-8") as raw:
        def received(event):
            if event.source.get_process_id() == process.pid:
                item = {"ns": time.monotonic_ns() - started, "path": event.source.path,
                        "name": event.source.get_name(), "type": event.type, "detail": event.detail1}
                observed.append(item)
                raw.write(json.dumps(item) + "\n")
                raw.flush()

        listener = Atspi.EventListener.new(received)
        for kind in EVENT_TYPES:
            assert listener.register(kind), kind
        try:
            cases = (
                ("left", (True, False), (1, 0)),
                ("right", (True, True), (0, 1)),
                ("unchanged", (True, True), (0, 0)),
                ("leftClear", (False, True), (1, 0)),
                ("rightClear", (False, False), (0, 1)),
                ("both", (True, True), (1, 1)),
                ("clear", (False, False), (1, 1)),
            )
            for serial, (label, expected, counts) in enumerate(cases, 1):
                begin = len(observed)
                publish(serial, expected)

                def selected_status(side):
                    row = alpha(side)
                    return row.get_state_set().contains(Atspi.StateType.SELECTED) if row is not None else None

                wait(label, lambda: tuple(selected_status(side) for side in owners) == expected)
                deadline = time.monotonic() + 0.25
                while time.monotonic() < deadline:
                    pump()
                    time.sleep(0.025)
                paths_now = {side: alpha(side).path for side in owners}
                members = [node.get_n_selected_children() for node in owners.values()]
                copy_focused = copy.get_state_set().contains(Atspi.StateType.FOCUSED)
                active = frame.get_state_set().contains(Atspi.StateType.ACTIVE)
                pump()
                parents = [event["path"] for event in observed[begin:] if event["type"] == PARENT_EVENT]
                expected_paths = [owner.path for owner, count in zip(owners.values(), counts) if count]
                records.append({"phase": label, "pair": [selected_status(side) for side in owners], "counts": [parents.count(node.path)
                                for node in owners.values()], "members": members, "active": active,
                                "rowPaths": paths_now, "copyFocused": copy_focused,
                                "parentPaths": parents, "expectedPaths": expected_paths,
                                "eventRange": [begin, len(observed)]})
        finally:
            for kind in EVENT_TYPES:
                listener.deregister(kind)
    return {"pid": process.pid, "frame": frame.path, "window": window, "image": executable_identity(process.pid),
            "grids": {side: node.path for side, node in owners.items()}, "alpha": paths, "stages": records}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(parents=True)
    env, endpoint, projected = session(args.protocol)
    if args.protocol == "wayland":
        os.environ["WAYLAND_DISPLAY"] = str(projected)
    trace = output / "client.connect"
    with tempfile.TemporaryDirectory(prefix="listview-pair-") as temp:
        runtime = Path(temp)
        expected = runtime / "expected.json"
        expected.write_text(json.dumps([{"name": f"{side} collection", "count": 1, "role": "table"}
                                        for side in ("Left", "Right")]), encoding="utf-8")
        client = ["strace", "-D", "-f", "-qq", "-s", "256", "-e", "trace=connect", "-o", str(trace), "--",
                  str(args.client.resolve()), str(output)]
        test = SimpleNamespace(expected=expected, activate=None, protocol=args.protocol, client=client)
        def collect(process, nodes, _):
            result = check_twins(process, nodes[0], output, env if args.protocol == "x11" else None)
            match = next((line for line in trace.read_text().splitlines()
                          if line.startswith(f"{process.pid} ") and "connect(" in line
                          and any(f'"{path}"' in line for path in (endpoint, projected)) and line.endswith(" = 0")), None)
            assert match, "Missing successful WSLg connection from the fixture PID"
            result.update(protocol=args.protocol, projectedSocket=str(projected), connect=match)
            (output / "probe.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
            for stage in result["stages"]:
                assert sorted(stage["parentPaths"]) == sorted(stage["expectedPaths"]), stage
                assert stage["members"] == [0, 0] and stage["copyFocused"] and stage["active"], stage
                assert stage["rowPaths"] == result["alpha"], stage
        atspi.verify(test, runtime, collect)


if __name__ == "__main__":
    main()
