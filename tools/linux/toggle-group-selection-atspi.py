#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Read and invoke named toggle groups through the real AT-SPI provider."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile
import time

import atspi
import smoke


NAMES = ("Switchable toggles", "Multiple comparison", "Segment comparison")


def named(tree, name):
    nodes = matching(tree, name)
    if len(nodes) != 1:
        raise RuntimeError(f"Expected one fixture node named {name}. Found {len(nodes)}.")
    return nodes[0]


def matching(tree, name):
    return [node for node in atspi.descendants(tree) if node.get_name() == name]


def x11_window(process, env):
    deadline = time.monotonic() + 4
    while time.monotonic() < deadline:
        if window := smoke.mapped_x11_window(env, process.pid):
            return {"id": window.split()[0], "pid": process.pid, "mapState": "IsViewable"}
        time.sleep(0.1)
    raise RuntimeError(f"No mapped X11 window owned by fixture PID {process.pid}.")


def read_group(app, name, allow_rename):
    group = named(app, name)
    group.clear_cache()
    state = atspi.describe(group)
    selection = group.get_selection_iface()
    members = []
    own_members = True
    if selection:
        for index in range(selection.get_n_selected_children()):
            member = selection.get_selected_child(index)
            members.append(member.get_name())
            own_members = own_members and member.get_parent() == group
    children = []
    labels = ("A", "B", "B revised", "C") if allow_rename else ("A", "B", "C")
    for key in labels:
        matches = matching(group, key)
        if len(matches) > 1:
            raise RuntimeError(f"Duplicate member {key}.")
        if not matches:
            continue
        child = matches[0]
        child.clear_cache()
        item = atspi.describe(child)
        children.append({
            "name": key,
            "role": item["role"],
            "ownParent": child.get_parent() == group,
            "selected": "checked" in item["states"] or "pressed" in item["states"],
            "enabled": "enabled" in item["states"],
            "focused": "focused" in item["states"],
            "states": item["states"],
        })
    orientation = next((s for s in state["states"] if s in ("horizontal", "vertical")), "none")
    return {
        "name": name,
        "role": state["role"],
        "selection": bool(selection),
        "selectedMembers": members,
        "ownMembers": own_members,
        "orientation": orientation,
        "enabled": "enabled" in state["states"],
        "states": state["states"],
        "children": children,
    }


def held_radio(group, node):
    try:
        node.clear_cache()
        state = atspi.describe(node)
        return {"name": state["name"], "states": state["states"],
                "matchesFresh": any(current == node for current in matching(group, state["name"]))}
    except atspi.GLib.Error as error:
        return {"unavailable": str(error)}


def send_command(process, runtime, sequence, command):
    temporary = runtime / "command.tmp"
    temporary.write_text(command, encoding="utf-8")
    temporary.rename(runtime / f"command-{sequence}")
    response = runtime / f"result-{sequence}"
    deadline = time.monotonic() + 5
    while not response.exists():
        if process.poll() is not None or time.monotonic() >= deadline:
            raise RuntimeError(f"No fixture response for {command}.")
        time.sleep(0.02)
    single, multiple, focus, events = response.read_text(encoding="utf-8").split("\t")
    return {"single": single, "multiple": [key for key in multiple.split(",") if key], "focus": focus,
            "events": [event for event in events.split(",") if event]}


def inspect(process, nodes, runtime, cases, args, display_env, names, subject, profile):
    app = nodes[0]
    window = x11_window(process, display_env) if args.protocol == "x11" else None
    selection_probe = profile != "toggle"
    if selection_probe:
        held_parent = named(app, subject)
        held_selection = held_parent.get_selection_iface()
        held_b = named(held_parent, "B")
        held_c = named(held_parent, "C")
    rows = []
    for index, (phase, command) in enumerate(cases):
        action = None
        if command.startswith("provider-"):
            child = held_b if selection_probe and command == "provider-b" else named(named(app, subject), command[-1].upper())
            action = {"name": child.get_action_name(0), "returned": child.do_action(0)} if child.get_n_actions() else None
            time.sleep(0.14)
            command = "observe"
        host = send_command(process, runtime, index, command)
        time.sleep(0.14)
        after = named(app, "After")
        after.clear_cache()
        held = None
        if selection_probe:
            held_parent.clear_cache()
            members = [held_selection.get_selected_child(index).get_name()
                       for index in range(held_selection.get_n_selected_children())]
            held = {"matchesFreshParent": held_parent == named(app, subject), "members": members,
                    "b": held_radio(held_parent, held_b), "c": held_radio(held_parent, held_c)}
        rows.append({"phase": phase, "providerAction": action, "host": host,
                     "groups": [read_group(app, name, selection_probe and name == subject) for name in names],
                     "afterFocused": "focused" in atspi.describe(after)["states"], "held": held})
    send_command(process, runtime, len(cases), "exit")
    if process.wait(timeout=5) != 0:
        raise RuntimeError("The fixture did not exit cleanly.")
    with args.executable.open("rb") as executable:
        digest = hashlib.file_digest(executable, "sha256").hexdigest()
    payload = {"provider": "AT-SPI", "profile": profile,
               "protocol": args.protocol, "pid": process.pid, "x11Window": window,
               "executableSha256": digest,
               "rows": rows}
    (args.output / "atspi.json").write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    profile_flags = parser.add_mutually_exclusive_group()
    profile_flags.add_argument("--segment", action="store_true")
    profile_flags.add_argument("--standalone", action="store_true")
    args = parser.parse_args()
    args.output.mkdir()
    profile = "standalone" if args.standalone else "segment" if args.segment else "toggle"
    plan, names, subject = {
        "standalone": ("standalone-segment-selection-cases.json", (*NAMES, "Host segments"), "Host segments"),
        "segment": ("segment-parent-selection-cases.json", NAMES, NAMES[2]),
        "toggle": ("toggle-group-selection-cases.json", NAMES, NAMES[0]),
    }[profile]
    cases = json.loads((Path(__file__).resolve().parent.parent / plan).read_text(encoding="utf-8"))
    display_env = os.environ.copy()
    with tempfile.TemporaryDirectory(prefix="toggle-selection-atspi-") as directory:
        runtime = Path(directory)
        args.expected = runtime / "expected.json"
        args.expected.write_text(json.dumps([{"name": name, "count": 1} for name in names]), encoding="utf-8")
        args.client = [str(args.executable), str(runtime)]
        if profile != "toggle":
            args.client.append(f"--{profile}")
        args.activate = None
        atspi.verify(args, runtime, inspect=lambda process, nodes, _: inspect(process, nodes, runtime, cases, args, display_env, names, subject, profile))


if __name__ == "__main__":
    main()
