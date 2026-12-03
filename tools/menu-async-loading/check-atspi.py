#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Observe editable menu loading through the native AT-SPI tree."""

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
        if not app or app.get_process_id() != process.pid:
            continue
        editors, progress, text = [], [], []
        for node in atspi.descendants(app):
            state = atspi.describe(node)
            if state["role"] == "entry" and state["name"] == "Async results":
                editors.append({"role": state["role"], "editorFocused": "focused" in state["states"],
                                "description": node.get_description() or ""})
            if state["role"] == "progress-bar":
                progress.append({"name": state["name"], "focusable": "focusable" in state["states"]})
            if state["role"] in {"label", "static"} and state["name"] in {"Loading…", "No results"}:
                text.append(state["name"])
        if len(editors) == 1:
            return {**editors[0], "progress": progress, "text": text}
    return None


def exercise(process, output, protocol):
    expectations = json.loads(Path(__file__).with_name("ax-states.json").read_text(encoding="utf-8"))
    stage_path = output / "ax-stage"
    results = {}
    for stage, expected in expectations.items():
        deadline = time.monotonic() + 7
        observed = None
        while time.monotonic() < deadline and process.poll() is None:
            try:
                current_stage = stage_path.read_text(encoding="utf-8")
            except FileNotFoundError:
                current_stage = None
            if current_stage == stage:
                try:
                    observed = snapshot(process)
                except atspi.GLib.Error:
                    observed = None
                progress = [{"name": expected["progress"], "focusable": False}] if "progress" in expected else []
                text = [expected["text"]] if "text" in expected else []
                if observed == {"editorFocused": True, "role": "entry", "description": expected.get("description", ""),
                                "progress": progress, "text": text}:
                    break
            time.sleep(0.055)
        else:
            raise RuntimeError(f"{stage}: {observed!r}, fixture exit {process.poll()}")
        results[stage] = observed
        (output / f"{stage}.ack").touch()
    if process.wait(timeout=9) != 0:
        raise RuntimeError(f"Fixture exited with {process.returncode}")
    (output / "atspi.json").write_text(json.dumps({"protocol": protocol, "states": results}, indent=2,
                                                ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"AT-SPI {protocol} passed {len(results)} loading and completed states.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    if (args.output / "ax-stage").exists() or any(args.output.glob("*.ack")):
        parser.error("use a fresh output directory for the native probe")
    args.client = [str(args.client), str(args.output), "--async-loading", "--async-ax"]
    if args.protocol == "wayland":
        args.client.append("--frameless")
    args.activate = None
    with TemporaryDirectory(prefix="chrovelleaf-menu-async-atspi-") as directory:
        runtime = Path(directory)
        args.expected = runtime / "editor.json"
        args.expected.write_text(json.dumps([{"name": "Async results", "role": "entry", "count": 1}]), encoding="utf-8")
        atspi.verify(args, runtime, lambda process, _nodes, _expected: exercise(process, args.output, args.protocol))
