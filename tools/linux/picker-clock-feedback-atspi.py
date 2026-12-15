#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Read a picker fixture through the private AT-SPI bus."""

import argparse
import json
import os
from pathlib import Path
import tempfile
import time

import atspi


def clock_probe(directory, profile, process):
    def window_nodes():
        desktop = atspi.Atspi.get_desktop(0)
        for index in range(desktop.get_child_count()):
            app = desktop.get_child_at_index(index)
            if app is not None and app.get_process_id() == process.pid:
                app.clear_cache()
                return {node.get_name(): node for node in atspi.descendants(app)}
        return {}

    phases = {}
    focus = {}
    coarse = os.getenv("CHROVELLEAF_CLOCK_FEEDBACK_COARSE") is not None
    locale, kind, _ = profile.split(".")
    clocks = {
        "en-GB": {"single": ["Time"], "range": ["Start time", "End time"]},
        "fr-FR": {"single": ["Heure"], "range": ["Heure de début", "Heure de fin"]},
    }[locale][kind]
    names = [f"{clock}, {part}" for clock in clocks for part in ["Hour", "Minute", "Second"]]
    for step in range(1, 13):
        (directory / "request").write_text(str(step), encoding="utf-8")
        deadline = time.monotonic() + 8
        last_error = None
        while process.poll() is None and time.monotonic() < deadline:
            try:
                nodes = window_nodes()
                count = sum(name in nodes for name in names)
                if f"Probe phase {step}" in nodes and count == (0 if step == 11 else len(names)):
                    if coarse:
                        focus[step] = [
                            name for name, node in nodes.items()
                            if node.get_state_set().contains(atspi.Atspi.StateType.FOCUSED)
                        ]
                    rows = []
                    for name in ([] if step == 11 else names):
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
                    break
            except atspi.GLib.Error as error:
                # Popup dismissal can invalidate a proxy during a tree traversal.
                last_error = error
            time.sleep(0.035)
        else:
            raise RuntimeError(f"missing provider phase {step} (client status {process.poll()})") from last_error
        phases[step] = rows
    (directory / "atspi.json").write_text(json.dumps(phases, ensure_ascii=False, indent=2), encoding="utf-8")
    if coarse:
        (directory / "focus.json").write_text(json.dumps(focus, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=["wayland", "x11"])
    parser.add_argument("client", type=Path)
    parser.add_argument("directory", type=Path)
    parser.add_argument("profile")
    parser.add_argument("--trace-socket", action="store_true")
    opt = parser.parse_args()
    opt.directory.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix="picker-clock-atspi-") as temporary:
        temp = Path(temporary)
        opt.expected = temp / "ready.json"
        opt.expected.write_text('[{"name":"Probe ready","count":1}]', encoding="utf-8")
        opt.activate = None
        opt.client = [str(opt.client), "--picker-clock-feedback", str(opt.directory), opt.profile]
        if opt.trace_socket:
            opt.client[:0] = ["strace", "-D", "-ff", "-qq", "-s", "256", "-e", "trace=connect",
                              "-o", str(opt.directory / "connect")]
        atspi.verify(opt, temp, lambda process, _nodes, _rules: clock_probe(opt.directory, opt.profile, process))
