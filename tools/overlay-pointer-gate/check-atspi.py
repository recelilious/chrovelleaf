# SPDX-License-Identifier: Apache-2.0
"""Verify a real client and invoke its exiting Popover child via AT-SPI."""

import argparse
import json
import os
from pathlib import Path
import sys
import tempfile
import time

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi


def wait_for(process, name, absent=False):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline and process.poll() is None:
        desktop = atspi.Atspi.get_desktop(0)
        for app in (desktop.get_child_at_index(i) for i in range(desktop.get_child_count())):
            if app is not None and app.get_process_id() == process.pid:
                found = [node for node in atspi.descendants(app) if node.get_name() == name]
                if len(found) == (0 if absent else 1):
                    return None if absent else found[0]
        time.sleep(0.035)
    raise RuntimeError(f"Unexpected AT-SPI presence for {name}")


def invoke(node):
    state = atspi.describe(node)
    if (state["role"] != "push-button" and state["role"] != "button") or not {
        "enabled", "focusable"
    }.issubset(state["states"]):
        raise RuntimeError(f"AT-SPI presented an invalid button: {state}")
    if node.get_n_actions() != 1 or not node.do_action(0):
        raise RuntimeError(f"AT-SPI could not invoke {state}")
    return state


def check_exit(process, _nodes, _expected):
    invoke(wait_for(process, "Independent origin"))
    wait_for(process, "Independent child")
    time.sleep(5)
    invoke(wait_for(process, "Close independent probe"))
    live = invoke(wait_for(process, "Updated independent child"))
    wait_for(process, "Independent action received")
    wait_for(process, "Updated independent child", absent=True)
    print(json.dumps({"provider": "AT-SPI", "invocation": "delivered", "live": live,
                      "childRemoved": True, "animationSlowdown": 24}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("--expect-separator", action="store_true")
    args = parser.parse_args()
    os.environ["SLINT_SLOW_ANIMATIONS"] = "24"
    with tempfile.TemporaryDirectory(prefix="popover-atspi-") as temp:
        runtime = Path(temp)
        args.expected = runtime / "expected.json"
        expected = [{"name": "Independent origin", "count": 1}]
        if args.expect_separator:
            expected.append({"name": "Combined probe divider", "role": "separator", "count": 1})
        args.expected.write_text(json.dumps(expected), encoding="utf-8")
        args.activate = None
        args.client = [str(args.executable.resolve()), "--frameless", "--probe-general-popover-ax"]
        atspi.verify(args, runtime, inspect=check_exit)
