#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Check the public Tabs composition through the native AT-SPI tree."""

import argparse
import json
from pathlib import Path
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi


def rule(name, role, *, count=1, present=(), absent=()):
    return dict(name=name, role=role, count=count, requiredStates=list(present), absentStates=list(absent))


def scoped_names(nodes, name, role, child_role):
    owner, = (node for node in nodes if atspi.matches(atspi.describe(node), rule(name, role)))
    return [node.get_name() for node in atspi.descendants(owner)
            if node.get_role().value_nick == child_role]


def exercise(process, commands, wide):
    def send(command):
        pending = commands.with_suffix(".new")
        pending.write_text(command, encoding="utf-8")
        pending.replace(commands)

    def check(message, *rules):
        deadline = time.monotonic() + 5
        while True:
            try:
                nodes = atspi.assert_tree(process, rules)
                break
            except atspi.GLib.Error:
                # Nodes cached by the bus can disappear during a panel replacement.
                if process.poll() is not None or time.monotonic() >= deadline:
                    raise
                time.sleep(0.08)
        print(message, flush=True)
        return nodes

    assert "A" in scoped_names(wide, "Overview", "scroll-pane", "label")
    send("narrow")
    nodes = check("the narrow stock pane has the picker and value name", rule("Sections Overview", "scroll-pane"),
                  rule("Overview", "scroll-pane", count=0), rule("Sections", "button", present=("enabled",)))
    assert "A" in scoped_names(nodes, "Sections Overview", "scroll-pane", "label")

    send("open")
    nodes = check("picker selection and row/key precedence", rule("Sections", "list-box"),
                  rule("Overview", "list-item", present=("selected", "focused")),
                  rule("Details", "list-item", absent=("enabled",)),
                  rule("History", "list-item", present=("enabled",), absent=("selected",)))
    assert scoped_names(nodes, "Sections", "list-box", "list-item") == ["Overview", "Details", "History"]

    send("next")
    focus = rule("History", "list-item", present=("focused",), absent=("selected",))
    selection = rule("Overview", "list-item", present=("selected",), absent=("focused",))
    check("keyboard focus moves independently from selection", focus, selection)
    send("backtab")
    check("open picker holds keyboard focus on Backtab", focus, selection)

    send("disable-history")
    check("key disables focused option and returns focus to its list",
          rule("Sections", "list-box", present=("focused",)),
          rule("History", "list-item", absent=("enabled", "focused")), selection)
    send("enable-history")
    check("removing the key makes the option eligible again", rule("History", "list-item", present=("enabled",)))
    send("end")
    check("End moves to the restored option", focus, selection)
    send("commit")
    nodes = check("entered option becomes the named narrow pane", rule("Sections History", "scroll-pane"),
                  rule("Sections Overview", "scroll-pane", count=0),
                  rule("Sections", "list-box", count=0), rule("Sections", "button", present=("focused",)))
    assert "C" in scoped_names(nodes, "Sections History", "scroll-pane", "label")

    send("wide")
    nodes = check("wide layout restores the pane and row disable flag", rule("History", "scroll-pane"),
                  rule("Sections History", "scroll-pane", count=0),
                  rule("History", "page-tab", present=("selected",), absent=("enabled",)))
    assert "C" in scoped_names(nodes, "History", "scroll-pane", "label")
    send("quit")
    assert process.wait(timeout=5) == 0, "fixture did not exit cleanly"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-tabs-atspi-") as directory:
        runtime = Path(directory)
        commands = runtime / "input"
        args.client = [args.client, "--tabs-accessibility", str(commands)]
        args.activate = None
        args.expected = runtime / "wide.json"
        args.expected.write_text(json.dumps([
            rule("Overview", "scroll-pane"), rule("Details", "page-tab", absent=("enabled",)),
            rule("History", "page-tab", absent=("enabled",)),
        ]), encoding="utf-8")
        atspi.verify(args, runtime, lambda process, nodes, _: exercise(process, commands, nodes))
