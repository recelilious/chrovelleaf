# SPDX-License-Identifier: Apache-2.0
"""Replay an off-list selection event with the installed Orca and an independent GTK3 list."""

import argparse
import importlib.util
import json
from pathlib import Path
import re
import sys
import tempfile
import time


TITLE = "Independent Orca selection"


def fixture(output, managed):
    import gi
    gi.require_version("Gtk", "3.0")
    gi.require_version("Atk", "1.0")
    from gi.repository import Atk, GLib, Gtk

    class UnmanagedAccessible(type(Gtk.ListBox().get_accessible())):
        def do_ref_state_set(self):
            # Publish the real GTK state except for the managed-descendant bit under test.
            widget = self.get_widget()
            states = Atk.StateSet()
            if widget.is_sensitive():
                states.add_state(Atk.StateType.SENSITIVE)
                states.add_state(Atk.StateType.ENABLED)
            if widget.get_visible():
                states.add_state(Atk.StateType.VISIBLE)
            if widget.get_mapped():
                states.add_state(Atk.StateType.SHOWING)
            return states

    class UnmanagedList(Gtk.ListBox):
        pass

    UnmanagedList.set_accessible_type(UnmanagedAccessible)
    window = Gtk.Window(title=TITLE)
    window.set_default_size(360, 250)
    window.set_decorated(False)
    contents = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12)
    window.add(contents)
    copy = Gtk.Button(label="Copy")
    contents.pack_start(copy, False, False, 0)
    collection = Gtk.ListBox() if managed else UnmanagedList()
    collection.set_selection_mode(Gtk.SelectionMode.MULTIPLE)
    collection.get_accessible().set_role(Atk.Role.LIST_BOX)
    collection.get_accessible().set_name("Collection items")
    contents.pack_start(collection, True, True, 0)
    rows = []
    for index in range(3):
        name = f"Item {index + 1}"
        row = Gtk.ListBoxRow()
        row.get_accessible().set_role(Atk.Role.LIST_ITEM)
        row.get_accessible().set_name(name)
        row.add(Gtk.Label(label=name, xalign=0))
        collection.add(row)
        rows.append(row)
    window.connect("destroy", Gtk.main_quit)
    window.show_all()
    copy.grab_focus()

    def dispatch():
        request = output / "request"
        if not request.exists():
            return True
        command = request.read_text(encoding="ascii").strip()
        request.unlink()
        if command == "quit":
            Gtk.main_quit()
            return False
        operations = {"focus-copy": copy.grab_focus, "outside-select": lambda: collection.select_row(rows[0]),
                      "focus-row": rows[1].grab_focus, "inside-select": lambda: collection.select_row(rows[1])}
        operations[command]()
        (output / "ack").write_text(command, encoding="ascii")
        return True

    GLib.timeout_add(30, dispatch)
    Gtk.main()


def replay(capture, client, output, runtime, scope, managed):
    common = capture.common
    frame = {"pid": client.pid, "bus": scope.app.bus_name, "window": scope.path}
    target = runtime / "focus-target.json"
    collection = capture.node_of(scope, "Collection items")
    copy = capture.node_of(scope, "Copy")
    rows = [capture.node_of(collection, f"Item {index}") for index in (1, 2)]
    assert collection and copy and all(rows)
    state = common.state(collection)
    assert state["role"] == "list-box" and all(common.state(row)["role"] == "list-item" for row in rows)
    assert {"enabled", "sensitive", "showing", "visible"} <= set(state["states"]), state
    assert ("manages-descendants" in state["states"]) == managed, state

    def command(name):
        capture.send(output / "request", name)
        if name != "quit":
            common.wait_for(lambda: (output / "ack").exists() and (output / "ack").read_text() == name, name)

    def mark(phase):
        capture.send(target, json.dumps({"phase": phase, **frame}))

    def locus(phase, node=None):
        notes = common.read_trace(output / "orca-focus.jsonl")
        current = next((note for note in reversed(notes) if note["phase"] == phase), None)
        if not current or current["scope"] != "fixture" or current["frame"] != frame:
            return None
        return current if node is None or current["path"] == node.path else None

    def confirm_focus(phase, operation, node):
        mark(phase)
        command(operation)
        common.wait_for(lambda: common.focused(node), f"provider focus on {node.get_name()}")
        common.wait_for(lambda: locus(phase, node), f"Orca locus on {node.get_name()}")

    def selection(phase, focused, expected_locus, expected_selection):
        mark(phase)
        start = common.millis()
        command(phase)
        common.wait_for(lambda: any(event["type"] == "object:selection-changed" and
                                    event["path"] == collection.path and event["ms"] >= start
                                    for event in common.read_trace(output / "provider.jsonl")),
                        f"real provider selection event in {phase}")
        selected = [collection.get_selected_child(index).get_name()
                    for index in range(collection.get_n_selected_children())]
        assert selected == expected_selection, selected
        common.wait_for(lambda: locus(phase, expected_locus), f"Orca locus in {phase}")
        # Check a fresh sample after the event has had time to change the reader's locus.
        time.sleep(0.55)
        mark(phase + "-settled")
        focus = common.wait_for(lambda: locus(phase + "-settled"), f"settled Orca locus in {phase}")
        assert focus["path"] == expected_locus.path, focus
        assert common.focused(focused), f"Provider focus changed in {phase}"
        submissions = [note["text"] for note in common.read_trace(output / "speech.jsonl")
                       if note["code"] == 225 and (note.get("trigger") or {}).get("sourcePath") == collection.path
                       and (note.get("trigger") or {}).get("sourceBus") == frame["bus"]
                       and ((note.get("trigger") or {}).get("receivedMs") or 0) >= start]
        return {"selection": selected, "providerFocus": focused.get_name(), "orcaLocus": focus["name"],
                "selectionSpeech": [re.sub(r"<[^>]+>", "", text) for text in submissions]}

    confirm_focus("ready", "focus-copy", copy)
    outside = selection("outside-select", copy, copy if managed else rows[0], ["Item 1"])
    confirm_focus("enter-list", "focus-row", rows[1])
    inside = selection("inside-select", rows[1], rows[1], ["Item 1", "Item 2"])
    result = {"managedDescendants": managed, "list": state, "outside": outside, "inside": inside}
    (output / "observations.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    command("quit")


def run(protocol, output, managed):
    path = Path(__file__).with_name("capture-orca.py")
    spec = importlib.util.spec_from_file_location("capture", path)
    capture = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(capture)
    common, support, atspi = capture.common, capture.support, capture.atspi
    output = output.resolve()
    output.mkdir(parents=True)
    env, point, projected = common.session(protocol)
    env["GDK_BACKEND"] = protocol
    if protocol == "wayland":
        env["WAYLAND_DISPLAY"] = str(projected)
    foreground = support.projected_focus()
    with tempfile.TemporaryDirectory(prefix="orca-selection-", dir="/tmp") as directory:
        runtime = Path(directory)
        env.update(XDG_CONFIG_HOME=str(runtime / "config"), XDG_CACHE_HOME=str(runtime / "cache"),
                   XDG_DATA_HOME=str(runtime / "data"), XDG_STATE_HOME=str(runtime / "state"),
                   TMPDIR=str(runtime), NO_AT_BRIDGE="0",
                   CHROVELLEAF_READER_FOCUS_TARGET=str(runtime / "focus-target.json"))
        for key in ("GTK_MODULES", "GNOME_ACCESSIBILITY", "SPEECHD_CMD", "DBUS_STARTER_BUS_TYPE"):
            env.pop(key, None)
        trace = output / "client.connect"
        stderr = output / "fixture.log"
        mode = "managed" if managed else "unmanaged"
        argv = ["strace", "-D", "-f", "-qq", "-s", "256", "-e", "trace=connect", "-o", str(trace), "--",
                sys.executable, "-B", str(Path(__file__).resolve()), "fixture", str(output), mode]
        with atspi.accessibility_session(runtime, env), common.speech_session(runtime, output, env):
            orca_env = dict(env)
            orca_env.pop("WAYLAND_DEBUG", None)
            orca = Path(common.__file__).with_name("orca-speech.py")
            with (common.command([sys.executable, str(orca)], orca_env, output / "orca.log") as reader,
                  common.command(argv, env, output / "fixture.jsonl", stderr) as client,
                  (output / "provider.jsonl").open("x", encoding="utf-8") as provider):
                scope = common.wait_for(lambda: support.window(client, TITLE), "the independent GTK frame")
                common.endpoint(output, protocol, trace, point, projected, client.pid, env, stderr)
                def active():
                    if "active" in common.state(scope)["states"]:
                        return True
                    foreground(TITLE)
                    return False
                common.wait_for(active, "the active GTK frame")
                listener = common.track_provider(scope.get_application(), provider, ("object:selection-changed",))
                replay(capture, client, output, runtime, scope, managed)
                assert client.wait(10) == 0 and reader.poll() is None
                del listener


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11", "fixture"))
    parser.add_argument("output", type=Path)
    parser.add_argument("mode", choices=("managed", "unmanaged"))
    args = parser.parse_args()
    managed = args.mode == "managed"
    if args.protocol == "fixture":
        fixture(args.output, managed)
    else:
        run(args.protocol, args.output, managed)


if __name__ == "__main__":
    main()
