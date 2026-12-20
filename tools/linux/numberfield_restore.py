# SPDX-License-Identifier: Apache-2.0
"""Drive the four Win32 NumberField editor restoration paths on WSLg."""

import json
import re
import time

from numberfield_hold import x11_state


def motion(line):
    point = re.search(r"CursorMoved .*position: PhysicalPosition \{ x: (-?[\d.]+), y: (-?[\d.]+) \}", line)
    return (float(point[1]), float(point[2])) if point else None


def inside(cursor):
    x, y = cursor["point"]
    left, top, right, bottom = cursor["bounds"]
    return left <= x < right and top <= y < bottom


def drive(output, rail, request, rows, lines, expect, wait_for, wire, receipt):
    hwnd = receipt["projected_hwnd"]
    xid, peer = receipt.get("xid"), receipt["peer"]
    ready = json.loads((output / "ready.json").read_text())
    if ready["pid"] != receipt["client_pid"]:
        raise RuntimeError("Target coordinates came from a different client")
    start = time.monotonic_ns()

    def mark():
        return {"line": len(lines()), "wire": wire.stat().st_size,
                "actions": (output / "rail-actions.jsonl").stat().st_size,
                "ms": (time.monotonic_ns() - start) // 1_000_000}

    def read(op, **args):
        return json.loads(rail.send(op, hwnd=hwnd, **args))

    def move(point):
        x, y = point
        target = dict(x=x, y=y, width=760, height=580)
        hit = read("inspect", **target)
        if hit["hit"] != hwnd or hit["foreground"] != hwnd:
            raise RuntimeError(f"Obscured numeric target at {point}")
        first = len(lines())
        position = read("move", **target)["after"]
        wait_for(lambda: any(motion(line) for line in lines()[first:]), "new native cursor motion")
        time.sleep(.06)
        actual = [p for line in lines()[first:] if (p := motion(line))][-1]
        return actual, position

    expect(r"Focused\(true\) .*")
    rail.send("numeric-front", hwnd=hwnd)
    anchors = [(120, 100), (620, 480)]
    observed = [move(point)[0] for point in anchors]
    scale = tuple((b - a) / (end - begin) for a, b, begin, end in zip(*observed, *anchors))
    if not all(.7 <= factor <= 1.4 for factor in scale):
        raise RuntimeError(f"Unexpected projected scale {observed}")
    (output / "calibration.json").write_text(json.dumps({"anchors": anchors, "observed": observed}) + "\n")

    def hover(name):
        wanted = ready[name]
        projected = [round(origin + (target - actual) / factor)
                     for origin, target, actual, factor in zip(anchors[0], wanted, observed[0], scale)]
        actual, position = move(projected)
        if any(abs(a - b) > 3 for a, b in zip(actual, wanted)):
            raise RuntimeError(f"Wrong {name} point {actual}, expected {wanted}")
        return position

    def click(name):
        # A click at an unchanged pixel can have no new motion. Approach it
        # from a second known point without pressing anything along the way.
        move(anchors[0] if name == "before" else anchors[1])
        position = hover(name)
        first = len(lines())
        read("numeric-press", x=position[0], y=position[1])
        try:
            expect(r"MouseInput .*state: Pressed, button: Left.*", first)
        finally:
            rail.send("button", source=hwnd, down=False)
        expect(r"MouseInput .*state: Released, button: Left.*", first)

    def key(name, reverse=False):
        physical = {"tab": "Tab", "arrow-left": "ArrowLeft", "arrow-up": "ArrowUp", "escape": "Escape"}[name]
        first = len(lines())
        if name == "escape":
            rail.send("escape", source=hwnd, peer=hwnd)
        else:
            if reverse:
                rail.send("shift", source=hwnd, down=True)
            try:
                rail.send(name, source=hwnd, down=True)
                rail.send(name, source=hwnd, down=False)
            finally:
                if reverse:
                    rail.send("shift", source=hwnd, down=False)
        expect(rf"KeyboardInput .*physical_key: Code\({physical}\).*state: Released, repeat: false, "
               rf".*is_synthetic: false .*", first)

    def activate(restoring):
        first = len(lines())
        projection = read("restore" if restoring else "minimize")
        target = hwnd if restoring else (peer["hwnd"] if peer else None)
        if restoring and peer:
            time.sleep(.18)
        if target and (projection["foreground"] != target or (restoring and peer)):
            rail.send("focus", hwnd=target)
        expect(rf"Focused\({str(restoring).lower()}\) .*", first)

    def capture(phase, action):
        before = mark()
        action()
        applied = mark()
        time.sleep(receipt["settle_ms"] / 1000)
        cursor = read("cursor")
        if phase == "blur":
            if cursor["foreground"] == hwnd:
                raise RuntimeError("Minimized client still owns foreground")
        elif cursor["foreground"] != hwnd:
            raise RuntimeError("Numeric fixture lost foreground")
        if phase == "restore":
            parked = not route.endswith("outside")
            if inside(cursor) != parked or (cursor["hit"] == hwnd) != parked:
                raise RuntimeError("Cursor did not remain over the expected window on restore")
        row = {"phase": f"{route}-{phase}", "before": before, "applied": applied,
               "cursor": cursor, "state": request("inactive" if phase == "blur" else "sample")}
        if xid and phase in ("blur", "restore"):
            row["x11"] = x11_state(xid)
        row["after"] = mark()
        rows.append(row)
        (output / "progress.json").write_text(json.dumps(rows, indent=2) + "\n")

    def enter():
        request("reset")
        if route.startswith("pointer"):
            click("editor")
        else:
            if route == "keyboard-inside":
                click("before")
                request("reset")
            else:
                read("park-outside")
            key("tab")

    def caret():
        read("park-outside")
        key("arrow-left")

    for route in ("keyboard-inside", "keyboard-outside", "pointer", "pointer-then-keyboard-outside"):
        capture("entry", enter)
        if route == "pointer-then-keyboard-outside":
            capture("keyboard", caret)
        capture("blur", lambda: activate(False))
        capture("restore", lambda: activate(True))
        capture("left", lambda: key("arrow-left"))
        capture("tab-out", lambda: key("tab", route == "keyboard-outside"))
        capture("tab-back", lambda: key("tab", route != "keyboard-outside"))
        capture("click", lambda: click("editor"))
        capture("escape", lambda: key("escape"))
        capture("step", lambda: key("arrow-up"))

    # Separate native control after the 37 browser checkpoints. Re-enter
    # exactly the prior pixel after restoration has settled, without a click.
    route = "pointer-hover-outside"
    capture("entry", enter)
    capture("keyboard", caret)
    capture("blur", lambda: activate(False))
    capture("restore", lambda: activate(True))
    capture("hover", lambda: hover("editor"))
    capture("click", lambda: click("editor"))
