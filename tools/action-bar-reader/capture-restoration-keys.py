# SPDX-License-Identifier: Apache-2.0
"""Compare ActionBar dismissal and the next two projected keyboard inputs."""

import argparse
from contextlib import ExitStack
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
import time


path = Path(__file__).with_name("capture-orca-edge.py")
spec = importlib.util.spec_from_file_location("restoration_edge", path)
edge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(edge)
capture, common = edge.capture, edge.common
Rail = capture.sibling("restoration_rail", "linux/check-numberfield-wslg-input.py").Rail


class RestorationReplay(edge.EdgeReplay):
    def acquire_projected_window(self):
        title = self.host.get_name()
        titles = {title}
        if self.args.rail_distro:
            titles.add(f"{title} ({self.args.rail_distro})")
        previous = None
        stable_since = None

        def settled():
            nonlocal previous, stable_since
            matches = [handle for handle, label in self.args.rail.windows().items()
                       if handle not in self.args.preexisting and label.removeprefix("[WARN:COPY MODE] ") in titles]
            candidate = matches[0] if len(matches) == 1 else None
            now = time.monotonic()
            observation = (candidate, bool(self.foreground()))
            if observation != previous:
                previous = observation
                stable_since = now
            if candidate and now - stable_since >= 1:
                return candidate
            return None

        window = common.wait_for(settled, "one stable new projected fixture window")
        assert int(self.args.rail.send("focus", hwnd=window)) == window
        common.wait_for(self.foreground, "the newly foregrounded fixture frame")
        return window

    def confirm_open_focus(self, held):
        start = time.monotonic()
        while True:
            assert self.foreground() and common.focused(held), "The fixture lost initial Copy focus before dismissal"
            elapsed_ms = int((time.monotonic() - start) * 1000)
            if elapsed_ms >= 1000:
                return elapsed_ms
            time.sleep(0.08)

    def sample(self, phase):
        self.mark(phase)
        snapshot = self.inspect(self.command("snapshot"))
        assert snapshot["active"], f"The fixture lost foreground in {phase}"
        snapshot["focused"] = [capture.describe(node) for node in capture.atspi.descendants(self.host)
                               if common.focused(node)]
        assert snapshot["orca"] is not None, f"Missing reader sample in {phase}"
        return snapshot

    def late_clip(self, start, phase, held):
        self.mark(start)
        self.command("clip")

        def late():
            state = self.command("snapshot")
            target = 150 * self.args.fixture_animation_slowdown
            return state if state["presented"] and not state["shown"] and state["exitMs"] >= target else None

        state = common.wait_for(late, "150 ms of the active exit")
        self.mark(phase)
        states = sorted(value.value_nick for value in held.get_state_set().get_states())
        assert "focused" in states and "visible" in states and "showing" not in states, states
        reader = self.observed_locus()
        assert reader and reader["path"] == held.path, "Orca did not retain the clipped Copy locus"
        return {"phase": phase, "app": state, "copy": {"path": held.path, "states": states}, "orca": reader}

    def press(self, window, key):
        assert self.foreground(), "No verified fixture frame before keyboard input"
        shift = key == "Shift+Tab"
        operation = "arrow-down" if key == "ArrowDown" else "tab"
        if shift:
            self.args.rail.send("shift", source=window, down=True)
        try:
            self.args.rail.send(operation, source=window, down=True)
            self.args.rail.send(operation, source=window, down=False)
        finally:
            if shift:
                self.args.rail.send("shift", source=window, down=False)
        time.sleep(0.25)

    def run(self):
        window = self.acquire_projected_window()
        _, held, _, _ = self.open_copy()
        initial_focus_ms = self.confirm_open_focus(held)
        before = self.sample("before")
        if self.args.lifetime == "early":
            self.command("remove-origin")
        first_clip = self.late_clip("first-exit", "first-clipped", held)
        reversed_app = self.command("reverse")
        restored = any(reversed_app.get(key) for key in ("restoreOrigin", "restoreCollection", "restoreAnchor"))
        assert not restored, "First exit finished before the reversal"
        def returned():
            copy = capture.describe(held)
            return "showing" in copy["states"] and abs(copy["bounds"]["y"] - before["copy"]["bounds"]["y"]) <= 1

        common.wait_for(returned, "Copy returned to its open position")
        reversal = self.sample("reversed")
        final_clip = self.late_clip("last-exit", "last-clipped", held)
        if self.args.lifetime == "late":
            assert self.command("remove-origin")["presented"], "Origin removal missed the active exit"
        assert all(sample["copy"]["path"] == held.path and "focused" in sample["copy"]["states"]
                   for sample in (before, first_clip, reversal, final_clip)), "Copy identity or focus changed before removal"
        common.wait_for(lambda: not self.command("snapshot")["presented"] and not self.copy(),
                        "ActionBar removal in a fresh native reply")
        closed = self.sample("closed")
        self.press(window, self.args.key)
        first = self.sample("first-key")
        self.press(window, self.args.key)
        second = self.sample("second-key")
        delivery = None
        if self.args.key == "ArrowDown":
            entry_key = None
            entry = second
            if not second["app"]["collection"]:
                entry_key = "Shift+Tab" if second["app"].get("anchor") else "Tab"
                self.press(window, entry_key)
                entry = self.sample("delivery-entry")
            self.press(window, "ArrowDown")
            delivery = {"entryKey": entry_key, "entry": entry, "after": self.sample("delivery-arrow")}
        socket, projected_socket = self.args.socket, self.args.projected_socket
        trace = (self.output / "client.connect").read_text()
        connection = next((line for line in trace.splitlines() if line.startswith(f"{self.pid} ")
                           and "connect(" in line and line.endswith(" = 0") and
                           re.search(r'sun_path="(?:' + "|".join(re.escape(str(value)) for value in (socket, projected_socket)) + r')"', line)), None)
        assert connection, "The fixture PID did not connect to the expected WSLg socket"
        result = {"protocol": self.args.protocol, "lifetime": self.args.lifetime, "key": self.args.key,
                  "pid": self.pid, "providerFrame": self.window_path, "projectedWindow": window,
                  "initialFocusMs": initial_focus_ms,
                  "slowdown": self.args.fixture_animation_slowdown,
                  "executableSha256": common.executable_identity(self.pid)["sha256"],
                  "socket": str(projected_socket), "connection": connection,
                  "before": before, "firstClip": first_clip, "reversal": reversal, "finalClip": final_clip,
                  "closed": closed, "first": first, "second": second, "delivery": delivery}
        (self.output / "restoration.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        self.command("quit")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("lifetime", choices=("live", "early", "late"))
    parser.add_argument("key", choices=("Tab", "Shift+Tab", "ArrowDown"))
    parser.add_argument("--rail-distro", default=os.environ.get("WSL_DISTRO_NAME"),
                        help="Exact WSL distribution name in the RAIL window title")
    parser.add_argument("--slowdown", dest="fixture_animation_slowdown", type=int, choices=(5, capture.SLOWDOWN),
                        default=capture.SLOWDOWN, help="Native animation multiplier for this replay")
    parser.set_defaults(profile="extended-reader", directed_focus=False, fixture_flag="--collection-restoration-keys")
    args = parser.parse_args()
    _, args.socket, args.projected_socket = common.session(args.protocol)
    with tempfile.TemporaryDirectory(prefix="bar-restoration-", dir="/tmp") as temp:
        runtime = Path(temp)
        try:
            with ExitStack() as stack:
                args.rail = Rail(stack, runtime)
                args.preexisting = set(args.rail.windows())
                capture.run(args, runtime, RestorationReplay)
        finally:
            if args.output.is_dir():
                for file in ("rail-input.log", "rail-actions.jsonl"):
                    shutil.copyfile(runtime / file, args.output / file)


if __name__ == "__main__":
    main()
