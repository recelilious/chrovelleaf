# SPDX-License-Identifier: Apache-2.0
"""Exercise two native windows through the isolated AT-SPI provider."""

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


def until(process, label, check):
    deadline = time.monotonic() + 10
    while process.poll() is None and time.monotonic() < deadline:
        try:
            if result := check():
                return result
        except (atspi.GLib.Error, json.JSONDecodeError, FileNotFoundError):
            pass
        time.sleep(0.036)
    raise RuntimeError(f"Timed out observing {label}")


def window(process, name):
    desktop = atspi.Atspi.get_desktop(0)
    for index in range(desktop.get_child_count()):
        application = desktop.get_child_at_index(index)
        if application is not None and application.get_process_id() == process.pid:
            for node in atspi.descendants(application):
                if node.get_name() == name:
                    return node
    return None


def find(node, name):
    if node is None:
        return None
    return next((child for child in atspi.descendants(node) if child.get_name() == name), None)


def invoke(node):
    if node.get_n_actions() != 1 or not node.do_action(0):
        raise RuntimeError(f"Cannot invoke {node.get_name()}")


def try_held(node):
    result = {}
    try:
        result["invoke"] = node.do_action(0)
    except atspi.GLib.Error as error:
        result["invoke"] = error.message
    try:
        result["focus"] = node.grab_focus()
    except atspi.GLib.Error as error:
        result["focus"] = error.message
    return result


def exercise(process, directory, profile):
    extended = profile == "extended"
    state_path = directory / "state.json"

    def state():
        return json.loads(state_path.read_text(encoding="utf-8"))

    host = lambda: window(process, "Chrovelleaf modal provider host")
    sibling = lambda: window(process, "Chrovelleaf modal provider sibling")
    until(process, "host window", host)
    until(process, "sibling window", sibling)

    def button(name, root=host):
        return until(process, name, lambda: find(root(), name))

    def covered(name):
        until(process, f"coverage of {name}", lambda: (find(host(), name) is None) == extended)

    def role(name, expected):
        node = button(name)
        result = atspi.describe(node)
        assert result["role"] == (expected if extended else "panel"), result
        assert ("modal" in result["states"]) == extended, result
        result["description"] = node.get_description()
        return result

    background = button("Provider background")
    invoke(button("Open provider outer"))
    outer = role("Provider outer", "dialog")
    covered("Provider background")
    held_background = try_held(background)
    invoke(button("Provider sibling action", sibling))
    until(process, "sibling in outer", lambda: state()["sibling"] == 1)

    outer_action = button("Provider outer action")
    invoke(button("Open provider inner"))
    inner = role("Provider inner", "alert")
    for name in ("Provider outer", "Provider outer action", "Provider background"):
        covered(name)
    held_outer = try_held(outer_action)
    invoke(button("Provider sibling action", sibling))
    until(process, "sibling in inner", lambda: state()["sibling"] == 2)
    invoke(button("Confirm provider inner"))
    before = until(process, "inner close and restored focus",
                   lambda: s if (s := state())["nestedFocus"] and s["inner"] == 1 else None)
    if extended:
        assert (before["background"], before["outer"]) == (0, 0), before
    restored = role("Provider outer", "dialog")
    covered("Provider background")
    nested_provider_focus = "focused" in atspi.describe(button("Open provider inner"))["states"]
    invoke(button("Provider outer action"))
    invoke(button("Close provider outer"))
    until(process, "origin focus", lambda: state()["originFocus"])
    origin_provider_focus = "focused" in atspi.describe(button("Open provider outer"))["states"]
    invoke(button("Provider background"))
    until(process, "restored action counters", lambda: state()["background"] == before["background"] + 1
          and state()["outer"] == before["outer"] + 1)

    invoke(button("Open provider outer"))
    role("Provider outer", "dialog")
    invoke(button("Close provider outer"))
    until(process, "logical close before reversal", lambda: not state()["outerOpen"])
    (directory / "command.txt").write_text("reverse-outer", encoding="utf-8")
    until(process, "reversed opening", lambda: state()["outerOpen"])
    role("Provider outer", "dialog")
    covered("Provider background")
    invoke(button("Close provider outer"))
    until(process, "returned focus after reversal", lambda: state()["originFocus"])
    invoke(button("Open provider popover"))
    invoke(button("Provider popover action"))
    button("Provider background")
    until(process, "nonmodal action", lambda: state()["popover"] == 1)
    print(json.dumps({"profile": profile, "provider": "AT-SPI", "outer": outer, "inner": inner,
                      "restored": restored, "heldBackground": held_background, "heldOuter": held_outer,
                      "whileCovered": before, "final": state(), "reversal": True,
                      "backgroundWithPopover": True, "nestedProviderFocus": nested_provider_focus,
                      "originProviderFocus": origin_provider_focus}), flush=True)
    (directory / "command.txt").write_text("quit", encoding="utf-8")
    if process.wait(timeout=3) != 0:
        raise RuntimeError("The client did not exit normally")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--profile", default="extended", choices=("stock", "extended"))
    args = parser.parse_args()
    args.output.mkdir()
    os.environ["SLINT_SLOW_ANIMATIONS"] = "12"
    with tempfile.TemporaryDirectory(prefix="modal-atspi-") as directory:
        runtime = Path(directory)
        args.expected = runtime / "expected.json"
        args.expected.write_text(json.dumps([{"name": "Provider background", "count": 1}]), encoding="utf-8")
        args.activate = None
        args.client = [str(args.executable.resolve()), str(args.output.resolve()), "--frameless"]
        atspi.verify(args, runtime, inspect=lambda process, _nodes, _rules: exercise(process, args.output, args.profile))
