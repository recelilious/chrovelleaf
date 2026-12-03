#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Check the same public stateful panel through the native AT-SPI tree."""

import argparse
import json
from pathlib import Path
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi


def probe(process, narrow_role, commands):
    def send(command):
        pending = commands.with_suffix(".new")
        pending.write_text(command, encoding="utf-8")
        pending.replace(commands)

    def read_panel(name, role):
        expected = [{"name": name, "role": role, "count": 1},
                    {"name": "Draft field", "requiredStates": ["focused"], "count": 1}]
        deadline = time.monotonic() + 5
        while True:
            try:
                nodes = atspi.assert_tree(process, expected)
                panel, = (node for node in nodes if node.get_name() == name and node.get_role().value_nick == role)
                draft, = (node for node in atspi.descendants(panel) if node.get_name() == "Draft field")
                assert atspi.Atspi.Text.get_text(draft, 0, -1) == "abc"
                return nodes, atspi.Atspi.Text.get_caret_offset(draft)
            except atspi.GLib.Error:
                if process.poll() is not None or time.monotonic() >= deadline:
                    raise
                time.sleep(0.08)

    _, caret = read_panel("Overview", "scroll-pane")
    assert caret == 2
    send("narrow")
    _, narrow_caret = read_panel("Sections Overview", narrow_role)
    assert narrow_caret == caret
    send("wide")
    _, wide_caret = read_panel("Overview", "scroll-pane")
    assert wide_caret == caret
    send("quit")
    assert process.wait(timeout=5) == 0
    print("AT-SPI preserved the scoped draft's text, caret and focus during both layout changes.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("stock", "extended"))
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-stateful-panel-") as directory:
        runtime = Path(directory)
        args.expected = runtime / "fixture.json"
        args.expected.write_text(json.dumps([{"name": "Overview", "role": "scroll-pane", "count": 1}]), encoding="utf-8")
        commands = runtime / "input"
        args.client = [args.client, "--tab-panel", "live", str(commands)]
        args.activate = None
        atspi.verify(args, runtime, lambda process, _nodes, _expected:
                     probe(process, "panel" if args.mode == "extended" else "scroll-pane", commands))
