#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Check the packaged Link provider while changing host-injected palette roles."""

import argparse
import json
from pathlib import Path
import tempfile
import time

import atspi
from smoke import mapped_x11_window, query, session


def rule(name, enabled=True):
    return {"name": name, "role": "button", "count": 1,
            "requiredStates" if enabled else "absentStates": ["enabled"]}


def verify(process, nodes, controls):
    route, = [node for node in nodes if node.get_name() == "Inline primary link"]
    action, = [node for node in nodes if node.get_name() == "Inline secondary action"]
    toggle, = [node for node in nodes if node.get_name() == "Change test palette"]

    def invoke(node):
        assert node.get_n_actions() == 1 and node.do_action(0), node.get_name()

    def wait(palette, routes, actions):
        names = [palette + " injected palette", f"Route count: {routes}", f"Action count: {actions}"]
        atspi.assert_tree(process, controls + [{"name": name, "count": 1} for name in names])

    wait("Full", 0, 0)
    invoke(toggle)
    wait("Unavailable", 0, 0)
    invoke(route)
    wait("Unavailable", 1, 0)
    invoke(action)
    wait("Unavailable", 1, 1)
    invoke(toggle)
    wait("Full", 1, 1)
    invoke(route)
    wait("Full", 2, 1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("fixture", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    environment, endpoint, projected = session(args.protocol)
    result = {"provider": "AT-SPI", "protocol": args.protocol, "endpoint": str(endpoint),
              "projected": str(projected), "palette": "host-injected", "role": "button",
              "heldHandleInvokedAfterPaletteChanges": True, "routes": 2, "actionOnlyInvokes": 1,
              "paletteChangeInvokes": 0, "disabled": True}

    def inspect(process, nodes, expected):
        verify(process, nodes, expected)
        if args.protocol == "x11":
            deadline = time.monotonic() + 2
            mapping = None
            while not mapping and time.monotonic() < deadline:
                mapping = mapped_x11_window(environment, process.pid)
                if not mapping:
                    window = query(environment, "xwininfo", "-name", "Chrovelleaf Link palette")
                    if "Map State: IsViewable" in window:
                        mapping = "Chrovelleaf Link palette: IsViewable by title"
                if not mapping:
                    time.sleep(0.1)
            result["mappedWindow"] = mapping

    with tempfile.TemporaryDirectory(prefix="link-palette-atspi-") as temp:
        runtime = Path(temp)
        args.expected = runtime / "expected.json"
        args.expected.write_text(json.dumps([rule("Inline primary link"), rule("Inline secondary action"),
                                             rule("Change test palette"), rule("LinkButton control"),
                                             rule("Disabled inline link", False)]), encoding="utf-8")
        args.activate = None
        args.client = [str(args.fixture.resolve()), "--accessibility"]
        atspi.verify(args, runtime, inspect=inspect)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
