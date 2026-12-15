#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Measure automatic focus restoration after a UIA close in the prepared collection app."""

import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import runpy
import subprocess
import time

HERE = Path(__file__).resolve().parent
HOST = "Chrovelleaf modal collection host"
SIDE = "Chrovelleaf modal collection sibling"
OPENER = "Open collection modal"
CLOSE = "Close collection modal"
MODAL_ACTION = "Modal action"


def require(condition, label):
    if not condition:
        raise AssertionError(label)


def validate_timeline(result, timeline):
    require(bool(timeline), "missing terminal close sample")
    relative = [row["closeElapsedMs"] for row in timeline]
    ticks = [row["app"]["elapsedMs"] for row in timeline]
    # Both clocks are recorded in whole milliseconds. Adjacent samples can tie.
    require(relative[0] >= 0 and all(a <= b for a, b in zip(relative, relative[1:]))
            and all(a <= b for a, b in zip(ticks, ticks[1:])), "nonmonotonic close sequence")
    terminal = timeline[-1]
    require(terminal["app"] == result["afterClose"] and terminal["closeElapsedMs"] == result["restoreMs"],
            "terminal close sample differs from the restoration receipt")
    require(not any(not row["app"]["modalPresented"] and row["app"]["restoreRequests"]
                    > result["beforeClose"]["restoreRequests"] for row in timeline[:-1]),
            "terminal sample is not the first completed restoration")

    at_deadline = next((row for row in timeline[:-1] if row["closeElapsedMs"] >= 30000), None)
    witness = result["old30SecondDeadline"]
    require((at_deadline is None) == (witness is None), "missing or unexpected 30-second witness")
    if witness is None:
        return
    prior = witness["app"]
    require(prior == at_deadline["app"], "30-second witness differs from its sequence sample")
    require(not prior["modalOpen"] and prior["modalPresented"] and prior["modalFocus"]
            and prior["restoreRequests"] == result["beforeClose"]["restoreRequests"],
            "invalid in-flight deadline witness")
    desktop = witness["desktop"]
    require(desktop["foregroundHwnd"] == desktop["windowHwnd"] == result["desktopFocus"]["windowHwnd"],
            "wrong foreground window at the 30-second deadline")
    focused = desktop["element"]
    require(focused["pid"] == result["clientPid"] and focused["name"] in (CLOSE, MODAL_ACTION)
            and focused["runtimeId"] and focused["runtimeId"] != result["opener"]["runtimeId"],
            "wrong focused provider identity at the 30-second deadline")


def validate(result, timeline):
    before, after = result["beforeClose"], result["afterClose"]
    require(before["modalOpen"] and before["modalPresented"] and before["modalFocus"],
            "close did not start from the active Dialog")
    require(after["modalCloses"] == before["modalCloses"] + 1, "one committed modal close")
    require(after["restoreRequests"] == before["restoreRequests"] + 1, "one restore request")
    expected_toolbar = result["toolbar"] == "before-removal"
    require(after["toolbarExitingAtClose"] is expected_toolbar, "wrong toolbar close order")
    require(not after["modalOpen"] and not after["modalPresented"] and after["modalOpacity"] == 0,
            "completed modal presentation")
    require(result["afterDialogLookup"] is None, "completed Dialog is still in the provider tree")
    require(after["openerEligible"] and after["restoreAccepted"], "opener did not accept focus in callback")
    require(after["originFocus"] and not after["modalFocus"], "stale application focus")
    target, desktop = result["opener"], result["desktopFocus"]
    require(desktop["foregroundHwnd"] == desktop["windowHwnd"] != result["siblingWindow"]["windowHwnd"],
            "wrong desktop foreground window")
    require(result["hostReturn"]["foregroundHwnd"] == desktop["windowHwnd"], "host focus return was not observed")
    require(target["focused"] and desktop["element"]["name"] == OPENER
            and desktop["element"]["pid"] == result["clientPid"]
            and desktop["element"]["runtimeId"] == target["runtimeId"], "stale UIA focus identity")
    require(result["siblingWindow"]["foregroundHwnd"] == result["siblingWindow"]["windowHwnd"]
            and result["afterSibling"]["siblingActions"] == before["siblingActions"] == 1
            and before["modalActions"] == 1,
            "sibling window never exercised its own action")
    require(result["afterKeyboard"]["openerActivations"] == before["openerActivations"] + 1
            and result["afterKeyboard"]["modalOpen"], "keyboard did not reach the restored opener")
    validate_timeline(result, timeline)


def replay(path):
    result = json.loads(path.read_text(encoding="utf-8"))
    sequence = path.with_name("close-sequence.jsonl")
    timeline = [json.loads(line) for line in sequence.read_text(encoding="utf-8").splitlines()]
    validate(result, timeline)
    cases = []

    def reject(expected, saved, samples):
        try:
            validate(saved, samples)
        except AssertionError as error:
            require(expected in str(error), f"wrong rejection for {expected}: {error}")
            cases.append(str(error))
        else:
            raise AssertionError(f"accepted changed evidence: {expected}")

    def reject_field(field, key, value, expected):
        saved = deepcopy(result)
        saved[field][key] = value
        reject(expected, saved, timeline)

    reject_field("afterClose", "restoreRequests", result["beforeClose"]["restoreRequests"], "one restore request")
    reject_field("afterClose", "restoreAccepted", False, "did not accept")
    reject_field("afterClose", "modalFocus", True, "stale application focus")
    reject_field("afterClose", "modalPresented", True, "completed modal presentation")
    reject_field("desktopFocus", "element", {**result["desktopFocus"]["element"], "name": MODAL_ACTION},
                 "stale UIA focus")
    reject_field("desktopFocus", "foregroundHwnd", result["siblingWindow"]["windowHwnd"], "wrong desktop foreground")
    reject_field("afterKeyboard", "openerActivations", result["beforeClose"]["openerActivations"],
                 "keyboard did not reach")
    reject("terminal close sample", {**result, "restoreMs": 1 if result["restoreMs"] != 1 else 2}, timeline)
    reject("terminal close sample", result, timeline[:-1])
    late_first = {**timeline[0], "closeElapsedMs": timeline[-1]["closeElapsedMs"] + 1}
    reject("nonmonotonic close sequence", result, [late_first, *timeline[1:]])
    if (witness := result["old30SecondDeadline"]) is not None:
        reject("30-second witness", {**result, "old30SecondDeadline": None}, timeline)
        reject_field("old30SecondDeadline", "app", {**witness["app"], "modalFocus": False}, "differs from its sequence")
        wrong_foreground = {**witness["desktop"], "foregroundHwnd": result["siblingWindow"]["windowHwnd"]}
        reject_field("old30SecondDeadline", "desktop", wrong_foreground, "wrong foreground window at the 30-second")
        wrong_identity = {**witness["desktop"], "element": result["desktopFocus"]["element"]}
        reject_field("old30SecondDeadline", "desktop", wrong_identity, "wrong focused provider identity")
    return cases


def run(args):
    args.output.mkdir()
    cmd = [str(args.executable.resolve()), str(args.output.resolve())]
    if args.instant_dialog:
        cmd.append("--instant-dialog")
    env = {**os.environ, "SLINT_SLOW_ANIMATIONS": str(args.slowdown), "SLINT_SCALE_FACTOR": "1"}
    provider_type = runpy.run_path(str(HERE / "check-native.py"))["WindowsProvider"]
    quit_path = args.output / "quit"
    with (args.output / "client.log").open("wb") as log:
        client = subprocess.Popen(cmd, env=env, stdout=log, stderr=log,
                                  creationflags=subprocess.CREATE_NO_WINDOW)
        provider = None
        try:
            provider = provider_type(client, args.output)
            result = exercise(args, client, provider)
        finally:
            if provider is not None:
                provider.close()
            quit_path.touch()
            try:
                client.wait(4)
            except subprocess.TimeoutExpired:
                client.kill()
                client.wait()
        require(client.returncode == 0, "client exited unsuccessfully")
    receipt = args.output / "focus-receipt.json"
    receipt.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"PASS {args.slowdown}x {args.toolbar}: restored in {result['restoreMs']} ms and "
          f"rejected {len(replay(receipt))} altered receipts")


def exercise(args, client, provider):
    directory = args.output
    state_path = directory / "state.json"

    def state():
        try:
            return json.loads(state_path.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError, PermissionError):
            return {}

    def wait(label, condition, seconds=6):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if client.poll() is not None:
                raise RuntimeError(f"client exited while waiting for {label}: {client.returncode}")
            value = condition()
            if value:
                return value
            time.sleep(0.02)
        raise RuntimeError(f"timed out waiting for {label}, state={state()}")

    def application(label, condition, seconds=6):
        return wait(label, lambda: (row := state()) and condition(row) and row, seconds)

    def invoke(name, title=HOST):
        wait(f"UIA Invoke on {name}", lambda: provider.invoke(name, title))

    def observe(title):
        return provider.command("observe-focus", window=title)

    def foreground(title):
        wait(f"activate {title}", lambda: provider.command("activate", window=title) is True)
        return wait(f"desktop foreground is {title}",
                    lambda: isinstance(row := observe(title), dict)
                    and row["foregroundHwnd"] == row["windowHwnd"] and row)

    def command(value):
        tmp = directory / "pending-request"
        tmp.write_text(value, encoding="ascii")
        tmp.replace(directory / "fixture-request")

    wait("host window", lambda: provider.window(HOST))
    wait("sibling window", lambda: provider.window(SIDE))
    foreground(HOST)
    invoke("Select one")
    application("shown toolbar", lambda s: s["shown"])
    invoke(OPENER)
    application("initial modal focus", lambda s: s["modalOpen"] and s["modalFocus"])
    invoke(MODAL_ACTION)
    application("modal action delivered", lambda s: s["modalActions"] == 1)
    sibling = foreground(SIDE)
    invoke("Sibling action", SIDE)
    after_sibling = application("sibling action delivered", lambda s: s["siblingActions"] == 1)
    host_return = foreground(HOST)
    application("modal focus after returning", lambda s: s["modalOpen"] and s["modalFocus"])

    command("clear")
    before_removal = args.toolbar == "before-removal"
    application("toolbar starts to exit", lambda s: s["presented"] and not s["shown"])
    if before_removal and args.slowdown == 128:
        application("late retained toolbar", lambda s: s["presented"] and s["exitMs"] >= 145 * args.slowdown, 30)
    if not before_removal:
        application("toolbar removed under modal", lambda s: s["modalOpen"] and not s["presented"], 35)
    before = state()
    start = time.monotonic()
    invoke(CLOSE)
    deadline = start + max(6, 0.5 * args.slowdown + 2)
    old_deadline = None
    after = None
    with (directory / "close-sequence.jsonl").open("w", encoding="utf-8", buffering=1) as timeline:
        while time.monotonic() < deadline:
            elapsed = round((time.monotonic() - start) * 1000)
            current = state()
            if current:
                timeline.write(json.dumps({"closeElapsedMs": elapsed, "app": current}) + "\n")
                if not current["modalPresented"] and current["restoreRequests"] > before["restoreRequests"]:
                    after = current
                    break
                if elapsed >= 30000 and old_deadline is None:
                    old_deadline = {"app": current, "desktop": observe(HOST),
                                    "dialog": provider.lookup("Collection modal")}
            time.sleep(0.012 if args.slowdown == 1 else 0.09)
    require(after is not None, f"modal did not finish after close: {state()}")
    restore_ms = elapsed
    opener = wait("restored opener exposed and focused",
                  lambda: (item := provider.lookup(OPENER, details=True)) and item["focused"] and item)
    desktop = wait("desktop UIA focus matches opener",
                   lambda: isinstance(row := observe(HOST), dict) and row.get("element")
                   and row["element"]["runtimeId"] == opener["runtimeId"] and row)
    dialog = provider.lookup("Collection modal")

    # Dispatch to the owning Slint window without selecting a focus target.
    command("activate-focused")
    after_keyboard = application("focused opener receives Enter",
                                 lambda s: s["modalOpen"] and s["openerActivations"] == before["openerActivations"] + 1)
    return {"clientPid": client.pid, "slowdown": args.slowdown, "instantDialog": args.instant_dialog,
            "toolbar": args.toolbar, "siblingWindow": sibling, "afterSibling": after_sibling, "hostReturn": host_return,
            "beforeClose": before, "afterClose": after, "old30SecondDeadline": old_deadline, "restoreMs": restore_ms,
            "opener": opener, "desktopFocus": desktop, "afterDialogLookup": dialog, "afterKeyboard": after_keyboard}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)
    capture = sub.add_parser("run")
    capture.add_argument("executable", type=Path)
    capture.add_argument("output", type=Path)
    capture.add_argument("--slowdown", type=int, choices=(1, 128), required=True)
    capture.add_argument("--toolbar", choices=("before-removal", "after-removal"), required=True)
    capture.add_argument("--instant-dialog", action="store_true")
    saved = sub.add_parser("replay")
    saved.add_argument("receipts", type=Path, nargs="+")
    args = parser.parse_args()
    if args.mode == "run":
        run(args)
    else:
        for receipt in args.receipts:
            print(f"PASS {receipt}: rejected {len(replay(receipt))} altered receipts")


if __name__ == "__main__":
    main()
