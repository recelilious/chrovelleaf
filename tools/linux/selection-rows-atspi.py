#!/usr/bin/env python3
"""Verify the wrapped selection fixture using the native AT-SPI provider."""

import argparse
import json
from pathlib import Path
import tempfile

import atspi


def inspect(process, nodes, expected):
    checkbox_group, radio_group = [next(node for node in nodes if node.get_name() == rule["name"])
                                   for rule in expected[:2]]
    roles = [node.get_role().value_nick for node in (checkbox_group, radio_group)]
    if roles != ["panel", "panel"]:
        raise RuntimeError(f"Unexpected AT-SPI group roles: {roles!r}")
    checkbox, disabled = [node for node in atspi.descendants(checkbox_group)
                          if node.get_role().value_nick == "check-box"]
    daily, weekly = [node for node in atspi.descendants(radio_group)
                     if node.get_role().value_nick == "radio-button"]
    if [node.get_name() for node in (checkbox, disabled, daily, weekly)] != [rule["name"] for rule in expected[2:]]:
        raise RuntimeError("Selection options are not owned by the named groups")

    descriptions = [node.get_description() for node in (checkbox_group, radio_group, checkbox, daily)]
    expected_descriptions = [
        "Required. Choose channels that work on all of your devices.",
        "Invalid. Pick an available schedule before continuing.",
        "Uses the address in your profile. Choose channels that work on all of your devices.",
        "Invalid. One message arrives each morning. Pick an available schedule before continuing.",
    ]
    if descriptions != expected_descriptions:
        raise RuntimeError(f"Unexpected selection descriptions: {descriptions!r}")
    if not (checkbox.do_action(0) and weekly.do_action(0)):
        raise RuntimeError("Selection option actions were not available")
    updated = [{**rule} for rule in expected]
    for index in (2, 4, 5):
        rule = updated[index]
        key = "absentStates" if index in (2, 4) else "requiredStates"
        rule.pop("requiredStates" if key == "absentStates" else "absentStates")
        rule[key] = ["checked"]
    atspi.assert_tree(process, updated)
    print(json.dumps({"descriptions": descriptions, "groupRoles": roles, "selectionChanged": True}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=["wayland", "x11"])
    parser.add_argument("binary", type=Path)
    parser.add_argument("--system-palette", action="store_true")
    args = parser.parse_args()
    args.client = [str(args.binary), "--row-provider"]
    if args.system_palette:
        args.client.append("--system-palette")
    args.expected = Path(__file__).with_name("atspi") / "selection-rows.json"
    args.activate = None
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-selection-rows-atspi-") as temp:
        atspi.verify(args, Path(temp), inspect)
