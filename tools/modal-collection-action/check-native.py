# SPDX-License-Identifier: Apache-2.0
"""Compare retained modal and ActionBar actions in the same native fixture."""

import argparse
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

SLOWDOWN = 128
STOCK_EARLY_CLOSE_MS = 60
HOST = "Chrovelleaf modal collection host"
SIBLING = "Chrovelleaf modal collection sibling"
COPY = "Collection Copy"
CLEAR = "Clear selection"
COUNT = "1 selected"
OPEN = "Open collection modal"
DIALOG = "Collection modal"
ACTION = "Modal action"
CLOSE = "Close collection modal"
SIDE_ACTION = "Sibling action"
SELECT = "Select one"


class WindowsProvider:
    name = "UI Automation"

    def __init__(self, client, directory):
        self.trace = (directory / "uia-requests.jsonl").open("w", encoding="utf-8", buffering=1)
        script = Path(__file__).with_name("uia.ps1")
        self.bridge = subprocess.Popen(
            ["pwsh", "-NoProfile", "-NonInteractive", "-File", script, "-ClientPid", str(client.pid)],
            text=True, encoding="utf-8", stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )

    def command(self, op, **fields):
        request = {"op": op, **fields}
        started = time.monotonic()
        self.bridge.stdin.write(json.dumps(request) + "\n")
        self.bridge.stdin.flush()
        line = self.bridge.stdout.readline()
        if not line:
            raise RuntimeError(f"UI Automation bridge exited ({self.bridge.poll()})")
        reply = json.loads(line)
        result = reply.get("error") or reply["value"]
        self.trace.write(json.dumps({"request": request, "result": result,
                                     "elapsedMs": round((time.monotonic() - started) * 1000)}) + "\n")
        return result

    def window(self, title):
        return self.command("window", window=title) is True

    def activate(self):
        result = self.command("activate", window=HOST)
        if isinstance(result, (str, dict)):
            raise RuntimeError(f"UI Automation could not activate the fixture: {result}")
        return result is True

    def lookup(self, name, title=HOST, slot=None, details=False):
        result = self.command("lookup", window=title, name=name, slot=slot, details=details)
        return result if isinstance(result, dict) else None

    def invoke(self, name, title=HOST):
        return self.command("invoke", window=title, name=name) is True

    def request(self, slot, method):
        return self.command("request", slot=slot, method=method)

    def close(self):
        self.trace.close()
        self.bridge.stdin.close()
        try:
            self.bridge.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.bridge.kill()
            self.bridge.wait()


def linux_support():
    source = Path(__file__).resolve().parents[1] / "modal-provider-isolation" / "check-atspi.py"
    spec = importlib.util.spec_from_file_location("modal_provider", source)
    support = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(support)
    return support


class LinuxProvider:
    name = "AT-SPI"

    def __init__(self, client, support, foreground, x11_environment=None):
        self.client = client
        self.support = support
        self.foreground = foreground
        self.atspi = support.atspi
        self.retained = {}
        self.x11_environment = x11_environment

    def window(self, title):
        return self.support.window(self.client, title)

    def activate(self):
        window = self.window(HOST)
        if window:
            window.clear_cache()
            if window.get_state_set().contains(self.atspi.Atspi.StateType.ACTIVE):
                return True
        return self.foreground(HOST)

    def x11(self, *args):
        if self.x11_environment is None:
            return None
        try:
            return subprocess.check_output(["xdotool", *args], env=self.x11_environment,
                                           text=True, stderr=subprocess.DEVNULL, timeout=3).strip()
        except (OSError, subprocess.SubprocessError):
            return None

    def focus_observation(self):
        def states(title):
            window = self.window(title)
            if window is None:
                return None
            window.clear_cache()
            return self.atspi.describe(window)["states"]

        copy = self.lookup(COPY)
        observation = {"host": states(HOST), "sibling": states(SIBLING), "copy": copy}
        if self.x11_environment is not None:
            ids = (self.x11("search", "--onlyvisible", "--all", "--pid", str(self.client.pid),
                            "--name", f"^{HOST}$") or "").splitlines()
            observation["x11"] = {"hostWindow": ids[0] if len(ids) == 1 else None,
                                  "activeWindow": self.x11("getactivewindow"),
                                  "focusedWindow": self.x11("getwindowfocus")}
        return observation

    def node(self, name, title):
        window = self.window(title)
        if window:
            window.clear_cache()
        return self.support.find(window, name)

    def lookup(self, name, title=HOST, slot=None, details=False):
        node = self.node(name, title)
        if node is None:
            return None
        if slot:
            self.retained[slot] = node
        node.clear_cache()
        result = self.atspi.describe(node)
        result.update(focused="focused" in result["states"], modal="modal" in result["states"],
                      invoke=node.get_n_actions() == 1)
        if details:
            extents = node.get_extents(self.atspi.Atspi.CoordType.WINDOW)
            result.update(runtimeId=node.path, focusable="focusable" in result["states"],
                          enabled="enabled" in result["states"], offscreen="showing" not in result["states"],
                          bounds={key: getattr(extents, key) for key in ("x", "y", "width", "height")})
        return result

    def invoke(self, name, title=HOST):
        node = self.node(name, title)
        return node is not None and node.get_n_actions() == 1 and node.do_action(0)

    def request(self, slot, method):
        node = self.retained[slot]
        try:
            return node.do_action(0) if method == "invoke" else node.grab_focus()
        except self.atspi.GLib.Error as error:
            return error.message


def exercise(process, directory, provider, profile, require_offscreen, diagnose_keyboard_focus, guard_actions=False):
    state_path = directory / "state.json"
    extended = profile == "extended"

    def state():
        try:
            return json.loads(state_path.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError, PermissionError):
            return {}

    def wait(label, condition, timeout=10):
        deadline = time.monotonic() + timeout
        while process.poll() is None and time.monotonic() < deadline:
            if result := condition():
                return result
            time.sleep(0.025)
        raise RuntimeError(f"Timed out observing {label}; last app state: {state()}")

    def app(label, predicate, timeout=30):
        return wait(label, lambda: (data := state()) and predicate(data) and data, timeout)

    def snapshot():
        return app("complete app receipt", lambda _data: True)

    def node(name, slot=None):
        return wait(name, lambda: provider.lookup(name, slot=slot))

    def absent(name):
        wait(f"absence of {name}", lambda: provider.lookup(name) is None)

    def invoke(name, title=HOST):
        wait(f"{title} / {name}", lambda: provider.lookup(name, title))
        if not provider.invoke(name, title):
            raise RuntimeError(f"Provider did not accept a fresh invocation for {name}")

    def focus(name):
        return wait(f"provider focus on {name}", lambda: (result := provider.lookup(name)) and result["focused"])

    def held(slot):
        return {method: provider.request(slot, method) for method in ("invoke", "focus")}

    def toolbar(details=False):
        return {name: result for name in (COPY, CLEAR, COUNT)
                if (result := provider.lookup(name, details=details)) is not None}

    def assert_counter(label, baseline):
        time.sleep(0.18)
        actual = snapshot()
        assert actual and actual["copies"] == baseline, (label, baseline, actual)
        return actual

    def guarded_requests(slots, before):
        def disabled_toolbar():
            current = toolbar(details=True)
            if any(current[name]["enabled"] for name in (COPY, CLEAR) if name in current):
                return None
            return {"covered": current}

        result = wait("covered toolbar commands disabled", disabled_toolbar)
        result["held"] = {slot: held(slot) for slot in slots}
        result["fresh"] = {name: provider.invoke(name) for name in (COPY, CLEAR)}
        actual = assert_counter("covered Copy requests", before["copies"])
        assert actual["clears"] == before["clears"], (result, before, actual)
        assert actual["modalOpen"] and actual["modalFocus"], actual
        assert actual["shown"] == before["shown"] and actual["presented"], actual
        return {**result, "countersAfter": actual}

    def commands_in_clip(current, clip_bottom):
        return all((item := current.get(name)) and not item["offscreen"]
                   and (bounds := item["bounds"]) and bounds["height"] > 0 and bounds["y"] < clip_bottom
                   for name in (COPY, CLEAR))

    def uncovered_toolbar(clip_bottom=None):
        current = toolbar(details=require_offscreen or clip_bottom is not None)
        if set(current) != {COPY, CLEAR, COUNT}:
            return None
        if guard_actions and not all(current[name]["enabled"] and current[name]["invoke"] for name in (COPY, CLEAR)):
            return None
        if clip_bottom is not None and not commands_in_clip(current, clip_bottom):
            return None
        return current

    def request_fixture(operation):
        pending = directory / "fixture-request.tmp"
        pending.write_text(operation, encoding="ascii")
        pending.replace(directory / "fixture-request")

    def verify_copy_keyboard(label):
        before = snapshot()["copies"]
        request_fixture("activate-focused")
        app(label, lambda data: data["copies"] == before + 1)

    wait("host window", lambda: provider.window(HOST))
    wait("sibling window", lambda: provider.window(SIBLING))
    wait("host foreground", provider.activate)
    absent(COPY)
    guarded_shown = None
    if guard_actions:
        invoke(SELECT)
        app("shown toolbar", lambda data: data["shown"])
        assert node(COPY, "shown-copy")["invoke"]
        assert node(CLEAR, "shown-clear")["invoke"]
        invoke(OPEN)
        before = app("modal over a shown toolbar", lambda data:
                     data["modalOpen"] and data["modalFocus"] and data["shown"])
        guarded_shown = guarded_requests(("shown-copy", "shown-clear"), before)
        invoke(CLOSE)
        app("dialog closed over the unchanged selection", lambda data: not data["modalOpen"] and data["shown"])
        wait("uncovered shown toolbar", uncovered_toolbar)
        invoke(CLEAR)
        app("uncovered Clear callback", lambda data: data["clears"] == before["clears"] + 1 and not data["shown"])
        app("toolbar removed after uncovered Clear", lambda data: not data["presented"])
    clipping = None
    if require_offscreen:
        invoke(SELECT)
        app("selected toolbar before clipping", lambda data: data["shown"])
        initially_unfocused = node(COPY, "before-clipping")
        assert not initially_unfocused["focused"], initially_unfocused
        focus_source = "provider"
        provider_focus_confirmed = True
        if provider.name == "AT-SPI":
            before_activation = provider.focus_observation()
            x11 = before_activation.get("x11")
            if x11 and x11["hostWindow"] and x11["hostWindow"] != x11["focusedWindow"]:
                provider.x11("windowactivate", "--sync", x11["hostWindow"])
                wait("host foreground before provider focus", provider.activate)
            before_request = provider.focus_observation()
            assert before_request["copy"] and not before_request["copy"]["focused"], before_request
            response = provider.request("before-clipping", "focus")
            try:
                assert response is True, response
                wait("initial provider focus on Copy", lambda: (item := provider.lookup(COPY)) and item["focused"],
                     timeout=3)
            except (AssertionError, RuntimeError):
                provider_focus_confirmed = False
            finally:
                focus_observation = {"beforeHostActivation": before_activation,
                                     "beforeGrabFocus": before_request, "accepted": response,
                                     "afterGrabFocus": provider.focus_observation(),
                                     "providerFocusConfirmed": provider_focus_confirmed}
                (directory / "focus-observation.json").write_text(
                    json.dumps(focus_observation, indent=2) + "\n", encoding="utf-8")
            if not provider_focus_confirmed:
                if not diagnose_keyboard_focus:
                    raise RuntimeError(f"Copy provider focus was not observed: {focus_observation}")
                assert process.poll() is None
                before_focus = snapshot()["copies"]
                request_fixture("focus-copy")
                wait("directed focus request consumed", lambda: not (directory / "fixture-request").exists())
                assert snapshot()["copies"] == before_focus
                focus_source = "directed pointer"
        else:
            assert provider.request("before-clipping", "focus") is True
        if not provider_focus_confirmed:
            verify_copy_keyboard("keyboard activation before clipping")
        else:
            focus(COPY)
        visible = toolbar(details=True)
        assert set(visible) == {COPY, CLEAR, COUNT} and not any(
            item["offscreen"] for item in visible.values()), visible
        ordinary = provider.lookup(OPEN, details=True)
        assert ordinary and not ordinary["offscreen"], ordinary
        if provider.name == "UI Automation":
            assert ordinary["offscreenExplicit"] is None, ordinary
        request_fixture("clear")
        sample = app("clipped toolbar", lambda data: data["presented"] and not data["shown"]
                     and data["exitMs"] >= 150 * SLOWDOWN)
        clipped = toolbar(details=True)
        assert set(clipped) == set(visible), clipped
        # The opener sits at y=16 and the collection viewport ends at y=282 at scale 1.
        clip_bottom = ordinary["bounds"]["y"] - 16 + 282
        for name, item in clipped.items():
            assert item["offscreen"] and item["runtimeId"] == visible[name]["runtimeId"], (name, item)
            for axis in ("width", "height"):
                assert item["bounds"][axis] == visible[name]["bounds"][axis] > 0, (name, item)
            assert visible[name]["bounds"]["y"] < clip_bottom <= item["bounds"]["y"], (name, item)
            if "states" in item:
                assert "visible" in item["states"], (name, item)
            else:
                assert item["offscreenExplicit"] is True, (name, item)
        if not provider_focus_confirmed:
            verify_copy_keyboard("keyboard activation while fully clipped")
        else:
            assert clipped[COPY]["focused"], clipped
        for name in (COPY, CLEAR):
            assert all(clipped[name][field] for field in ("enabled", "focusable", "invoke")), clipped
        assert ordinary == provider.lookup(OPEN, details=True), ordinary
        request_fixture("select")
        app("reversal accepted", lambda data: data["shown"] and data["presented"])

        def reentered():
            current = toolbar(details=True)
            assert set(current) == set(visible), current
            assert all(item["runtimeId"] == visible[name]["runtimeId"] for name, item in current.items()), current
            return current if all(not item["offscreen"] for item in current.values()) else None

        reversed_nodes = wait("retained toolbar re-entered", reentered)
        if not provider_focus_confirmed:
            verify_copy_keyboard("keyboard activation after re-entry")
        else:
            focus(COPY)

        def at_original_bounds():
            current = reentered()
            return current and all(item["bounds"] == visible[name]["bounds"] for name, item in current.items())

        wait("reversal settled at the original bounds", at_original_bounds, timeout=35)

        request_fixture("clear")
        held_sample = app("second clipped exit", lambda data: data["presented"] and not data["shown"]
                          and data["exitMs"] >= 150 * SLOWDOWN)
        held_copy = provider.lookup(COPY, details=True)
        assert held_copy and held_copy["offscreen"] and held_copy["runtimeId"] == visible[COPY]["runtimeId"], held_copy
        before_held = snapshot()["copies"]
        held_response = provider.request("before-clipping", "invoke")
        assert held_response is True, held_response
        app("held offscreen Copy callback", lambda data: data["copies"] == before_held + 1 and data["presented"])
        app("second dismissal", lambda data: not data["presented"])
        absent(COPY)
        removed_response = provider.request("before-clipping", "invoke")
        assert_counter("held Copy was stale after the second dismissal", before_held + 1)
        clipping = {"before": visible, "at": clipped, "exitMs": sample["exitMs"], "focusSource": focus_source,
                    "providerFocusConfirmed": provider_focus_confirmed, "clipBottom": clip_bottom,
                    "ordinaryButton": ordinary, "afterReversal": reversed_nodes,
                    "heldInvoke": {"exitMs": held_sample["exitMs"], "response": held_response,
                                   "copiesBefore": before_held, "copiesAfter": before_held + 1,
                                   "afterRemoval": removed_response}}
        (directory / "offscreen.json").write_text(json.dumps(clipping, indent=2) + "\n", encoding="utf-8")
    profiles = {}
    for after_removal in (False, True):
        phase = "after-removal" if after_removal else "before-removal"
        invoke(SELECT)
        app("selected toolbar", lambda data: data["shown"])
        before = snapshot()["copies"]
        assert node(COPY, "open")["invoke"]
        assert provider.request("open", "invoke") is True
        app("open Copy callback", lambda data: data["copies"] == before + 1)
        assert node(OPEN, "opener")["invoke"]
        if guard_actions:
            assert node(CLEAR, "open-clear")["invoke"]
        invoke(CLEAR)
        app("retained exiting toolbar", lambda data: data["presented"] and not data["shown"])
        before_coverage = {COPY: node(COPY, "exiting")}
        if guard_actions:
            before_coverage[CLEAR] = node(CLEAR, "exiting-clear")
            assert before_coverage[CLEAR]["invoke"], before_coverage
        before_modal_time = snapshot()["exitMs"]
        assert before_coverage[COPY]["invoke"], before_coverage
        assert provider.request("opener", "invoke") is True
        overlap = app("active modal overlapping retained exit",
                      lambda data: data["modalOpen"] and data["presented"] and not data["shown"])
        dialog = node(DIALOG)
        assert dialog["modal"] == extended, (provider.name, profile, dialog)
        if guard_actions:
            guarded = guarded_requests(("open", "exiting", "open-clear", "exiting-clear"), overlap)
            covered, after_held, fresh = (guarded[key] for key in ("covered", "held", "fresh"))
        else:
            covered = toolbar()
            if extended and covered:
                wait("covered toolbar removed from provider tree", lambda: not toolbar())
                covered = {}
            after_held = {}
            for slot in ("open", "exiting"):
                prior = snapshot()["copies"]
                response = held(slot)
                time.sleep(0.15)
                observed = snapshot()["copies"]
                after_held[slot] = {"response": response, "copyBefore": prior, "copyAfter": observed}
            fresh = provider.invoke(COPY) if COPY in covered else None
        invoke(ACTION)
        invoke(SIDE_ACTION, SIBLING)
        modal_and_sibling = app("both modal and sibling callbacks", lambda data: data["modalActions"] == len(profiles) + 1
                                and data["siblingActions"] == len(profiles) + 1)
        wait("host foreground after sibling action", provider.activate)
        if extended:
            focus(ACTION)
            for observation in after_held.values():
                assert observation["copyBefore"] == observation["copyAfter"] == before + 1, observation
            assert_counter("covered Copy requests", before + 1)
            assert not covered, covered
        elif guard_actions:
            assert modal_and_sibling["copies"] == overlap["copies"] == before + 1, modal_and_sibling
            assert modal_and_sibling["clears"] == overlap["clears"], modal_and_sibling
        else:
            assert COPY in covered and fresh is True and modal_and_sibling["copies"] > before + 1, (covered, fresh, modal_and_sibling)
        early_close = None
        late = None
        if guard_actions and not after_removal:
            sample = app("early exit under modal", lambda data: data["modalOpen"] and data["presented"]
                         and not data["shown"] and data["exitMs"] >= STOCK_EARLY_CLOSE_MS * SLOWDOWN)
            ordinary = provider.lookup(OPEN, details=True)
            assert ordinary and ordinary["bounds"], ordinary
            # At scale 1, the opener sits at y=16 and the collection clip ends at y=282.
            clip_bottom = ordinary["bounds"]["y"] - 16 + 282
            visible = toolbar(details=True)
            assert commands_in_clip(visible, clip_bottom), (sample, clip_bottom, visible)
            assert all(not visible[name]["enabled"] for name in (COPY, CLEAR)), visible
            early_close = {"sample": sample, "clipBottom": clip_bottom, "coveredToolbar": visible}
        if extended or (guard_actions and after_removal):
            late = app("late exit under modal", lambda data:
                       data["modalOpen"] and data["presented"]
                       and data["exitMs"] >= (150 if require_offscreen else 145) * SLOWDOWN)
        if after_removal:
            app("toolbar removed under modal", lambda data: data["modalOpen"] and not data["presented"])
            absent(COPY)
            if extended:
                focus(ACTION)
        before_close = snapshot()
        invoke(CLOSE)
        restored = app("modal focus restored on close", lambda data: not data["modalPresented"]
                       and not data["modalOpen"] and data["originFocus"])
        assert restored["modalCloses"] == before_close["modalCloses"] + 1, (phase, restored)
        assert restored["restoreRequests"] == before_close["restoreRequests"] + 1, (phase, restored)
        assert restored["openerEligible"] and restored["restoreAccepted"] and not restored["modalFocus"], (
            phase, restored)
        assert restored["toolbarExitingAtClose"] != after_removal, (phase, restored)
        assert restored["presented"] != after_removal, (phase, restored)
        focus(OPEN)
        current = toolbar()
        if (extended or guard_actions) and not after_removal:
            current = wait("uncovered retained toolbar",
                           lambda: uncovered_toolbar(early_close["clipBottom"] if early_close else None), timeout=1.5)
            if require_offscreen:
                assert all(item["offscreen"] for item in current.values()), current
            before_uncovered = snapshot()["copies"]
            invoke(COPY)
            app("restored Copy callback during exit", lambda data: data["copies"] == before_uncovered + 1
                and data["exitingCopies"] >= 1)
            if guard_actions:
                before_clear = snapshot()["clears"]
                invoke(CLEAR)
                app("restored Clear callback during exit", lambda data: data["clears"] == before_clear + 1
                    and data["presented"] and not data["shown"])
        if not after_removal:
            app("toolbar still exiting before reversal", lambda data: data["presented"] and not data["shown"])
            invoke(SELECT)
            app("toolbar reversal", lambda data: data["shown"] and data["presented"])
            before_reverse = snapshot()["copies"]
            invoke(COPY)
            app("Copy callback after reversal", lambda data: data["copies"] == before_reverse + 1)
            invoke(CLEAR)
            app("toolbar removed after reversed cycle", lambda data: not data["presented"])
        for name in (COPY, CLEAR, COUNT):
            absent(name)
        before_stale = snapshot()["copies"]
        stale = held("exiting")
        final = assert_counter("removed Copy requests", before_stale)
        profiles[phase] = {
            "beforeCoverage": before_coverage, "beforeModalMs": before_modal_time, "overlap": overlap,
            "dialog": dialog, "covered": covered,
            "held": after_held, "freshCoveredInvoke": fresh, "activeCounters": modal_and_sibling,
            "late": late, "restored": restored, "restoredToolbar": current, "stale": stale, "final": final,
        }
        if early_close:
            profiles[phase]["earlyClose"] = early_close
    result = {"provider": provider.name, "animationSlowdown": SLOWDOWN, "dialogMotion": "instant", "profile": profile,
              "offscreen": clipping, "scenarios": profiles}
    if guard_actions:
        result["guardedShown"] = guarded_shown
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("windows", "wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--profile", choices=("stock", "extended"), required=True)
    parser.add_argument("--guard-actions", action="store_true", help="exercise the opt-in stock ActionBar binding")
    parser.add_argument("--require-offscreen", action="store_true")
    parser.add_argument("--diagnose-keyboard-focus", action="store_true",
                        help="record directed input on XWayland when provider focus cannot be confirmed")
    args = parser.parse_args()
    if args.guard_actions and (args.protocol != "windows" or args.profile != "stock"):
        parser.error("--guard-actions requires Windows and the stock profile")
    if args.require_offscreen and args.profile != "extended":
        parser.error("--require-offscreen requires the extended profile")
    if args.diagnose_keyboard_focus and (args.protocol != "x11" or not args.require_offscreen):
        parser.error("--diagnose-keyboard-focus requires x11 and --require-offscreen")
    args.output = args.output.resolve()
    args.output.mkdir(parents=True)
    executable = str(args.executable.resolve())
    os.environ.update(SLINT_SLOW_ANIMATIONS=str(SLOWDOWN), SLINT_SCALE_FACTOR="1")
    # The retained-toolbar assertions need that clock to remain slowed across
    # modal closure. A normally animated Dialog has its own close-focus probe.
    client_args = [executable, str(args.output), "--instant-dialog"]
    if args.guard_actions:
        client_args.append("--guard-actions")
    if args.protocol == "windows":
        with (args.output / "client.log").open("w", encoding="utf-8") as log:
            process = subprocess.Popen(client_args, stdout=log, stderr=subprocess.STDOUT,
                                       creationflags=subprocess.CREATE_NO_WINDOW)
            try:
                provider = WindowsProvider(process, args.output)
                try:
                    result = exercise(process, args.output, provider, args.profile, args.require_offscreen, False,
                                      args.guard_actions)
                finally:
                    provider.close()
            finally:
                (args.output / "quit").touch()
                try:
                    process.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
    else:
        support = linux_support()
        foreground = support.projected_focus()
        x11_environment = dict(os.environ) if args.protocol == "x11" else None
        display_endpoint = (str(Path(os.environ["XDG_RUNTIME_DIR"]) / os.environ["WAYLAND_DISPLAY"])
                            if args.protocol == "wayland" else os.environ["DISPLAY"])
        with tempfile.TemporaryDirectory(prefix="collection-modal-atspi-") as temp:
            runtime = Path(temp)
            args.expected = runtime / "expected.json"
            args.expected.write_text(json.dumps([{"name": SELECT, "count": 1}]), encoding="utf-8")
            args.activate = None
            args.client = [*client_args, "--frameless"]
            result = None

            def inspect(process, _nodes, _expected):
                nonlocal result
                try:
                    provider = LinuxProvider(process, support, foreground, x11_environment)
                    result = exercise(process, args.output, provider, args.profile,
                                      args.require_offscreen, args.diagnose_keyboard_focus)
                finally:
                    (args.output / "quit").touch()

            support.atspi.verify(args, runtime, inspect=inspect)
            assert result is not None
        result["displayEndpoint"] = display_endpoint
    result["protocol"] = args.protocol
    result["focusMode"] = "diagnostic" if args.diagnose_keyboard_focus else "provider"
    (args.output / "receipt.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f'{result["provider"]} {args.profile} ({result["focusMode"]}): '
          'both modal close orders and the sibling action verified.')


if __name__ == "__main__":
    main()
