#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Invoke the collection ActionBar through a private AT-SPI session."""

import argparse
import json
import os
from pathlib import Path
import tempfile
import time

import atspi
from smoke import session


def wait_for(process, name, *, absent=False):
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline and process.poll() is None:
        desktop = atspi.Atspi.get_desktop(0)
        for index in range(desktop.get_child_count()):
            app = desktop.get_child_at_index(index)
            if app is None or app.get_process_id() != process.pid:
                continue
            app.clear_cache()
            found = [node for node in atspi.descendants(app) if node.get_name() == name]
            if len(found) == (0 if absent else 1):
                return None if absent else found[0]
        time.sleep(0.025)
    raise RuntimeError(f"Unexpected AT-SPI presence for {name}")


def invoke(node):
    state = atspi.describe(node)
    assert state["role"] in ("button", "push-button") and "enabled" in state["states"], state
    assert node.get_n_actions() == 1 and node.do_action(0), state
    return state


def check_exit(process, _nodes, _expected):
    wait_for(process, "Copy", absent=True)
    wait_for(process, "Copy callbacks: 0")
    invoke(wait_for(process, "Select one"))
    wait_for(process, "Collection bar open")
    wait_for(process, "Copy")
    wait_for(process, "1 selected")
    close = wait_for(process, "Clear selection")
    start = time.monotonic()
    invoke(close)
    wait_for(process, "Collection bar exiting")
    label = wait_for(process, "1 selected").get_name()
    wait_for(process, "Clear selection")
    copy = wait_for(process, "Copy")
    sample = round((time.monotonic() - start) * 1000)
    exiting = invoke(copy)
    wait_for(process, "Exiting Copy callbacks: 1")
    wait_for(process, "Collection bar exiting")
    wait_for(process, "Collection bar closed")
    for name in ("Copy", "Clear selection", "1 selected", "Actions"):
        wait_for(process, name, absent=True)
    try:
        stale = {"returned": copy.do_action(0)}
    except atspi.GLib.Error as error:
        stale = {"error": str(error)}
    time.sleep(0.18)
    wait_for(process, "Copy callbacks: 1")
    wait_for(process, "Exiting Copy callbacks: 1")
    return {
        "provider": "AT-SPI",
        "animationSlowdown": 24,
        "exiting": {**exiting, "label": label, "sampledAfterMs": sample},
        "callbackDeliveredDuringExit": True,
        "nodesRemoved": True,
        "staleAction": stale,
        "staleActionDelivered": False,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("fixture", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    _, endpoint, _ = session(args.protocol)
    args.output.mkdir(parents=True, exist_ok=True)
    os.environ["SLINT_SLOW_ANIMATIONS"] = "24"
    with tempfile.TemporaryDirectory(prefix="action-bar-atspi-") as temp:
        runtime = Path(temp)
        args.expected = runtime / "expected.json"
        args.expected.write_text(json.dumps([{"name": "Collection bar closed", "count": 1}]), encoding="utf-8")
        args.activate = None
        args.client = [str(args.fixture.resolve()), "--collection-accessibility"]

        def report(process, nodes, expected):
            result = check_exit(process, nodes, expected)
            result.update(protocol=args.protocol, endpoint=str(endpoint))
            payload = json.dumps(result, indent=2) + "\n"
            (args.output / "atspi.json").write_text(payload, encoding="utf-8")
            print(payload, end="")

        atspi.verify(args, runtime, inspect=report)
