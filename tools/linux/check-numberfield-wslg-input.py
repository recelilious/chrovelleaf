# SPDX-License-Identifier: Apache-2.0
"""Verify the NumberField window hook through a projected WSLg window."""

import argparse
from contextlib import ExitStack
import hashlib
import json
from pathlib import Path
import re
import select
import subprocess
import tarfile
import time

from smoke import executable_identity, session, stop_client, xwayland_extension


TITLE = "Chrovelleaf numeric behavior fixture"
TAB_BLUR_SETTLE_MS = 210


def wait_for(find, purpose, seconds=10):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if result := find():
            return result
        time.sleep(.04)
    raise RuntimeError(f"Timed out waiting for {purpose}")


class Rail:
    def __init__(self, stack, output):
        script = Path(__file__).with_name("wayland-outgoing-rail-input.ps1").resolve()
        windows_path = subprocess.check_output(["wslpath", "-w", script], text=True).strip()
        powershell = "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
        errors = stack.enter_context((output / "rail-input.log").open("w", encoding="utf-8"))
        self.log = stack.enter_context((output / "rail-actions.jsonl").open("w", encoding="utf-8"))
        self.process = subprocess.Popen(
            [powershell, "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
             "-ExecutionPolicy", "Bypass", "-File", windows_path],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=errors, text=True,
        )
        stack.callback(self.close)
        if self.reply() != "ready":
            raise RuntimeError("The projected input helper did not initialize")

    def close(self):
        self.process.stdin.close()
        try:
            self.process.wait(timeout=4)
        except subprocess.TimeoutExpired:
            self.process.terminate()
            self.process.wait(timeout=4)

    def reply(self):
        if not select.select([self.process.stdout], [], [], 8)[0]:
            raise RuntimeError("No reply from the projected input helper")
        reply = self.process.stdout.readline().strip()
        if not reply or reply.startswith("error "):
            raise RuntimeError(reply or "The projected input helper closed")
        return reply

    def send(self, op, **data):
        self.process.stdin.write(json.dumps({"op": op, **data}) + "\n")
        self.process.stdin.flush()
        try:
            reply = self.reply()
        except RuntimeError as error:
            self.record(op, data, str(error))
            raise
        if op != "list":
            self.record(op, data, reply)
        return reply

    def record(self, op, data, reply):
        self.log.write(json.dumps({"operation": op, "request": data, "reply": reply}) + "\n")
        self.log.flush()

    def windows(self):
        return {window["handle"]: window["title"] for window in json.loads(self.send("list"))}


def archive_identity(path):
    if path is None:
        return None
    path = path.resolve(strict=True)
    with path.open("rb") as file:
        digest = hashlib.file_digest(file, "sha256").hexdigest()
    with tarfile.open(path, "r:gz") as archive:
        member = next(member for member in archive if member.name.endswith("/.cargo_vcs_info.json"))
        with archive.extractfile(member) as metadata:
            revision = json.load(metadata)["git"]["sha1"]
    return {"path": str(path), "sha256": digest, "source_revision": revision}


def exercise(protocol, executable, output, archive, retained=None, tab_blur=None, blank_pointer=None,
             held_stepper=None, projected_only=False, retain_stepper=False, editor_restore=None,
             retained_outline=False, tab_origin=False):
    environment, endpoint, projected = session(protocol)
    environment.update(SLINT_SCALE_FACTOR="1")
    wire = output / "native-wire.log"
    desktop_theme = tab_blur or blank_pointer or held_stepper or editor_restore
    trace = output / ("winit.log" if desktop_theme else "winit-modality.log")
    command = output / "command.txt"

    with ExitStack() as stack:
        rail = Rail(stack, output)
        if editor_restore or blank_pointer:
            rail.send("begin-numeric")
        peer = None
        if (held_stepper or editor_restore or blank_pointer) and protocol == "x11" and not projected_only:
            from numberfield_hold import x11_peer

            peer = x11_peer(stack, rail, wait_for)
        occupied = set(rail.windows())
        diagnostic = stack.enter_context(wire.open("wb"))
        if desktop_theme:
            arguments = [executable, "--desktop-system-focus", output, "--window-input"]
            if not editor_restore:
                arguments.append("--tab-blur")
        else:
            arguments = [executable, "--retained-siblings-winit" if retained else "--mixed-focus-winit", output]
        if protocol == "wayland" or retained or desktop_theme:
            arguments.append("--frameless")
        if blank_pointer or editor_restore:
            arguments.append("--opaque-blank-surface")
        if retained_outline:
            arguments.append("--retained-outline")
        if tab_origin:
            arguments.append("--tab-origin")
        if held_stepper:
            arguments.append("--record-hold")
        if retained == "dark" or desktop_theme == "dark":
            arguments.append("--dark")
        client = subprocess.Popen(
            arguments, env=environment, stdout=diagnostic, stderr=diagnostic, start_new_session=True,
        )
        stack.callback(stop_client, client)

        def lines():
            if client.poll() is not None:
                raise RuntimeError(f"The winit fixture exited with status {client.returncode}. See {wire}.")
            return trace.read_text(encoding="utf-8").splitlines() if trace.exists() else []

        def expect(pattern, since=0):
            regex = re.compile(pattern)
            return wait_for(lambda: next(
                (match for line in lines()[since:] if (match := regex.fullmatch(line))), None
            ), pattern)

        def request(id, action, state):
            path = command.with_suffix(".next")
            path.write_text(f"{id} {action}\n", encoding="utf-8")
            path.replace(command)
            expect(rf"sample {id} {state}")

        def projected_handle():
            found = [(handle, title) for handle, title in rail.windows().items()
                     if handle not in occupied and title.removeprefix("[WARN:COPY MODE] ").startswith(TITLE)]
            return found[0] if len(found) == 1 else None

        if desktop_theme:
            handle_path = output / "protocol.txt"
            actual_protocol = wait_for(
                lambda: handle_path.read_text() if handle_path.exists() else None, "native window handle")
        else:
            expect("ready")
        if retained_outline or tab_origin:
            mode = "tab-origin" if tab_origin else "retained-outline"
            marker_path = output / f"{mode}.json"
            marker = wait_for(lambda: json.loads(marker_path.read_text(encoding="utf-8"))
                              if marker_path.exists() else None, f"native {mode} opt-in")
            if marker.get("enabled") is not True or type(marker.get("pid")) is not int or marker["pid"] != client.pid:
                raise RuntimeError(f"The {mode} marker does not belong to the opted-in native fixture")
        window, projected_title = wait_for(projected_handle, "the new projected numeric fixture")
        rail.send("focus", hwnd=window)
        rail.send("describe", hwnd=window)
        evidence = {
            "protocol": protocol, "socket": str(projected), "client_pid": client.pid,
            "input_endpoint": "Windows RAIL input through the projected WSLg server",
            "executable": executable_identity(client.pid), "archive": archive_identity(archive),
            "completed": False,
        }
        if desktop_theme:
            evidence["projected_hwnd"] = window
            evidence["projected_title"] = projected_title
        if retained_outline:
            evidence.update(profile="stock", window_input=True, retained_outline=True)
        if tab_origin:
            evidence.update(profile="stock", window_input=True, tab_origin=True)
        if protocol == "wayland":
            if desktop_theme:
                if actual_protocol != "wayland":
                    raise RuntimeError(f"Wrong native window handle: {actual_protocol}")
            else:
                expect("protocol wayland")
        else:
            xid = (re.fullmatch(r"x11 (0x[0-9a-f]+)", actual_protocol) if desktop_theme
                   else expect(r"protocol x11 (0x[0-9a-f]+)")).group(1)
            server = subprocess.check_output(["xdpyinfo", "-queryExtensions"], text=True, env=environment)
            properties = subprocess.check_output(["xprop", "-id", xid, "_NET_WM_PID"],
                                                 text=True, env=environment)
            if not xwayland_extension(server) or int(properties.split("=")[-1]) != client.pid:
                raise RuntimeError("The reported X11 window does not belong to the fixture on XWayland")
            if desktop_theme:
                (output / "xwayland-window.txt").write_text(properties, encoding="utf-8")
            evidence.update(xwayland=True, xid=xid)
        receipt = output / "protocol-input.json"
        receipt.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")

        if editor_restore:
            from numberfield_restore import drive

            request, _, rows = desktop_exchange(output)
            evidence.update(peer=peer, editor_restore=True, theme=editor_restore, settle_ms=TAB_BLUR_SETTLE_MS)
            receipt.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
            try:
                drive(output, rail, request, rows, lines, expect, wait_for, wire, evidence)
            finally:
                # Restore the host cursor while the verified test window is alive.
                rail.close()
            count = finish_desktop_capture(output, client, request, rows)
            evidence.update(completed=True, frames=count, exit_code=client.returncode)
            receipt.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
            print(f"Recorded {protocol}/{editor_restore}: {count} editor restoration observations")
            return

        if held_stepper:
            from numberfield_hold import drive_holds

            request, _, rows = desktop_exchange(output)
            evidence.update(peer=peer, projected_only=projected_only, retain_stepper=retain_stepper)
            receipt.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
            drive_holds(rail, window, request, rows, lines, expect, wire, peer, projected_only,
                        evidence.get("xid"), retain_stepper)
            count = finish_desktop_capture(output, client, request, rows)
            evidence.update(completed=True, theme=held_stepper, held_stepper=True, frames=count,
                            exit_code=client.returncode)
            receipt.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
            print(f"Recorded {protocol}/{held_stepper}: {count} held-stepper observations through {endpoint}")
            return

        if blank_pointer:
            evidence.update(peer=peer)
            try:
                expect(r"Focused\(true\) .*")
                rail.send("numeric-front", hwnd=window)
                count = blank_after_blur(output, client, window, rail, lines, expect)
            finally:
                rail.close()
            if protocol == "wayland":
                verify_wayland_edges(wire, [("wl_pointer", "button", 272),
                                            ("wl_keyboard", "key", 15), ("wl_keyboard", "key", 1)])
                evidence["wayland_pointer_tab_and_escape"] = True
            evidence.update(completed=True, theme=blank_pointer, blank_pointer_edges=True, frames=count,
                            settle_ms=TAB_BLUR_SETTLE_MS, exit_code=client.returncode)
            receipt.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
            print(f"PASS {protocol}/{blank_pointer}: {count} blank-pointer frames through {endpoint}")
            return

        if tab_blur:
            count = tab_after_blur(output, client, window, rail, lines, expect, tab_origin)
            if protocol == "wayland":
                verify_wayland_edges(wire, [("wl_keyboard", "key", 15), ("wl_keyboard", "key", 42)])
                evidence["wayland_tab_and_shift"] = True
            evidence.update(completed=True, theme=tab_blur, tab_shift_edges=True, frames=count,
                            settle_ms=TAB_BLUR_SETTLE_MS, exit_code=client.returncode)
            receipt.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
            print(f"PASS {protocol}/{tab_blur}: {count} tab-after-blur frames through {endpoint}")
            return

        if retained:
            retained_siblings(protocol, retained, output, client, window, rail, lines, expect)
            if protocol == "wayland":
                log = wire.read_text(errors="replace")
                for event, code in [("wl_pointer", 272), ("wl_keyboard", 15)]:
                    operation = "button" if event == "wl_pointer" else "key"
                    for state in [0, 1]:
                        pattern = rf"{event}[#@]\d+\.{operation}\(\d+,\s*\d+,\s*{code},\s*{state}\)"
                        if not re.search(pattern, log):
                            raise RuntimeError(f"Missing Wayland {operation} {code} state {state}")
                evidence["wayland_button_and_tab"] = True
            evidence.update(completed=True, theme=retained, exit_code=client.returncode)
            receipt.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
            print(f"PASS {protocol}/{retained}: retained sibling input through {endpoint}")
            return

        def key():
            start = len(lines())
            rail.send("escape", source=window, peer=window)
            expect("escape Pressed false true", start)
            expect("escape Released false true", start)

        def move(x, sibling_focused):
            start = len(lines())
            rail.send("move", hwnd=window, x=x, y=160, width=760, height=580)
            state = str(sibling_focused).lower()

            def inside_sibling():
                for line in lines()[start:]:
                    if line.startswith("cursor "):
                        _, cx, cy, focused = line.split()
                        if 420 <= float(cx) < 500 and 105 <= float(cy) < 205 and state == focused:
                            return line
                return None

            wait_for(inside_sibling, f"motion over the plain sibling with focus {state}")

        request(1, "sibling", r"\w+ false true 0")
        key()
        request(2, "sample", "Keyboard false true 0")
        request(3, "editor", "Keyboard true false 2")
        move(450, False)
        request(4, "sample", "Pointer true false 2")
        request(5, "sibling", "Pointer false true 0")
        move(465, True)
        request(6, "editor", "Pointer true false 0")
        request(7, "sibling", "Pointer false true 0")
        key()
        request(8, "sample", "Keyboard false true 0")
        request(9, "editor", "Keyboard true false 2")

        if protocol == "wayland":
            protocol_log = wire.read_text(errors="replace")
            motions = re.findall(r"wl_pointer[#@]\d+\.motion\(", protocol_log)
            presses = re.findall(r"wl_keyboard[#@]\d+\.key\(\d+,\s*\d+,\s*1,\s*1\)", protocol_log)
            if not motions:
                raise RuntimeError("Missing Wayland pointer motion on the wire")
            if not presses:
                raise RuntimeError("Missing Wayland Escape press on the wire")
            evidence.update(wayland_pointer_motions=len(motions), wayland_escape_presses=len(presses))
        evidence["completed"] = True
        receipt.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
        print(f"PASS {protocol}: {endpoint}, projected cursor motion and Escape, four NumberField outline states")


def retained_siblings(protocol, theme, output, client, window, rail, lines, expect):
    command = output / "command.txt"
    samples = output / "retained-siblings.tsv"
    points = {name: (int(x), int(y)) for name, x, y in [
        row.split("\t") for row in (output / "points.tsv").read_text().splitlines()]}
    serial = 0
    rows = []

    def move(x, y):
        start = len(lines())
        rail.send("move", hwnd=window, x=x, y=y, width=760, height=580)
        return start

    def cursor_rows(start):
        return [tuple(map(float, line.split()[1:3])) for line in lines()[start:]
                if line.startswith("cursor ")]

    request_point = lambda x, y: (x, y)
    if protocol == "x11":
        # The projected Win32 bounds include margins absent from the X11 client.
        # Calibrate using winit's actual client coordinates before any focus setup.
        anchors = [(120, 100), (620, 480)]
        observed = []
        for x, y in anchors:
            start = move(x, y)
            wait_for(lambda: cursor_rows(start), f"XWayland calibration at ({x}, {y})")
            time.sleep(.1)
            observed.append(cursor_rows(start)[-1])
        scale = tuple((b - a) / (end - begin) for a, b, begin, end in zip(*observed, *anchors))
        if not all(.7 <= factor <= 1.4 for factor in scale):
            raise RuntimeError(f"Unexpected XWayland projection {observed}")

        def request_point(x, y):
            return tuple(round(origin + (target - actual) / factor)
                         for origin, target, actual, factor in zip(anchors[0], (x, y), observed[0], scale))

        (output / "coordinate-calibration.json").write_text(json.dumps({
            "anchors": anchors, "winit_client": observed, "scale": scale,
        }, indent=2) + "\n", encoding="utf-8")

    def send(action):
        nonlocal serial
        serial += 1
        pending = command.with_suffix(".next")
        pending.write_text(f"{serial} {action}\n", encoding="utf-8")
        pending.replace(command)

    def request(action):
        send(action)
        prefix = f"{serial}\t"

        def row():
            if client.poll() is not None:
                raise RuntimeError(f"Retained sibling fixture exited with {client.returncode}.")
            return next((line.rstrip("\n") for line in samples.read_text().splitlines(keepends=True)
                         if line.startswith(prefix) and line.endswith("\n")), None)

        result = wait_for(row, f"native sample {serial}/{action}")
        _, owner, ring, border, draft, value, changes, accepted = result.split("\t")
        return dict(owner=owner, ring=int(ring), border=[int(c) for c in border.split(",")],
                    draft=draft, value=float(value), changes=int(changes), accepted=int(accepted))

    def sample(case, phase, action="sample"):
        time.sleep(.195)
        rows.append(dict(theme=theme, case=case, phase=phase, **request(action)))

    cases = {
        "plain-focus": "sibling", "plain-click": "sibling", "plain-tab": "tab",
        "blank-click": "blank", "slider-focus": "slider", "slider-click": "slider",
        "range-focus": "range", "range-click": "lower", "redirect": "redirect", "clear": "clear",
    }
    for case, target in cases.items():
        # Setup changes no system modality. The input actions below are delivered by RAIL.
        for action in ["reset", "stepper", "editor", "disable", "enable"]:
            request(action)
        sample(case, "retained")
        if case.endswith("-click"):
            x, y = points[target]
            start = move(*request_point(x, y))
            wait_for(lambda: any(abs(point_x - x) <= 4 and abs(point_y - y) <= 4
                                 for point_x, point_y in cursor_rows(start)),
                     f"projected cursor near {target} ({x}, {y})")
            sample(case, "hover")
            start = len(lines())
            rail.send("button", source=window, down=True)
            try:
                expect("left Pressed", start)
                sample(case, "press")
            finally:
                rail.send("button", source=window, down=False)
            expect("left Released", start)
            sample(case, "release")
        elif case == "plain-tab":
            start = len(lines())
            rail.send("tab", source=window, down=True)
            try:
                expect("tab Pressed false", start)
                sample(case, "press")
            finally:
                rail.send("tab", source=window, down=False)
            expect("tab Released false", start)
            sample(case, "release")
        else:
            request(target)
            sample(case, "accepted")
        if case in {"plain-focus", "plain-click", "plain-tab", "clear"}:
            request("notify")
            sample(case, "notified")

    (output / "retained-siblings.json").write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")
    send("quit")
    if client.wait(timeout=5) != 0:
        raise RuntimeError(f"Retained sibling fixture exited with {client.returncode}.")


def verify_wayland_edges(wire, inputs):
    log = wire.read_text(errors="replace")
    for interface, operation, code in inputs:
        for state in [0, 1]:
            pattern = rf"{interface}[#@]\d+\.{operation}\(\d+,\s*\d+,\s*{code},\s*{state}\)"
            if not re.search(pattern, log):
                raise RuntimeError(f"Missing Wayland {operation} {code} state {state}")


def desktop_exchange(output, lines=None):
    serial = 0
    rows = []

    def request(action):
        nonlocal serial
        path = output / f"{serial}.req"
        response = output / f"{serial}.json"
        pending = path.with_suffix(".next")
        pending.write_text(action + "\n", encoding="utf-8")
        pending.replace(path)
        serial += 1
        return wait_for(lambda: json.loads(response.read_text()) if response.exists() else None, action)

    def sample(prefix, phase, source="host"):
        # Match the Win32 probe's settle time for the 150 ms border transition,
        # including while the physical Tab key is still down.
        time.sleep(TAB_BLUR_SETTLE_MS / 1000)
        sample = {"phase": f"{prefix}/{phase}", "input": source, "state": request("sample")}
        if lines is not None:
            sample["winit_lines"] = len(lines())
        rows.append(sample)

    return request, sample, rows


def finish_desktop_capture(output, client, request, rows):
    request("quit")
    if client.wait(timeout=5) != 0:
        raise RuntimeError(f"Desktop focus fixture exited with {client.returncode}.")
    (output / "rows.json").write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")
    return len(rows)


def blank_position(point):
    # The lower right surface is blank apart from the Last tab sentinel.
    cx, cy = point
    return 300 < cx < 680 and 211 < cy < 355 and not (510 < cx < 540 and 230 < cy < 260)


def guarded_blank_press(driver, window, position, events, expected):
    from numberfield_restore import motion

    # Recheck after the hover has settled. A move might have crossed the
    # blank region and finished over a different item or left the window.
    last = None
    for event in events:
        if event.startswith(("CursorLeft ", "Focused(false)", "MouseInput ")):
            raise RuntimeError("Interrupted projected hover")
        if event.startswith("CursorMoved "):
            last = motion(event)
    if not last or not blank_position(last) or any(abs(a - b) > 4 for a, b in zip(last, expected)):
        raise RuntimeError(f"Not over the native blank surface: {last}")
    driver.send("numeric-press", hwnd=window, x=position[0], y=position[1])


def blank_after_blur(output, client, window, input_driver, lines, expect, input_source="RAIL"):
    request, sample, rows = desktop_exchange(output, lines)

    def visible_points():
        points = []
        # XWayland can project the client with symmetric margins. Stay near
        # the centre for that transport and confirm native motion before down.
        candidates = [(580, 225), (620, 260), (340, 231), (385, 260), (530, 295)]
        if input_source == "RAIL" and (output / "protocol.txt").read_text().startswith("x11 "):
            candidates = [(365, 280), (395, 300), (380, 320), (402, 274)]
        for x, y in candidates:
            coords = dict(hwnd=window, x=x, y=y, width=760, height=580)
            hit = json.loads(input_driver.send("inspect", **coords))
            if hit["hit"] == window and hit["foreground"] == window:
                points.append(coords)
                if len(points) == 2:
                    return points
        time.sleep(.25)
        return None

    points = wait_for(visible_points, "two unobscured points in the projected blank fixture surface", 5)

    def move(point):
        start = len(lines())
        result = input_driver.send("move", **point)

        def blank_motion():
            for line in lines()[start:]:
                position = re.search(r"CursorMoved .*position: PhysicalPosition \{ x: ([\d.]+), y: ([\d.]+) \}", line)
                if position:
                    cx, cy = float(position[1]), float(position[2])
                    if blank_position((cx, cy)):
                        return line
            return None

        wait_for(blank_motion, "motion in the projected blank surface")
        if input_source == "RAIL":
            moved = json.loads(result)
            if moved["foreground"] != window or moved["after"] != moved["requested"]:
                raise RuntimeError("Projected pointer missed the requested point")
            return moved["after"]

    def tab():
        start = len(lines())
        input_driver.send("tab", source=window, down=True)
        try:
            expect(r"KeyboardInput .*physical_key: Code\(Tab\).*state: Pressed, repeat: false.*is_synthetic: false.*", start)
        finally:
            input_driver.send("tab", source=window, down=False)
        expect(r"KeyboardInput .*physical_key: Code\(Tab\).*state: Released, repeat: false.*is_synthetic: false.*", start)

    # Establish a starting point for subsequent, visibly distinct hover moves.
    input_driver.send("move", **points[0])
    for case in ("retained", "direct"):
        request("reset")
        tab()
        sample(case, "entry", f"{input_source} Tab")
        if case == "retained":
            request("setup-stepper")
            request("setup-editor")
        request("disable")
        request("enable")
        sample(case, "blur")
        hover_start = len(lines())
        target = points[1 if case == "retained" else 0]
        position = move(target)
        sample(case, "hover", f"{input_source} motion")
        start = len(lines())
        if input_source == "RAIL":
            guarded_blank_press(input_driver, window, position, lines()[hover_start:], (target["x"], target["y"]))
        else:
            input_driver.send("button", source=window, down=True)
        try:
            expect(r"MouseInput .*state: Pressed, button: Left.*", start)
            sample(case, "press", f"{input_source} mouse down")
            sample(case, "hold")
        finally:
            input_driver.send("button", source=window, down=False)
        expect(r"MouseInput .*state: Released, button: Left.*", start)
        sample(case, "release", f"{input_source} mouse up")
        start = len(lines())
        input_driver.send("escape", source=window, peer=window)
        expect(r"KeyboardInput .*logical_key: Named\(Escape\).*state: Released, repeat: false.*is_synthetic: false.*", start)
        sample(case, "escape", f"{input_source} Escape")
        request("host-before")
        sample(case, "before")
        tab()
        sample(case, "reentry", f"{input_source} Tab")
    if input_source == "RAIL":
        # Let the helper restore the cursor before the projected window exits.
        input_driver.close()
    return finish_desktop_capture(output, client, request, rows)


def tab_after_blur(output, client, window, rail, lines, expect, record_edges=False):
    request, sample, rows = desktop_exchange(output, lines if record_edges else None)

    def key_edge(name, down, releases=None):
        start = len(lines())
        rail.send(name, source=window, down=down)
        if down:
            # Register release only after the helper accepted our press. A
            # rejected foreground check must not send a stray key-up.
            releases.callback(key_edge, name, False)
        physical = "ShiftLeft" if name == "shift" else "Tab"
        state = "Pressed" if down else "Released"
        expect(rf"KeyboardInput .*physical_key: Code\({physical}\).*state: {state}, repeat: false.*is_synthetic: false.*", start)

    def tab(reverse=False, held=None):
        with ExitStack() as releases:
            if reverse:
                key_edge("shift", True, releases)
            key_edge("tab", True, releases)
            if held:
                held()

    for case in ("normal", "direct-disabled", "direct-reenabled", "retained-disabled",
                 "retained-reenabled", "host-focus", "host-clear"):
        for direction in ("forward", "reverse"):
            reverse = direction == "reverse"
            prefix = f"{case}/{direction}"
            source = "RAIL Shift+Tab" if reverse else "RAIL Tab"
            request("reset")
            tab()
            sample(prefix, "entry", "RAIL Tab")
            if case.startswith("retained-"):
                request("setup-stepper")
                request("setup-editor")
            if case != "normal":
                request("disable")
                sample(prefix, "blur")
                if not case.endswith("-disabled"):
                    request("enable")
                    sample(prefix, "enable")
            if case == "host-focus":
                request("outside" if reverse else "host-before")
                sample(prefix, "host")
            elif case == "host-clear":
                request("outside-clear")
                sample(prefix, "host")
            tab(reverse, lambda: sample(prefix, "press", source))
            sample(prefix, "release", source)
            if case.endswith("-reenabled"):
                tab(not reverse)
                sample(prefix, "return", "RAIL Tab" if reverse else "RAIL Shift+Tab")

    return finish_desktop_capture(output, client, request, rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--archive", type=Path, help="the source archive used by the staged consumer")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--retained", choices=("light", "dark"), help="probe retained paint on outside focus")
    mode.add_argument("--tab-blur", choices=("light", "dark"), help="probe held traversal after editor blur")
    mode.add_argument("--blank-pointer", choices=("light", "dark"), help="probe a blank press after editor blur")
    mode.add_argument("--held-stepper", choices=("light", "dark"), help="hold Space and Enter across release and window loss")
    mode.add_argument("--editor-restore", choices=("light", "dark"), help="restore the editor with a parked cursor")
    parser.add_argument("--projected-only", action="store_true", help="diagnose a lone XWayland projection without an X11 peer")
    parser.add_argument("--retain-stepper", action="store_true", help="restore the focused stepper and test a fresh press")
    parser.add_argument("--retained-outline", action="store_true", help="opt the stock blank-pointer fixture into retained outline updates")
    parser.add_argument("--tab-origin", action="store_true", help="opt the stock tab-blur fixture into saved traversal origins")
    args = parser.parse_args()
    if args.held_stepper and not args.archive:
        parser.error("--held-stepper requires the staged consumer's --archive")
    if args.editor_restore and not args.archive:
        parser.error("--editor-restore requires the staged consumer's --archive")
    if args.blank_pointer and not args.archive:
        parser.error("--blank-pointer requires the staged consumer's --archive")
    if args.retained_outline and not args.blank_pointer:
        parser.error("--retained-outline requires --blank-pointer")
    if args.tab_origin and (not args.tab_blur or not args.archive):
        parser.error("--tab-origin requires --tab-blur and the staged consumer's --archive")
    if args.projected_only and (not args.held_stepper or args.protocol != "x11"):
        parser.error("--projected-only requires x11 and --held-stepper")
    if args.retain_stepper and (not args.held_stepper or args.projected_only):
        parser.error("--retain-stepper requires a regular --held-stepper run")
    args.output.mkdir(parents=True)
    exercise(args.protocol, args.executable.resolve(strict=True), args.output.resolve(), args.archive,
             args.retained, args.tab_blur, args.blank_pointer, args.held_stepper, args.projected_only, args.retain_stepper,
             args.editor_restore, args.retained_outline, args.tab_origin)
