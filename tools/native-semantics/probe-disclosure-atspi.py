#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Exercise Disclosure names, actions and relationships on the native AT-SPI bus."""

import argparse
import json
from pathlib import Path
import sys
import tempfile
import time

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def named(nodes, name):
    return [node for node in nodes if node.get_name() == name]


def title(nodes, identifier):
    name, description, count = {
        "network-title": ("Network", None, 1),
        "proxy-title": ("Proxy", None, 1),
        "alpha-title": ("Advanced", "alpha", 2),
        "beta-title": ("Advanced", "beta", 2),
        "locked-title": ("Unavailable", "locked", 1),
        "ambiguous-primary": ("Ambiguous primary", None, 1),
        "ambiguous-secondary": ("Ambiguous secondary", None, 1),
    }[identifier]
    matches = [node for node in named(nodes, name) if node.get_role().value_nick == "button"]
    require(len(matches) == count, f"Expected {count} buttons named {name}, found {len(matches)}")
    if description is not None:
        matches = [node for node in matches if node.get_description() == description]
    require(len(matches) == 1, f"Expected one button for {identifier}")
    return matches[0]


def targets(node, kind):
    return [relation.get_target(index) for relation in (node.get_relation_set() or [])
            if relation.get_relation_type().value_nick == kind
            for index in range(relation.get_n_targets())]


def relationships(trigger, panel, extended):
    controls = targets(trigger, "controller-for")
    require(controls == ([panel] if panel is not None and extended else []), "incorrect ControllerFor")
    if panel is not None:
        labels = targets(panel, "labelled-by")
        require(labels == ([trigger] if extended else []), "incorrect LabelledBy")


def inspect(process, initial, _expected, extended):
    desktop = atspi.Atspi.get_desktop(0)
    trees = [desktop.get_child_at_index(index) for index in range(desktop.get_child_count())]
    matches = [app for app in trees if app and app.get_process_id() == process.pid]
    require(len(matches) == 1, f"Expected exactly one native tree, found {len(matches)}")
    app, = matches

    def wait(label, predicate):
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            require(process.poll() is None, f"Fixture exited during {label}")
            try:
                nodes = list(atspi.descendants(app))
                if predicate(nodes):
                    return nodes
            except atspi.GLib.Error:
                pass
            time.sleep(0.08)
        raise RuntimeError(f"{label}: {[atspi.describe(node) for node in atspi.descendants(app)]}")

    def check_title(nodes, identifier, name, level):
        trigger = title(nodes, identifier)
        require(trigger.get_name() == name and trigger.get_role().value_nick == "button", "wrong trigger role or name")
        parent = trigger.get_parent()
        require((parent.get_role().value_nick == "heading") == extended, "wrong heading role")
        if extended:
            require(parent.get_name() == name and (parent.get_attributes() or {}).get("level") == str(level),
                    "wrong heading name or level")
        return trigger

    def expanded(trigger, value):
        states = atspi.describe(trigger)["states"]
        require(("expandable" in states) == extended and ("expanded" in states) == (extended and value),
                f"wrong expansion states: {states}")

    def action(trigger):
        require(trigger.get_n_actions() == 1 and trigger.do_action(0), "native action failed")

    def open_trigger(nodes, identifier, panel_name, content, paired=True):
        trigger = title(nodes, identifier)
        expanded(trigger, False)
        relationships(trigger, None, extended)
        require(not named(nodes, content), "closed panel exposes contents")
        action(trigger)
        nodes = wait(f"open {identifier}", lambda current: len(named(current, content)) == 1)
        trigger = title(nodes, identifier)
        expanded(trigger, True)
        body, = named(nodes, content)
        panel = body.get_parent()
        require(panel.get_name() == panel_name, "wrong panel name")
        relationships(trigger, panel, extended and paired)
        return nodes, trigger, panel

    check_title(initial, "network-title", "Network", 4)
    check_title(initial, "alpha-title", "Advanced", 2)
    check_title(initial, "beta-title", "Advanced", 5)
    locked = check_title(initial, "locked-title", "Unavailable", 3)
    require("enabled" not in atspi.describe(locked)["states"], "disabled trigger is enabled")
    if locked.get_n_actions():
        try:
            locked.do_action(0)
        except atspi.GLib.Error:
            pass

    opened, network, region = open_trigger(initial, "network-title", "Network panel", "Network contents")
    require(region.get_role().value_nick == ("landmark" if extended else "panel"), "incorrect native panel role")
    require(named(opened, "Disclosure commits 1"), "expected one open commit")
    check_title(opened, "proxy-title", "Proxy", 3)
    nested, _, panel = open_trigger(opened, "proxy-title", "Proxy panel", "Proxy contents")
    require(panel.get_role().value_nick == "panel", "default panel does not expose a group")
    relationships(title(nested, "network-title"), region, extended)
    action(network)
    closed = wait("close nested Disclosure", lambda nodes:
                  not named(nodes, "Proxy contents") and not named(nodes, "Network contents")
                  and bool(named(nodes, "Disclosure commits 2")))
    expanded(title(closed, "network-title"), False)
    relationships(title(closed, "network-title"), None, extended)
    print("Native Disclosure open and close, heading levels, group and region, and nested relationships verified.")

    alpha, _, _ = open_trigger(closed, "alpha-title", "Alpha panel", "alpha contents")
    beta, beta_title, _ = open_trigger(alpha, "beta-title", "Beta panel", "beta contents")
    require(not named(beta, "alpha contents") and not named(beta, "Locked panel"), "wrong keyed panel exposed")
    require(len(named(beta, "Accordion commits 2")) == 1, "disabled attempt or expansion double-committed")
    expanded(title(beta, "alpha-title"), False)
    relationships(title(beta, "alpha-title"), None, extended)
    reverse, = named(beta, "Reverse accordion rows")
    action(reverse)
    reordered = wait("reorder duplicate titles", lambda nodes:
                     [node.get_description() for node in named(nodes, "Advanced")
                      if node.get_role().value_nick == "button"] == ["beta", "alpha"])
    beta_title = check_title(reordered, "beta-title", "Advanced", 5)
    expanded(beta_title, True)
    beta_body, = named(reordered, "beta contents")
    relationships(beta_title, beta_body.get_parent(), extended)
    relationships(title(reordered, "alpha-title"), None, extended)
    remove, = named(reordered, "Remove Beta panel")
    action(remove)
    removed = wait("remove active panel", lambda nodes:
                   not named(nodes, "beta contents") and bool(named(nodes, "Accordion commits 2")))
    beta_title = title(removed, "beta-title")
    expanded(beta_title, True)
    relationships(beta_title, None, extended)
    action(beta_title)
    closed = wait("close keyed accordion", lambda nodes:
                  not named(nodes, "beta contents") and bool(named(nodes, "Accordion commits 3")))
    expanded(title(closed, "beta-title"), False)
    relationships(title(closed, "beta-title"), None, extended)
    ambiguous, _, _ = open_trigger(closed, "ambiguous-primary", "Ambiguous panel", "Ambiguous contents", paired=False)
    relationships(title(ambiguous, "ambiguous-secondary"), None, extended)
    print("Duplicate titles, keyed reorder, panel removal, ambiguous pair, disabled action and commits verified.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("stock", "extended"))
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client")
    args = parser.parse_args()
    args.client = [args.client, "--disclosure"]
    args.activate = None
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-disclosure-atspi-") as directory:
        runtime = Path(directory)
        args.expected = runtime / "expected.json"
        args.expected.write_text(json.dumps([{"name": "Ordinary button", "role": "button", "count": 1}]),
                                 encoding="utf-8")
        atspi.verify(args, runtime, lambda process, nodes, expected:
                     inspect(process, nodes, expected, args.mode == "extended"))
