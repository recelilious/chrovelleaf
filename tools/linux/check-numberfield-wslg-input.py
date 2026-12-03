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


def exercise(protocol, executable, output, archive):
    environment, endpoint, projected = session(protocol)
    environment.update(SLINT_SCALE_FACTOR="1")
    wire = output / "native-wire.log"
    trace = output / "winit-modality.log"
    command = output / "command.txt"

    with ExitStack() as stack:
        rail = Rail(stack, output)
        occupied = set(rail.windows())
        diagnostic = stack.enter_context(wire.open("wb"))
        arguments = [executable, "--mixed-focus-winit", output]
        if protocol == "wayland":
            arguments.append("--frameless")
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--archive", type=Path, help="the source archive used by the staged consumer")
    args = parser.parse_args()
    args.output.mkdir(parents=True)
    exercise(args.protocol, args.executable.resolve(strict=True), args.output.resolve(), args.archive)
