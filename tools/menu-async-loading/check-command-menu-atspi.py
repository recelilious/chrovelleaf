#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Observe command-menu loading through a native AT-SPI provider."""

import argparse
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import time

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi


def snapshot(process):
    desktop = atspi.Atspi.get_desktop(0)
    for index in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(index)
        if app is None or app.get_process_id() != process.pid:
            continue
        nodes = [atspi.describe(node) for node in atspi.descendants(app)]
        menus = [node for node in nodes if node["role"] == "list-box" and node["name"] in {"Actions", "Commands"}]
        if len(menus) != 1:
            return None
        return {
            "role": menus[0]["role"],
            "name": menus[0]["name"],
            "focused": [node["name"] for node in nodes if node["name"] and "focused" in node["states"]],
            "progress": [{"name": node["name"], "focusable": "focusable" in node["states"],
                          "indeterminate": "indeterminate" in node["states"]}
                         for node in nodes if node["role"] == "progress-bar"]
        }
    return None


def exercise(process, output, protocol):
    expectations = json.loads(Path(__file__).with_name("command-menu-ax-states.json").read_text(encoding="utf-8"))
    results = {}
    for stage, expected in expectations.items():
        deadline = time.monotonic() + 8
        observed = None
        progress = [{"name": expected["progress"], "focusable": False, "indeterminate": True}] if "progress" in expected else []
        while time.monotonic() < deadline and process.poll() is None:
            try:
                ready = (output / "ax-stage").read_text(encoding="utf-8") == stage
                if ready:
                    observed = snapshot(process)
                    if observed and observed["progress"] == progress and expected["focus"] in observed["focused"]:
                        break
            except (FileNotFoundError, atspi.GLib.Error):
                pass
            time.sleep(0.055)
        else:
            raise RuntimeError(f"{stage}: {observed!r}, fixture exit {process.poll()}")
        results[stage] = observed
        (output / f"{stage}.ack").touch()
    code = process.wait(timeout=9)
    if code != 0:
        raise RuntimeError(f"Fixture exited with {code}")
    (output / "atspi.json").write_text(json.dumps({"protocol": protocol, "states": results}, indent=2,
                                                ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"AT-SPI {protocol} passed {len(results)} command menu stages.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    if (args.output / "ax-stage").exists() or any(args.output.glob("*.ack")):
        parser.error("use a fresh output directory for the native probe")
    args.client = [str(args.client), str(args.output), "--command-menu-loading", "--command-menu-loading-provider"]
    if args.protocol == "wayland":
        args.client.append("--frameless")
    args.activate = None
    with TemporaryDirectory(prefix="chrovelleaf-command-menu-atspi-") as directory:
        runtime = Path(directory)
        args.expected = runtime / "command-menu.json"
        args.expected.write_text(json.dumps([{"name": "Before", "count": 1}]), encoding="utf-8")
        atspi.verify(args, runtime, lambda process, _nodes, _expected: exercise(process, args.output, args.protocol))
