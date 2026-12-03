#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Check form focus and validation relationships on a real AT-SPI bus."""

import argparse
import json
from pathlib import Path
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi


def observe(nodes, extended):
    app = nodes[0]
    api = atspi.Atspi

    def wait(predicate, description):
        end = time.monotonic() + 5
        while time.monotonic() < end:
            if predicate():
                return
            time.sleep(0.05)
        raise AssertionError(description)

    def named(name):
        return next((node for node in atspi.descendants(app) if node.get_name() == name), None)

    def invoke(name):
        button = named(name)
        assert button is not None and button.do_action(0), name

    def states(field):
        return {state.value_nick for state in field.get_state_set().get_states()}

    def snapshot(field):
        messages = [relation.get_target(i).get_name()
                    for relation in field.get_relation_set()
                    if relation.get_relation_type() == api.RelationType.DESCRIBED_BY
                    for i in range(relation.get_n_targets())]
        observed = states(field)
        return ("required" in observed, "invalid-entry" in observed, field.get_description(), messages)

    def validate(field, required, invalid, message):
        if extended:
            expected = (required, invalid, message, [message])
        else:
            prefix = "Required. Invalid. " if required and invalid else "Required. " if required else ""
            expected = (False, False, prefix + message, [])
        wait(lambda: snapshot(field) == expected,
             f"Expected {expected} for {field.get_name()}, observed {snapshot(field)}")

    title, notes, search = (named(name) for name in ["Title", "Notes", "Search term"])
    validate(title, True, False, "Shown in your library.")
    validate(notes, True, False, "Shared with your team.")
    validate(search, False, False, "Search by place.")

    invoke("Submit")
    wait(lambda: "focused" in states(title) and named("Blocked: title"), "focus first eligible field")
    validate(title, True, True, "Enter a title.")
    validate(notes, True, True, "Enter notes.")
    assert api.EditableText.set_text_contents(title, "Atlas"), "edit the focused title"
    validate(title, True, True, "Enter a title.")
    assert api.Component.grab_focus(notes), "move focus to notes"
    validate(title, True, False, "Shown in your library.")
    invoke("Submit")
    wait(lambda: "focused" in states(notes) and named("Blocked: notes"), "focus second eligible field")
    assert api.EditableText.set_text_contents(notes, "Routes"), "edit the focused notes"
    assert api.Component.grab_focus(title), "commit notes correction"
    validate(notes, True, False, "Shared with your team.")
    invoke("Submit")
    wait(lambda: named("Submitted"), "submit valid form")

    invoke("Reject title")
    validate(title, True, True, "Already assigned.")
    assert api.Component.grab_focus(title), "focus rejected title"
    wait(lambda: "focused" in states(title), "wait for title focus")
    assert api.EditableText.set_text_contents(title, "Atlas revised"), "correct rejected title"
    assert api.Component.grab_focus(notes), "commit rejected title correction"
    validate(title, True, False, "Shown in your library.")
    invoke("Reject title")
    validate(title, True, True, "Already assigned.")
    invoke("Reset")
    wait(lambda: named("Reset complete"), "reset form")
    validate(title, True, False, "Shown in your library.")
    validate(notes, True, False, "Shared with your team.")
    invoke("ARIA mode")
    invoke("Submit")
    wait(lambda: named("Submitted"), "submit empty ARIA form")
    validate(title, True, False, "Shown in your library.")
    invoke("Reject title")
    validate(title, True, True, "Already assigned.")
    print("AT-SPI native, ARIA, relationship, correction and reset assertions passed", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("stock", "extended"))
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-form-atspi-") as directory:
        runtime = Path(directory)
        args.expected = runtime / "expected.json"
        args.expected.write_text(json.dumps([{"name": "Submit", "role": "button", "count": 1}]), encoding="utf-8")
        args.client = [args.client, "--form-validation"]
        args.activate = None
        atspi.verify(args, runtime, lambda _process, nodes, _expected: observe(nodes, args.mode == "extended"))
