# SPDX-License-Identifier: Apache-2.0
"""Compare a recorded WSLg editor restore run to the pinned Chromium observations."""

import argparse
import json
from pathlib import Path
import re

from numberfield_hold_check import require, verify_identity
from numberfield_restore import inside, motion
from numberfield_restore_reference import load


KEYS = {
    "Tab": ("tab", 15), "ShiftLeft": ("shift", 42), "Escape": ("escape", 1),
    "ArrowLeft": ("arrow-left", 105), "ArrowUp": ("arrow-up", 103), "Mouse": ("button", 272),
}


def expected_input(sample):
    phase = sample["phase"]
    if phase.endswith(("-blur", "-restore", "-hover")):
        return []
    action = sample["input"].removeprefix("SendInput ")
    key = {"Tab": "Tab", "Shift+Tab": "Tab", "Left": "ArrowLeft", "Up": "ArrowUp",
           "Escape": "Escape", "mouse": "Mouse"}[action]
    held = (["ShiftLeft"] if action.startswith("Shift+") else []) + [key]
    result = [(name, True) for name in held] + [(name, False) for name in reversed(held)]
    # The Win32 driver clicks Before, resets the case and then sends Tab.
    if phase == "keyboard-inside-entry":
        result = [("Mouse", True), ("Mouse", False)] + result
    return result


def check_winit(lines, phase, expected, target):
    edges, focus, motion_point = [], [], None
    for line in lines:
        if line.startswith("KeyboardInput "):
            match = re.search(r"physical_key: Code\((\w+)\).*state: (Pressed|Released), repeat: false, "
                              r".*is_synthetic: false ", line)
            require(match, "unexpected keyboard event")
            edges.append((match[1], match[2] == "Pressed"))
        elif line.startswith("MouseInput "):
            match = re.search(r"state: (Pressed|Released), button: Left", line)
            require(match, "wrong pointer button")
            down = match[1] == "Pressed"
            if down:
                require(target is not None and motion_point
                        and all(abs(a - b) <= 3 for a, b in zip(motion_point, target)),
                        "wrong native pointer target")
            edges.append(("Mouse", down))
        elif line.startswith("Focused("):
            focus.append(line.split()[0])
        elif line.startswith("CursorMoved "):
            motion_point = motion(line)
    require(edges == expected, f"{phase} wrong native edges {edges}")
    boundary = ["Focused(false)"] if phase.endswith("-blur") else (
        ["Focused(true)"] if phase.endswith("-restore") else [])
    require(focus == boundary, f"{phase} wrong native activation {focus}")


def check_wire(segment, expected):
    # WSLg can publish duplicate keyboard objects for the same seat. Preserve
    # each object's order and require one complete sequence on the wire.
    for source, kind in [("wl_keyboard", "key"), ("wl_pointer", "button")]:
        wanted = [(KEYS[key][1], int(down)) for key, down in expected
                  if (key == "Mouse") == (source == "wl_pointer")]
        events = {}
        for device, key, down in re.findall(
                rf"({source}[#@]\d+)\.{kind}\(\d+,\s*\d+,\s*(\d+),\s*([01])\)", segment):
            events.setdefault(device, []).append((int(key), int(down)))
        require((not wanted and not events) or wanted in events.values(), f"missing or extra {source} input")


def check_host(actions, row, receipt, expected):
    phase = row["phase"]
    hwnd = receipt["projected_hwnd"]
    cursor = row["cursor"]
    blurred = phase.endswith("-blur")
    restored = phase.endswith("-restore")
    require(cursor["hwnd"] == hwnd and (cursor["foreground"] == hwnd) != blurred, "wrong foreground")
    require(actions[-1]["operation"] == "cursor" and json.loads(actions[-1]["reply"]) == cursor,
            "missing projected cursor observation")
    if restored:
        parked = not phase.endswith("outside-restore")
        require(inside(cursor) == parked and (cursor["hit"] == hwnd) == parked, "wrong parked cursor")
    edges, activation = [], []
    position = None
    for action in actions:
        op, args, reply = action["operation"], action["request"], action["reply"]
        target = args.get("hwnd", args.get("source"))
        if op == "focus":
            require(target in (hwnd, (receipt["peer"] or {}).get("hwnd")) and int(reply) == target,
                    "wrong activation target")
            continue
        require(target == hwnd, "another input recipient")
        result = None if reply == "ok" else json.loads(reply)
        if op in ("minimize", "restore"):
            activation.append(op)
            require(result["hwnd"] == hwnd and result["minimized"] == blurred, "wrong projected state")
        elif op == "inspect":
            require(result["foreground"] == result["hit"] == hwnd, "obscured pointer target")
        elif op == "move":
            position = result["after"]
        elif op == "park-outside":
            require(not inside(result) and result["hit"] != hwnd and result["foreground"] == hwnd,
                    "failed outside placement")
        elif op == "numeric-press":
            require(position == [args["x"], args["y"]] and result["down"]
                    and result["hit"] == result["foreground"] == hwnd
                    and all(abs(a - b) <= 2 for a, b in zip(position, result["point"])), "wrong press point")
            edges.append(("Mouse", True))
        elif op == "button":
            require(not args["down"] and not result["down"] and result["hit"] == result["foreground"] == hwnd,
                    "wrong mouse release")
            edges.append(("Mouse", False))
        elif op == "escape":
            require(args["peer"] == hwnd and reply == "ok", "wrong Escape target")
            edges.extend([("Escape", True), ("Escape", False)])
        elif op != "cursor":
            key = next((key for key, (name, _) in KEYS.items() if name == op), None)
            require(key and not reply.startswith("error"), "unexpected input operation")
            edges.append((key, args["down"]))
    require(edges == expected, f"{phase} wrong projected edges")
    require(activation == (["minimize"] if blurred else ["restore"] if restored else []),
            "wrong projected activation sequence")


def check_restore_motion(lines, segment, phase, protocol, target, surface):
    """A stale X11 position is not an enter. Require the actual backend edges."""
    parked = not phase.endswith("outside-restore")
    start = next(i for i, line in enumerate(lines) if line.startswith("Focused(true)"))
    entered = [i for i, line in enumerate(lines) if line.startswith("CursorEntered ")]
    moved = [(i, motion(line)) for i, line in enumerate(lines) if line.startswith("CursorMoved ")]
    if parked:
        require(len(entered) == 1, "missing or duplicate parked cursor enter")
        entry = entered[0]
        require(entry + 1 < len(lines), "missing paired move")
        point = motion(lines[entry + 1])
        require(point and all(abs(a - b) <= 3 for a, b in zip(point, target)), "wrong parked native position")
        device = lines[entry].split("device_id: ", 1)[1].split(" }", 1)[0]
        require("device_id: " + device + "," in lines[entry + 1], "different enter and motion devices")
    else:
        require(not entered, "unexpected cursor entry from outside")
    if protocol == "wayland":
        pointers = re.findall(r"wl_pointer[#@]\d+\.enter\(\d+,\s*(wl_surface[#@]\d+)", segment)
        require(set(pointers) == ({surface} if parked else set()), "wrong Wayland pointer surface")
        require(not parked or start < entered[0], "did not exercise late Wayland entry")
        require(parked or not moved, "unexpected outside Wayland motion")
    else:
        require(moved and moved[0][0] > start and (not parked or moved[0][0] < entered[0]),
                "missing X11 focus position")
        if not parked:
            require(len(moved) == 1 and moved[0][1] and
                    all(abs(a - b) <= 3 for a, b in zip(moved[0][1], target)),
                    "did not exercise a stale X11 editor position")


def hover_control(browser_rows):
    # These additional observations test the native guard, separate from the
    # browser comparison. Moving after restoration must preserve its outline.
    by_phase = {row["phase"]: row for row in browser_rows}
    result = []
    for suffix in ("entry", "keyboard", "blur", "restore", "hover", "click"):
        source = "restore" if suffix == "hover" else suffix
        row = by_phase["pointer-then-keyboard-outside-" + source]
        result.append({**row, "phase": "pointer-hover-outside-" + suffix})
    return result


def compare(directory, browser, executable_sha, archive_sha, baseline=False):
    root = directory / "capture"
    receipt = json.loads((root / "protocol-input.json").read_text())
    require(receipt["completed"] and receipt["exit_code"] == 0 and receipt["editor_restore"], "incomplete capture")
    verify_identity(directory, receipt, executable_sha, archive_sha)
    theme, protocol = receipt["theme"], receipt["protocol"]
    oracle = load(browser, theme)
    ready = json.loads((root / "ready.json").read_text())
    require(ready["pid"] == receipt["client_pid"] and receipt["projected_hwnd"] > 0, "wrong client")
    rows = json.loads((root / "rows.json").read_text())
    require(len(oracle) == 37, "wrong reference size")
    controls = [] if baseline else hover_control(oracle)
    require(len(rows) == receipt["frames"] == len(oracle) + len(controls), "missing restore checkpoints")
    log = (root / "winit.log").read_text().splitlines()
    wire = (root / "native-wire.log").read_bytes()
    require(b"Backend: software" in wire, "not a software capture")
    rail = (root / "rail-actions.jsonl").read_bytes()
    differences, restores = [], []
    prior = None
    for index, (row, sample) in enumerate(zip(rows, oracle + controls)):
        phase = row["phase"]
        require(phase == sample["phase"], "wrong route order")
        expected = expected_input(sample)
        before, applied, after = row["before"], row["applied"], row["after"]
        if prior:
            require(before["actions"] == prior["actions"], "unattributed projected input")
            check_winit(log[prior["line"]:before["line"]], "between samples", [], None)
        for mark in (before, applied, after):
            require(not prior or all(mark[k] >= prior[k] for k in prior), "out-of-order sample")
            require(mark["line"] <= len(log) and mark["wire"] <= len(wire)
                    and mark["actions"] <= len(rail), "truncated trace")
            prior = mark
        require(after["ms"] - applied["ms"] >= 200, "border transition not settled")
        lines = log[before["line"]:after["line"]]
        target = ready["before"] if phase == "keyboard-inside-entry" else ready["editor"]
        check_winit(lines, phase, expected, target)
        actions = [json.loads(s) for s in rail[before["actions"]:after["actions"]].splitlines()]
        check_host(actions, row, receipt, expected)
        segment = wire[before["wire"]:after["wire"]].decode(errors="replace")
        if protocol == "wayland":
            check_wire(segment, expected)
        if phase.endswith("-hover"):
            points = [point for line in lines if (point := motion(line))]
            require(bool(points) and all(abs(a - b) <= 3 for a, b in zip(points[-1], ready["editor"])),
                    "missing delayed editor hover")
            require(row["cursor"]["point"] == rows[index - 4]["cursor"]["point"]
                    and row["cursor"]["hit"] == receipt["projected_hwnd"], "hover did not revisit editor pixel")
        if phase.endswith(("-blur", "-restore")):
            entering = phase.endswith("-restore")
            if protocol == "x11":
                peer = receipt["peer"]["xid"]
                require(peer != receipt["xid"] and row["x11"]["focus"] == (receipt["xid"] if entering else peer),
                        "wrong X11 focus owner")
            else:
                operation = "enter" if entering else "leave"
                objects = set(re.findall(rf"(wl_keyboard[#@]\d+)\.{operation}\(\d+,\s*(wl_surface[#@]\d+)", segment))
                if not entering:
                    departed = objects
                else:
                    require(departed & objects, "different Wayland keyboard or surface on restore")
            if not entering:
                parked = row["cursor"]["point"]
            else:
                name = "before" if phase == "keyboard-inside-restore" else "editor"
                surface = next(iter(departed & objects))[1] if protocol == "wayland" else None
                check_restore_motion(lines, segment, phase, protocol, ready[name], surface)
                require(row["cursor"]["point"] == parked == rows[index - 2]["cursor"]["point"],
                        "cursor moved while parked")
                restores.append({"phase": phase, "ring": row["state"]["ring"],
                                 "events": [event.split()[0] + " " + event.split()[-1] for event in lines]})
        desired = sample["state"]
        actual = row["state"]
        for name, expected_value in {**desired, "value": int(desired["draft"]), "disabled": False}.items():
            if actual[name] != expected_value:
                differences.append([phase, name, expected_value, actual[name]])
    require(prior["actions"] == len(rail), "unexpected input after last observation")
    return {"protocol": protocol, "theme": theme, "checkpoints": len(oracle),
            "controls": len(controls), "restores": restores, "differences": differences}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("browser", type=Path)
    parser.add_argument("executable_sha")
    parser.add_argument("archive_sha")
    parser.add_argument("--baseline", action="store_true", help="original diagnostic without the separate hover control")
    args = parser.parse_args()
    result = compare(args.directory, args.browser, args.executable_sha, args.archive_sha, args.baseline)
    print(json.dumps(result, indent=2))
    if result["differences"]:
        raise SystemExit("NumberField editor restore differs from Chromium")
