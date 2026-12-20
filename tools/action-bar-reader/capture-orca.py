# SPDX-License-Identifier: Apache-2.0
"""Replay the archived collection ActionBar with actual Orca and a private muted speech service."""

import argparse
from contextlib import ExitStack
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time


def sibling(name, file):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).resolve().parents[1] / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


common = sibling("orca_capture", "button-orca-pending/capture.py")
modal = sibling("modal_collection", "modal-collection-action/check-native.py")
support = modal.linux_support()
atspi, Atspi, GLib = common.atspi, common.Atspi, common.GLib
SLOWDOWN = 36


def load(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def send(path, text):
    temporary = path.with_suffix(".next")
    temporary.write_text(text, encoding="utf-8")
    temporary.replace(path)


def node_of(root, label):
    if root:
        try:
            root.clear_cache()
            return next((node for node in atspi.descendants(root) if node.get_name() == label), None)
        except GLib.Error:
            return None
    return None


def describe(node):
    if not node:
        return None
    result = common.state(node)
    result["path"] = node.path
    result["action"] = node.get_n_actions() > 0
    if node.get_component_iface():
        rect = node.get_extents(Atspi.CoordType.WINDOW)
        result["bounds"] = {key: getattr(rect, key) for key in ("x", "y", "width", "height")}
    return result


def default_action(node):
    actions = [node.get_action_name(index) for index in range(node.get_n_actions())]
    return next((index for index, name in enumerate(actions) if name.lower() in ("click", "press")), None)


def invoke(node, index):
    try:
        return node.do_action(index)
    except GLib.Error as error:
        return error.message


class Replay:
    def __init__(self, args, output, runtime, scope, foreground):
        self.args = args
        self.output = output
        self.browser = args.profile == "browser"
        self.mailbox = args.profile != "extended"
        self.copy_name = "Copy" if self.mailbox else modal.COPY
        self.label_name = modal.COUNT
        self.host = scope
        self.foreground = foreground
        self.bus = scope.app.bus_name
        self.window_path = scope.path
        self.pid = scope.get_process_id()
        self.target = runtime / "focus-target.json"
        self.phases = []
        self.markers = {}
        self.command_index = 0
        self.current = None
        self.phase = None

    def command(self, operation):
        if self.mailbox:
            index = self.command_index
            self.command_index += 1
            send(self.output / f"actionbar-command-{index}", operation)
            if operation != "quit":
                self.current = common.wait_for(lambda: load(self.output / f"actionbar-reply-{index}"),
                                               f"Chromium {operation}")
            return self.current
        operations = {"open": "select", "reverse": "select", "clip": "clear", "focus-copy": "focus-copy"}
        if operation == "quit":
            (self.output / "quit").touch()
        elif operation in operations:
            send(self.output / "fixture-request", operations[operation])
            common.wait_for(lambda: not (self.output / "fixture-request").exists(), f"native {operation}")
        return self.app()

    def app(self):
        if self.mailbox:
            return self.current
        return common.wait_for(lambda: load(self.output / "state.json"), "native application receipt")

    def mark(self, name):
        self.phase = name
        self.markers[name] = common.millis()
        send(self.target, json.dumps({"phase": name, "bus": self.bus, "window": self.window_path, "pid": self.pid}))

    def copy(self):
        return node_of(self.host, self.copy_name)

    def locus(self, name=None, timeout=10):
        def found():
            trace = common.read_trace(self.output / "orca-focus.jsonl")
            matches = [row for row in trace if row["phase"] == self.phase]
            current = matches[-1] if matches else None
            return current if current and current["scope"] == "fixture" and (not name or current["name"] == name) else None
        return common.wait_for(found, f"Orca locus of focus in {self.phase}: {name or 'fixture'}", timeout)

    def checkpoint(self, state=None):
        self.host.clear_cache()
        active = self.foreground()
        return {"phase": self.phase, "ms": common.millis(), "app": state or self.app(),
                "copy": describe(self.copy()), "clear": describe(node_of(self.host, modal.CLEAR)),
                "count": describe(node_of(self.host, self.label_name)),
                "active": bool(active), "activeXid": active if isinstance(active, str) else None}

    def clip(self):
        result = self.command("clip")
        if not self.browser:
            def late():
                state = self.app()
                return state if not state["shown"] and state["presented"] and state["exitMs"] >= 150 * SLOWDOWN else None
            result = common.wait_for(late, "150 ms of active native exit")
        self.locus()
        return self.checkpoint(result)

    def finish(self):
        self.command("finish")
        if not self.browser:
            common.wait_for(lambda: not self.app()["presented"], "removed native ActionBar")
        common.wait_for(lambda: not self.copy(), "absence of Copy after removal")

    def open_copy(self):
        self.mark("origin")
        origin = node_of(self.host, modal.SELECT)
        assert origin, "The original Select one control is absent"
        if self.browser:
            self.command("focus-origin")
        else:
            origin.grab_focus()
        common.wait_for(lambda: common.focused(origin), "actual provider focus on Select one")
        self.mark("copy")
        self.command("open")
        held = common.wait_for(self.copy, "the open Copy control")
        default = default_action(held)
        assert default is not None, "Expected a Copy activation action"
        # Let Orca process the opening selection event before assigning Copy focus.
        time.sleep(0.6)
        common.wait_for(lambda: self.foreground(activate=True), "the foreground fixture frame before Copy focus")
        if self.browser or self.args.directed_focus:
            self.command("focus-copy")
        else:
            assert held.grab_focus(), "The native Copy GrabFocus request was refused"
        common.wait_for(lambda: common.focused(held), "actual provider focus on open Copy")
        initial = self.locus(self.copy_name)
        def accepted_name():
            return any(note["code"] == 225 and (note.get("trigger") or {}).get("sourcePath") == held.path
                       and (note.get("trigger") or {}).get("sourceBus") == self.bus
                       and "copy" in re.sub(r"<[^>]+>", "", note["text"]).lower()
                       for note in common.read_trace(self.output / "speech.jsonl"))
        common.wait_for(accepted_name, "Orca's accepted Copy speech baseline")
        return origin, held, default, initial

    def run(self):
        origin, held, default, initial = self.open_copy()
        self.phases.append(self.checkpoint())

        self.mark("clipped")
        self.phases.append(self.clip())
        self.mark("reversed")
        self.command("reverse")
        original_y = self.phases[0]["copy"]["bounds"]["y"]
        def at_rest():
            current = describe(self.copy())
            return current if current and "showing" in current["states"] and abs(current["bounds"]["y"] - original_y) <= 2 else None
        common.wait_for(at_rest, "the original showing position after reversal")
        self.locus()
        self.phases.append(self.checkpoint())

        self.mark("held-action")
        late = self.clip()
        before = late["app"]["copies"]
        late["heldAction"] = invoke(held, default)
        def action_arrived():
            state = self.command("snapshot") if self.browser else self.app()
            return state if state["copies"] > before else None
        common.wait_for(action_arrived, "one Copy callback through the held AT-SPI object")
        self.mark("held-after")
        time.sleep(0.28)
        self.locus()
        late["afterInvoke"] = self.checkpoint(self.command("snapshot"))
        self.phases.append(late)
        self.mark("removed")
        self.finish()
        restored = common.wait_for(lambda: common.focused(origin), "actual provider focus restored to Select one")
        assert restored
        self.locus(modal.SELECT)
        finished = self.checkpoint()
        finished["origin"] = describe(origin)
        finished["staleAction"] = invoke(held, default)
        time.sleep(0.28)
        finished["afterStale"] = self.command("snapshot")
        self.phases.append(finished)
        (self.output / "actionbar.json").write_text(json.dumps({
            "profile": self.args.profile, "protocol": self.args.protocol, "slowdown": None if self.browser else SLOWDOWN,
            "focusSetup": "browser DOM" if self.browser else "directed pointer" if self.args.directed_focus else "AT-SPI GrabFocus",
            "scope": {"window": self.window_path, "bus": self.bus, "pid": self.pid},
            "firstOrcaCopy": initial,
            "phases": self.markers, "samples": self.phases,
        }, indent=2), encoding="utf-8")
        self.command("quit")


def run(args, runtime, replay=Replay, extra_events=()):
    output = args.output.resolve()
    output.mkdir(parents=True)
    env, point, projected = common.session(args.protocol)
    if args.protocol == "wayland":
        env["WAYLAND_DISPLAY"] = str(projected)
    foreground = support.projected_focus()
    env.update(XDG_CONFIG_HOME=str(runtime / "config"), XDG_CACHE_HOME=str(runtime / "cache"),
               XDG_DATA_HOME=str(runtime / "data"), XDG_STATE_HOME=str(runtime / "state"), TMPDIR=str(runtime),
               NO_AT_BRIDGE="0", CHROVELLEAF_READER_FOCUS_TARGET=str(runtime / "focus-target.json"))
    for key in ("GTK_MODULES", "GNOME_ACCESSIBILITY", "SPEECHD_CMD", "DBUS_STARTER_BUS_TYPE"):
        env.pop(key, None)
    browser = args.profile == "browser"
    stdout, stderr, trace = (output / name for name in ("fixture.jsonl", "fixture.log", "client.connect"))
    if browser:
        env.update(CHROVELLEAF_READER_OZONE=args.protocol, DEBUG="pw:browser")
        fixture = ["node", "reference/action-bar-lifecycle.mjs", str(output), "--reader"]
    else:
        env["SLINT_SLOW_ANIMATIONS"] = str(getattr(args, "fixture_animation_slowdown", SLOWDOWN))
        executable = str(args.executable.resolve())
        fixture = ([executable, str(output), "--frameless"] if args.profile == "extended"
                   else [executable, getattr(args, "fixture_flag", "--collection-reader"), str(output)])
    traced = ["strace", "-D", "-f", "-qq", "-s", "256", "-e", "trace=connect", "-o", str(trace), "--", *fixture]
    with (atspi.accessibility_session(runtime, env), common.speech_session(runtime, output, env),
          ExitStack() as clients):
        orca_env = dict(env)
        orca_env.pop("WAYLAND_DEBUG", None)
        orca = Path(common.__file__).with_name("orca-speech.py")
        client = clients.enter_context(common.command(traced, env, stdout, stderr))
        with (output / "provider.jsonl").open("x", encoding="utf-8") as provider:
            if browser:
                ready = common.wait_for(lambda: next((row for row in common.read_trace(stdout)
                                        if row["event"] == "browser-ready"), None), "pinned Chromium process", 60)
                pid, title = ready["processId"], ready["title"]
            elif args.profile == "extended":
                pid, title = client.pid, modal.HOST
                common.wait_for(lambda: support.window(client, modal.SIBLING), "the fixture sibling window")
            else:
                pid, title = client.pid, "Chrovelleaf collection ActionBar"
            def window():
                try:
                    desktop = Atspi.get_desktop(0)
                    for index in range(desktop.get_child_count()):
                        app = desktop.get_child_at_index(index)
                        if app is None or app.get_process_id() != pid:
                            continue
                        for node in atspi.descendants(app):
                            if node.get_role() == Atspi.Role.FRAME and node.get_name().startswith(title):
                                return node
                except GLib.Error:
                    # The provider can be present on the bus before its frame answers queries.
                    return None
                return None
            host = common.wait_for(window, "the fixture-owned accessible frame", timeout=20)
            common.endpoint(output, args.protocol, trace, point, projected, pid, env, stderr)

            def x11(*arguments):
                check = subprocess.run(["xdotool", *arguments], env=env, text=True,
                                       capture_output=True, timeout=3)
                return check.stdout.strip() if check.returncode == 0 else ""

            def active_host(activate=False):
                try:
                    active = "active" in common.state(host)["states"]
                    if args.protocol == "x11":
                        windows = x11("search", "--onlyvisible", "--all", "--pid", str(pid),
                                      "--name", "^" + re.escape(title)).splitlines()
                        if len(windows) == 1:
                            if (active and x11("getwindowfocus") == windows[0]
                                    and x11("getactivewindow") == windows[0]):
                                return windows[0]
                            if activate and not foreground(title):
                                x11("windowactivate", windows[0])
                    elif active:
                        return True
                    elif activate:
                        foreground(title)
                except (GLib.Error, subprocess.TimeoutExpired):
                    return False
                return False
            common.wait_for(lambda: active_host(activate=True), "the foreground fixture frame")
            reader = clients.enter_context(common.command([sys.executable, str(orca)], orca_env,
                                                          output / "orca.log"))
            common.wait_for(lambda: any(note["code"] == 225 for note in common.read_trace(output / "speech.jsonl")),
                            "Orca's startup submission to the muted endpoint")
            listener = common.track_provider(host.get_application(), provider,
                                             ("object:selection-changed", "object:state-changed:showing", *extra_events))
            replay(args, output, runtime, host, active_host).run()
            if client.wait(12) or reader.poll() is not None:
                raise RuntimeError("The client or Orca stopped unexpectedly")
            if not browser and "Backend: software" not in common.slint_diagnostics(stderr.read_text(errors="replace")):
                raise RuntimeError("The native fixture did not report software rendering")
            del listener


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("profile", choices=("browser", "extended"))
    parser.add_argument("output", type=Path)
    parser.add_argument("--executable", type=Path)
    parser.add_argument("--directed-focus", action="store_true", help="diagnostic pointer focus, not AT-SPI GrabFocus")
    args = parser.parse_args()
    if (args.profile == "browser") == bool(args.executable) or (args.profile == "browser" and args.directed_focus):
        parser.error("Native profiles require an executable. Browser focus uses the DOM.")
    with tempfile.TemporaryDirectory(prefix="bar-orca-", dir="/tmp") as runtime:
        run(args, Path(runtime))


if __name__ == "__main__":
    main()
