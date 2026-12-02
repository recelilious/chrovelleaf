#!/usr/bin/env python3
"""Check a stock or extended release candidate on a private AT-SPI bus."""

import argparse
import json
from pathlib import Path
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def inspect(process, nodes, expected, extended):
    desktop = atspi.Atspi.get_desktop(0)
    roots = [desktop.get_child_at_index(i) for i in range(desktop.get_child_count())]
    require(sum(root is not None and root.get_process_id() == process.pid for root in roots) == 1,
            "Expected exactly one AT-SPI application for this fixture")
    rules = [node for node in nodes if node.get_role().value_nick == "separator"]
    actual_orientations = sorted(
        state for node in rules for state in atspi.describe(node)["states"]
        if state in ("horizontal", "vertical")
    )
    require(actual_orientations == (["horizontal", "vertical"] if extended else []),
            f"Unexpected separator orientations: {actual_orientations}")
    require(all(not node.get_name() and "focusable" not in atspi.describe(node)["states"] for node in rules),
            "Separator must be unnamed and non-focusable")
    heading, = [node for node in nodes if node.get_name() == "Semantics heading"]
    heading_level = heading.get_attributes().get("level")
    require(heading_level == ("4" if extended else None), f"Unexpected heading level: {heading_level}")
    meter, = [node for node in nodes if node.get_name() == "Capacity"]
    values = (meter.get_minimum_value(), meter.get_current_value(), meter.get_maximum_value())
    require(values == (10, 42, 90), f"Unexpected range: {values}")
    require("editable" not in atspi.describe(meter)["states"], "Meter must be read-only")
    try:
        write_acknowledged = meter.set_current_value(55)
    except atspi.GLib.Error:
        write_acknowledged = False
    require(meter.get_current_value() == 42, "AT-SPI set value changed a read-only meter")
    checkbox, = [node for node in nodes if node.get_name() == "Apply to all"]
    require(checkbox.get_n_actions() == 1, "Expected one native checkbox action")
    print(json.dumps({"separatorOrientations": actual_orientations, "headingLevel": heading_level,
                      "meterRange": values, "meterWriteAcknowledged": write_acknowledged,
                      "initialCheckbox": atspi.describe(checkbox)["states"]}))

    # Replace only the expected state for the existing node, keeping all role and count checks.
    for checked in (True, False):
        require(checkbox.do_action(0), "AT-SPI rejected checkbox activation")
        checkbox_rule = {"name": "Apply to all", "role": "check-box", "count": 1,
                         "requiredStates": ["checked"] if checked else [],
                         "absentStates": ["indeterminate"] if checked else ["checked", "indeterminate"]}
        atspi.assert_tree(process, [rule for rule in expected if rule.get("name") != "Apply to all"]
                         + [checkbox_rule])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("stock", "extended"))
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if not args.client:
        parser.error("provide a native executable")
    extended = args.mode == "extended"
    expected = [
        {"role": "separator", "count": 2 if extended else 0},
        {"name": "Semantics heading", "role": "heading" if extended else "label", "count": 1},
        {"name": "Semantics heading", "count": 1},
        {"name": "Hidden heading", "count": 0},
        {"name": "Skeleton heading", "count": 0},
        {"name": "Capacity", "role": "level-bar" if extended else "progress-bar", "count": 1},
        {"name": "Capacity", "count": 1},
        {"name": "Apply to all", "role": "check-box", "count": 1,
         "requiredStates": ["indeterminate"] if extended else [],
         "absentStates": ["checked"] if extended else ["checked", "indeterminate"]},
        {"name": "Apply to all", "count": 1},
        {"name": "Ordinary button", "role": "button", "count": 1},
    ]
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-semantics-") as directory:
        runtime = Path(directory)
        args.expected = runtime / "expected.json"
        args.expected.write_text(json.dumps(expected), encoding="utf-8")
        args.activate = None
        atspi.verify(args, runtime, lambda process, nodes, rules: inspect(process, nodes, rules, extended))
