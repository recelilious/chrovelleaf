#!/usr/bin/env python3
"""Drive the external progress fixture through its own accessible action."""

import argparse
import json
from pathlib import Path
import tempfile

import atspi

NAMES = ("Loading LTR", "Loading RTL", "Loading circle")
BUTTON = "Advance progress lifecycle"
WRAPPED_LABEL_COUNTS = {
    "Ready": 1,
    "Downloading archive files": 3,
    "Archive backup Archive backup Archive backup": 2,
    "SynchronizingArchiveFiles": 1,
}


def progress_value(node, expected):
    # The node stays live as AccessKit adds or removes the Value interface.
    node.clear_cache()
    interfaces = node.get_interfaces()
    numeric = any(name.rsplit(".", 1)[-1] == "Value" for name in interfaces)
    description = node.get_description()
    values = [node.get_minimum_value(), node.get_current_value(), node.get_maximum_value()] if numeric else None
    if (values, description) != expected:
        raise RuntimeError(f"Unexpected progress value for {node.get_name()}: {values}, {description!r}, {interfaces}")
    return {"name": node.get_name(), "value": values, "description": description}


def inspect(process, nodes, _rules):
    for stage in range(8):
        if stage:
            action, = [node for node in nodes if node.get_name() == BUTTON]
            if not action.do_action(0):
                raise RuntimeError(f"AT-SPI rejected stage {stage}")
            # Visibility changes can remove objects still cached by libatspi.
            nodes[0].clear_cache()
        rules = [{"name": f"Progress stage {stage}", "count": 1}, {"name": BUTTON, "count": 1}]
        rules += [{"name": name, "role": "progress-bar", "count": 0 if stage == 4 else 1,
                   "absentStates": ["focusable", "indeterminate"] if stage == 6 else ["focusable"],
                   "requiredStates": [] if stage == 6 else ["indeterminate"]} for name in NAMES]
        rules += [{"name": name, "count": 0 if stage == 4 else 1} for name in NAMES]
        nodes = atspi.assert_tree(process, rules)
        expected = ([0, 42, 100], "42%") if stage == 6 else (None, "")
        readings = [progress_value(node, expected) for node in nodes if node.get_name() in NAMES]
        print(json.dumps({"stage": stage, "progress": readings}))


def inspect_wrapped(_process, nodes, _rules):
    readings = [progress_value(node, ([0, 35, 100], "35%"))
                for node in nodes if node.get_name() in WRAPPED_LABEL_COUNTS]
    print(json.dumps({"wrappedLabels": readings}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("--wrapped-labels", action="store_true")
    args = parser.parse_args()
    args.client = [str(args.executable)]
    args.activate = None
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-progress-atspi-") as directory:
        runtime = Path(directory)
        args.expected = runtime / "expected.json"
        if args.wrapped_labels:
            args.client.append("--wrapped-label-semantics")
            rules = [{"name": name, "count": count} for name, count in WRAPPED_LABEL_COUNTS.items()]
            rules += [{**rule, "role": "progress-bar", "requiredStates": ["visible", "showing"]} for rule in rules]
            callback = inspect_wrapped
        else:
            args.client.append("--lifecycle-semantics")
            rules = [{"name": BUTTON, "role": "button", "count": 1}]
            callback = inspect
        args.expected.write_text(json.dumps(rules))
        atspi.verify(args, runtime, callback)


if __name__ == "__main__":
    main()
