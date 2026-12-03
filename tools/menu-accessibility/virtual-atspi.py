#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Check real AT-SPI focus at recycled, retained and replaced option nodes."""

import argparse
import json
from pathlib import Path
import sys
import tempfile
import time

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def observe(app, role):
    nodes = list(atspi.descendants(app))
    editors = [node for node in nodes if node.get_name() == "Async results" and node.get_role().value_nick == role]
    if len(editors) != 1:
        return None
    editor = editors[0]
    options = [atspi.describe(node) for node in nodes if node.get_role().value_nick == "list-item"]
    editor_focused = "focused" in atspi.describe(editor)["states"]
    focused = [{"name": "Async results", "role": role}] if editor_focused else []
    focused += [{"name": option["name"], "role": "list-item"} for option in options if "focused" in option["states"]]
    return {"focus": focused, "editorFocus": editor_focused,
            "value": atspi.Atspi.Text.get_text(editor, 0, -1), "options": options}


def matches_focus(observed, name, role):
    return observed["focus"] == [{"name": name, "role": role}]


def inspect(process, directory, extended):
    desktop = atspi.Atspi.get_desktop(0)
    children = [desktop.get_child_at_index(index) for index in range(desktop.get_child_count())]
    app, = [child for child in children if child and child.get_process_id() == process.pid]
    cases = json.loads(Path(__file__).with_name("virtual-cases.json").read_text(encoding="utf-8"))
    role = "combo-box" if extended else "entry"
    fixture_path = directory / "fixture.json"
    receipt = directory / "atspi.jsonl"
    far_first = None
    for case in cases:
        step, key, option = case["step"], case["key"], case["option"]
        selection, value = case.get("selection", ""), case.get("value", "")
        option_focus = bool(extended and option)
        name, endpoint = (option, "list-item") if option_focus else ("Async results", role)
        fixture_path.unlink(missing_ok=True)
        temporary = directory / "input.new"
        temporary.write_text(step, encoding="utf-8")
        temporary.replace(directory / "input")

        fixture = observed = None
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            require(process.poll() is None, f"Client exited during {step}")
            if fixture_path.exists():
                fixture = json.loads(fixture_path.read_text(encoding="utf-8"))
                try:
                    observed = observe(app, role)
                    option_available = not option or (case.get("clipped") and not extended)
                    if observed and matches_focus(observed, name, endpoint) and observed["value"] == value:
                        names = [node["name"] for node in observed["options"]]
                        if (option_available or option in names) and case.get("absent") not in names:
                            break
                except atspi.GLib.Error:
                    pass
            time.sleep(0.08)
        with receipt.open("a", encoding="utf-8") as output:
            output.write(json.dumps({"step": step, "fixture": fixture, "provider": observed,
                                     "negativeExpected": case.get("wrong")}) + "\n")

        opened = bool(option or case.get("open"))
        require(fixture and fixture["editorInput"] and (not opened or fixture["logicalKey"] == key) and fixture["open"] == opened
                and fixture["selection"] == selection and fixture["query"] == value
                and fixture["commits"] == ([selection] if selection else []), f"fixture input mismatch at {step}")
        require(observed and matches_focus(observed, name, endpoint) and observed["editorFocus"] != option_focus
                and observed["value"] == value, f"native focus or editor mismatch at {step}, see {receipt}")
        options = observed["options"]
        matching = [node for node in options if node["name"] == option]
        if option and (not case.get("clipped") or option_focus):
            require(len(matching) == 1 and "enabled" in matching[0]["states"], f"wrong option at {step}")
        if wrong := case.get("wrong"):
            require(sum(node["name"] == wrong for node in options) == 1 and
                    not matches_focus(observed, wrong, "list-item"), f"nearby wrong provider negative at {step}")
        if step == "skip-gap":
            disabled = [node for node in options if node["name"] == "Result 64"]
            require(len(disabled) == 1 and "enabled" not in disabled[0]["states"], "missing disabled gap option")
        require((opened or not options) and all(node["name"] != case.get("absent") and
                "selected" not in node["states"] for node in options), f"stale or prematurely selected option at {step}")
        if step == "far":
            far_first = fixture["layout"]["firstOption"]
        if case.get("clipped"):
            require(fixture["layout"]["special"] is None and fixture["layout"]["firstOption"] < far_first - 10,
                    "wheel missed the viewport")
        if step == "wheel-back":
            require(fixture["layout"]["special"]["fullyVisible"], "wheel did not restore the far option")
    print(f"{len(cases)} native focus, identity, and editor observations passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("stock", "extended"))
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir()
    args.client = [args.client, str(args.output.resolve()), "--virtual-provider"]
    args.activate = None
    role = "combo-box" if args.mode == "extended" else "entry"
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-menu-focus-") as temporary:
        runtime = Path(temporary)
        args.expected = runtime / "positive.json"
        args.expected.write_text(json.dumps([{"name": "Async results", "role": role, "count": 1}]))
        atspi.verify(args, runtime, lambda process, _nodes, _rules: inspect(process, args.output, args.mode == "extended"))
