#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Read a picker fixture through the private AT-SPI bus."""

import argparse
import json
from pathlib import Path
import tempfile
import time

import atspi


def clock_probe(directory, kind, process):
    def window_nodes():
        for app in atspi.descendants(atspi.Atspi.get_desktop(0)):
            if app.get_role() == atspi.Atspi.Role.APPLICATION and app.get_process_id() == process.pid:
                app.clear_cache()
                return {node.get_name(): node for node in atspi.descendants(app)}
        return {}

    phases = {}
    for step in range(1, 13):
        (directory / "request").write_text(str(step), encoding="utf-8")
        deadline = time.monotonic() + 8
        while process.poll() is None and time.monotonic() < deadline:
            nodes = window_nodes()
            if f"Probe phase {step}" in nodes:
                break
            time.sleep(0.035)
        else:
            raise RuntimeError(f"missing provider phase {step}")
        rows = []
        for clock in ["Time"] if kind == "single" else ["Start time", "End time"]:
            for part in ["Hour", "Minute", "Second"]:
                name = f"{clock}, {part}"
                if step == 11:
                    assert name not in nodes, name
                    continue
                node = nodes[name]
                state = atspi.describe(node)
                description = node.get_description()
                relation = [target.get_name() for link in node.get_relation_set()
                            if link.get_relation_type() == atspi.Atspi.RelationType.DESCRIBED_BY
                            for index in range(link.get_n_targets()) if (target := link.get_target(index))]
                message = nodes.get(description) if description else None
                rows.append({**state, "description": description, "relationship": relation,
                             "visibleText": message is not None,
                             "showingText": message is not None and "showing" in atspi.describe(message)["states"]})
        phases[step] = rows
    (directory / "atspi.json").write_text(json.dumps(phases, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=["wayland", "x11"])
    parser.add_argument("client", type=Path)
    parser.add_argument("directory", type=Path)
    parser.add_argument("profile")
    opt = parser.parse_args()
    opt.directory.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix="picker-clock-atspi-") as temporary:
        temp = Path(temporary)
        opt.expected = temp / "ready.json"
        opt.expected.write_text('[{"name":"Probe ready","count":1}]', encoding="utf-8")
        opt.activate = None
        opt.client = [str(opt.client), "--picker-clock-feedback", str(opt.directory), opt.profile]
        atspi.verify(opt, temp, lambda process, _nodes, _rules: clock_probe(opt.directory, opt.profile.split(".")[1], process))
