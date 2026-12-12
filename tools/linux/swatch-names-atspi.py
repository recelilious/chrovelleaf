#!/usr/bin/env python3
"""Capture stock swatch naming through the project AT-SPI test session."""

import argparse
import contextlib
import io
import json
from pathlib import Path
import tempfile

import atspi


def one(nodes, role):
    matches = [node for node in nodes if node.get_role().value_nick == role]
    if len(matches) != 1:
        raise RuntimeError(f"Expected one {role}: {[atspi.describe(node) for node in nodes]}")
    return matches[0]


def identity(node):
    return {"name": node.get_name(), "role": node.get_role().value_nick}


def capture(args):
    plan = json.loads(args.plan.read_text(encoding="utf-8"))
    states = [{"id": locale, "locale": locale} for locale in plan["locales"]]
    states += [{"id": "live-locale", "locale": "ar-AE"},
               {"id": "live-label", "locale": "ar-AE", "renamed": True}]
    args.output.mkdir(parents=True, exist_ok=True)
    request = args.output.resolve() / "stage.json"
    expected = args.output / "ready.json"
    ready = [{"name": "Names stage " + states[0]["id"], "count": 1}]
    expected.write_text(json.dumps(ready), encoding="utf-8")
    request.write_text(json.dumps(states[0]), encoding="utf-8")
    client = [str(args.executable)]
    if args.protocol == "wayland":
        client.append("--frameless")
    client += ["--swatch-names", str(args.plan), str(request)]
    arguments = argparse.Namespace(protocol=args.protocol, expected=expected, activate=None, client=client)
    profiles = {}

    def inspect(process, nodes, _expected):
        for stage in states:
            if stage is not states[0]:
                pending = request.with_suffix(".tmp")
                pending.write_text(json.dumps(stage), encoding="utf-8")
                pending.replace(request)
                ready = [{"name": "Names stage " + stage["id"], "count": 1}]
                with contextlib.redirect_stdout(io.StringIO()):
                    nodes = atspi.assert_tree(process, ready)
            groups = {node.get_name(): node for node in nodes
                      if (node.get_name() or "").startswith("Swatch case ")}
            rows = {}
            for case in plan["cases"]:
                group = groups["Swatch case " + case["id"]]
                children = list(atspi.descendants(group))
                option = one(children, "list-item")
                rows[case["id"]] = {"swatch": identity(one(children, "image")),
                                    "list": identity(one(children, "list-box")),
                                    "option": identity(option),
                                    "selected": "selected" in atspi.describe(option)["states"]}
            profiles[stage["id"]] = rows

    with tempfile.TemporaryDirectory(prefix="chrovelleaf-swatch-atspi-") as directory:
        with contextlib.redirect_stdout(io.StringIO()):
            atspi.verify(arguments, Path(directory), inspect=inspect)
    trace = {"provider": "AT-SPI", "protocol": args.protocol, "names": profiles}
    (args.output / "native.json").write_text(json.dumps(trace, ensure_ascii=False, indent=2) + "\n",
                                            encoding="utf-8")
    print(f"AT-SPI {args.protocol} captured {len(profiles)} swatch accessibility states.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("plan", type=Path)
    parser.add_argument("output", type=Path)
    capture(parser.parse_args())
