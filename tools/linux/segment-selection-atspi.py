#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Check segment commit callbacks from the real AT-SPI radio action."""

import argparse
import json
from pathlib import Path
import tempfile
import time

import atspi


def wait_count(path, count):
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        actual = path.read_text().splitlines()
        if len(actual) == count:
            return actual
        if len(actual) > count:
            break
        time.sleep(0.04)
    raise RuntimeError(f"Expected {count} segment commits and observed {actual!r}")


def wait_checked(radios, expected):
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        checked = []
        for key, node in radios.items():
            node.clear_cache()
            if "checked" in atspi.describe(node)["states"]:
                checked.append(key)
        if checked == [expected]:
            return
        time.sleep(0.04)
    raise RuntimeError(f"Expected only {expected} checked and observed {checked!r}")


def inspect(process, nodes, path, baseline):
    radios = {node.get_name(): node for node in nodes if node.get_role().value_nick == "radio-button"}
    assert set(radios) == {"a", "b", "x"}, list(radios)
    assert "enabled" not in atspi.describe(radios["x"])["states"]
    expected = []
    results = []
    chosen = "a"
    for key in ("a", "a", "b", "b", "a", "a"):
        node = radios[key]
        assert node.get_n_actions() == 1
        action = node.get_action_name(0)
        assert node.do_action(0), key
        if key != chosen or not baseline:
            expected.append(f"{key}\t{key}")
        else:
            time.sleep(0.15)
        assert wait_count(path, len(expected)) == expected
        wait_checked(radios, key)
        results.append({"key": key, "action": action, "commits": len(expected)})
        chosen = key
    disabled = radios["x"]
    disabled_action = disabled.do_action(0) if disabled.get_n_actions() else None
    time.sleep(0.15)
    assert wait_count(path, len(expected)) == expected
    print(json.dumps({"provider": "AT-SPI", "pid": process.pid, "commits": expected,
                      "disabledAction": disabled_action, "actions": results}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("--baseline", action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="segment-commit-atspi-") as directory:
        runtime = Path(directory)
        trace = runtime / "commits.tsv"
        args.expected = runtime / "expected.json"
        args.expected.write_text(json.dumps([
            {"name": key, "role": "radio-button", "count": 1}
            for key in ("a", "b", "x")
        ]))
        args.client = [str(args.executable), "--accessibility", str(trace)]
        args.activate = None
        atspi.verify(args, runtime, inspect=lambda process, nodes, _: inspect(process, nodes, trace, args.baseline))


if __name__ == "__main__":
    main()
