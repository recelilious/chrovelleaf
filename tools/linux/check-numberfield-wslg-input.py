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


def exercise(protocol, executable, output, archive, retained=None):
    environment, endpoint, projected = session(protocol)
    environment.update(SLINT_SCALE_FACTOR="1")
    wire = output / "native-wire.log"
    trace = output / "winit-modality.log"
    command = output / "command.txt"

    with ExitStack() as stack:
        rail = Rail(stack, output)
        occupied = set(rail.windows())
        diagnostic = stack.enter_context(wire.open("wb"))
        arguments = [executable, "--retained-siblings-winit" if retained else "--mixed-focus-winit", output]
        if protocol == "wayland" or retained:
            arguments.append("--frameless")
        if retained == "dark":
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
            found = [handle for handle, title in rail.windows().items()
                     if handle not in occupied and title.startswith(TITLE)]
            return found[0] if len(found) == 1 else None

        expect("ready")
        window = wait_for(projected_handle, "the new projected numeric fixture")
        rail.send("focus", hwnd=window)
        rail.send("describe", hwnd=window)
        evidence = {
            "protocol": protocol, "socket": str(projected), "client_pid": client.pid,
            "input_endpoint": "Windows RAIL input through the projected WSLg server",
            "executable": executable_identity(client.pid), "archive": archive_identity(archive),
            "completed": False,
        }
        if protocol == "wayland":
            expect("protocol wayland")
        else:
            xid = expect(r"protocol x11 (0x[0-9a-f]+)").group(1)
            server = subprocess.check_output(["xdpyinfo", "-queryExtensions"], text=True, env=environment)
            properties = subprocess.check_output(["xprop", "-id", xid, "_NET_WM_PID"],
                                                 text=True, env=environment)
            if not xwayland_extension(server) or int(properties.split("=")[-1]) != client.pid:
                raise RuntimeError("The reported X11 window does not belong to the fixture on XWayland")
            evidence.update(xwayland=True, xid=xid)
        receipt = output / "protocol-input.json"
        receipt.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")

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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--archive", type=Path, help="the source archive used by the staged consumer")
    parser.add_argument("--retained", choices=("light", "dark"), help="probe retained paint on outside focus")
    args = parser.parse_args()
    args.output.mkdir(parents=True)
    exercise(args.protocol, args.executable.resolve(strict=True), args.output.resolve(), args.archive, args.retained)
