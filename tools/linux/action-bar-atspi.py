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


def matching_nodes(process, names):
    desktop = atspi.Atspi.get_desktop(0)
    for index in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(index)
        if app is not None and app.get_process_id() == process.pid:
            app.clear_cache()
            return [(name, node) for node in atspi.descendants(app) if (name := node.get_name()) in names]
    return None


def wait_for(process, name, *, absent=False):
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline and process.poll() is None:
        found = matching_nodes(process, {name})
        if found is not None and len(found) == (0 if absent else 1):
            return None if absent else found[0][1]
        time.sleep(0.025)
    raise RuntimeError(f"Unexpected AT-SPI presence for {name}")


def invoke(node):
    state = atspi.describe(node)
    assert state["role"] in ("button", "push-button") and "enabled" in state["states"], state
    assert node.get_n_actions() == 1 and node.do_action(0), state
    return state


def invoke_held(node):
    try:
        return {"returned": node.do_action(0)}
    except atspi.GLib.Error as error:
        return {"error": str(error)}


def check_exit(process, require_late_action, expect_stock_clip):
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
    # Sample around 150 ms of animation time while the panel is still exiting.
    time.sleep(max(0, start + 3.6 - time.monotonic()))
    wait_for(process, "Collection bar exiting")
    late_time = round((time.monotonic() - start) * 1000)
    late = matching_nodes(process, {"Copy", "Clear selection", "1 selected"})
    late_names = {name for name, _ in late}
    expected_callbacks = 1
    late_copy = None
    held_action = None
    if require_late_action:
        assert len(late) == 3 and late_names == {"Copy", "Clear selection", "1 selected"}, late
        late_copy = invoke(copy)
        wait_for(process, "Exiting Copy callbacks: 2")
        wait_for(process, "Collection bar exiting")
        expected_callbacks = 2
    if expect_stock_clip:
        assert late_names == {"1 selected"}, late_names
        held_action = invoke_held(copy)
        time.sleep(0.18)
        wait_for(process, "Collection bar exiting")
        if matching_nodes(process, {"Exiting Copy callbacks: 2"}):
            expected_callbacks = 2
    wait_for(process, "Collection bar closed")
    for name in ("Copy", "Clear selection", "1 selected", "Actions"):
        wait_for(process, name, absent=True)
    stale = invoke_held(copy)
    time.sleep(0.18)
    wait_for(process, f"Copy callbacks: {expected_callbacks}")
    wait_for(process, f"Exiting Copy callbacks: {expected_callbacks}")
    return {
        "provider": "AT-SPI",
        "animationSlowdown": 24,
        "exiting": {**exiting, "label": label, "sampledAfterMs": sample},
        "lateExit": {"sampledAfterMs": late_time, "copyPresent": "Copy" in late_names,
                     "clearPresent": "Clear selection" in late_names, "labelPresent": "1 selected" in late_names,
                     "copy": late_copy, "heldAction": held_action},
        "callbackDeliveredDuringExit": True,
        "lateCallbackDelivered": expected_callbacks == 2,
        "nodesRemoved": True,
        "staleAction": stale,
        "staleActionDelivered": False,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("fixture", type=Path)
    parser.add_argument("output", type=Path)
    profile = parser.add_mutually_exclusive_group()
    profile.add_argument("--require-late-action", action="store_true")
    profile.add_argument("--expect-stock-clip", action="store_true")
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

        def report(process, _nodes, _expected):
            result = check_exit(process, args.require_late_action, args.expect_stock_clip)
            result.update(protocol=args.protocol, endpoint=str(endpoint))
            payload = json.dumps(result, indent=2) + "\n"
            (args.output / "atspi.json").write_text(payload, encoding="utf-8")
            print(payload, end="")

        atspi.verify(args, runtime, inspect=report)
